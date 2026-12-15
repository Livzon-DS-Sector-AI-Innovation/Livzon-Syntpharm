"""销售计划仓储层（M2）。

只做查询，写入由 service 完成（与 plan / master_data 先例一致）。软删除行一律排除。
主数据（产品 / 客户 / 业务员）只读查询在本文件内完成，避免 sales_plan 子包
import master_data 的 service / repository。
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from typing import Any

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.production.master_data.models import (
    CustomerCatalog,
    ProductCatalog,
    Salesperson,
)
from app.modules.production.sales_plan.models import (
    SalesDeliveryChange,
    SalesPlan,
    SalesPlanLine,
    SalesPlanSummary,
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
                SalesPlan.plan_month <= max_plan_month,
            )
            .order_by(SalesPlan.plan_month, SalesPlan.plan_no, SalesPlanLine.created_at)
        )
        if plan_id is not None:
            stmt = stmt.where(SalesPlanLine.plan_id == plan_id)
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
