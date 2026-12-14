"""品种下的质量标准维护：列表、新增（可上传标准表）、编辑、删除。

标准是 CQA 隔离的边界：`qc_standard_items` 上的 `is_cqa / cqa_name / cqa_order`
决定该标准下有哪些考察项，切换标准即切换整套考察项。

新增标准有两条路：
- `create_standard_from_docx`：上传标准表，解析出的三层限值写入该标准（推荐）
- `create_standard`：建一条空标准，用品种现有项目的三层文本铺底

注：docx 与结果表的三层标准比对在 `service/standards.py`。
"""

from __future__ import annotations

import asyncio
import logging
import re
import uuid
from collections.abc import Callable, Mapping, Sequence

from openpyxl.utils import get_column_letter
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException, NotFoundException
from app.modules.quality.cpv.models.cpv_product import CpvProduct
from app.modules.quality.cpv.models.cpv_product_standard import CpvProductStandard
from app.modules.quality.qc_report import public_api as qc_api
from app.modules.quality.qc_report.models import (
    QcBatch,
    QcItem,
    QcItemAlias,
    QcProduct,
    QcStandard,
    QcStandardItem,
    QcValue,
)
from app.modules.quality.qc_report.schemas import (
    QcItemAliasResponse,
    QcStandardBundleMapping,
    QcStandardBundlePreview,
    QcStandardCreate,
    QcStandardDeleteImpact,
    QcStandardResponse,
    QcStandardUpdate,
)
from app.modules.quality.qc_report.service import batch as batch_service
from app.modules.quality.qc_report.service import import_service
from app.modules.quality.qc_report.service.docx_parser import (
    DocxParseError,
    ParsedStandardItem,
    parse_standard_docx,
)
from app.modules.quality.qc_report.service.limits import infer_value_type

logger = logging.getLogger(__name__)


MatcherSet = tuple[
    dict[str, QcItem],
    dict[str, QcItem | None],
    dict[str, QcItem | None],
    dict[str, QcItem | None],
]

_PAREN_PATTERN = re.compile(r"[(（][^)）]*[)）]")
_PREFIX_SEPARATORS = ("-", "－", "—")


def _norm_base(name: str) -> str:
    """第 1 级：去冒号后的说明，统一全半角与空格，保留括号。"""
    text = name.strip()
    for sep in ("：", ":"):
        if sep in text:
            text = text.split(sep, 1)[0]
    text = text.replace("（", "(").replace("）", ")").replace("　", "")
    return "".join(text.split())


def _norm_drop_paren(name: str) -> str:
    """第 2 级：在第 1 级基础上去掉括号及其内容。

    台账常写「酸碱度（0.60g→10ml）」「游离铋」，标准表写「酸碱度」「游离铋（ppm）」，
    去掉规格/单位括号后才能对上。
    """
    return "".join(_PAREN_PATTERN.sub("", _norm_base(name)).split())


def _norm_drop_prefix(name: str) -> str:
    """第 3 级：再去掉「大项-子项」前缀。

    标准表写「有关物质-硝酸根（%）」，台账里只有「硝酸根」。
    """
    text = _norm_drop_paren(name)
    for sep in _PREFIX_SEPARATORS:
        if sep in text:
            head, tail = text.split(sep, 1)
            if len(head) >= 2 and tail:
                text = tail
                break
    return text


def _normalize_item_name(name: str) -> str:
    """兼容旧调用：等价于第 1 级归一化。"""
    return _norm_base(name)


def _build_index(items: list[QcItem], normalizer: Callable[[str], str]) -> dict[str, QcItem | None]:
    """按归一化名建索引；同名多个台账项目视为歧义，值为 None（不自动匹配）。"""
    index: dict[str, QcItem | None] = {}
    for item in items:
        key = normalizer(item.item_name)
        if not key:
            continue
        index[key] = None if key in index else item
    return index


async def _require_product(db: AsyncSession, product_id: uuid.UUID) -> QcProduct:
    product = await db.get(QcProduct, product_id)
    if product is None or product.is_deleted:
        raise NotFoundException("品种", str(product_id))
    return product


async def to_standard_response(db: AsyncSession, standard: QcStandard) -> QcStandardResponse:
    """公开包装：把标准行组装成响应体。"""
    return await _to_response(db, standard)


async def _to_response(db: AsyncSession, standard: QcStandard) -> QcStandardResponse:
    cqa_count = (
        await db.execute(
            select(func.count())
            .select_from(QcStandardItem)
            .where(
                QcStandardItem.standard_id == standard.id,
                QcStandardItem.is_deleted == False,  # noqa: E712
                QcStandardItem.is_cqa == True,  # noqa: E712
            )
        )
    ).scalar_one()
    return QcStandardResponse(
        id=standard.id,
        product_id=standard.product_id,
        code=standard.code,
        name=standard.name,
        version=standard.version,
        is_default=standard.is_default,
        sort_order=standard.sort_order,
        cqa_item_count=int(cqa_count or 0),
    )


async def list_standards(db: AsyncSession, product_id: uuid.UUID) -> list[QcStandardResponse]:
    await _require_product(db, product_id)
    rows = (
        (
            await db.execute(
                select(QcStandard)
                .where(QcStandard.product_id == product_id, QcStandard.is_deleted == False)  # noqa: E712
                .order_by(QcStandard.sort_order, QcStandard.code)
            )
        )
        .scalars()
        .all()
    )
    return [await _to_response(db, row) for row in rows]


async def create_standard(
    db: AsyncSession,
    product_id: uuid.UUID,
    payload: QcStandardCreate,
    user_id: uuid.UUID | None,
) -> QcStandardResponse:
    """新增一个空标准，并用该品种现有项目的三层文本铺底（不复制其他标准）。"""
    await _require_product(db, product_id)

    code = payload.code.strip()
    exists = (
        await db.execute(
            select(QcStandard.id).where(
                QcStandard.product_id == product_id,
                QcStandard.code == code,
                QcStandard.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one_or_none()
    if exists is not None:
        raise AppException(status_code=409, message=f"该品种下已存在标准 {code}，请换个代码或直接编辑")

    existing_count = (
        await db.execute(
            select(func.count())
            .select_from(QcStandard)
            .where(QcStandard.product_id == product_id, QcStandard.is_deleted == False)  # noqa: E712
        )
    ).scalar_one()
    make_default = bool(payload.is_default) or int(existing_count or 0) == 0

    if make_default:
        await _clear_default(db, product_id)

    standard = QcStandard(
        product_id=product_id,
        code=code,
        name=payload.name.strip(),
        version=(payload.version or None),
        is_default=make_default,
        sort_order=int(existing_count or 0),
        created_by=user_id,
        updated_by=user_id,
    )
    db.add(standard)
    await db.flush()

    await _seed_items_from_product(db, product_id, standard, user_id)

    await db.commit()
    logger.info(
        "qc standard created",
        extra={
            "biz_module": "quality",
            "product_id": str(product_id),
            "standard": str(standard.id),
            "code": code,
        },
    )
    return await _to_response(db, standard)


async def update_standard(
    db: AsyncSession,
    standard_id: uuid.UUID,
    payload: QcStandardUpdate,
    user_id: uuid.UUID | None,
) -> QcStandardResponse:
    standard = await db.get(QcStandard, standard_id)
    if standard is None or standard.is_deleted:
        raise NotFoundException("质量标准", str(standard_id))

    data = payload.model_dump(exclude_unset=True)
    if data.get("is_default") is True:
        await _clear_default(db, standard.product_id)
        standard.is_default = True
    elif data.get("is_default") is False:
        standard.is_default = False
    if data.get("name"):
        standard.name = str(data["name"]).strip()
    if "version" in data:
        standard.version = data["version"] or None
    standard.updated_by = user_id

    await db.flush()
    await db.commit()
    return await _to_response(db, standard)


async def get_delete_impact(
    db: AsyncSession,
    standard_id: uuid.UUID,
) -> QcStandardDeleteImpact:
    """删除前的影响面：限值、CQA、批次、正在使用的品种，以及能不能删。"""
    standard = await db.get(QcStandard, standard_id)
    if standard is None or standard.is_deleted:
        raise NotFoundException("质量标准", str(standard_id))

    limit_count = (
        await db.execute(
            select(func.count())
            .select_from(QcStandardItem)
            .where(
                QcStandardItem.standard_id == standard_id,
                QcStandardItem.is_deleted == False,  # noqa: E712
                QcStandardItem.is_applicable == True,  # noqa: E712
            )
        )
    ).scalar_one()

    cqa_item_count = (
        await db.execute(
            select(func.count())
            .select_from(QcStandardItem)
            .where(
                QcStandardItem.standard_id == standard_id,
                QcStandardItem.is_deleted == False,  # noqa: E712
                QcStandardItem.is_cqa == True,  # noqa: E712
            )
        )
    ).scalar_one()

    batch_count = (
        await db.execute(
            select(func.count())
            .select_from(QcBatch)
            .where(
                QcBatch.standard_id == standard_id,
                QcBatch.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one()

    # 只认「未删 CPV 品种」的绑定：已删品种的残留行不算正在使用
    bound_rows = (
        (
            await db.execute(
                select(CpvProduct.name)
                .join(CpvProductStandard, CpvProductStandard.cpv_product_id == CpvProduct.id)
                .where(
                    CpvProductStandard.qc_standard_id == standard_id,
                    CpvProductStandard.is_deleted == False,  # noqa: E712
                    CpvProduct.is_deleted == False,  # noqa: E712
                )
            )
        )
        .scalars()
        .all()
    )

    remaining = (
        await db.execute(
            select(func.count())
            .select_from(QcStandard)
            .where(
                QcStandard.product_id == standard.product_id,
                QcStandard.is_deleted == False,  # noqa: E712
                QcStandard.id != standard_id,
            )
        )
    ).scalar_one()

    # 批次不再阻断删除：确认后连带软删；只有「品种唯一标准」不允许在这里删
    blocked: list[str] = []
    if int(remaining or 0) == 0:
        blocked.append("这是该品种唯一的质量标准，如需删除请到品种台账删除整个品种")

    return QcStandardDeleteImpact(
        standard_id=standard.id,
        code=standard.code,
        name=standard.name,
        batch_count=int(batch_count or 0),
        limit_count=int(limit_count or 0),
        cqa_item_count=int(cqa_item_count or 0),
        bound_product_count=len(bound_rows),
        bound_product_names=list(bound_rows[:5]),
        blocked_reasons=blocked,
        can_delete=not blocked,
    )


async def delete_standard(
    db: AsyncSession,
    standard_id: uuid.UUID,
    user_id: uuid.UUID | None,
) -> QcStandardResponse:
    """软删标准。

    被 CPV 品种 CQA 绑定时允许删除，连带解除绑定（CPV 的 CQA 页少一个页签）；
    该标准下还有批次、或它是品种唯一标准时拒绝。
    """
    standard = await db.get(QcStandard, standard_id)
    if standard is None or standard.is_deleted:
        raise NotFoundException("质量标准", str(standard_id))

    # 只认「未删 CPV 品种」的绑定：已删品种的残留行不算正在使用，
    # 同时用 all() 取值，避免历史残留导致 MultipleResultsFound（曾表现为服务内部错误）
    bound_rows = (
        (
            await db.execute(
                select(CpvProductStandard.id)
                .join(CpvProduct, CpvProduct.id == CpvProductStandard.cpv_product_id)
                .where(
                    CpvProductStandard.qc_standard_id == standard_id,
                    CpvProductStandard.is_deleted == False,  # noqa: E712
                    CpvProduct.is_deleted == False,  # noqa: E712
                )
            )
        )
        .scalars()
        .all()
    )

    # 批次按标准隔离：系统没有单独删批次的入口，这里连带软删，避免留下孤儿批次
    batch_ids = (
        (
            await db.execute(
                select(QcBatch.id).where(
                    QcBatch.standard_id == standard_id,
                    QcBatch.is_deleted == False,  # noqa: E712
                )
            )
        )
        .scalars()
        .all()
    )

    remaining = (
        await db.execute(
            select(func.count())
            .select_from(QcStandard)
            .where(
                QcStandard.product_id == standard.product_id,
                QcStandard.is_deleted == False,  # noqa: E712
                QcStandard.id != standard_id,
            )
        )
    ).scalar_one()
    if int(remaining or 0) == 0:
        raise AppException(
            status_code=409,
            message="这是该品种唯一的质量标准，如需删除请到品种台账删除整个品种",
        )

    response = await _to_response(db, standard)
    was_default = standard.is_default

    # 顺序固定「先实测值、后批次」：批次先标记删除会让值查不到
    deleted_values = 0
    for start in range(0, len(batch_ids), 500):
        chunk = batch_ids[start : start + 500]
        result = await db.execute(
            update(QcValue)
            .where(
                QcValue.batch_id.in_(chunk),
                QcValue.is_deleted == False,  # noqa: E712
            )
            .values(is_deleted=True, updated_at=func.now())
        )
        deleted_values += int(getattr(result, "rowcount", 0) or 0)

    if batch_ids:
        await db.execute(
            update(QcBatch)
            .where(QcBatch.id.in_(batch_ids))
            .values(is_deleted=True, updated_at=func.now(), updated_by=user_id)
        )

    standard.is_deleted = True
    standard.is_default = False
    standard.updated_by = user_id
    await db.execute(
        update(QcStandardItem)
        .where(QcStandardItem.standard_id == standard_id)
        .values(is_deleted=True, updated_at=func.now())
    )

    # 连带解除 CPV 品种对该标准的 CQA 绑定（校验都过了才动，避免失败时已改动）
    if bound_rows:
        await db.execute(
            update(CpvProductStandard)
            .where(CpvProductStandard.id.in_(bound_rows))
            .values(is_deleted=True, updated_at=func.now(), updated_by=user_id)
        )
        logger.info(
            "qc standard detached from cpv products",
            extra={
                "biz_module": "quality",
                "standard_id": str(standard_id),
                "detached": len(bound_rows),
            },
        )

    if was_default:
        fallback = (
            await db.execute(
                select(QcStandard)
                .where(
                    QcStandard.product_id == standard.product_id,
                    QcStandard.is_deleted == False,  # noqa: E712
                )
                .order_by(QcStandard.sort_order, QcStandard.code)
                .limit(1)
            )
        ).scalar_one_or_none()
        if fallback is not None:
            fallback.is_default = True

    await db.flush()
    await db.commit()
    logger.info(
        "qc standard deleted",
        extra={
            "biz_module": "quality",
            "standard": str(standard_id),
            "product_id": str(standard.product_id),
            "batches": len(batch_ids),
            "values": deleted_values,
            "detached": len(bound_rows),
        },
    )
    return response


async def _load_aliases(db: AsyncSession, product_id: uuid.UUID) -> dict[str, str]:
    """该品种已记住的项目名别名：归一化键 → 台账项目名。"""
    rows = (
        (
            await db.execute(
                select(QcItemAlias).where(
                    QcItemAlias.product_id == product_id,
                    QcItemAlias.is_deleted == False,  # noqa: E712
                    QcItemAlias.is_enabled == True,  # noqa: E712
                )
            )
        )
        .scalars()
        .all()
    )
    return {row.alias_key: row.target_name for row in rows}


async def _save_alias(
    db: AsyncSession,
    product_id: uuid.UUID,
    alias_name: str,
    target_name: str,
    user_id: uuid.UUID | None,
) -> None:
    """记住一条手动对应；同品种同键已存在时更新目标。"""
    key = _norm_drop_prefix(alias_name)
    if not key:
        return
    existing = (
        await db.execute(
            select(QcItemAlias).where(
                QcItemAlias.product_id == product_id,
                QcItemAlias.alias_key == key,
                QcItemAlias.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        existing.alias_name = alias_name
        existing.target_name = target_name
        existing.updated_by = user_id
        return
    db.add(
        QcItemAlias(
            product_id=product_id,
            alias_key=key,
            alias_name=alias_name,
            target_name=target_name,
            is_enabled=True,
            created_by=user_id,
            updated_by=user_id,
        )
    )


async def _load_items(
    db: AsyncSession,
    product_id: uuid.UUID,
    standard_id: uuid.UUID | None = None,
) -> list[QcItem]:
    """取品种内**一个作用域**的项目。

    `standard_id=None` → 只取品种级通用项目（历史兼容口径）；
    传标准 → 该标准专属项目，没有专属时才回退通用项目。
    与 `public_api.list_items` 保持同一套归属规则，避免出现第二份口径。
    """
    rows = list(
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
    if standard_id is not None:
        owned = [item for item in rows if item.standard_id == standard_id]
        if owned:
            return owned
    return [item for item in rows if item.standard_id is None] or rows


def _build_matchers(items: list[QcItem]) -> MatcherSet:
    """构建四级匹配索引：精确名 → 去冒号 → 去括号 → 去大项前缀。"""
    by_name = {item.item_name.strip(): item for item in items}
    return (
        by_name,
        _build_index(items, _norm_base),
        _build_index(items, _norm_drop_paren),
        _build_index(items, _norm_drop_prefix),
    )


def _match_one(key: str, matchers: MatcherSet) -> QcItem | None:
    """逐级尝试匹配：先精确，再依次放宽，命中即返回。"""
    by_name, by_base, by_no_paren, by_no_prefix = matchers
    hit = by_name.get(key)
    if hit is not None:
        return hit
    for index, normalizer in (
        (by_base, _norm_base),
        (by_no_paren, _norm_drop_paren),
        (by_no_prefix, _norm_drop_prefix),
    ):
        hit = index.get(normalizer(key))
        if hit is not None:
            return hit
    return None


def _match_items(
    parsed_items: list[ParsedStandardItem],
    matchers: MatcherSet,
    manual: dict[str, str] | None = None,
    by_name: dict[str, QcItem] | None = None,
    aliases: dict[str, str] | None = None,
) -> tuple[list[tuple[ParsedStandardItem, QcItem]], list[str]]:
    """标准表项目 → 台账项目；返回（命中对，未命中的标准表项目名）。"""
    matched: list[tuple[ParsedStandardItem, QcItem]] = []
    unmatched: list[str] = []
    seen: set[uuid.UUID] = set()
    for parsed_item in parsed_items:
        key = parsed_item.item_name.strip()
        # ① 已记住的别名优先
        item: QcItem | None = None
        if aliases and by_name:
            target = aliases.get(_norm_drop_prefix(key))
            if target:
                item = by_name.get(target.strip()) or _match_one(target, matchers)
        # ② 自动规则匹配
        if item is None:
            item = _match_one(key, matchers)
        # ③ 本次手动指定的对应关系
        if item is None and manual and by_name and key in manual:
            target = manual[key]
            item = by_name.get(target.strip()) or _match_one(target, matchers)
        if item is None:
            unmatched.append(key)
            continue
        if item.id in seen:
            continue
        seen.add(item.id)
        matched.append((parsed_item, item))
    return matched, unmatched


async def preview_standard_docx(
    db: AsyncSession,
    product_id: uuid.UUID,
    code: str,
    content: bytes,
) -> tuple[int, int, list[str], QcStandard | None, list[tuple[str, QcItem | None]], list[QcItem]]:
    """上传前的预检：解析标准表并比对台账，不落库。

    返回（标准表项数，可写入数，台账里没有的项目名，同缩写的已存在标准，逐项结果，台账项目）。
    """
    await _require_product(db, product_id)

    try:
        parsed = parse_standard_docx(content)
    except DocxParseError as exc:
        raise AppException(status_code=400, message=f"标准表解析失败：{exc}") from exc
    if not parsed.items:
        raise AppException(status_code=400, message="标准表里没有解析到检验项目，请检查文件格式")

    # 新建标准时按品种级通用项目匹配（此时目标标准还没专属项目）
    items = await _load_items(db, product_id, None)
    if not items:
        raise AppException(status_code=400, message="该品种还没有检验项目，请先导入检验结果表")

    matched, unmatched = _match_items(
        parsed.items,
        _build_matchers(items),
        aliases=await _load_aliases(db, product_id),
        by_name={item.item_name.strip(): item for item in items},
    )

    existing = (
        await db.execute(
            select(QcStandard).where(
                QcStandard.product_id == product_id,
                QcStandard.code == code.strip(),
                QcStandard.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one_or_none()

    hit_map = {parsed.item_name.strip(): item for parsed, item in matched}
    pairs = [(parsed.item_name.strip(), hit_map.get(parsed.item_name.strip())) for parsed in parsed.items]
    return len(parsed.items), len(matched), unmatched, existing, pairs, items


async def _load_item_name_mapping(db: AsyncSession, product_id: uuid.UUID) -> dict[str, str]:
    """本品种已确认的「标准表项目名 → 结果表列名」。

    同名不同写法的历史答案（如 鉴别（2） → 红外光谱），下次上传自动命中。
    只读本品种，不建全局映射，天然按品种隔离。
    """
    rows = (
        await db.execute(
            select(QcItem.item_name, QcItem.standard_item_name, QcItem.source_column).where(
                QcItem.product_id == product_id,
                QcItem.is_deleted == False,  # noqa: E712
                QcItem.standard_item_name.is_not(None),
            )
        )
    ).all()
    mapping: dict[str, str] = {}
    for item_name, standard_item_name, source_column in rows:
        if not standard_item_name:
            continue
        # 结果表列名优先用 source_column（导入时记录的原列名）
        mapping[str(standard_item_name)] = str(source_column or item_name)
    return mapping


def build_bundle_mappings(
    preview_items: Sequence[object],
    standard_names: Sequence[str],
    manual_letters: set[str],
    ignored_letters: set[str] | None = None,
    manual_limit_letters: set[str] | None = None,
) -> list[QcStandardBundleMapping]:
    """把解析结果转成「结果表列 → 标准表项目」的逐条对应，带来源标记。

    - matched_column 为空 → 这一列没配上（unmatched）
    - match_source=saved / exact / contain → 历史对应 / 名称匹配 / 包含匹配
    - 本次人工指定过该列 → manual
    """
    rows: list[QcStandardBundleMapping] = []
    for item in preview_items:
        matched_name = getattr(item, "matched_column", None)
        source_kind = getattr(item, "match_source", None)
        item_no = int(getattr(item, "item_no", 0) or 0)
        letter = get_column_letter(item_no) if item_no else ""

        if letter and letter in (ignored_letters or set()):
            # 不导入这一列：不建项目、不写数据，台账也不会出现
            source = "ignored"
            warning = None
            matched_name = None
        elif matched_name is None and letter and letter in (manual_limit_letters or set()):
            # 标准表没有这一项，由人当场补一套考核标准
            source = "manual_limit"
            warning = None
        elif matched_name is None:
            source = "unmatched"
            warning = None
        elif source_kind == "saved":
            source = "history"
            warning = None
        elif source_kind == "contain":
            source = "contain"
            warning = "按名称包含匹配，请核对是否同一项"
        elif letter in manual_letters:
            source = "manual"
            warning = None
        else:
            source = "exact"
            warning = None

        rows.append(
            QcStandardBundleMapping(
                column_letter=letter,
                column_name=str(getattr(item, "item_name", "") or ""),
                column_index=item_no,
                standard_item_name=matched_name,
                source=source,
                warning=warning,
                candidates=list(standard_names),
                unit=getattr(item, "unit", None),
                legal_text=getattr(item, "legal_text", None),
                internal_text=getattr(item, "internal_text", None),
                sigma_text=getattr(item, "sigma_text", None),
            )
        )
    return rows


async def preview_standard_bundle(
    db: AsyncSession,
    product_id: uuid.UUID,
    *,
    docx_bytes: bytes,
    xlsx_bytes: bytes,
    code: str,
    mappings: Mapping[str, str | Sequence[str]] | None = None,
    ignored_columns: list[str] | None = None,
    manual_limits: dict[str, dict[str, str]] | None = None,
    resolutions: dict[str, str] | None = None,
) -> QcStandardBundlePreview:
    """新增标准前的成套比对：标准表项目 vs 结果表列，不写库。

    配对顺序：品种历史对应 → 名称精确 → 名称包含 → 本次人工指定，
    所有对应关系都返回给前端确认，未确认不允许提交。
    """
    product = await db.get(QcProduct, product_id)
    if product is None or product.is_deleted:
        raise NotFoundException("品种", str(product_id))

    parsed = await asyncio.to_thread(parse_standard_docx, docx_bytes)
    if not parsed.items:
        raise AppException(status_code=400, message="标准表里没有解析出检验项目")

    # 历史对应：同名不同写法的既往答案，只对本品种生效
    history = await _load_item_name_mapping(db, product_id)

    preview = await asyncio.to_thread(
        import_service.preview_import,
        docx_bytes,
        "standard.docx",
        xlsx_bytes,
        "result.xlsx",
        history or None,
        mappings,
    )

    standard_names = [item.item_name for item in parsed.items]
    used_names: set[str] = set()
    rows: list[QcStandardBundleMapping] = []

    manual_letters = {
        letter for value in (mappings or {}).values() for letter in ([value] if isinstance(value, str) else value)
    }
    ignored_letters = {str(letter) for letter in (ignored_columns or [])}
    manual_limit_letters = set((manual_limits or {}).keys())
    rows = build_bundle_mappings(
        preview.items,
        standard_names,
        manual_letters,
        ignored_letters,
        manual_limit_letters,
    )

    # 手填的三层文本回填，供界面回显
    for row in rows:
        filled = (manual_limits or {}).get(row.column_letter)
        if filled and row.source == "manual_limit":
            row.legal_text = filled.get("legal_text") or None
            row.internal_text = filled.get("internal_text") or None
            row.sigma_text = filled.get("sigma_text") or None

    # 被忽略的列不承载任何项目，其余列承载的项目才算已覆盖
    used_names = {row.standard_item_name for row in rows if row.standard_item_name and row.source != "ignored"}

    ignored_count = sum(1 for row in rows if row.source == "ignored")
    manual_limit_count = sum(1 for row in rows if row.source == "manual_limit")
    pending_count = sum(1 for row in rows if row.source == "unmatched")
    history_hits = sum(1 for row in rows if row.source == "history")
    auto_count = len(rows) - pending_count - ignored_count - manual_limit_count
    missing_items = [name for name in standard_names if name not in used_names]

    blocked: list[str] = []
    if pending_count:
        blocked.append(f"还有 {pending_count} 列没有指定对应的标准表项目")
    if missing_items:
        blocked.append(
            f"标准表有 {len(missing_items)} 项在结果表里找不到列：{'、'.join(missing_items[:5])}；"
            "请核对后重新上传，或把某一列指给它们"
        )
    unresolved = [
        conflict
        for conflict in preview.conflicts
        if conflict.severity == "numeric" and not (resolutions or {}).get(f"{conflict.column_index}|{conflict.layer}")
    ]
    if unresolved:
        blocked.append(f"还有 {len(unresolved)} 处三层标准不一致未确认")

    logger.info(
        "qc standard bundle previewed",
        extra={
            "biz_module": "quality",
            "code": code,
            "columns": len(rows),
            "history_hits": history_hits,
            "pending": pending_count,
            "ignored": ignored_count,
            "manual_limits": manual_limit_count,
            "missing": len(missing_items),
        },
    )

    return QcStandardBundlePreview(
        code=code,
        docx_item_count=len(parsed.items),
        xlsx_column_count=preview.column_count,
        batch_count=preview.batch_count,
        auto_count=auto_count,
        pending_count=pending_count,
        history_hits=history_hits,
        ignored_count=ignored_count,
        manual_limit_count=manual_limit_count,
        mappings=rows,
        missing_items=missing_items,
        conflicts=list(preview.conflicts),
        can_import=not blocked,
        blocked_reasons=blocked,
    )


async def import_standard_bundle(
    db: AsyncSession,
    product_id: uuid.UUID,
    *,
    docx_bytes: bytes,
    xlsx_bytes: bytes,
    code: str,
    name: str,
    version: str | None = None,
    overwrite: bool = False,
    mappings: Mapping[str, str | Sequence[str]] | None = None,
    ignored_columns: list[str] | None = None,
    manual_limits: dict[str, dict[str, str]] | None = None,
    resolutions: dict[str, str] | None = None,
    mode: str = "append",
    user_id: uuid.UUID | None = None,
) -> tuple[QcStandard, int]:
    """成套导入：标准表 + 结果表，单事务建标准、建项目、写限值、导批次。

    每个标准拥有自己的一套项目（standard_id 指向本标），
    因此这里不去和其他标准做名称匹配，也不给其他标准补不适用行。
    """
    preview = await preview_standard_bundle(
        db,
        product_id,
        docx_bytes=docx_bytes,
        xlsx_bytes=xlsx_bytes,
        code=code,
        mappings=mappings,
        ignored_columns=ignored_columns,
        manual_limits=manual_limits,
        resolutions=resolutions,
    )
    if not preview.can_import:
        raise AppException(status_code=400, message="；".join(preview.blocked_reasons) or "比对未通过")

    parsed = await asyncio.to_thread(parse_standard_docx, docx_bytes)

    existing = (
        await db.execute(
            select(QcStandard).where(
                QcStandard.product_id == product_id,
                QcStandard.code == code,
                QcStandard.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one_or_none()
    if existing is not None and not overwrite:
        raise AppException(status_code=409, message=f"该品种下已有标准「{code}」，如需覆盖请勾选覆盖")

    if existing is not None:
        standard = existing
        # 覆盖：先把旧限值与新项目软删，避免留下上一版的列
        await db.execute(
            update(QcStandardItem)
            .where(
                QcStandardItem.standard_id == standard.id,
                QcStandardItem.is_deleted == False,  # noqa: E712
            )
            .values(is_deleted=True, updated_at=func.now())
        )
        await db.execute(
            update(QcItem)
            .where(
                QcItem.standard_id == standard.id,
                QcItem.is_deleted == False,  # noqa: E712
            )
            .values(is_deleted=True, updated_at=func.now())
        )
    else:
        max_order = (
            await db.execute(
                select(func.coalesce(func.max(QcStandard.sort_order), -1)).where(QcStandard.product_id == product_id)
            )
        ).scalar_one()
        standard = QcStandard(
            product_id=product_id,
            code=code,
            name=name or code,
            version=version,
            is_default=False,
            sort_order=int(max_order) + 1,
        )
        db.add(standard)
        await db.flush()

    # 项目：以结果表列为准建档，一列一项，标准表提供限值
    std_by_name = {std_item.item_name: std_item for std_item in parsed.items}
    created_items: list[QcItem] = []

    def pick_layer(mapping: QcStandardBundleMapping, layer: str, std_item: ParsedStandardItem | None) -> str | None:
        """按裁决取三层文本：优先人工选择，否则标准表优先、缺失取结果表。"""
        excel_text: str | None = getattr(mapping, f"{layer}_text", None)
        docx_text: str | None = getattr(std_item, f"{layer}_text", None) if std_item is not None else None
        choice = (resolutions or {}).get(f"{mapping.column_index}|{layer}")
        if choice == "docx":
            return docx_text
        if choice == "excel":
            return excel_text
        return docx_text or excel_text

    for index, mapping in enumerate(preview.mappings, start=1):
        if mapping.source == "ignored":
            # 标了「不导入这一列」：不建项目、不写数据，台账也不会出现
            continue
        std_item = std_by_name.get(mapping.standard_item_name) if mapping.standard_item_name else None
        legal = pick_layer(mapping, "legal", std_item)
        internal = pick_layer(mapping, "internal", std_item)
        sigma = pick_layer(mapping, "sigma", std_item)
        if mapping.source == "manual_limit":
            # 标准表没有这一项，用人工补的三层文本（空或 / 由判定逻辑视为无标准）
            legal = mapping.legal_text or legal
            internal = mapping.internal_text or internal
            sigma = mapping.sigma_text or sigma
        has_standard = any((legal, internal, sigma))
        item = QcItem(
            product_id=product_id,
            standard_id=standard.id,
            item_no=index,
            item_name=mapping.column_name,
            standard_item_name=None if mapping.source == "manual_limit" else mapping.standard_item_name,
            value_type=infer_value_type(legal, internal, sigma),
            unit=std_item.unit if std_item is not None else None,
            legal_text=legal,
            internal_text=internal,
            sigma_text=sigma,
            source_column=mapping.column_name,
            is_record_only=not has_standard,
            sort_order=mapping.column_index or index,
            is_enabled=True,
        )
        db.add(item)
        created_items.append(item)
    await db.flush()

    for item in created_items:
        db.add(
            QcStandardItem(
                standard_id=standard.id,
                item_id=item.id,
                legal_text=item.legal_text,
                internal_text=item.internal_text,
                sigma_text=item.sigma_text,
                is_applicable=True,
                sort_order=item.sort_order,
                is_cqa=False,
                cqa_order=99,
            )
        )
    await db.flush()

    # 批次：同一套文件，列顺序即项目顺序
    imported = await batch_service.import_batches_from_xlsx(
        db,
        product_id,
        xlsx_bytes,
        user_id=user_id,
        user_name=None,
        mode=mode,
        standard_id=standard.id,
        trust_position=True,
    )
    await db.commit()

    logger.info(
        "qc standard bundle imported",
        extra={
            "biz_module": "quality",
            "standard": str(standard.id),
            "items": len(created_items),
            "batches": imported.created_count + imported.updated_count,
        },
    )
    return standard, len(created_items)


async def create_standard_from_docx(
    db: AsyncSession,
    product_id: uuid.UUID,
    code: str,
    name: str,
    version: str | None,
    content: bytes,
    user_id: uuid.UUID | None,
    overwrite: bool = False,
    manual_mappings: dict[str, str] | None = None,
) -> tuple[QcStandardResponse, int, list[str]]:
    """上传标准表（docx）新建标准：解析出的项目按名称匹配台账项目，写入三层限值。

    返回 (标准, 命中项目数, 未命中的标准表项目名)。未命中的不影响创建，
    由前端提示用户先在台账里补项目。
    """
    await _require_product(db, product_id)

    code = code.strip()
    exists = (
        await db.execute(
            select(QcStandard).where(
                QcStandard.product_id == product_id,
                QcStandard.code == code,
                QcStandard.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one_or_none()
    if exists is not None and not overwrite:
        raise AppException(
            status_code=409,
            message=f"该品种下已存在标准 {code}；如需更新其限值，请勾选覆盖后重新上传",
        )

    try:
        parsed = parse_standard_docx(content)
    except DocxParseError as exc:
        raise AppException(status_code=400, message=f"标准表解析失败：{exc}") from exc
    if not parsed.items:
        raise AppException(status_code=400, message="标准表里没有解析到检验项目，请检查文件格式")

    # 覆盖已有标准时只在该标准的作用域内匹配；新建标准时匹配品种级通用项目
    items = await _load_items(db, product_id, exists.id if exists is not None else None)
    if not items:
        raise AppException(status_code=400, message="该品种还没有检验项目，请先导入检验结果表")

    by_item_name = {item.item_name.strip(): item for item in items}
    matched_pairs, unmatched = _match_items(
        parsed.items,
        _build_matchers(list(items)),
        manual_mappings,
        by_item_name,
        await _load_aliases(db, product_id),
    )

    # 把本次手动对应记住（只对本品种生效），下次上传自动命中
    if manual_mappings:
        for alias_name, target_name in manual_mappings.items():
            if target_name.strip() in by_item_name:
                await _save_alias(db, product_id, alias_name, target_name.strip(), user_id)

    existing_count = (
        await db.execute(
            select(func.count())
            .select_from(QcStandard)
            .where(QcStandard.product_id == product_id, QcStandard.is_deleted == False)  # noqa: E712
        )
    ).scalar_one()
    make_default = int(existing_count or 0) == 0
    if make_default:
        await _clear_default(db, product_id)

    if exists is not None:
        # 覆盖：复用原标准，清空旧限值后重新写入
        standard = exists
        standard.name = name.strip() or standard.name
        standard.version = version or standard.version
        standard.updated_by = user_id
        await db.execute(
            update(QcStandardItem)
            .where(QcStandardItem.standard_id == standard.id)
            .values(is_deleted=True, updated_at=func.now())
        )
    else:
        standard = QcStandard(
            product_id=product_id,
            code=code,
            name=name.strip() or code,
            version=(version or None),
            is_default=make_default,
            sort_order=int(existing_count or 0),
            created_by=user_id,
            updated_by=user_id,
        )
        db.add(standard)
        await db.flush()

    matched = 0
    for parsed_item, item in matched_pairs:
        db.add(
            QcStandardItem(
                standard_id=standard.id,
                item_id=item.id,
                legal_text=parsed_item.legal_text,
                internal_text=parsed_item.internal_text,
                sigma_text=parsed_item.sigma_text,
                is_applicable=True,
                sort_order=item.sort_order,
                created_by=user_id,
                updated_by=user_id,
            )
        )
        matched += 1

    await db.flush()
    await db.commit()
    logger.info(
        "qc standard imported from docx",
        extra={
            "biz_module": "quality",
            "product_id": str(product_id),
            "standard": str(standard.id),
            "code": code,
            "matched": matched,
            "unmatched": len(unmatched),
        },
    )
    return await _to_response(db, standard), matched, unmatched


async def update_cqa_items(
    db: AsyncSession,
    standard_id: uuid.UUID,
    item_ids: list[uuid.UUID],
    user_id: uuid.UUID | None,
) -> QcStandardResponse:
    """重写该标准下的 CQA 标记；只影响这一个标准，其他标准不变。"""
    standard = await db.get(QcStandard, standard_id)
    if standard is None or standard.is_deleted:
        raise NotFoundException("质量标准", str(standard_id))

    # 复用品控侧同一套归组逻辑，保证 QC 勾选与 CPV 新建的考察项口径一致
    await qc_api.assign_cqa_items(db, standard.product_id, list(item_ids), standard_id)
    standard.updated_by = user_id
    await db.commit()
    logger.info(
        "qc standard cqa items updated",
        extra={
            "biz_module": "quality",
            "standard": str(standard_id),
            "product_id": str(standard.product_id),
            "items": len(item_ids),
        },
    )
    return await _to_response(db, standard)


async def _clear_default(db: AsyncSession, product_id: uuid.UUID) -> None:
    rows = (
        (
            await db.execute(
                select(QcStandard).where(
                    QcStandard.product_id == product_id,
                    QcStandard.is_deleted == False,  # noqa: E712
                    QcStandard.is_default == True,  # noqa: E712
                )
            )
        )
        .scalars()
        .all()
    )
    for row in rows:
        row.is_default = False


async def _seed_items_from_product(
    db: AsyncSession,
    product_id: uuid.UUID,
    target: QcStandard,
    user_id: uuid.UUID | None,
) -> None:
    """没有复制来源时，用品种级通用项目与三层文本建一套标准项目记录。

    只铺通用项目：其他标准的专属项目不属于这个新标准。
    """
    items = await _load_items(db, product_id, None)
    if not items:
        return

    for item in items:
        db.add(
            QcStandardItem(
                standard_id=target.id,
                item_id=item.id,
                legal_text=item.legal_text,
                internal_text=item.internal_text,
                sigma_text=item.sigma_text,
                is_applicable=True,
                sort_order=item.sort_order,
                is_cqa=False,
                cqa_order=99,
                created_by=user_id,
                updated_by=user_id,
            )
        )
    await db.flush()
    logger.info(
        "qc standard seeded from product items",
        extra={"biz_module": "quality", "standard": str(target.id), "items": len(items)},
    )


async def list_aliases(db: AsyncSession, product_id: uuid.UUID) -> list[QcItemAliasResponse]:
    """列出该品种已记住的项目名对应关系。"""
    await _require_product(db, product_id)
    rows = (
        (
            await db.execute(
                select(QcItemAlias)
                .where(
                    QcItemAlias.product_id == product_id,
                    QcItemAlias.is_deleted == False,  # noqa: E712
                )
                .order_by(QcItemAlias.created_at)
            )
        )
        .scalars()
        .all()
    )
    return [
        QcItemAliasResponse(
            id=row.id,
            alias_name=row.alias_name,
            target_name=row.target_name,
            is_enabled=row.is_enabled,
        )
        for row in rows
    ]


async def create_alias(
    db: AsyncSession,
    product_id: uuid.UUID,
    alias_name: str,
    target_name: str,
    user_id: uuid.UUID | None,
) -> QcItemAliasResponse:
    """手工新增一条对应关系；台账里必须真的有这个项目。"""
    await _require_product(db, product_id)
    items = await _load_items(db, product_id, None)
    by_name = {item.item_name.strip(): item for item in items}
    target = by_name.get(target_name.strip())
    if target is None:
        matched = _match_one(target_name.strip(), _build_matchers(items))
        if matched is None:
            raise AppException(status_code=400, message=f"检验台账里没有「{target_name}」这个项目")
        target = matched

    await _save_alias(db, product_id, alias_name.strip(), target.item_name, user_id)
    await db.commit()

    row = (
        await db.execute(
            select(QcItemAlias).where(
                QcItemAlias.product_id == product_id,
                QcItemAlias.alias_key == _norm_drop_prefix(alias_name),
                QcItemAlias.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one()
    logger.info(
        "qc item alias created",
        extra={"product_id": str(product_id), "alias": alias_name, "target": target.item_name},
    )
    return QcItemAliasResponse(
        id=row.id,
        alias_name=row.alias_name,
        target_name=row.target_name,
        is_enabled=row.is_enabled,
    )


async def delete_alias(
    db: AsyncSession,
    alias_id: uuid.UUID,
    user_id: uuid.UUID | None,
) -> None:
    """软删一条对应关系；之后上传不会再自动命中它。"""
    row = await db.get(QcItemAlias, alias_id)
    if row is None or row.is_deleted:
        raise NotFoundException("项目对应关系", str(alias_id))
    row.is_deleted = True
    row.updated_by = user_id
    await db.commit()
    logger.info("qc item alias deleted", extra={"alias_id": str(alias_id), "product_id": str(row.product_id)})
