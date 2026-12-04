"""质量检验台账对 CPV 的只读公开接口。

CPV 的 CQA 数据全部来自这里，不复制表、不落中间数据：
- 品种检索（含标准与批次数）
- 品种下的标准清单
- 标准下的检验项目与三层限值
- 按项目集合与批号/生产日期区间取明细序列

CPV 侧只允许 import 本文件，不直接依赖 qc_report 的 repository/service。
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qc_report.models import (
    QcBatch,
    QcItem,
    QcProduct,
    QcStandard,
    QcStandardItem,
    QcValue,
)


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
        await db.execute(
            select(QcStandard)
            .where(
                QcStandard.product_id == product_id,
                QcStandard.is_deleted == False,  # noqa: E712
            )
            .order_by(QcStandard.sort_order, QcStandard.code)
        )
    ).scalars().all()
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
    return [QcStandardBrief(id=uuid.uuid4(), code=code, name=code, version=None, is_default=True)]


async def list_items(
    db: AsyncSession,
    product_id: uuid.UUID,
    standard_id: uuid.UUID | None = None,
) -> list[QcItemBrief]:
    """标准下的检验项目与三层限值（标准维度优先，读不到回退项目旧列）。"""
    rows = (
        await db.execute(
            select(QcItem)
            .where(
                QcItem.product_id == product_id,
                QcItem.is_deleted == False,  # noqa: E712
            )
            .order_by(QcItem.sort_order, QcItem.item_no)
        )
    ).scalars().all()

    limits: dict[uuid.UUID, QcStandardItem] = {}
    if standard_id is not None:
        standard_items = (
            await db.execute(
                select(QcStandardItem).where(
                    QcStandardItem.standard_id == standard_id,
                    QcStandardItem.is_deleted == False,  # noqa: E712
                )
            )
        ).scalars().all()
        limits = {row.item_id: row for row in standard_items}

    result: list[QcItemBrief] = []
    for item in rows:
        override = limits.get(item.id)
        result.append(
            QcItemBrief(
                id=item.id,
                item_name=item.item_name,
                value_type=item.value_type,
                unit=item.unit,
                sub_label=item.sub_label,
                sort_order=item.sort_order,
                is_cqa=item.is_cqa,
                cqa_name=item.cqa_name,
                cqa_order=item.cqa_order,
                cluster=item.cluster,
                legal_text=(override.legal_text if override and override.legal_text else item.legal_text),
                internal_text=(
                    override.internal_text if override and override.internal_text else item.internal_text
                ),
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


def cqa_group_name(item_name: str) -> str:
    """按检验项目名推导考察项名（自动归组，不需用户填分组）。

    含「初检」的归到 `{基名}初检`、含「复检」的归到 `{基名}复检`，
    同一组的多个物理列（结果/毛/点/备注）因此能合并成一个考察项。
    子列描述（如 `初检-应符合规定`）不参与组名，保证同组各列同名。
    """
    for stage in ("初检", "复检"):
        if stage in item_name:
            base = item_name.split(stage)[0].strip(" -—")
            return f"{base}{stage}" if base else item_name
    return item_name


async def assign_cqa_items(
    db: AsyncSession,
    product_id: uuid.UUID,
    item_ids: list[uuid.UUID],
) -> int:
    """按勾选结果重写该品种的 CQA 标记，返回生效的考察项对应项目数。

    只影响传入品种；空列表表示全部不纳入，不回落为默认值。
    """
    items = (
        await db.execute(
            select(QcItem)
            .where(QcItem.product_id == product_id, QcItem.is_deleted == False)  # noqa: E712
            .order_by(QcItem.sort_order, QcItem.item_no)
        )
    ).scalars().all()
    if not items:
        return 0

    selected = set(item_ids)
    order_map: dict[str, int] = {}
    for item in items:
        if item.id not in selected:
            item.is_cqa = False
            item.cqa_name = None
            item.cluster = None
            item.cqa_order = 99
            continue
        group = cqa_group_name(item.item_name)
        item.is_cqa = True
        item.cqa_name = group
        item.cluster = group
        if group not in order_map:
            order_map[group] = len(order_map) + 1
        item.cqa_order = order_map[group]

    await db.flush()
    return sum(1 for item in items if item.is_cqa)


__all__ = [
    "QcProductBrief",
    "QcStandardBrief",
    "QcItemBrief",
    "QcSeriesRow",
    "search_products",
    "get_product_brief",
    "list_standards",
    "list_items",
    "get_series",
    "get_series_by_item",
    "item_limits",
    "cqa_group_name",
    "assign_cqa_items",
]
