"""批次分页、手工录入、统计与「需关注批号」。"""

from __future__ import annotations

import asyncio
import logging
import unicodedata
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime

from openpyxl.utils import get_column_letter
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException, NotFoundException
from app.modules.quality.qc_report import public_api as qc_api
from app.modules.quality.qc_report.constants import (
    LEVEL_INTERNAL,
    LEVEL_NORMAL,
    LEVEL_OOS,
    LEVEL_PENDING,
    LEVEL_SKIP,
    LEVEL_TREND,
    SOURCE_IMPORT,
    SOURCE_MANUAL,
)
from app.modules.quality.qc_report.models import QcBatch, QcValue
from app.modules.quality.qc_report.public_api import QcItemBrief
from app.modules.quality.qc_report.repository import (
    attention_batches,
    get_batch_by_no,
    get_batches_page,
    get_product,
    get_values_by_batch_ids,
    stats_by_level,
)
from app.modules.quality.qc_report.schemas import (
    QcAttentionBatch,
    QcBatchCreate,
    QcBatchPageData,
    QcBatchRow,
    QcStatsResponse,
)
from app.modules.quality.qc_report.service.judge import (
    ItemLimits,
    JudgeItem,
    aggregate_level,
    compile_item_limits,
    judge_value,
)
from app.modules.quality.qc_report.service.xlsx_parser import (
    ColumnHeader,
    data_columns,
    parse_result_xlsx,
)

logger = logging.getLogger(__name__)

_SKIP_LEVELS = (LEVEL_SKIP, LEVEL_PENDING)


def _assemble_row(
    batch: QcBatch,
    values: list[QcValue],
) -> QcBatchRow:
    return QcBatchRow(
        id=batch.id,
        batch_no=batch.batch_no,
        standard_id=batch.standard_id,
        level=batch.level,
        note=batch.note,
        entered_by_name=batch.entered_by_name,
        source=batch.source,
        created_at=batch.created_at,
        values={str(value.item_id): value.actual_value for value in values},
        levels={str(value.item_id): value.level for value in values},
    )


async def resolve_standard_id(
    db: AsyncSession,
    product_id: uuid.UUID,
    standard_id: uuid.UUID | None,
) -> uuid.UUID | None:
    """确定要操作的批次集合属于哪个标准：传了就用，没传回退品种默认标准。

    批次按标准隔离后，所有读写都必须落到某个具体标准上；
    旧调用不传标准时统一回退默认标准，避免拿到全部标准混在一起的数据。
    """
    if standard_id is not None:
        return standard_id
    standards = await qc_api.list_standards(db, product_id)
    if not standards:
        return None
    default = next((item for item in standards if item.is_default), standards[0])
    return default.id


async def list_batches(
    db: AsyncSession,
    product_id: uuid.UUID,
    page: int = 1,
    page_size: int = 50,
    batch_no: str | None = None,
    level: str | None = None,
    standard_id: uuid.UUID | None = None,
) -> QcBatchPageData:
    """批次明细（按标准隔离）。

    批次本身已归属某个标准，切标准即换数据集；不传标准时回退品种默认标准。
    """
    product = await get_product(db, product_id)
    if product is None:
        raise NotFoundException("品种", str(product_id))

    page = max(page, 1)
    page_size = min(max(page_size, 1), 200)
    resolved_standard_id = await resolve_standard_id(db, product_id, standard_id)
    batches, total = await get_batches_page(db, product_id, page, page_size, batch_no, level, resolved_standard_id)
    # 一次取回本页所有实测值，避免逐批查询
    values = await get_values_by_batch_ids(db, [batch.id for batch in batches])
    grouped: dict[uuid.UUID, list[QcValue]] = {}
    for value in values:
        grouped.setdefault(value.batch_id, []).append(value)

    rows = [_assemble_row(batch, grouped.get(batch.id, [])) for batch in batches]
    return QcBatchPageData(total=total, page=page, page_size=page_size, items=rows)


async def _prepare_standard_judge_items(
    db: AsyncSession,
    product_id: uuid.UUID,
    standard_id: uuid.UUID,
) -> dict[uuid.UUID, tuple[JudgeItem, ItemLimits]]:
    """按指定标准取各项目限值，编译成判定上下文。"""
    items = await qc_api.list_items(db, product_id, standard_id)
    if not items:
        return {}

    prepared: dict[uuid.UUID, tuple[JudgeItem, ItemLimits]] = {}
    for item in items:
        judge_item = JudgeItem(
            item_name=item.item_name,
            value_type=item.value_type,
            legal_text=item.legal_text,
            internal_text=item.internal_text,
            sigma_text=item.sigma_text,
            is_record_only=False,
        )
        prepared[item.id] = (judge_item, compile_item_limits(judge_item))
    return prepared


def _rejudge_row_with_standard(
    row: QcBatchRow,
    values: list[QcValue],
    judge_items: dict[uuid.UUID, tuple[JudgeItem, ItemLimits]],
) -> QcBatchRow:
    """用指定标准的限值覆盖某批的逐项等级与整体等级（仅用于展示，不写库）。"""
    levels: dict[str, str] = {}
    for value in values:
        key = str(value.item_id)
        context = judge_items.get(value.item_id)
        if context is None:
            # 该标准下没有这个项目：保留原等级，避免因换标准而丢判定
            levels[key] = row.levels.get(key, LEVEL_SKIP)
            continue
        judge_item, limits = context
        result = judge_value(judge_item, value.actual_value, limits)
        levels[key] = result.level

    row.levels = levels
    row.level = aggregate_level(lv for lv in levels.values() if lv not in (LEVEL_SKIP, LEVEL_PENDING)) or LEVEL_PENDING
    return row


def _prepare_judge_items(
    items: Sequence[QcItemBrief],
) -> dict[uuid.UUID, tuple[JudgeItem, ItemLimits]]:
    """按项目预编译判定上下文与限值。

    限值解析与具体数据无关，批量导入时必须在行循环外算一次，
    否则每个单元格都会重新编译一遍。
    """
    prepared: dict[uuid.UUID, tuple[JudgeItem, ItemLimits]] = {}
    for item in items:
        judge_item = JudgeItem(
            item_name=item.item_name,
            value_type=item.value_type,
            legal_text=item.legal_text,
            internal_text=item.internal_text,
            sigma_text=item.sigma_text,
            is_record_only=item.is_record_only,
        )
        prepared[item.id] = (judge_item, compile_item_limits(judge_item))
    return prepared


def _build_batch(
    *,
    product_id: uuid.UUID,
    batch_no: str,
    items: Sequence[QcItemBrief],
    judge_items: dict[uuid.UUID, tuple[JudgeItem, ItemLimits]],
    values: dict[str, str],
    note: str | None,
    source: str,
    user_id: uuid.UUID | None,
    user_name: str | None,
    production_date: date | None = None,
    standard_id: uuid.UUID | None = None,
) -> tuple[QcBatch, list[QcValue]]:
    """组装一批的批次对象与逐项判定结果，不负责入库。

    手工录入与 Excel 批量导入共用，保证两条路径的判定口径完全一致。
    """
    batch = QcBatch(
        id=uuid.uuid4(),
        product_id=product_id,
        standard_id=standard_id,
        batch_no=batch_no,
        level=LEVEL_PENDING,
        note=note,
        entered_by_name=user_name,
        source=source,
        production_date=production_date,
        created_by=user_id,
        updated_by=user_id,
    )

    levels: list[str] = []
    created_values: list[QcValue] = []
    for item in items:
        judge_item, limits = judge_items[item.id]
        actual = values.get(str(item.id))
        if actual is not None:
            actual = actual.strip() or None
        result = judge_value(judge_item, actual, limits)
        levels.append(result.level)
        created_values.append(
            QcValue(
                id=uuid.uuid4(),
                batch_id=batch.id,
                item_id=item.id,
                actual_value=actual[:255] if actual else None,
                numeric_value=result.numeric_value,
                level=result.level,
                created_by=user_id,
                updated_by=user_id,
            )
        )

    batch.level = aggregate_level(levels)
    return batch, created_values


async def create_batch(
    db: AsyncSession,
    product_id: uuid.UUID,
    data: QcBatchCreate,
    user_id: uuid.UUID | None,
    user_name: str | None,
) -> QcBatchRow:
    product = await get_product(db, product_id)
    if product is None:
        raise NotFoundException("品种", str(product_id))

    batch_no = data.batch_no.strip()
    if not batch_no:
        raise AppException(status_code=400, message="批号不能为空")

    resolved_standard_id = await resolve_standard_id(db, product_id, data.standard_id)
    if resolved_standard_id is None:
        raise AppException(status_code=400, message="该品种还没有质量标准，请先在标准维护里新建标准")

    # 判重按「品种 + 标准 + 批号」：同一批号允许在不同标准下各存一条
    if await get_batch_by_no(db, product_id, batch_no, resolved_standard_id) is not None:
        raise AppException(status_code=409, message=f"该标准下批号 {batch_no} 已存在")

    brief_items = await qc_api.list_items(db, product_id, resolved_standard_id)
    items = [item for item in brief_items if item.is_applicable]
    if not items:
        raise AppException(status_code=400, message="该标准下还没有适用的检验项目，请先导入标准表")

    # 判定限值取该标准自己的三层文本
    judged_items = await _prepare_standard_judge_items(db, product_id, resolved_standard_id)
    judge_source = {item_id: judge_item for item_id, (judge_item, _) in judged_items.items()} if judged_items else None

    batch, created_values = _build_batch(
        product_id=product_id,
        batch_no=batch_no,
        items=items,
        judge_items=(
            {item_id: (judge_item, compile_item_limits(judge_item)) for item_id, judge_item in judge_source.items()}
            if judge_source
            else _prepare_judge_items(items)
        ),
        values=data.values,
        note=data.note,
        source=SOURCE_MANUAL,
        user_id=user_id,
        user_name=user_name,
        standard_id=resolved_standard_id,
    )
    db.add(batch)
    for value in created_values:
        db.add(value)

    product.last_inspected_at = datetime.now(UTC)
    await db.flush()

    logger.info(
        "qc_report batch created",
        extra={"product_id": str(product_id), "batch_no": batch_no, "level": batch.level},
    )
    return _assemble_row(batch, created_values)


@dataclass
class BatchImportResult:
    """Excel 批量导入的统计结果。"""

    created_count: int = 0
    updated_count: int = 0
    skipped_count: int = 0
    skipped_batch_nos: list[str] = field(default_factory=list)
    level_counts: dict[str, int] = field(default_factory=dict)
    date_filled_count: int = 0


def _normalize_header(text: str | None) -> str:
    """表头归一化：全角转半角、去掉换行与所有空白。"""
    if not text:
        return ""
    normalized = unicodedata.normalize("NFKC", text)
    for token in ("\n", "\r", " ", "\u3000"):
        normalized = normalized.replace(token, "")
    return normalized.strip()


def _headers_match(table_name: str | None, system_name: str | None) -> bool:
    """表头与系统项目名是否指同一项。

    允许系统名在原表头基础上补充说明（如「不溶性微粒(50mg/ml)」→
    「不溶性微粒(50mg/ml；≥10μm)」），入库仍按系统项目名，避免旧表无法导入。
    """
    table = _normalize_header(table_name)
    system = _normalize_header(system_name)
    if not table or not system:
        return False
    if table == system:
        return True
    # 去掉括号内的规格/粒径说明后比较基名：
    # 「不溶性微粒(50mg/ml)」与「不溶性微粒(50mg/ml;≥10μm)」视为同一项目
    table_base = table.split("(")[0].strip()
    system_base = system.split("(")[0].strip()
    if table_base and table_base == system_base:
        return True
    return system.startswith(table) or table.startswith(system)


def _validate_columns(
    columns: list[ColumnHeader],
    items: Sequence[QcItemBrief],
    check_names: bool = True,
) -> None:
    """文件列与系统项目必须一一对应，错位就拦下，避免数据串列。

    `check_names=False` 用于成套上传：项目按结果表列建档，可能刻意忽略了某些列，
    此时按「每个项目的列号都能在文件里找到」校验，而不是要求数量相等。
    """
    if not check_names:
        column_indexes = {column.index for column in columns}
        uncovered = [item for item in items if item.sort_order not in column_indexes]
        if uncovered:
            raise AppException(
                status_code=400,
                message=(
                    f"有 {len(uncovered)} 个检验项目找不到对应的列："
                    f"{'、'.join(item.item_name for item in uncovered[:3])}；请核对后重新上传"
                ),
            )
        return

    if len(columns) != len(items):
        if len(columns) < len(items):
            missing = items[len(columns)]
            letter = get_column_letter(missing.sort_order)
            raise AppException(
                status_code=400,
                message=(
                    f"系统有 {len(items)} 个检验项目，你的表只有 {len(columns)} 列，"
                    f"少了第 {len(columns) + 1} 个项目「{missing.item_name}」（列 {letter}）"
                ),
            )
        extra = columns[len(items)]
        raise AppException(
            status_code=400,
            message=(
                f"系统有 {len(items)} 个检验项目，你的表有 {len(columns)} 列，"
                f"多了第 {extra.index} 列「{extra.name}」（列 {extra.letter}）"
            ),
        )

    if not check_names:
        # 成套上传时标准表与结果表是同一套文件，列顺序即项目顺序，名字不同不算错
        return

    differences = [
        f"第 {column.index} 列 {column.letter}：表里是「{column.name}」，系统里是「{item.item_name}」"
        for column, item in zip(columns, items)
        if not _headers_match(column.name, item.item_name)
    ]
    if differences:
        shown = "；".join(differences[:3])
        more = f" 等 {len(differences)} 处" if len(differences) > 3 else ""
        raise AppException(status_code=400, message=f"表头与系统项目对不上：{shown}{more}")


async def _existing_batches(
    db: AsyncSession,
    product_id: uuid.UUID,
    standard_id: uuid.UUID | None = None,
) -> dict[str, QcBatch]:
    """一次查出该品种在该标准下已有的批次（批号 -> 批次），避免逐行查询。"""
    conditions = [QcBatch.product_id == product_id]
    if standard_id is not None:
        conditions.append(QcBatch.standard_id == standard_id)
    stmt = select(QcBatch).where(and_(*conditions))
    return {row.batch_no: row for row in (await db.execute(stmt)).scalars().all()}


async def import_batches_from_xlsx(
    db: AsyncSession,
    product_id: uuid.UUID,
    content: bytes,
    *,
    user_id: uuid.UUID | None,
    user_name: str | None,
    mode: str = "append",
    standard_id: uuid.UUID | None = None,
    trust_position: bool = False,
) -> BatchImportResult:
    """从结果表批量导入检验批次。

    列按位置对应（第 1 个数据列 → 第 1 个项目），因此列数或表头不一致时直接拒绝。

    mode:
    - append（默认）：批号已存在则跳过，仅补记缺失的生产日期
    - update：批号已存在则用新表的检验值、判定、生产日期覆盖，批号不存在照常新增
    """
    product = await get_product(db, product_id)
    if product is None:
        raise NotFoundException("品种", str(product_id))

    try:
        # openpyxl 整簿解析是纯 CPU，放线程池避免阻塞事件循环
        sheet = await asyncio.to_thread(parse_result_xlsx, content)
    except Exception as exc:  # noqa: BLE001 - 解析失败统一转成可读提示
        logger.exception("qc_report batch import parse failed")
        raise AppException(status_code=400, message="文件无法解析，请确认是检验结果表（.xlsx）") from exc

    resolved_standard_id = await resolve_standard_id(db, product_id, standard_id)
    if resolved_standard_id is None:
        raise AppException(status_code=400, message="该品种还没有质量标准，请先新建标准")

    brief_items = await qc_api.list_items(db, product_id, resolved_standard_id)
    items = [item for item in brief_items if item.is_applicable]
    if not items:
        raise AppException(status_code=400, message="该标准下还没有适用的检验项目，请先导入标准表")

    columns = sorted(data_columns(sheet), key=lambda header: header.index)
    _validate_columns(columns, items, check_names=not trust_position)

    # 判重只在同一标准内进行：ChP 已有批号不阻止 USP 导入
    existing = await _existing_batches(db, product_id, resolved_standard_id)
    # 行数可达数千，判定上下文与限值只编译一次，且取该标准自己的三层限值
    standard_judge = await _prepare_standard_judge_items(db, product_id, resolved_standard_id)
    judge_items = standard_judge or _prepare_judge_items(items)
    result = BatchImportResult()

    # 更新模式需要按「批次 → 项目」定位已有的检验值
    existing_values: dict[uuid.UUID, dict[uuid.UUID, QcValue]] = {}
    if mode == "update" and existing:
        value_rows = (
            (
                await db.execute(
                    select(QcValue).where(
                        QcValue.batch_id.in_([batch.id for batch in existing.values()]),
                        QcValue.is_deleted == False,  # noqa: E712
                    )
                )
            )
            .scalars()
            .all()
        )
        for value in value_rows:
            existing_values.setdefault(value.batch_id, {})[value.item_id] = value

    for row in sheet.rows:
        batch_no = (row.batch_no or "").strip()
        if not batch_no:
            continue
        if batch_no in existing:
            batch = existing[batch_no]
            # 按项目自己记录的列号取数：忽略某些列后位置会错位，只能按列号对齐
            values_by_item: dict[str, str] = {}
            for item in items:
                raw = row.values.get(item.sort_order)
                values_by_item[str(item.id)] = raw if raw is not None else ""

            if mode == "update":
                draft, draft_values = _build_batch(
                    product_id=product_id,
                    batch_no=batch_no,
                    items=items,
                    judge_items=judge_items,
                    values=values_by_item,
                    note=None,
                    source=SOURCE_IMPORT,
                    user_id=user_id,
                    user_name=user_name,
                    production_date=row.production_date,
                    standard_id=resolved_standard_id,
                )
                batch.level = draft.level
                batch.updated_by = user_id
                if row.production_date is not None:
                    batch.production_date = row.production_date
                for value in draft_values:
                    current = existing_values.get(batch.id, {}).get(value.item_id)
                    if current is None:
                        value.batch_id = batch.id
                        db.add(value)
                    else:
                        current.actual_value = value.actual_value
                        current.numeric_value = value.numeric_value
                        current.level = value.level
                        current.updated_by = user_id
                result.updated_count += 1
                result.level_counts[batch.level] = result.level_counts.get(batch.level, 0) + 1
                continue

            # append 模式：不动检验值，但把缺失的生产日期补上
            if batch.production_date is None and row.production_date is not None:
                batch.production_date = row.production_date
                batch.updated_by = user_id
                result.date_filled_count += 1
            else:
                result.skipped_count += 1
                result.skipped_batch_nos.append(batch_no)
            continue

        # 同上：按列号对齐，保证忽略列后不会把相邻列的数据写错项目
        values: dict[str, str] = {}
        for item in items:
            raw = row.values.get(item.sort_order)
            values[str(item.id)] = raw if raw is not None else ""

        batch, created_values = _build_batch(
            product_id=product_id,
            batch_no=batch_no,
            items=items,
            judge_items=judge_items,
            values=values,
            note=None,
            source=SOURCE_IMPORT,
            user_id=user_id,
            user_name=user_name,
            production_date=row.production_date,
            # 批次按标准隔离：新增批次必须带上标准，否则数据库 CHECK 约束会拒绝
            standard_id=resolved_standard_id,
        )
        db.add(batch)
        for value in created_values:
            db.add(value)

        existing[batch_no] = batch
        result.created_count += 1
        result.level_counts[batch.level] = result.level_counts.get(batch.level, 0) + 1

    product.last_inspected_at = datetime.now(UTC)
    await db.flush()

    logger.info(
        "qc_report batches imported",
        extra={
            "product_id": str(product_id),
            "created_count": result.created_count,
            "skipped_count": result.skipped_count,
        },
    )
    return result


async def get_stats(
    db: AsyncSession,
    product_id: uuid.UUID,
    standard_id: uuid.UUID | None = None,
) -> QcStatsResponse:
    product = await get_product(db, product_id)
    if product is None:
        raise NotFoundException("品种", str(product_id))

    resolved_standard_id = await resolve_standard_id(db, product_id, standard_id)
    counts = await stats_by_level(db, product_id, resolved_standard_id)
    return QcStatsResponse(
        total=sum(counts.values()),
        oos=counts.get(LEVEL_OOS, 0),
        internal=counts.get(LEVEL_INTERNAL, 0),
        trend=counts.get(LEVEL_TREND, 0),
        normal=counts.get(LEVEL_NORMAL, 0),
        skip=counts.get(LEVEL_SKIP, 0),
        pending=counts.get(LEVEL_PENDING, 0),
    )


async def get_attention_batches(db: AsyncSession, limit: int = 20) -> list[QcAttentionBatch]:
    rows = await attention_batches(db, limit=limit)
    result: list[QcAttentionBatch] = []
    for batch, product_name in rows:
        result.append(
            QcAttentionBatch(
                product_id=batch.product_id,
                product_name=product_name,
                batch_id=batch.id,
                batch_no=batch.batch_no,
                level=batch.level,
                reason=_reason_text(batch.level),
            )
        )
    return result


def _reason_text(level: str) -> str:
    mapping = {
        LEVEL_OOS: "存在超法定项目，按 OOS 程序调查",
        LEVEL_INTERNAL: "超出企业内控标准",
        LEVEL_TREND: "超出 3σ 趋势限",
        LEVEL_NORMAL: "全部在限内",
        LEVEL_SKIP: "仅记录",
        LEVEL_PENDING: "待检",
    }
    return mapping.get(level, level)


__all__ = ["create_batch", "get_attention_batches", "get_stats", "list_batches"]
