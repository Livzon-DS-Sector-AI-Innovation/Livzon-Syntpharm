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
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from sqlalchemy import func, insert, or_, select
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


@dataclass(frozen=True)
class QcSeriesRow:
    batch_no: str
    production_date: date | None
    actual_value: str | None
    numeric_value: float | None
    level: str


async def search_products(db: AsyncSession, keyword: str | None = None, limit: int = 20) -> list[QcProductBrief]:
    """检索在册品种，并带上批次数与最近批次。"""
    batch_count = (
        select(QcBatch.product_id, func.count(QcBatch.id).label("cnt"))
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
                .order_by(QcBatch.batch_no.desc())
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
    count = (
        await db.execute(
            select(func.count(QcBatch.id)).where(
                QcBatch.product_id == product.id,
                QcBatch.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one()
    last = (
        await db.execute(
            select(QcBatch.batch_no, QcBatch.created_at)
            .where(
                QcBatch.product_id == product.id,
                QcBatch.is_deleted == False,  # noqa: E712
            )
            .order_by(QcBatch.batch_no.desc())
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
    """品种下的标准清单；没有标准时按 quality_standard 兜底返回一条虚拟标准。"""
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

    product = await db.get(QcProduct, product_id)
    if product is None:
        return []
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


async def list_items(
    db: AsyncSession,
    product_id: uuid.UUID,
    standard_id: uuid.UUID | None = None,
) -> list[QcItemBrief]:
    """标准下的检验项目与三层限值（标准维度优先，读不到回退项目旧列）。"""
    rows = (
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
        result.append(
            QcItemBrief(
                id=item.id,
                item_name=item.item_name,
                standard_item_name=item.standard_item_name,
                value_type=item.value_type,
                unit=item.unit,
                sub_label=item.sub_label,
                sort_order=item.sort_order,
                is_cqa=item.is_cqa,
                cqa_name=item.cqa_name,
                cqa_order=item.cqa_order,
                cluster=item.cluster,
                legal_text=(override.legal_text if override and override.legal_text else item.legal_text),
                internal_text=(override.internal_text if override and override.internal_text else item.internal_text),
                sigma_text=(override.sigma_text if override and override.sigma_text else item.sigma_text),
                is_applicable=override.is_applicable if override else True,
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
) -> int:
    """按勾选结果重写该品种的 CQA 标记，返回纳入 CQA 的项目数。

    勾选的项目一律纳入 CQA，大项由 `resolve_cqa_group` 解析；
    只有未勾选的项目才会被置为不纳入。
    """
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
        return 0

    rules = await load_cqa_group_rules(db, product_id)
    selected = set(item_ids)

    # 未进规则的考察项按名称排在最后，保证顺序稳定
    fallback_groups: dict[str, int] = {}
    for item in items:
        if item.id not in selected:
            item.is_cqa = False
            item.cqa_name = None
            item.cluster = None
            item.cqa_order = 99
            continue
        group_name, order = resolve_cqa_group(item.item_name, item.standard_item_name, rules)
        if order >= 900 and group_name not in fallback_groups:
            fallback_groups[group_name] = 900 + len(fallback_groups)
        item.is_cqa = True
        item.cqa_name = group_name
        item.cluster = group_name
        item.cqa_order = fallback_groups.get(group_name, order) if order >= 900 else order

    await db.flush()
    groups = {item.cqa_name for item in items if item.is_cqa and item.cqa_name}
    logger.info(
        "cqa items assigned",
        extra={"qc_product": str(product_id), "items": len(selected), "groups": len(groups)},
    )
    return sum(1 for item in items if item.is_cqa)


__all__ = [
    "QcProductBrief",
    "QcStandardBrief",
    "QcItemBrief",
    "QcSeriesRow",
    "search_products",
    "get_product_brief",
    "list_standards",
    "real_standard_ids",
    "ensure_default_standard",
    "list_items",
    "get_series",
    "get_series_by_item",
    "item_limits",
    "CqaGroupRuleBrief",
    "load_cqa_group_rules",
    "resolve_cqa_group",
    "cqa_group_name",
    "assign_cqa_items",
]
