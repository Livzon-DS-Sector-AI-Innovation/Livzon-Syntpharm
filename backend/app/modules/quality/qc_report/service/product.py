"""品种与检验项目的业务逻辑，以及标准变更后的整体重判。"""

from __future__ import annotations

import logging
import math
import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import cast

from sqlalchemy import Table, bindparam, func, select, update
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
)
from app.modules.quality.qc_report.models import (
    QcBatch,
    QcItem,
    QcProduct,
    QcStandard,
    QcStandardItem,
    QcValue,
)
from app.modules.quality.qc_report.repository import (
    count_batches_by_level,
    count_unique_batch_nos,
    get_all_batches,
    get_item,
    get_product,
    get_product_by_abbr,
    get_values_by_batch_ids,
    list_items,
    list_products,
)
from app.modules.quality.qc_report.schemas import (
    QcItemResponse,
    QcItemUpdate,
    QcProductCreate,
    QcProductDeleteImpact,
    QcProductListItem,
    QcProductResponse,
    QcProductUpdate,
    QcRejudgeResponse,
)
from app.modules.quality.qc_report.service.judge import (
    JudgeItem,
    aggregate_level,
    compile_item_limits,
    judge_value,
)
from app.modules.quality.qc_report.service.limits import infer_value_type, normalize_standard_text

logger = logging.getLogger(__name__)

# 合格率口径：正常批次 / 有结论的批次（待检不计入分母）
_GRADED_LEVELS = (LEVEL_NORMAL, LEVEL_TREND, LEVEL_INTERNAL, LEVEL_OOS)


def _to_item_response(item: QcItem) -> QcItemResponse:
    return QcItemResponse(
        id=item.id,
        product_id=item.product_id,
        item_no=item.item_no,
        item_name=item.item_name,
        standard_item_name=item.standard_item_name,
        column_group_start=item.column_group_start,
        sub_label=item.sub_label,
        value_type=item.value_type,
        unit=item.unit,
        legal_text=item.legal_text,
        internal_text=item.internal_text,
        sigma_text=item.sigma_text,
        source_column=item.source_column,
        is_record_only=item.is_record_only,
        sigma_basis_period=item.sigma_basis_period,
        sigma_updated_by=item.sigma_updated_by,
        sigma_updated_at=item.sigma_updated_at,
        sort_order=item.sort_order,
        is_enabled=item.is_enabled,
    )


def to_product_response(product: QcProduct) -> QcProductResponse:
    return QcProductResponse(
        id=product.id,
        name=product.name,
        abbr=product.abbr,
        category=product.category,
        quality_standard=product.quality_standard,
        source_file_name=product.source_file_name,
        status=product.status,
        last_inspected_at=product.last_inspected_at,
        created_at=product.created_at,
        updated_at=product.updated_at,
    )


async def create_product(db: AsyncSession, data: QcProductCreate, user_id: uuid.UUID | None) -> QcProductResponse:
    existing = await get_product_by_abbr(db, data.abbr)
    if existing is not None:
        raise AppException(status_code=409, message=f"品名缩写 {data.abbr.upper()} 已被「{existing.name}」占用")
    product = QcProduct(
        id=uuid.uuid4(),
        name=data.name.strip(),
        abbr=data.abbr.strip().upper(),
        category=data.category,
        quality_standard=data.quality_standard,
        status=data.status,
        created_by=user_id,
        updated_by=user_id,
    )
    db.add(product)
    await db.flush()
    return to_product_response(product)


async def update_product(
    db: AsyncSession,
    product_id: uuid.UUID,
    data: QcProductUpdate,
    user_id: uuid.UUID | None,
) -> QcProductResponse:
    product = await get_product(db, product_id)
    if product is None:
        raise NotFoundException("品种", str(product_id))

    if data.abbr is not None:
        new_abbr = data.abbr.strip().upper()
        if new_abbr != product.abbr:
            occupied = await get_product_by_abbr(db, new_abbr)
            if occupied is not None and occupied.id != product.id:
                raise AppException(status_code=409, message=f"品名缩写 {new_abbr} 已被「{occupied.name}」占用")
            product.abbr = new_abbr
    if data.name is not None:
        product.name = data.name.strip()
    if data.category is not None:
        product.category = data.category
    if data.quality_standard is not None:
        product.quality_standard = data.quality_standard
    if data.status is not None:
        product.status = data.status
    product.updated_by = user_id
    await db.flush()
    return to_product_response(product)


async def get_delete_impact(
    db: AsyncSession,
    product_id: uuid.UUID,
) -> QcProductDeleteImpact:
    """删除品种前的影响面：标准、批次、CQA 考察项、已绑定的 CPV 品种。"""
    product = await get_product(db, product_id)
    if product is None:
        raise NotFoundException("品种", str(product_id))

    standards = (
        await db.execute(
            select(QcStandard.id, QcStandard.code)
            .where(
                QcStandard.product_id == product_id,
                QcStandard.is_deleted == False,  # noqa: E712
            )
            .order_by(QcStandard.sort_order, QcStandard.created_at)
        )
    ).all()
    standard_ids = [row[0] for row in standards]

    batch_count = int(
        (
            await db.execute(
                select(func.count())
                .select_from(QcBatch)
                .where(
                    QcBatch.product_id == product_id,
                    QcBatch.is_deleted == False,  # noqa: E712
                )
            )
        ).scalar_one()
    )

    cqa_item_count = 0
    if standard_ids:
        cqa_item_count = int(
            (
                await db.execute(
                    select(func.count())
                    .select_from(QcStandardItem)
                    .where(
                        QcStandardItem.standard_id.in_(standard_ids),
                        QcStandardItem.is_deleted == False,  # noqa: E712
                        QcStandardItem.is_cqa == True,  # noqa: E712
                    )
                )
            ).scalar_one()
        )

    # 延迟 import：cpv 侧依赖 qc_report.public_api，模块级导入会成环
    from app.modules.quality.cpv import public_api as cpv_api

    bound = await cpv_api.list_bound_products(db, standard_ids)

    warnings: list[str] = []
    if standard_ids:
        warnings.append(f"这 {len(standard_ids)} 个标准及全部限值一并删除")
    if bound:
        names = "、".join(item.name for item in bound)
        warnings.append(f"CPV 中「{names}」与本品种的绑定被解除，该品种 CQA 页需重新选择品种、重新勾选考察项")
    if batch_count:
        warnings.append(f"{batch_count} 个批次与检验数据一并删除")

    return QcProductDeleteImpact(
        product_id=product.id,
        name=product.name,
        standard_codes=[row[1] for row in standards],
        batch_count=batch_count,
        cqa_item_count=cqa_item_count,
        bound_cpv_names=[item.name for item in bound],
        can_delete=True,
        warnings=warnings,
    )


async def delete_product(db: AsyncSession, product_id: uuid.UUID, user_id: uuid.UUID | None) -> None:
    """软删除品种，并联动清理它的标准、CPV 绑定、项目、批次与实测值。

    顺序：先解 CPV 绑定 → 再软删标准限值 → 再软删标准 → 最后删品种自身数据。
    标准与绑定若不一起处理，CPV 的 CQA 页会留下指向已删品种的空壳页签。
    """
    product = await get_product(db, product_id)
    if product is None:
        raise NotFoundException("品种", str(product_id))

    now = datetime.now(UTC)
    product.is_deleted = True
    product.updated_by = user_id

    standard_ids = list(
        (
            await db.execute(
                select(QcStandard.id).where(
                    QcStandard.product_id == product_id,
                    QcStandard.is_deleted == False,  # noqa: E712
                )
            )
        )
        .scalars()
        .all()
    )

    detached_bindings = 0
    if standard_ids:
        # 延迟 import：cpv 侧依赖 qc_report.public_api，模块级导入会成环
        from app.modules.quality.cpv import public_api as cpv_api

        detached_bindings = await cpv_api.detach_standards(db, standard_ids, user_id)
        await db.execute(
            update(QcStandardItem)
            .where(
                QcStandardItem.standard_id.in_(standard_ids),
                QcStandardItem.is_deleted == False,  # noqa: E712
            )
            .values(is_deleted=True, updated_at=now)
        )
        await db.execute(
            update(QcStandard)
            .where(
                QcStandard.id.in_(standard_ids),
                QcStandard.is_deleted == False,  # noqa: E712
            )
            .values(is_deleted=True, updated_by=user_id, updated_at=now)
        )

    # 方案 A：CPV 品种与这个质检品种彻底断开（解绑 + 指针置空），
    # 否则会留下「指向已删行」的悬空引用，各处读取都要额外防御
    from app.modules.quality.cpv import public_api as cpv_api_reset

    detached_cpv_products = await cpv_api_reset.reset_qc_product_binding(db, product_id, user_id)

    batches = await get_all_batches(db, product_id)
    batch_ids = [batch.id for batch in batches]
    items = await list_items(db, product_id)

    if batch_ids:
        await db.execute(
            update(QcValue)
            .where(QcValue.batch_id.in_(batch_ids), QcValue.is_deleted.is_(False))
            .values(is_deleted=True, updated_by=user_id, updated_at=now)
        )
        await db.execute(
            update(QcBatch)
            .where(QcBatch.id.in_(batch_ids), QcBatch.is_deleted.is_(False))
            .values(is_deleted=True, updated_by=user_id, updated_at=now)
        )
    if items:
        await db.execute(
            update(QcItem)
            .where(QcItem.product_id == product_id, QcItem.is_deleted.is_(False))
            .values(is_deleted=True, updated_by=user_id, updated_at=now)
        )
    await db.flush()

    logger.info(
        "qc product deleted",
        extra={
            "biz_module": "quality",
            "qc_product_id": str(product_id),
            "standards": len(standard_ids),
            "bindings": detached_bindings,
            "detached_cpv_products": detached_cpv_products,
            "batches": len(batch_ids),
        },
    )


async def list_products_with_stats(
    db: AsyncSession,
    keyword: str | None = None,
    category: str | None = None,
    top_level: str | None = None,
) -> list[QcProductListItem]:
    products = await list_products(db, keyword=keyword, category=category)
    if not products:
        return []

    stats = await count_batches_by_level(db, [product.id for product in products])
    # 一次分组查询拿到各品种的标准代码（按展示顺序）；批次可能跨标准重复，故单独统计去重批号
    standard_rows = (
        await db.execute(
            select(QcStandard.product_id, QcStandard.code)
            .where(QcStandard.is_deleted == False)  # noqa: E712
            .order_by(QcStandard.product_id, QcStandard.sort_order, QcStandard.created_at)
        )
    ).all()
    standard_codes: dict[uuid.UUID, list[str]] = {}
    for std_product_id, code in standard_rows:
        standard_codes.setdefault(std_product_id, []).append(code)
    unique_batch_counts = await count_unique_batch_nos(db, [product.id for product in products])
    result: list[QcProductListItem] = []
    for product in products:
        level_counts = stats.get(product.id, {})
        total = sum(level_counts.values())
        graded = sum(level_counts.get(level, 0) for level in _GRADED_LEVELS)
        normal = level_counts.get(LEVEL_NORMAL, 0)
        top = _top_level(level_counts, total)
        item = QcProductListItem(
            id=product.id,
            name=product.name,
            abbr=product.abbr,
            category=product.category,
            quality_standard=product.quality_standard,
            standard_count=len(standard_codes.get(product.id, [])),
            standard_codes=standard_codes.get(product.id, []),
            status=product.status,
            last_inspected_at=product.last_inspected_at,
            # 同一批号做了多个标准只算一批，避免被重复计数
            batch_count=unique_batch_counts.get(product.id, total),
            normal_count=normal,
            oos_count=level_counts.get(LEVEL_OOS, 0),
            internal_count=level_counts.get(LEVEL_INTERNAL, 0),
            trend_count=level_counts.get(LEVEL_TREND, 0),
            pending_count=level_counts.get(LEVEL_PENDING, 0),
            pass_rate=round(normal / graded * 100, 1) if graded else 0.0,
            top_level=top,
        )
        if top_level and item.top_level != top_level:
            continue
        result.append(item)
    return result


def _top_level(level_counts: dict[str, int], total: int) -> str:
    if total == 0:
        return LEVEL_PENDING
    for level in (LEVEL_OOS, LEVEL_INTERNAL, LEVEL_TREND, LEVEL_NORMAL):
        if level_counts.get(level):
            return level
    return LEVEL_SKIP if level_counts.get(LEVEL_SKIP) else LEVEL_PENDING


async def get_items(
    db: AsyncSession,
    product_id: uuid.UUID,
    standard_id: uuid.UUID | None = None,
) -> list[QcItemResponse]:
    product = await get_product(db, product_id)
    if product is None:
        raise NotFoundException("品种", str(product_id))

    items = (
        (
            await db.execute(
                select(QcItem)
                .where(QcItem.product_id == product_id, QcItem.is_deleted == False)  # noqa: E712
                .order_by(QcItem.sort_order, QcItem.item_no)
            )
        )
        .scalars()
        .all()
    )

    # 传标准时以该标准的限值与 CQA 标记为准（标准级隔离），不传则回退品种级旧字段
    by_id: dict[uuid.UUID, qc_api.QcItemBrief] = {}
    if standard_id is not None:
        by_id = {brief.id: brief for brief in await qc_api.list_items(db, product_id, standard_id)}
        # 只保留本标准自己的项目：否则两个标准的项目叠加，台账会渲染双份列
        items = [item for item in items if item.id in by_id]

    # 归组与 CQA 落库共用同一套规则，前端展示的「将生成 N 个考察项」才与后端一致
    rules = await qc_api.load_cqa_group_rules(db, product_id)
    result: list[QcItemResponse] = []
    for item in items:
        response = _to_item_response(item)
        brief = by_id.get(item.id)
        if brief is not None:
            response.legal_text = brief.legal_text
            response.internal_text = brief.internal_text
            response.sigma_text = brief.sigma_text
            response.is_cqa = brief.is_cqa
            response.is_applicable = brief.is_applicable
        else:
            response.is_cqa = item.is_cqa
            response.is_applicable = True
        group_name, _ = qc_api.resolve_cqa_group(item.item_name, item.standard_item_name, rules)
        response.cqa_group = group_name
        result.append(response)
    return result


async def update_item(
    db: AsyncSession,
    item_id: uuid.UUID,
    data: QcItemUpdate,
    user_id: uuid.UUID | None,
) -> QcItemResponse:
    item = await get_item(db, item_id)
    if item is None:
        raise NotFoundException("检验项目", str(item_id))

    # 手工改的标准也走同一套归一化，避免倒着写的区间进库
    if data.legal_text is not None:
        item.legal_text = normalize_standard_text(data.legal_text) or None
    if data.internal_text is not None:
        item.internal_text = normalize_standard_text(data.internal_text) or None
    if data.sigma_text is not None:
        item.sigma_text = normalize_standard_text(data.sigma_text) or None
        item.sigma_updated_by = user_id
        item.sigma_updated_at = datetime.now(UTC)
    if data.sigma_basis_period is not None:
        item.sigma_basis_period = data.sigma_basis_period or None
    if data.is_enabled is not None:
        item.is_enabled = data.is_enabled

    # 标准变了，项目类型可能从文字变成数值，重新推断
    item.value_type = infer_value_type(item.legal_text, item.internal_text, item.sigma_text)
    item.updated_by = user_id
    await db.flush()
    return _to_item_response(item)


def _same_number(left: float | None, right: object | None) -> bool:
    """数值比较：忽略 Decimal / float 的类型差异。"""
    if left is None or right is None:
        return left is None and right is None
    try:
        return math.isclose(float(left), float(str(right)), rel_tol=1e-9, abs_tol=1e-9)
    except (TypeError, ValueError):
        return False


async def rejudge_product(
    db: AsyncSession,
    product_id: uuid.UUID,
    user_id: uuid.UUID | None,
    standard_id: uuid.UUID | None = None,
) -> QcRejudgeResponse:
    """标准或 3σ 修改后，按新标准重算批次等级。

    传 `standard_id` 时只重算该标准的项目与批次：批次已按标准隔离，
    拿品种全量会让别的标准的批次用错限值重算一遍。
    """
    product = await get_product(db, product_id)
    if product is None:
        raise NotFoundException("品种", str(product_id))

    # QcItemBrief 只含启用项目，且带标准的适用性标记
    items = [item for item in await qc_api.list_items(db, product_id, standard_id) if item.is_applicable]
    if not items:
        return QcRejudgeResponse(product_id=product_id, batch_count=0, value_count=0, changed_batch_count=0)

    judge_items = {
        item.id: JudgeItem(
            item_name=item.item_name,
            value_type=item.value_type,
            legal_text=item.legal_text,
            internal_text=item.internal_text,
            sigma_text=item.sigma_text,
            is_record_only=item.is_record_only,
        )
        for item in items
    }
    limits = {item_id: compile_item_limits(judge_item) for item_id, judge_item in judge_items.items()}

    batches: list[QcBatch]
    if standard_id is not None:
        batches = list(
            (
                await db.execute(
                    select(QcBatch).where(
                        QcBatch.product_id == product_id,
                        QcBatch.standard_id == standard_id,
                        QcBatch.is_deleted == False,  # noqa: E712
                    )
                )
            )
            .scalars()
            .all()
        )
    else:
        batches = list(await get_all_batches(db, product_id))
    # 按批号集合取值：只处理本次要重判的批次，避免全品种遍历
    values = await get_values_by_batch_ids(db, [batch.id for batch in batches]) if batches else []

    batch_levels: dict[uuid.UUID, list[str]] = {}
    value_updates: list[dict[str, object]] = []
    changed_values = 0
    # 只要某个单元格的等级变了，它所在的批次就算「有变化」。
    # 只看批次整体等级会漏报：批次原本就是超法定时，某个项目从正常变超趋势
    # 不会改变整体等级，用户却明明看到格子变黄了。
    changed_batch_ids: set[uuid.UUID] = set()
    for value in values:
        judge_item = judge_items.get(value.item_id)
        if judge_item is None:
            continue
        result = judge_value(judge_item, value.actual_value, limits[value.item_id])
        batch_levels.setdefault(value.batch_id, []).append(result.level)
        # 库里 numeric_value 是 Decimal、判定返回 float，直接比较会恒为真，
        # 导致每次重判都误报「全部变化」。统一转 float 再比。
        if result.level != value.level or not _same_number(result.numeric_value, value.numeric_value):
            changed_values += 1
            changed_batch_ids.add(value.batch_id)
            value_updates.append({"b_id": value.id, "b_level": result.level, "b_num": result.numeric_value})

    if value_updates:
        value_table = cast(Table, QcValue.__table__)
        await db.execute(
            update(value_table)
            .where(value_table.c.id == bindparam("b_id"))
            .values(level=bindparam("b_level"), numeric_value=bindparam("b_num")),
            value_updates,
        )

    batch_updates: list[dict[str, object]] = []
    for batch in batches:
        new_level = aggregate_level(batch_levels.get(batch.id, []))
        if new_level != batch.level:
            batch_updates.append({"b_id": batch.id, "b_level": new_level})
    if batch_updates:
        batch_table = cast(Table, QcBatch.__table__)
        await db.execute(
            update(batch_table).where(batch_table.c.id == bindparam("b_id")).values(level=bindparam("b_level")),
            batch_updates,
        )

    await db.flush()
    logger.info(
        "qc_report rejudged",
        extra={
            "product_id": str(product_id),
            "value_count": len(values),
            "changed_values": changed_values,
            "changed_batches": len(changed_batch_ids),
        },
    )
    return QcRejudgeResponse(
        product_id=product_id,
        batch_count=len(batches),
        value_count=len(values),
        changed_batch_count=len(changed_batch_ids),
        changed_value_count=changed_values,
    )


async def get_saved_mapping(db: AsyncSession, product_id: uuid.UUID) -> dict[str, str]:
    """读取历史映射（项目名 → 列名），供再次导入时自动套用。"""
    items: Sequence[QcItem] = await list_items(db, product_id)
    return {item.item_name: item.source_column for item in items if item.source_column and not item.is_record_only}


__all__ = [
    "to_product_response",
    "create_product",
    "delete_product",
    "get_items",
    "get_saved_mapping",
    "list_products_with_stats",
    "rejudge_product",
    "update_item",
    "update_product",
]
