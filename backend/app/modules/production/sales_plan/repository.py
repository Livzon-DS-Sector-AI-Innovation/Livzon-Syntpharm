"""销售计划仓储层（M2）。

只做查询，写入由 service 完成（与 plan / master_data 先例一致）。软删除行一律排除。
主数据（产品 / 客户 / 业务员）只读查询在本文件内完成，避免 sales_plan 子包
import master_data 的 service / repository。
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.production.master_data.models import (
    CustomerCatalog,
    ProductCatalog,
    Salesperson,
)
from app.modules.production.models import PlanStatus, ProductionPlan
from app.modules.production.plan.models import DELIVERY_NATURES, PlanCell, PlanLine
from app.modules.production.sales_plan.models import (
    InvoiceRecord,
    PlanGapItem,
    SalesDeliveryChange,
    SalesPlan,
    SalesPlanLine,
    SalesPlanSummary,
    SalesStockSnapshot,
    ShipmentRecord,
)


class SalesPlanRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def _paginate(
        self,
        stmt: Select[Any],
        order_by: list[Any],
        page: int,
        page_size: int,
    ) -> tuple[list[Any], int]:
        total = int(await self.session.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        rows = await self.session.scalars(stmt.order_by(*order_by).offset((page - 1) * page_size).limit(page_size))
        return list(rows.all()), total

    # ── 计划头 ──────────────────────────────────────────────────────────

    async def list_plans(
        self,
        *,
        keyword: str | None,
        status: str | None,
        plan_month: str | None,
        page: int,
        page_size: int,
    ) -> tuple[list[SalesPlan], int]:
        stmt = select(SalesPlan).where(SalesPlan.is_deleted.is_(False))
        if keyword:
            like = f"%{keyword}%"
            stmt = stmt.where(SalesPlan.plan_no.ilike(like) | SalesPlan.remark.ilike(like))
        if status:
            stmt = stmt.where(SalesPlan.status == status)
        if plan_month:
            stmt = stmt.where(SalesPlan.plan_month == plan_month)
        return await self._paginate(stmt, [SalesPlan.plan_month.desc(), SalesPlan.plan_no.desc()], page, page_size)

    async def get_plan(self, plan_id: uuid.UUID) -> SalesPlan | None:
        result = await self.session.execute(
            select(SalesPlan).where(SalesPlan.id == plan_id, SalesPlan.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def get_plan_by_no(self, plan_no: str) -> SalesPlan | None:
        result = await self.session.execute(
            select(SalesPlan).where(SalesPlan.plan_no == plan_no, SalesPlan.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def list_plan_nos_by_prefix(self, prefix: str) -> list[str]:
        """按前缀列已用计划编号；含软删除行，避免生成已占号。"""
        rows = await self.session.scalars(select(SalesPlan.plan_no).where(SalesPlan.plan_no.like(f"{prefix}%")))
        return list(rows.all())

    async def list_versions(self, plan_no: str) -> list[SalesPlan]:
        """同一计划编号的全部版本（含历史版本与已替代版本），按版本号升序。"""
        rows = await self.session.scalars(
            select(SalesPlan)
            .where(SalesPlan.plan_no == plan_no, SalesPlan.is_deleted.is_(False))
            .order_by(SalesPlan.version, SalesPlan.created_at)
        )
        return list(rows.all())

    async def list_lines_by_batch(self, batch_id: str) -> list[SalesPlanLine]:
        rows = await self.session.scalars(
            select(SalesPlanLine).where(SalesPlanLine.import_batch_id == batch_id, SalesPlanLine.is_deleted.is_(False))
        )
        return list(rows.all())

    async def list_lines_by_plan_ids(self, plan_ids: Sequence[uuid.UUID]) -> list[SalesPlanLine]:
        if not plan_ids:
            return []
        rows = await self.session.scalars(
            select(SalesPlanLine).where(SalesPlanLine.plan_id.in_(plan_ids), SalesPlanLine.is_deleted.is_(False))
        )
        return list(rows.all())

    async def list_delivery_changes_by_line_ids(self, line_ids: Sequence[uuid.UUID]) -> list[SalesDeliveryChange]:
        if not line_ids:
            return []
        rows = await self.session.scalars(
            select(SalesDeliveryChange).where(
                SalesDeliveryChange.line_id.in_(line_ids), SalesDeliveryChange.is_deleted.is_(False)
            )
        )
        return list(rows.all())

    # ── 客户明细 ────────────────────────────────────────────────────────

    async def list_lines(self, plan_id: uuid.UUID) -> list[SalesPlanLine]:
        rows = await self.session.scalars(
            select(SalesPlanLine)
            .where(SalesPlanLine.plan_id == plan_id, SalesPlanLine.is_deleted.is_(False))
            .order_by(SalesPlanLine.created_at, SalesPlanLine.id)
        )
        return list(rows.all())

    async def get_line(self, line_id: uuid.UUID) -> SalesPlanLine | None:
        result = await self.session.execute(
            select(SalesPlanLine).where(SalesPlanLine.id == line_id, SalesPlanLine.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def list_lines_for_scope(
        self,
        plan_id: uuid.UUID,
        product_id: uuid.UUID,
        standard: str,
    ) -> list[SalesPlanLine]:
        rows = await self.session.scalars(
            select(SalesPlanLine).where(
                SalesPlanLine.plan_id == plan_id,
                SalesPlanLine.product_id == product_id,
                SalesPlanLine.standard == standard,
                SalesPlanLine.is_deleted.is_(False),
            )
        )
        return list(rows.all())

    # ── 汇总行 ──────────────────────────────────────────────────────────

    async def list_summaries(self, plan_id: uuid.UUID) -> list[SalesPlanSummary]:
        rows = await self.session.scalars(
            select(SalesPlanSummary)
            .where(SalesPlanSummary.plan_id == plan_id, SalesPlanSummary.is_deleted.is_(False))
            .order_by(SalesPlanSummary.created_at, SalesPlanSummary.id)
        )
        return list(rows.all())

    async def get_summary(self, summary_id: uuid.UUID) -> SalesPlanSummary | None:
        result = await self.session.execute(
            select(SalesPlanSummary).where(SalesPlanSummary.id == summary_id, SalesPlanSummary.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def find_summary(
        self,
        plan_id: uuid.UUID,
        product_id: uuid.UUID,
        standard: str,
    ) -> SalesPlanSummary | None:
        result = await self.session.execute(
            select(SalesPlanSummary).where(
                SalesPlanSummary.plan_id == plan_id,
                SalesPlanSummary.product_id == product_id,
                SalesPlanSummary.standard == standard,
                SalesPlanSummary.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    # ── 交期留痕 ────────────────────────────────────────────────────────

    async def list_delivery_changes(self, line_id: uuid.UUID) -> list[SalesDeliveryChange]:
        rows = await self.session.scalars(
            select(SalesDeliveryChange)
            .where(SalesDeliveryChange.line_id == line_id, SalesDeliveryChange.is_deleted.is_(False))
            .order_by(SalesDeliveryChange.changed_at.desc(), SalesDeliveryChange.created_at.desc())
        )
        return list(rows.all())

    # ── 交期清单（跨计划） ──────────────────────────────────────────────

    async def list_pending_lines(
        self,
        *,
        max_plan_month: str,
        plan_id: uuid.UUID | None = None,
    ) -> list[tuple[SalesPlanLine, SalesPlan]]:
        stmt = (
            select(SalesPlanLine, SalesPlan)
            .join(SalesPlan, SalesPlanLine.plan_id == SalesPlan.id)
            .where(
                SalesPlanLine.is_deleted.is_(False),
                SalesPlan.is_deleted.is_(False),
                SalesPlanLine.delivery_date.is_(None),
                SalesPlan.status.notin_(["draft", "superseded"]),
            )
            .order_by(SalesPlan.plan_month, SalesPlan.plan_no, SalesPlanLine.created_at)
        )
        if plan_id is not None:
            # 指定计划时不限制计划月份（历史/未来月份单列核对）
            stmt = stmt.where(SalesPlanLine.plan_id == plan_id)
        else:
            stmt = stmt.where(SalesPlan.plan_month <= max_plan_month)
        result = await self.session.execute(stmt)
        return [(row[0], row[1]) for row in result.all()]

    async def list_scheduled_lines(
        self,
        *,
        plan_id: uuid.UUID | None = None,
    ) -> list[tuple[SalesPlanLine, SalesPlan]]:
        stmt = (
            select(SalesPlanLine, SalesPlan)
            .join(SalesPlan, SalesPlanLine.plan_id == SalesPlan.id)
            .where(
                SalesPlanLine.is_deleted.is_(False),
                SalesPlan.is_deleted.is_(False),
                SalesPlanLine.delivery_date.is_not(None),
                SalesPlan.status.notin_(["draft", "superseded"]),
            )
            .order_by(SalesPlanLine.delivery_date, SalesPlan.plan_no, SalesPlanLine.created_at)
        )
        if plan_id is not None:
            stmt = stmt.where(SalesPlanLine.plan_id == plan_id)
        result = await self.session.execute(stmt)
        return [(row[0], row[1]) for row in result.all()]

    # ── 主数据（只读，供快照与展示） ────────────────────────────────────

    async def get_product(self, product_id: uuid.UUID) -> ProductCatalog | None:
        result = await self.session.execute(
            select(ProductCatalog).where(ProductCatalog.id == product_id, ProductCatalog.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def list_products_by_ids(self, product_ids: Sequence[uuid.UUID]) -> list[ProductCatalog]:
        if not product_ids:
            return []
        rows = await self.session.scalars(
            select(ProductCatalog).where(
                ProductCatalog.id.in_(product_ids),
                ProductCatalog.is_deleted.is_(False),
            )
        )
        return list(rows.all())

    async def get_customer(self, customer_id: uuid.UUID) -> CustomerCatalog | None:
        result = await self.session.execute(
            select(CustomerCatalog).where(CustomerCatalog.id == customer_id, CustomerCatalog.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def list_customers_by_ids(self, customer_ids: Sequence[uuid.UUID]) -> list[CustomerCatalog]:
        if not customer_ids:
            return []
        rows = await self.session.scalars(
            select(CustomerCatalog).where(
                CustomerCatalog.id.in_(customer_ids),
                CustomerCatalog.is_deleted.is_(False),
            )
        )
        return list(rows.all())

    async def get_salesperson(self, salesperson_id: uuid.UUID) -> Salesperson | None:
        result = await self.session.execute(
            select(Salesperson).where(Salesperson.id == salesperson_id, Salesperson.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def list_salespeople_by_ids(self, salesperson_ids: Sequence[uuid.UUID]) -> list[Salesperson]:
        if not salesperson_ids:
            return []
        rows = await self.session.scalars(
            select(Salesperson).where(
                Salesperson.id.in_(salesperson_ids),
                Salesperson.is_deleted.is_(False),
            )
        )
        return list(rows.all())

    async def list_products(self) -> list[ProductCatalog]:
        rows = await self.session.scalars(select(ProductCatalog).where(ProductCatalog.is_deleted.is_(False)))
        return list(rows.all())

    async def list_customers(self) -> list[CustomerCatalog]:
        rows = await self.session.scalars(select(CustomerCatalog).where(CustomerCatalog.is_deleted.is_(False)))
        return list(rows.all())

    async def list_salespeople(self) -> list[Salesperson]:
        rows = await self.session.scalars(select(Salesperson).where(Salesperson.is_deleted.is_(False)))
        return list(rows.all())

    # ── 结账库存快照（M3） ──────────────────────────────────────────────

    async def list_snapshots(
        self,
        *,
        plan_month: str | None,
        product_id: uuid.UUID | None,
        page: int,
        page_size: int,
    ) -> tuple[list[SalesStockSnapshot], int]:
        stmt = select(SalesStockSnapshot).where(SalesStockSnapshot.is_deleted.is_(False))
        if plan_month:
            stmt = stmt.where(SalesStockSnapshot.plan_month == plan_month)
        if product_id:
            stmt = stmt.where(SalesStockSnapshot.product_id == product_id)
        return await self._paginate(
            stmt, [SalesStockSnapshot.plan_month.desc(), SalesStockSnapshot.created_at], page, page_size
        )

    async def get_snapshot(self, snapshot_id: uuid.UUID) -> SalesStockSnapshot | None:
        result = await self.session.execute(
            select(SalesStockSnapshot).where(
                SalesStockSnapshot.id == snapshot_id, SalesStockSnapshot.is_deleted.is_(False)
            )
        )
        return result.scalar_one_or_none()

    async def find_snapshot(self, plan_month: str, product_id: uuid.UUID, standard: str) -> SalesStockSnapshot | None:
        result = await self.session.execute(
            select(SalesStockSnapshot).where(
                SalesStockSnapshot.plan_month == plan_month,
                SalesStockSnapshot.product_id == product_id,
                SalesStockSnapshot.standard == standard,
                SalesStockSnapshot.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    async def list_snapshots_by_month(self, plan_month: str | None) -> list[SalesStockSnapshot]:
        stmt = select(SalesStockSnapshot).where(SalesStockSnapshot.is_deleted.is_(False))
        if plan_month:
            stmt = stmt.where(SalesStockSnapshot.plan_month == plan_month)
        rows = await self.session.scalars(stmt)
        return list(rows.all())

    async def list_snapshots_by_batch(self, batch_id: str) -> list[SalesStockSnapshot]:
        rows = await self.session.scalars(
            select(SalesStockSnapshot).where(
                SalesStockSnapshot.import_batch_id == batch_id, SalesStockSnapshot.is_deleted.is_(False)
            )
        )
        return list(rows.all())

    # ── 发货 / 开票记录（M3） ───────────────────────────────────────────

    async def list_shipments_by_batch(self, batch_id: str) -> list[ShipmentRecord]:
        rows = await self.session.scalars(
            select(ShipmentRecord).where(
                ShipmentRecord.import_batch_id == batch_id, ShipmentRecord.is_deleted.is_(False)
            )
        )
        return list(rows.all())

    async def list_invoices_by_batch(self, batch_id: str) -> list[InvoiceRecord]:
        rows = await self.session.scalars(
            select(InvoiceRecord).where(InvoiceRecord.import_batch_id == batch_id, InvoiceRecord.is_deleted.is_(False))
        )
        return list(rows.all())

    async def sum_shipments_by_scope(self, start: date, end: date) -> dict[tuple[uuid.UUID, str], Decimal]:
        rows = await self.session.execute(
            select(ShipmentRecord.product_id, ShipmentRecord.standard, func.sum(ShipmentRecord.shipped_qty_kg))
            .where(
                ShipmentRecord.is_deleted.is_(False),
                ShipmentRecord.shipped_date >= start,
                ShipmentRecord.shipped_date <= end,
            )
            .group_by(ShipmentRecord.product_id, ShipmentRecord.standard)
        )
        return {(row[0], row[1]): Decimal(row[2]) for row in rows.all() if row[2] is not None}

    async def sum_shipments_by_customer_scope(
        self, start: date, end: date
    ) -> dict[tuple[uuid.UUID, uuid.UUID, str], Decimal]:
        rows = await self.session.execute(
            select(
                ShipmentRecord.customer_id,
                ShipmentRecord.product_id,
                ShipmentRecord.standard,
                func.sum(ShipmentRecord.shipped_qty_kg),
            )
            .where(
                ShipmentRecord.is_deleted.is_(False),
                ShipmentRecord.shipped_date >= start,
                ShipmentRecord.shipped_date <= end,
            )
            .group_by(ShipmentRecord.customer_id, ShipmentRecord.product_id, ShipmentRecord.standard)
        )
        return {(row[0], row[1], row[2]): Decimal(row[3]) for row in rows.all() if row[3] is not None}

    async def sum_invoices_by_scope(self, start: date, end: date) -> dict[tuple[uuid.UUID, str], Decimal]:
        rows = await self.session.execute(
            select(InvoiceRecord.product_id, InvoiceRecord.standard, func.sum(InvoiceRecord.invoiced_qty_kg))
            .where(
                InvoiceRecord.is_deleted.is_(False),
                InvoiceRecord.invoice_date >= start,
                InvoiceRecord.invoice_date <= end,
            )
            .group_by(InvoiceRecord.product_id, InvoiceRecord.standard)
        )
        return {(row[0], row[1]): Decimal(row[2]) for row in rows.all() if row[2] is not None}

    # ── 生产下达量（只读聚合，M3） ──────────────────────────────────────

    async def production_capacity_by_product(self, plan_month: str | None = None) -> dict[uuid.UUID, Decimal]:
        """同月已批准 / 执行中生产计划的量产/正式行按产品汇总下达量（KG）。"""
        stmt = (
            select(
                PlanLine.product_id,
                func.sum(func.coalesce(PlanCell.batch_count, 0) * PlanLine.batch_size_kg),
            )
            .join(ProductionPlan, PlanLine.plan_id == ProductionPlan.id)
            .outerjoin(
                PlanCell,
                (PlanCell.line_id == PlanLine.id) & (PlanCell.is_deleted.is_(False)),
            )
            .where(
                ProductionPlan.status.in_([str(PlanStatus.APPROVED), str(PlanStatus.EXECUTING)]),
                ProductionPlan.is_deleted.is_(False),
                PlanLine.is_deleted.is_(False),
                PlanLine.plan_nature.in_(sorted(DELIVERY_NATURES)),
            )
            .group_by(PlanLine.product_id)
        )
        if plan_month:
            stmt = stmt.where(ProductionPlan.plan_month == plan_month)
        rows = await self.session.execute(stmt)
        return {row[0]: Decimal(row[1]) for row in rows.all() if row[1] is not None}

    # ── 缺口清单（M3） ──────────────────────────────────────────────────

    async def list_gap_items(
        self,
        *,
        plan_id: uuid.UUID | None,
        plan_month: str | None,
        status: str | None,
    ) -> list[tuple[PlanGapItem, SalesPlan]]:
        stmt = (
            select(PlanGapItem, SalesPlan)
            .join(SalesPlan, PlanGapItem.sales_plan_id == SalesPlan.id)
            .where(PlanGapItem.is_deleted.is_(False), SalesPlan.is_deleted.is_(False))
            .order_by(SalesPlan.plan_month.desc(), SalesPlan.plan_no, PlanGapItem.created_at)
        )
        if plan_id is not None:
            stmt = stmt.where(PlanGapItem.sales_plan_id == plan_id)
        if plan_month:
            stmt = stmt.where(SalesPlan.plan_month == plan_month)
        if status:
            stmt = stmt.where(PlanGapItem.status == status)
        result = await self.session.execute(stmt)
        return [(row[0], row[1]) for row in result.all()]

    async def get_gap_item(self, gap_id: uuid.UUID) -> PlanGapItem | None:
        result = await self.session.execute(
            select(PlanGapItem).where(PlanGapItem.id == gap_id, PlanGapItem.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def find_gap_item(self, sales_plan_id: uuid.UUID, product_id: uuid.UUID, standard: str) -> PlanGapItem | None:
        result = await self.session.execute(
            select(PlanGapItem).where(
                PlanGapItem.sales_plan_id == sales_plan_id,
                PlanGapItem.product_id == product_id,
                PlanGapItem.standard == standard,
                PlanGapItem.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    # ── 跨计划查询（M3：回填 / 分析 / 缺口同步） ─────────────────────────

    async def list_sales_plans_by_month(self, plan_month: str | None = None) -> list[SalesPlan]:
        stmt = select(SalesPlan).where(SalesPlan.is_deleted.is_(False))
        if plan_month:
            stmt = stmt.where(SalesPlan.plan_month == plan_month)
        stmt = stmt.order_by(SalesPlan.plan_month.desc(), SalesPlan.plan_no)
        rows = await self.session.scalars(stmt)
        return list(rows.all())

    async def list_lines_by_month(self, plan_month: str) -> list[SalesPlanLine]:
        rows = await self.session.scalars(
            select(SalesPlanLine)
            .join(SalesPlan, SalesPlanLine.plan_id == SalesPlan.id)
            .where(
                SalesPlan.plan_month == plan_month,
                SalesPlan.is_deleted.is_(False),
                SalesPlan.status != "superseded",
                SalesPlanLine.is_deleted.is_(False),
            )
            .order_by(SalesPlanLine.created_at, SalesPlanLine.id)
        )
        return list(rows.all())

    async def list_summaries_by_month(self, plan_month: str | None = None) -> list[tuple[SalesPlanSummary, SalesPlan]]:
        stmt = (
            select(SalesPlanSummary, SalesPlan)
            .join(SalesPlan, SalesPlanSummary.plan_id == SalesPlan.id)
            .where(SalesPlanSummary.is_deleted.is_(False), SalesPlan.is_deleted.is_(False))
        )
        if plan_month:
            stmt = stmt.where(SalesPlan.plan_month == plan_month)
        stmt = stmt.where(SalesPlan.status != "superseded")
        result = await self.session.execute(stmt)
        return [(row[0], row[1]) for row in result.all()]

    async def list_lines_detail_by_month(self, plan_month: str | None = None) -> list[SalesPlanLine]:
        stmt = (
            select(SalesPlanLine)
            .join(SalesPlan, SalesPlanLine.plan_id == SalesPlan.id)
            .where(
                SalesPlanLine.is_deleted.is_(False),
                SalesPlan.is_deleted.is_(False),
                SalesPlan.status != "superseded",
            )
        )
        if plan_month:
            stmt = stmt.where(SalesPlan.plan_month == plan_month)
        rows = await self.session.scalars(stmt)
        return list(rows.all())
