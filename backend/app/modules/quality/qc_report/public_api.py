"""质量检验台账对 CPV 的只读公开接口。

CPV 的 CQA 数据全部来自这里，不复制表、不落中间数据：
- 品种检索（含标准与批次数）
- 品种下的标准清单
- 标准下的检验项目与三层限值
- 按项目集合与批号/生产日期区间取明细序列

CPV 侧只允许 import 本文件，不直接依赖 qc_report 的 repository/service。
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from sqlalchemy import Numeric, cast, func, insert, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qc_report.models import (
    QcBatch,
    QcCqaGroupRule,
    QcItem,
    QcProduct,
    QcStandard,
    QcStandardItem,
    QcValue,
)

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class QcProductBrief:
    id: uuid.UUID
    name: str
    abbr: str
    category: str
    quality_standard: str | None
    batch_count: int
    last_batch_no: str | None
    last_import_at: datetime | None


@dataclass(frozen=True)
class QcStandardBrief:
    id: uuid.UUID
    code: str
    name: str
    version: str | None
    is_default: bool


@dataclass(frozen=True)
class QcItemBrief:
    id: uuid.UUID
    item_name: str
    standard_item_name: str | None
    value_type: str
    unit: str | None
    sub_label: str | None
    sort_order: int
    is_cqa: bool
    cqa_name: str | None
    cqa_order: int
    cluster: str | None
    legal_text: str | None
    internal_text: str | None
    sigma_text: str | None
    is_applicable: bool
    standard_id: uuid.UUID | None = None
    is_record_only: bool = False
    column_group_start: int | None = None


@dataclass(frozen=True)
class QcSeriesRow:
    batch_no: str
    production_date: date | None
    actual_value: str | None
    numeric_value: float | None
    level: str


def batch_no_sort_key() -> tuple[Any, Any]:
    """批号递增排序键：提取数字段按数值比较，无数字时退化为字符串倒序。

    QS32610070 排在 QS32610069 之后（取最大即「最近」）；
    CS6261103 不会因为字符串比较而排在 CS62611025 之前。
    """
    numeric = cast(
        func.nullif(func.regexp_replace(QcBatch.batch_no, "[^0-9]", "", "g"), ""),
        Numeric,
    )
    return numeric.desc().nullslast(), QcBatch.batch_no.desc()


async def search_products(db: AsyncSession, keyword: str | None = None, limit: int = 20) -> list[QcProductBrief]:
    """检索在册品种，并带上批次数与最近批次。"""
    # 按批号去重：同一批号在多个标准下各有一行，count(id) 会翻倍
    batch_count = (
        select(
            QcBatch.product_id,
            func.count(func.distinct(QcBatch.batch_no)).label("cnt"),
        )
        .where(QcBatch.is_deleted == False)  # noqa: E712
        .group_by(QcBatch.product_id)
        .subquery()
    )

    stmt = (
        select(QcProduct, func.coalesce(batch_count.c.cnt, 0))
        .outerjoin(batch_count, batch_count.c.product_id == QcProduct.id)
        .where(QcProduct.is_deleted == False)  # noqa: E712
        .order_by(QcProduct.created_at.desc())
        .limit(limit)
    )
    if keyword:
        like = f"%{keyword.strip()}%"
        stmt = stmt.where((QcProduct.name.like(like)) | (QcProduct.abbr.like(like)))

    rows = (await db.execute(stmt)).all()
    result: list[QcProductBrief] = []
    for product, count in rows:
        last = (
            await db.execute(
                select(QcBatch.batch_no, QcBatch.created_at)
                .where(
                    QcBatch.product_id == product.id,
                    QcBatch.is_deleted == False,  # noqa: E712
                )
                .order_by(*batch_no_sort_key())
                .limit(1)
            )
        ).first()
        result.append(
            QcProductBrief(
                id=product.id,
                name=product.name,
                abbr=product.abbr,
                category=product.category,
                quality_standard=product.quality_standard,
                batch_count=int(count or 0),
                last_batch_no=last[0] if last else None,
                last_import_at=last[1] if last else None,
            )
        )
    return result


async def get_product_brief(db: AsyncSession, product_id: uuid.UUID) -> QcProductBrief | None:
    """按 ID 取品种摘要（CPV 绑定校验用）。"""
    product = (
        await db.execute(
            select(QcProduct).where(
                QcProduct.id == product_id,
                QcProduct.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one_or_none()
    if product is None:
        return None
    # 同样按批号去重：一个批号可能在多个标准下各有一行
    count = (
        await db.execute(
            select(func.count(func.distinct(QcBatch.batch_no))).where(
                QcBatch.product_id == product.id,
                QcBatch.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one()
    # 最近批次按生产日期倒序：按批号字符串排会把 CS6261103 排在 CS62611025 之后
    last = (
        await db.execute(
            select(QcBatch.batch_no, QcBatch.created_at)
            .where(
                QcBatch.product_id == product.id,
                QcBatch.is_deleted == False,  # noqa: E712
            )
            .order_by(*batch_no_sort_key())
            .limit(1)
        )
    ).first()
    return QcProductBrief(
        id=product.id,
        name=product.name,
        abbr=product.abbr,
        category=product.category,
        quality_standard=product.quality_standard,
        batch_count=int(count or 0),
        last_batch_no=last[0] if last else None,
        last_import_at=last[1] if last else None,
    )


async def list_standards(db: AsyncSession, product_id: uuid.UUID) -> list[QcStandardBrief]:
    """品种下的标准清单；没有标准时按 quality_standard 兜底返回一条虚拟标准。

    品种本身已删除时直接返回空：否则已删品种的标准会被 CPV 等调用方当成有效页签，
    出现「页签在、内容空」的空壳。
    """
    product = (await db.execute(select(QcProduct).where(QcProduct.id == product_id))).scalar_one_or_none()
    if product is None or product.is_deleted:
        return []

    rows = (
        (
            await db.execute(
                select(QcStandard)
                .where(
                    QcStandard.product_id == product_id,
                    QcStandard.is_deleted == False,  # noqa: E712
                )
                .order_by(QcStandard.sort_order, QcStandard.code)
            )
        )
        .scalars()
        .all()
    )
    if rows:
        return [
            QcStandardBrief(
                id=row.id,
                code=row.code,
                name=row.name,
                version=row.version,
                is_default=row.is_default,
            )
            for row in rows
        ]

    code = (product.quality_standard or "ChP").strip() or "ChP"
    # 兜底标准 id 必须可复现：同一品种同一代码任何时候都返回同一个 id，
    # 否则前端把 chips 拿到的 id 传给 analysis 会查不到（历史 bug）。
    virtual_id = uuid.uuid5(uuid.NAMESPACE_URL, f"qc-standard::{product_id}::{code}")
    return [QcStandardBrief(id=virtual_id, code=code, name=code, version=None, is_default=True)]


async def real_standard_ids(db: AsyncSession, product_id: uuid.UUID) -> set[uuid.UUID]:
    """该品种已落库的真实标准 id 集合（不含兜底虚拟标准）。

    CPV 侧绑定标准前用它校验，避免把临时虚拟 id 写进 cpv_product_standards。
    """
    rows = (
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
    return set(rows)


async def ensure_default_standard(
    db: AsyncSession,
    product_id: uuid.UUID,
) -> QcStandardBrief | None:
    """确保品种存在一条真实默认标准，并把各项目的三层限值落库。

    CPV 新建品种与质量结果导入都会调用，保证「品种 ↔ 标准 ↔ 限值」全部是真实外键，
    不再依赖临时生成的虚拟标准。品种下没有检验项目时返回 None（不建空标准）。
    """
    existing = (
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
    if existing:
        default = next((row for row in existing if row.is_default), existing[0])
        return QcStandardBrief(
            id=default.id,
            code=default.code,
            name=default.name,
            version=default.version,
            is_default=default.is_default,
        )

    product = await db.get(QcProduct, product_id)
    if product is None:
        return None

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
    if not items:
        return None

    code = (product.quality_standard or "ChP").strip() or "ChP"
    standard = QcStandard(
        product_id=product_id,
        code=code,
        name=code,
        version=None,
        is_default=True,
        sort_order=0,
    )
    db.add(standard)
    await db.flush()

    linked = set(
        (
            await db.execute(
                select(QcStandardItem.item_id).where(
                    QcStandardItem.standard_id == standard.id,
                    QcStandardItem.is_deleted == False,  # noqa: E712
                )
            )
        )
        .scalars()
        .all()
    )
    rows = [
        {
            "id": uuid.uuid4(),
            "standard_id": standard.id,
            "item_id": item.id,
            "legal_text": item.legal_text,
            "internal_text": item.internal_text,
            "sigma_text": item.sigma_text,
            "is_applicable": True,
            "sort_order": item.sort_order,
            # CQA 标记一并带过去：否则新建标准后标准级标记为空，
            # CQA 页会显示「暂无考察项」（覆盖导入后曾出现这个现象）
            "is_cqa": item.is_cqa,
            "cqa_name": item.cqa_name,
            "cqa_order": item.cqa_order or 99,
        }
        for item in items
        if item.id not in linked
    ]
    if rows:
        await db.execute(insert(QcStandardItem), rows)
    await db.flush()

    logger.info(
        "qc default standard ensured",
        extra={"qc_product": str(product_id), "code": code, "items": len(rows)},
    )
    return QcStandardBrief(id=standard.id, code=code, name=code, version=None, is_default=True)


def scope_items(items: Sequence[QcItem], standard_id: uuid.UUID | None) -> list[QcItem]:
    """按标准归属收窄项目集合——全平台唯一的作用域规则。

    - 传标准：该标准专属项目优先；没有专属才回退品种级通用项目
    - 不传：品种级通用项目；一个都没有时退回全部
    任何「取某个标准的项目」都必须走这里，避免出现第二份口径。
    """

    def _owner(item: QcItem) -> uuid.UUID | None:
        return getattr(item, "standard_id", None)

    if standard_id is not None:
        owned = [item for item in items if _owner(item) == standard_id]
        if owned:
            return owned
        return [item for item in items if _owner(item) is None]

    generic = [item for item in items if _owner(item) is None]
    return generic or list(items)


async def list_numeric_item_ids(
    db: AsyncSession,
    product_id: uuid.UUID,
    item_ids: Sequence[uuid.UUID],
) -> set[uuid.UUID]:
    """这些项目里「至少有一条记录能解析出数字」的 item_id 集合。

    CPV 用它判断「定量」是否名副其实：标为数值型、值却是缺陷编码或文字的项，
    不应进趋势图与能力指数；只记录数值、没有合格限值的项（如粒度）仍算定量。
    走 item_id 索引一次查完，避免逐项 N+1。
    """
    if not item_ids:
        return set()
    # numeric_value 是导入时解析好的，但历史数据里存在「值是纯数字、字段却没填」的记录
    # （如 ChP 的粒度：actual_value = 24 / 23.3，numeric_value 为 NULL），
    # 所以再用正则兜底认一次纯数字文本，避免把这类项目误判成定性
    numeric_text = QcValue.actual_value.op("~")(r"^\s*-?[0-9]+(\.[0-9]+)?\s*$")
    rows = (
        (
            await db.execute(
                select(QcValue.item_id)
                .where(
                    QcValue.item_id.in_(list(item_ids)),
                    QcValue.is_deleted == False,  # noqa: E712
                    or_(QcValue.numeric_value.is_not(None), numeric_text),
                )
                .distinct()
            )
        )
        .scalars()
        .all()
    )
    return set(rows)


async def list_items(
    db: AsyncSession,
    product_id: uuid.UUID,
    standard_id: uuid.UUID | None = None,
) -> list[QcItemBrief]:
    """该标准下的检验项目与三层限值。

    项目归属规则（每个标准一套独立项目）：
    - 该标准有自己的专属项目 → 只返回这些，别的标准的项目不会混进来
    - 该标准没有专属项目 → 返回品种级通用项目（历史数据，靠标准级标记区分适用性）
    """
    all_items: list[QcItem] = list(
        (
            await db.execute(
                select(QcItem)
                .where(
                    QcItem.product_id == product_id,
                    QcItem.is_deleted == False,  # noqa: E712
                )
                .order_by(QcItem.sort_order, QcItem.item_no)
            )
        )
        .scalars()
        .all()
    )

    rows = scope_items(all_items, standard_id)

    limits: dict[uuid.UUID, QcStandardItem] = {}
    if standard_id is not None:
        standard_items = (
            (
                await db.execute(
                    select(QcStandardItem).where(
                        QcStandardItem.standard_id == standard_id,
                        QcStandardItem.is_deleted == False,  # noqa: E712
                    )
                )
            )
            .scalars()
            .all()
        )
        limits = {row.item_id: row for row in standard_items}

    result: list[QcItemBrief] = []
    for item in rows:
        override = limits.get(item.id)
        # CQA 标记以「标准 × 项目」为准：同品种的 ChP 与 USP 可以有各自的考察项；
        # 标准下缺记录时回退项目自带标记，保证历史数据行为不变。
        is_cqa = override.is_cqa if override is not None else item.is_cqa
        cqa_name = override.cqa_name if override is not None else item.cqa_name
        cqa_order = (override.cqa_order if override is not None else item.cqa_order) or 99
        result.append(
            QcItemBrief(
                id=item.id,
                item_name=item.item_name,
                standard_item_name=item.standard_item_name,
                value_type=item.value_type,
                unit=item.unit,
                sub_label=item.sub_label,
                sort_order=item.sort_order,
                is_cqa=bool(is_cqa),
                cqa_name=cqa_name,
                cqa_order=int(cqa_order),
                cluster=cqa_name,
                legal_text=(override.legal_text if override and override.legal_text else item.legal_text),
                internal_text=(override.internal_text if override and override.internal_text else item.internal_text),
                sigma_text=(override.sigma_text if override and override.sigma_text else item.sigma_text),
                is_applicable=override.is_applicable if override else True,
                standard_id=item.standard_id,
                is_record_only=bool(item.is_record_only),
                column_group_start=item.column_group_start,
            )
        )
    return result


async def get_series(
    db: AsyncSession,
    product_id: uuid.UUID,
    item_ids: list[uuid.UUID],
    batch_from: str | None = None,
    batch_to: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    max_rows: int = 20000,
) -> tuple[list[QcSeriesRow], bool]:
    """取项目集合在筛选范围内的明细，按批号升序。

    返回 (明细, 是否被截断)。一条 SQL 取完，CPV 侧一次遍历算统计，避免 N+1。
    """
    if not item_ids:
        return [], False

    conditions: list[Any] = [
        QcBatch.product_id == product_id,
        QcBatch.is_deleted == False,  # noqa: E712
        QcValue.is_deleted == False,  # noqa: E712
        QcValue.item_id.in_(item_ids),
    ]
    if batch_from:
        conditions.append(QcBatch.batch_no >= batch_from)
    if batch_to:
        conditions.append(QcBatch.batch_no <= batch_to)
    if date_from:
        conditions.append(QcBatch.production_date >= date_from)
    if date_to:
        conditions.append(QcBatch.production_date <= date_to)

    stmt = (
        select(
            QcBatch.batch_no,
            QcBatch.production_date,
            QcValue.item_id,
            QcValue.actual_value,
            QcValue.numeric_value,
            QcValue.level,
        )
        .join(QcBatch, QcValue.batch_id == QcBatch.id)
        .where(*conditions)
        .order_by(QcBatch.batch_no, QcValue.item_id)
        .limit(max_rows + 1)
    )
    rows = (await db.execute(stmt)).all()
    truncated = len(rows) > max_rows
    rows = rows[:max_rows]

    return (
        [
            QcSeriesRow(
                batch_no=row.batch_no,
                production_date=row.production_date,
                actual_value=row.actual_value,
                numeric_value=float(row.numeric_value) if row.numeric_value is not None else None,
                level=row.level,
            )
            for row in rows
        ],
        truncated,
    )


async def get_series_by_item(
    db: AsyncSession,
    product_id: uuid.UUID,
    item_ids: list[uuid.UUID],
    *,
    standard_id: uuid.UUID | None = None,
    **kwargs: Any,
) -> tuple[dict[uuid.UUID, list[QcSeriesRow]], bool]:
    """按项目分组的明细，供 CQA 多子项一次取回。"""
    if not item_ids:
        return {}, False

    conditions: list[Any] = [
        QcBatch.product_id == product_id,
        QcBatch.is_deleted == False,  # noqa: E712
        QcValue.is_deleted == False,  # noqa: E712
        QcValue.item_id.in_(item_ids),
    ]
    # 批次按标准隔离：CQA 分析只能统计该标准自己的批次
    effective_standard_id = standard_id or kwargs.get("standard_id")
    if effective_standard_id is not None:
        conditions.append(QcBatch.standard_id == effective_standard_id)

    batch_from = kwargs.get("batch_from")
    batch_to = kwargs.get("batch_to")
    date_from = kwargs.get("date_from")
    date_to = kwargs.get("date_to")
    max_rows = int(kwargs.get("max_rows", 20000))
    if batch_from:
        conditions.append(QcBatch.batch_no >= batch_from)
    if batch_to:
        conditions.append(QcBatch.batch_no <= batch_to)
    if date_from:
        conditions.append(QcBatch.production_date >= date_from)
    if date_to:
        conditions.append(QcBatch.production_date <= date_to)

    stmt = (
        select(
            QcValue.item_id,
            QcBatch.batch_no,
            QcBatch.production_date,
            QcValue.actual_value,
            QcValue.numeric_value,
            QcValue.level,
        )
        .join(QcBatch, QcValue.batch_id == QcBatch.id)
        .where(*conditions)
        .order_by(QcBatch.batch_no, QcValue.item_id)
        .limit(max_rows + 1)
    )
    rows = (await db.execute(stmt)).all()
    truncated = len(rows) > max_rows
    rows = rows[:max_rows]

    grouped: dict[uuid.UUID, list[QcSeriesRow]] = {item_id: [] for item_id in item_ids}
    for row in rows:
        grouped.setdefault(row.item_id, []).append(
            QcSeriesRow(
                batch_no=row.batch_no,
                production_date=row.production_date,
                actual_value=row.actual_value,
                numeric_value=float(row.numeric_value) if row.numeric_value is not None else None,
                level=row.level,
            )
        )
    return grouped, truncated


def item_limits(legal_text: str | None, internal_text: str | None) -> dict[str, float | None]:
    """把标准原文解析成上下限，供 CPV 计算能力指数与画参考线。

    解析失败返回全 None（CPV 侧显示「限值未识别」，不出能力指数）。
    """
    from app.modules.quality.qc_report.service.limits import parse_limit

    legal = parse_limit(legal_text)
    internal = parse_limit(internal_text)
    return {
        "lsl": legal.lower if legal.is_active else None,
        "usl": legal.upper if legal.is_active else None,
        "internal_lower": internal.lower if internal.is_active else None,
        "internal_upper": internal.upper if internal.is_active else None,
    }


# 考察项关键词映射与固定顺序：与迁移 0235 完全一致，
# 保证新建品种与分析页、详情页速览的口径统一。顺序即判定优先级，
@dataclass(frozen=True)
class CqaGroupRuleBrief:
    """一条大项映射规则（数据表 `qc_cqa_group_rules` 的只读投影）。"""

    pattern: str
    group_name: str
    priority: int
    sort_order: int
    product_id: uuid.UUID | None


async def load_cqa_group_rules(db: AsyncSession, product_id: uuid.UUID) -> list[CqaGroupRuleBrief]:
    """读取该品种可用的大项规则：品种专属优先，其次全局规则。"""
    rows = (
        (
            await db.execute(
                select(QcCqaGroupRule)
                .where(
                    QcCqaGroupRule.is_deleted == False,  # noqa: E712
                    QcCqaGroupRule.is_enabled == True,  # noqa: E712
                    or_(QcCqaGroupRule.product_id == product_id, QcCqaGroupRule.product_id.is_(None)),
                )
                .order_by(QcCqaGroupRule.priority, QcCqaGroupRule.sort_order)
            )
        )
        .scalars()
        .all()
    )
    # 品种专属规则整体优先于全局规则
    return [
        CqaGroupRuleBrief(
            pattern=row.pattern,
            group_name=row.group_name,
            priority=row.priority,
            sort_order=row.sort_order,
            product_id=row.product_id,
        )
        for row in sorted(rows, key=lambda row: (row.product_id is None, row.priority, row.sort_order))
    ]


def resolve_cqa_group(
    item_name: str,
    standard_item_name: str | None,
    rules: list[CqaGroupRuleBrief],
) -> tuple[str, int]:
    """解析项目所属考察项：`标准名前缀 → 规则表 → 项目名`，永不返回 None。

    第一级解决「有关物质-硝酸根（%）」这类标准表已带层级的写法；
    第二级解决「需氧菌总数 → 微生物」这类业务归组；
    第三级兜底用项目名本身，保证勾选的项目一定落进某个考察项，不会被丢弃。
    """
    order_by_group = {rule.group_name: rule.sort_order for rule in rules}

    if standard_item_name and "-" in standard_item_name:
        prefix = standard_item_name.split("-", 1)[0].strip()
        if prefix:
            return prefix, order_by_group.get(prefix, 900)

    for rule in rules:
        if rule.pattern in item_name:
            return rule.group_name, rule.sort_order

    return item_name, order_by_group.get(item_name, 900)


def cqa_group_name(item_name: str) -> str:
    """兼容旧调用：没有规则上下文时返回项目名本身。"""
    return item_name


async def assign_cqa_items(
    db: AsyncSession,
    product_id: uuid.UUID,
    item_ids: list[uuid.UUID],
    standard_id: uuid.UUID,
) -> int:
    """按勾选结果重写**指定标准**下的 CQA 标记，返回纳入 CQA 的项目数。

    CQA 标记落在 `qc_standard_items`（标准 × 项目），同品种不同标准互不影响；
    勾选即纳入、未勾选即不纳入，大项由 `resolve_cqa_group` 解析。
    标准下缺项目记录时按项目自带三层文本补建，保证标记有落点。
    """
    # 只处理该标准自己的项目：拿品种全量会给别的标准的项目也补建标记，污染后续判断
    all_items = list(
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
    items = scope_items(all_items, standard_id)
    if not items:
        return 0

    rows = (
        (
            await db.execute(
                select(QcStandardItem).where(
                    QcStandardItem.standard_id == standard_id,
                    QcStandardItem.is_deleted == False,  # noqa: E712
                )
            )
        )
        .scalars()
        .all()
    )
    marks = {row.item_id: row for row in rows}

    rules = await load_cqa_group_rules(db, product_id)
    selected = set(item_ids)

    # 未进规则的考察项按名称排在最后，保证顺序稳定
    fallback_groups: dict[str, int] = {}
    for item in items:
        mark = marks.get(item.id)
        if mark is None:
            mark = QcStandardItem(
                standard_id=standard_id,
                item_id=item.id,
                legal_text=item.legal_text,
                internal_text=item.internal_text,
                sigma_text=item.sigma_text,
                is_applicable=True,
                sort_order=item.sort_order,
            )
            db.add(mark)
            marks[item.id] = mark

        if item.id not in selected:
            mark.is_cqa = False
            mark.cqa_name = None
            mark.cqa_order = 99
            continue

        group_name, order = resolve_cqa_group(item.item_name, item.standard_item_name, rules)
        if order >= 900 and group_name not in fallback_groups:
            fallback_groups[group_name] = 900 + len(fallback_groups)
        mark.is_cqa = True
        mark.cqa_name = group_name
        mark.cqa_order = fallback_groups.get(group_name, order) if order >= 900 else order

    await db.flush()
    groups = {row.cqa_name for row in marks.values() if row.is_cqa and row.cqa_name}
    logger.info(
        "cqa items assigned",
        extra={
            "qc_product": str(product_id),
            "standard": str(standard_id),
            "items": len(selected),
            "groups": len(groups),
        },
    )
    return sum(1 for item in items if marks[item.id].is_cqa)


async def latest_batch_no_of_standards(
    db: AsyncSession,
    standard_ids: Sequence[uuid.UUID],
) -> str | None:
    """这些标准下最近入库的批号（按批号数字取最大）。"""
    if not standard_ids:
        return None
    return (
        await db.execute(
            select(QcBatch.batch_no)
            .where(
                QcBatch.standard_id.in_(list(standard_ids)),
                QcBatch.is_deleted == False,  # noqa: E712
            )
            .order_by(*batch_no_sort_key())
            .limit(1)
        )
    ).scalar_one_or_none()


async def count_distinct_batch_nos(
    db: AsyncSession,
    standard_ids: Sequence[uuid.UUID],
) -> int:
    """这些标准下覆盖的去重批号数（同一批号跨标准只算一次）。"""
    if not standard_ids:
        return 0
    return int(
        (
            await db.execute(
                select(func.count(func.distinct(QcBatch.batch_no))).where(
                    QcBatch.standard_id.in_(list(standard_ids)),
                    QcBatch.is_deleted == False,  # noqa: E712
                )
            )
        ).scalar_one()
    )


__all__ = [
    "QcProductBrief",
    "QcStandardBrief",
    "QcItemBrief",
    "batch_no_sort_key",
    "QcSeriesRow",
    "search_products",
    "get_product_brief",
    "list_standards",
    "real_standard_ids",
    "ensure_default_standard",
    "list_items",
    "list_numeric_item_ids",
    "scope_items",
    "get_series",
    "get_series_by_item",
    "item_limits",
    "CqaGroupRuleBrief",
    "load_cqa_group_rules",
    "resolve_cqa_group",
    "cqa_group_name",
    "assign_cqa_items",
    "latest_batch_no_of_standards",
    "count_distinct_batch_nos",
]
