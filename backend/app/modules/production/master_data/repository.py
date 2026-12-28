"""生产计划主数据仓储层（M0）。

只做查询与唯一性预检；软删除行一律排除。
"""

from __future__ import annotations

import uuid
from datetime import date
from typing import Any

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.production.master_data.models import (
    CustomerCatalog,
    PlanStep,
    PlanStepLink,
    PlanWorkshop,
    PlanWorkshopStep,
    ProductCatalog,
    Salesperson,
    StepBatchSize,
)
from app.modules.production.sales_plan.models import (
    PlanGapItem,
    SalesPlanLine,
    SalesPlanSummary,
    SalesStockSnapshot,
)


class MasterDataRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ── 通用 ────────────────────────────────────────────────────────────

    async def _list(
        self,
        stmt: Select[Any],
        order_by: list[Any],
        page: int,
        page_size: int,
    ) -> tuple[list[Any], int]:
        total = int(await self.session.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        rows = await self.session.scalars(stmt.order_by(*order_by).offset((page - 1) * page_size).limit(page_size))
        return list(rows.all()), total

    # ── 车间 ────────────────────────────────────────────────────────────

    async def list_workshops(
        self,
        *,
        keyword: str | None,
        block: str | None,
        is_active: bool | None,
        page: int,
        page_size: int,
    ) -> tuple[list[PlanWorkshop], int]:
        stmt = select(PlanWorkshop).where(PlanWorkshop.is_deleted.is_(False))
        if keyword:
            like = f"%{keyword}%"
            stmt = stmt.where(PlanWorkshop.code.ilike(like) | PlanWorkshop.name.ilike(like))
        if block:
            stmt = stmt.where(PlanWorkshop.block == block)
        if is_active is not None:
            stmt = stmt.where(PlanWorkshop.is_active.is_(is_active))
        return await self._list(stmt, [PlanWorkshop.sort_order, PlanWorkshop.code], page, page_size)

    async def get_workshop(self, workshop_id: uuid.UUID) -> PlanWorkshop | None:
        result = await self.session.execute(
            select(PlanWorkshop).where(PlanWorkshop.id == workshop_id, PlanWorkshop.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def get_workshop_by_code(self, code: str) -> PlanWorkshop | None:
        result = await self.session.execute(
            select(PlanWorkshop).where(PlanWorkshop.code == code, PlanWorkshop.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    # ── 工序 ────────────────────────────────────────────────────────────

    async def list_steps(
        self,
        *,
        keyword: str | None,
        product_id: uuid.UUID | None,
        step_type: str | None,
        is_active: bool | None,
        page: int,
        page_size: int,
    ) -> tuple[list[PlanStep], int]:
        stmt = select(PlanStep).where(PlanStep.is_deleted.is_(False))
        if keyword:
            like = f"%{keyword}%"
            stmt = stmt.where(PlanStep.code.ilike(like) | PlanStep.name.ilike(like))
        if product_id is not None:
            stmt = stmt.where(PlanStep.product_id == product_id)
        if step_type:
            stmt = stmt.where(PlanStep.step_type == step_type)
        if is_active is not None:
            stmt = stmt.where(PlanStep.is_active.is_(is_active))
        return await self._list(stmt, [PlanStep.code], page, page_size)

    async def get_step(self, step_id: uuid.UUID) -> PlanStep | None:
        result = await self.session.execute(
            select(PlanStep).where(PlanStep.id == step_id, PlanStep.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def get_step_by_code(self, code: str) -> PlanStep | None:
        result = await self.session.execute(
            select(PlanStep).where(PlanStep.code == code, PlanStep.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    # ── 车间可用工序 ────────────────────────────────────────────────────

    async def list_workshop_steps(
        self,
        *,
        workshop_id: uuid.UUID | None,
        step_id: uuid.UUID | None,
        page: int,
        page_size: int,
    ) -> tuple[list[PlanWorkshopStep], int]:
        stmt = select(PlanWorkshopStep).where(PlanWorkshopStep.is_deleted.is_(False))
        if workshop_id is not None:
            stmt = stmt.where(PlanWorkshopStep.workshop_id == workshop_id)
        if step_id is not None:
            stmt = stmt.where(PlanWorkshopStep.step_id == step_id)
        return await self._list(stmt, [PlanWorkshopStep.created_at], page, page_size)

    async def get_workshop_step(self, link_id: uuid.UUID) -> PlanWorkshopStep | None:
        result = await self.session.execute(
            select(PlanWorkshopStep).where(
                PlanWorkshopStep.id == link_id,
                PlanWorkshopStep.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    async def find_workshop_step(
        self,
        workshop_id: uuid.UUID,
        step_id: uuid.UUID,
    ) -> PlanWorkshopStep | None:
        result = await self.session.execute(
            select(PlanWorkshopStep).where(
                PlanWorkshopStep.workshop_id == workshop_id,
                PlanWorkshopStep.step_id == step_id,
                PlanWorkshopStep.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    # ── 工序链 ──────────────────────────────────────────────────────────

    async def list_step_links(
        self,
        *,
        upstream_step_id: uuid.UUID | None,
        downstream_step_id: uuid.UUID | None,
        page: int,
        page_size: int,
    ) -> tuple[list[PlanStepLink], int]:
        stmt = select(PlanStepLink).where(PlanStepLink.is_deleted.is_(False))
        if upstream_step_id is not None:
            stmt = stmt.where(PlanStepLink.upstream_step_id == upstream_step_id)
        if downstream_step_id is not None:
            stmt = stmt.where(PlanStepLink.downstream_step_id == downstream_step_id)
        return await self._list(stmt, [PlanStepLink.created_at], page, page_size)

    async def get_step_link(self, link_id: uuid.UUID) -> PlanStepLink | None:
        result = await self.session.execute(
            select(PlanStepLink).where(PlanStepLink.id == link_id, PlanStepLink.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def find_step_link(
        self,
        upstream_step_id: uuid.UUID,
        downstream_step_id: uuid.UUID,
    ) -> PlanStepLink | None:
        result = await self.session.execute(
            select(PlanStepLink).where(
                PlanStepLink.upstream_step_id == upstream_step_id,
                PlanStepLink.downstream_step_id == downstream_step_id,
                PlanStepLink.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    # ── 产品档案 ────────────────────────────────────────────────────────

    async def list_products(
        self,
        *,
        keyword: str | None,
        standard: str | None,
        product_type: str | None,
        block: str | None,
        is_active: bool | None,
        page: int,
        page_size: int,
    ) -> tuple[list[ProductCatalog], int]:
        stmt = select(ProductCatalog).where(ProductCatalog.is_deleted.is_(False))
        if keyword:
            like = f"%{keyword}%"
            stmt = stmt.where(ProductCatalog.code.ilike(like) | ProductCatalog.name.ilike(like))
        if standard:
            stmt = stmt.where(ProductCatalog.standard == standard)
        if product_type:
            stmt = stmt.where(ProductCatalog.product_type == product_type)
        if block:
            stmt = stmt.where(ProductCatalog.block == block)
        if is_active is not None:
            stmt = stmt.where(ProductCatalog.is_active.is_(is_active))
        return await self._list(stmt, [ProductCatalog.code], page, page_size)

    async def get_product(self, product_id: uuid.UUID) -> ProductCatalog | None:
        result = await self.session.execute(
            select(ProductCatalog).where(ProductCatalog.id == product_id, ProductCatalog.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def get_product_by_code(self, code: str) -> ProductCatalog | None:
        result = await self.session.execute(
            select(ProductCatalog).where(ProductCatalog.code == code, ProductCatalog.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def get_product_by_name_standard(self, name: str, standard: str) -> ProductCatalog | None:
        result = await self.session.execute(
            select(ProductCatalog).where(
                ProductCatalog.name == name,
                ProductCatalog.standard == standard,
                ProductCatalog.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    # ── 客户 ────────────────────────────────────────────────────────────

    async def list_customers(
        self,
        *,
        keyword: str | None,
        customer_type: str | None,
        is_active: bool | None,
        page: int,
        page_size: int,
    ) -> tuple[list[CustomerCatalog], int]:
        stmt = select(CustomerCatalog).where(CustomerCatalog.is_deleted.is_(False))
        if keyword:
            like = f"%{keyword}%"
            stmt = stmt.where(CustomerCatalog.code.ilike(like) | CustomerCatalog.name.ilike(like))
        if customer_type:
            stmt = stmt.where(CustomerCatalog.customer_type == customer_type)
        if is_active is not None:
            stmt = stmt.where(CustomerCatalog.is_active.is_(is_active))
        return await self._list(stmt, [CustomerCatalog.code], page, page_size)

    async def get_customer(self, customer_id: uuid.UUID) -> CustomerCatalog | None:
        result = await self.session.execute(
            select(CustomerCatalog).where(
                CustomerCatalog.id == customer_id,
                CustomerCatalog.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    async def get_customer_by_code(self, code: str) -> CustomerCatalog | None:
        result = await self.session.execute(
            select(CustomerCatalog).where(CustomerCatalog.code == code, CustomerCatalog.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    # ── 业务员 ──────────────────────────────────────────────────────────

    async def list_salespeople(
        self,
        *,
        keyword: str | None,
        is_external: bool | None,
        is_active: bool | None,
        page: int,
        page_size: int,
    ) -> tuple[list[Salesperson], int]:
        stmt = select(Salesperson).where(Salesperson.is_deleted.is_(False))
        if keyword:
            stmt = stmt.where(Salesperson.name.ilike(f"%{keyword}%"))
        if is_external is not None:
            stmt = stmt.where(Salesperson.is_external.is_(is_external))
        if is_active is not None:
            stmt = stmt.where(Salesperson.is_active.is_(is_active))
        return await self._list(stmt, [Salesperson.name], page, page_size)

    async def get_salesperson(self, salesperson_id: uuid.UUID) -> Salesperson | None:
        result = await self.session.execute(
            select(Salesperson).where(Salesperson.id == salesperson_id, Salesperson.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def get_salesperson_by_name(self, name: str) -> Salesperson | None:
        result = await self.session.execute(
            select(Salesperson).where(Salesperson.name == name, Salesperson.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    # ── 批量与日批上限 ──────────────────────────────────────────────────

    async def list_batch_sizes(
        self,
        *,
        workshop_id: uuid.UUID | None,
        step_id: uuid.UUID | None,
        status: str | None,
        page: int,
        page_size: int,
    ) -> tuple[list[StepBatchSize], int]:
        stmt = select(StepBatchSize).where(StepBatchSize.is_deleted.is_(False))
        if workshop_id is not None:
            stmt = stmt.where(StepBatchSize.workshop_id == workshop_id)
        if step_id is not None:
            stmt = stmt.where(StepBatchSize.step_id == step_id)
        if status:
            stmt = stmt.where(StepBatchSize.status == status)
        return await self._list(
            stmt,
            [StepBatchSize.effective_from.desc(), StepBatchSize.created_at],
            page,
            page_size,
        )

    async def get_batch_size(self, batch_size_id: uuid.UUID) -> StepBatchSize | None:
        result = await self.session.execute(
            select(StepBatchSize).where(
                StepBatchSize.id == batch_size_id,
                StepBatchSize.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    async def find_batch_size(
        self,
        *,
        workshop_id: uuid.UUID,
        step_id: uuid.UUID,
        equipment_code: str | None,
        effective_from: date,
    ) -> StepBatchSize | None:
        stmt = select(StepBatchSize).where(
            StepBatchSize.workshop_id == workshop_id,
            StepBatchSize.step_id == step_id,
            StepBatchSize.effective_from == effective_from,
            StepBatchSize.is_deleted.is_(False),
        )
        if equipment_code is None:
            stmt = stmt.where(StepBatchSize.equipment_code.is_(None))
        else:
            stmt = stmt.where(StepBatchSize.equipment_code == equipment_code)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    # ── 删除前引用检查 ──────────────────────────────────────────────────

    async def _count(self, stmt: Select[Any]) -> int:
        return int(await self.session.scalar(select(func.count()).select_from(stmt.subquery())) or 0)

    async def count_workshop_refs(self, workshop_id: uuid.UUID) -> int:
        """车间被「车间可用工序」与「批量配置」引用的条数。"""
        step_refs = await self._count(
            select(PlanWorkshopStep.id).where(
                PlanWorkshopStep.workshop_id == workshop_id,
                PlanWorkshopStep.is_deleted.is_(False),
            )
        )
        batch_refs = await self._count(
            select(StepBatchSize.id).where(
                StepBatchSize.workshop_id == workshop_id,
                StepBatchSize.is_deleted.is_(False),
            )
        )
        return step_refs + batch_refs

    async def count_product_refs(self, product_id: uuid.UUID) -> int:
        """产品档案被工序引用的条数。"""
        return await self._count(
            select(PlanStep.id).where(
                PlanStep.product_id == product_id,
                PlanStep.is_deleted.is_(False),
            )
        )

    async def count_step_refs(self, step_id: uuid.UUID) -> int:
        """工序被「车间可用工序」「工序链」「批量配置」引用的条数。"""
        workshop_refs = await self._count(
            select(PlanWorkshopStep.id).where(
                PlanWorkshopStep.step_id == step_id,
                PlanWorkshopStep.is_deleted.is_(False),
            )
        )
        link_refs = await self._count(
            select(PlanStepLink.id).where(
                (PlanStepLink.upstream_step_id == step_id) | (PlanStepLink.downstream_step_id == step_id),
                PlanStepLink.is_deleted.is_(False),
            )
        )
        batch_refs = await self._count(
            select(StepBatchSize.id).where(
                StepBatchSize.step_id == step_id,
                StepBatchSize.is_deleted.is_(False),
            )
        )
        return workshop_refs + link_refs + batch_refs

    async def count_product_sales_refs(self, product_id: uuid.UUID) -> int:
        """产品在销售计划明细 / 汇总 / 库存快照 / 缺口清单中的引用条数。"""
        line_refs = await self._count(
            select(SalesPlanLine.id).where(
                SalesPlanLine.product_id == product_id,
                SalesPlanLine.is_deleted.is_(False),
            )
        )
        summary_refs = await self._count(
            select(SalesPlanSummary.id).where(
                SalesPlanSummary.product_id == product_id,
                SalesPlanSummary.is_deleted.is_(False),
            )
        )
        snapshot_refs = await self._count(
            select(SalesStockSnapshot.id).where(
                SalesStockSnapshot.product_id == product_id,
                SalesStockSnapshot.is_deleted.is_(False),
            )
        )
        gap_refs = await self._count(
            select(PlanGapItem.id).where(
                PlanGapItem.product_id == product_id,
                PlanGapItem.is_deleted.is_(False),
            )
        )
        return line_refs + summary_refs + snapshot_refs + gap_refs

    async def count_customer_sales_refs(self, customer_id: uuid.UUID) -> int:
        """客户在销售计划明细中的引用条数。"""
        return await self._count(
            select(SalesPlanLine.id).where(
                SalesPlanLine.customer_id == customer_id,
                SalesPlanLine.is_deleted.is_(False),
            )
        )

    async def count_salesperson_sales_refs(self, salesperson_id: uuid.UUID) -> int:
        """业务员在销售计划明细中的引用条数。"""
        return await self._count(
            select(SalesPlanLine.id).where(
                SalesPlanLine.salesperson_id == salesperson_id,
                SalesPlanLine.is_deleted.is_(False),
            )
        )
