"""生产计划矩阵仓储层（M1）。

只做查询，写入由 service 完成（与 master_data 先例一致）。软删除行一律排除。
主数据（车间 / 工序 / 批量）只读查询本文件内完成，避免 plan 子包 import
master_data 的 service / repository。
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import Select, and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.production.master_data.models import (
    PlanStep,
    PlanStepLink,
    PlanWorkshop,
    PlanWorkshopStep,
    ProductCatalog,
    StepBatchSize,
)
from app.modules.production.models import PlanStatus, ProductionPlan
from app.modules.production.plan.models import (
    PlanCell,
    PlanChangeLog,
    PlanEvent,
    PlanLine,
    PlanOutsourceRecord,
)
from app.modules.production.sales_plan.models import SalesPlan, SalesPlanLine

# 跨计划事件只认有效计划：已取消 / 已被替代的计划不再占产
_INACTIVE_PLAN_STATUSES = (str(PlanStatus.CANCELLED), str(PlanStatus.SUPERSEDED))


class PlanRepository:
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
    ) -> tuple[list[ProductionPlan], int]:
        stmt = select(ProductionPlan).where(ProductionPlan.is_deleted.is_(False))
        if keyword:
            like = f"%{keyword}%"
            stmt = stmt.where(ProductionPlan.plan_no.ilike(like) | ProductionPlan.plan_name.ilike(like))
        if status:
            stmt = stmt.where(ProductionPlan.status == status)
        if plan_month:
            stmt = stmt.where(ProductionPlan.plan_month == plan_month)
        return await self._paginate(
            stmt,
            [ProductionPlan.period_start.desc(), ProductionPlan.plan_no.desc()],
            page,
            page_size,
        )

    async def get_plan(self, plan_id: uuid.UUID) -> ProductionPlan | None:
        result = await self.session.execute(
            select(ProductionPlan).where(ProductionPlan.id == plan_id, ProductionPlan.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def get_previous_locked_plan(self, plan_month: str) -> ProductionPlan | None:
        stmt = (
            select(ProductionPlan)
            .where(
                ProductionPlan.is_deleted.is_(False),
                ProductionPlan.plan_month == plan_month,
                ProductionPlan.is_locked.is_(True),
                ProductionPlan.status.notin_((str(PlanStatus.CANCELLED), str(PlanStatus.SUPERSEDED))),
            )
            .order_by(ProductionPlan.period_end.desc(), ProductionPlan.created_at.desc())
        )
        result = await self.session.execute(stmt)
        return result.scalars().first()

    async def find_approved_batch_size(self, workshop_id: uuid.UUID, step_id: uuid.UUID) -> StepBatchSize | None:
        rows = await self.session.scalars(
            select(StepBatchSize)
            .where(
                StepBatchSize.is_deleted.is_(False),
                StepBatchSize.workshop_id == workshop_id,
                StepBatchSize.step_id == step_id,
                StepBatchSize.status == "approved",
            )
            .order_by(StepBatchSize.effective_from.desc())
        )
        return rows.first()

    async def get_plan_by_no(self, plan_no: str) -> ProductionPlan | None:
        result = await self.session.execute(
            select(ProductionPlan).where(
                ProductionPlan.plan_no == plan_no,
                ProductionPlan.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    async def list_plan_nos_by_prefix(self, prefix: str) -> list[str]:
        """按前缀列已用计划编号；含软删除行（库上 plan_no 唯一约束不区分删除状态，避免生成已占号）。"""
        rows = await self.session.scalars(
            select(ProductionPlan.plan_no).where(ProductionPlan.plan_no.like(f"{prefix}%"))
        )
        return list(rows.all())

    # ── 计划行 ──────────────────────────────────────────────────────────

    async def list_lines(self, plan_id: uuid.UUID) -> list[PlanLine]:
        rows = await self.session.scalars(
            select(PlanLine)
            .where(PlanLine.plan_id == plan_id, PlanLine.is_deleted.is_(False))
            .order_by(PlanLine.sort_order, PlanLine.created_at)
        )
        return list(rows.all())

    async def get_line(self, line_id: uuid.UUID) -> PlanLine | None:
        result = await self.session.execute(
            select(PlanLine).where(PlanLine.id == line_id, PlanLine.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def find_line(
        self,
        plan_id: uuid.UUID,
        workshop_id: uuid.UUID,
        step_id: uuid.UUID,
    ) -> PlanLine | None:
        result = await self.session.execute(
            select(PlanLine).where(
                PlanLine.plan_id == plan_id,
                PlanLine.workshop_id == workshop_id,
                PlanLine.step_id == step_id,
                PlanLine.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    # ── 日单元格 ────────────────────────────────────────────────────────

    async def list_cells(self, line_id: uuid.UUID) -> list[PlanCell]:
        rows = await self.session.scalars(
            select(PlanCell)
            .where(PlanCell.line_id == line_id, PlanCell.is_deleted.is_(False))
            .order_by(PlanCell.plan_date)
        )
        return list(rows.all())

    async def list_cells_for_lines(self, line_ids: Sequence[uuid.UUID]) -> list[PlanCell]:
        if not line_ids:
            return []
        rows = await self.session.scalars(
            select(PlanCell)
            .where(PlanCell.line_id.in_(line_ids), PlanCell.is_deleted.is_(False))
            .order_by(PlanCell.plan_date)
        )
        return list(rows.all())

    async def get_cell(self, line_id: uuid.UUID, plan_date: date) -> PlanCell | None:
        result = await self.session.execute(
            select(PlanCell).where(
                PlanCell.line_id == line_id,
                PlanCell.plan_date == plan_date,
                PlanCell.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    # ── 占产事件 ────────────────────────────────────────────────────────

    async def list_events(self, line_id: uuid.UUID) -> list[PlanEvent]:
        rows = await self.session.scalars(
            select(PlanEvent)
            .where(PlanEvent.line_id == line_id, PlanEvent.is_deleted.is_(False))
            .order_by(PlanEvent.start_date)
        )
        return list(rows.all())

    async def list_events_for_lines(self, line_ids: Sequence[uuid.UUID]) -> list[PlanEvent]:
        if not line_ids:
            return []
        rows = await self.session.scalars(
            select(PlanEvent)
            .where(PlanEvent.line_id.in_(line_ids), PlanEvent.is_deleted.is_(False))
            .order_by(PlanEvent.start_date)
        )
        return list(rows.all())

    async def get_event(self, event_id: uuid.UUID) -> PlanEvent | None:
        result = await self.session.execute(
            select(PlanEvent).where(PlanEvent.id == event_id, PlanEvent.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def list_events_for_scope(self, workshop_id: uuid.UUID, step_id: uuid.UUID) -> list[PlanEvent]:
        """同 (车间, 工序) 在有效计划（排除 cancelled / superseded）中的全部占产事件（含跨计划）。"""
        rows = await self.session.scalars(
            select(PlanEvent)
            .join(PlanLine, PlanEvent.line_id == PlanLine.id)
            .join(ProductionPlan, PlanLine.plan_id == ProductionPlan.id)
            .where(
                PlanLine.workshop_id == workshop_id,
                PlanLine.step_id == step_id,
                PlanEvent.is_deleted.is_(False),
                PlanLine.is_deleted.is_(False),
                ProductionPlan.is_deleted.is_(False),
                ProductionPlan.status.notin_(_INACTIVE_PLAN_STATUSES),
            )
            .order_by(PlanEvent.start_date)
        )
        return list(rows.all())

    async def list_cross_plan_events(
        self,
        scopes: Sequence[tuple[uuid.UUID, uuid.UUID]],
        start_date: date,
        end_date: date,
    ) -> list[tuple[PlanEvent, uuid.UUID, uuid.UUID]]:
        """跨计划查询：给定 (车间, 工序) 集合与日期窗口内、有效计划中的重叠占产事件。"""
        pairs = sorted(set(scopes))
        if not pairs:
            return []
        conditions = [
            and_(PlanLine.workshop_id == workshop_id, PlanLine.step_id == step_id) for workshop_id, step_id in pairs
        ]
        result = await self.session.execute(
            select(PlanEvent, PlanLine.workshop_id, PlanLine.step_id)
            .join(PlanLine, PlanEvent.line_id == PlanLine.id)
            .join(ProductionPlan, PlanLine.plan_id == ProductionPlan.id)
            .where(
                or_(*conditions),
                PlanEvent.is_deleted.is_(False),
                PlanLine.is_deleted.is_(False),
                ProductionPlan.is_deleted.is_(False),
                ProductionPlan.status.notin_(_INACTIVE_PLAN_STATUSES),
                PlanEvent.start_date <= end_date,
                PlanEvent.end_date >= start_date,
            )
            .order_by(PlanEvent.start_date)
        )
        return [(row[0], row[1], row[2]) for row in result.all()]

    # ── 委外 ────────────────────────────────────────────────────────────

    async def list_outsource(self, line_id: uuid.UUID) -> list[PlanOutsourceRecord]:
        rows = await self.session.scalars(
            select(PlanOutsourceRecord)
            .where(PlanOutsourceRecord.line_id == line_id, PlanOutsourceRecord.is_deleted.is_(False))
            .order_by(PlanOutsourceRecord.created_at)
        )
        return list(rows.all())

    async def get_outsource(self, record_id: uuid.UUID) -> PlanOutsourceRecord | None:
        result = await self.session.execute(
            select(PlanOutsourceRecord).where(
                PlanOutsourceRecord.id == record_id,
                PlanOutsourceRecord.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    # ── 变更留痕 ────────────────────────────────────────────────────────

    async def list_changes(self, plan_id: uuid.UUID) -> list[PlanChangeLog]:
        rows = await self.session.scalars(
            select(PlanChangeLog)
            .where(PlanChangeLog.plan_id == plan_id, PlanChangeLog.is_deleted.is_(False))
            .order_by(PlanChangeLog.created_at.desc())
        )
        return list(rows.all())

    async def get_change(self, change_id: uuid.UUID) -> PlanChangeLog | None:
        result = await self.session.execute(
            select(PlanChangeLog).where(
                PlanChangeLog.id == change_id,
                PlanChangeLog.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    # ── 主数据（只读，供校验与快照） ────────────────────────────────────

    async def list_workshops(self) -> list[PlanWorkshop]:
        rows = await self.session.scalars(
            select(PlanWorkshop)
            .where(PlanWorkshop.is_deleted.is_(False))
            .order_by(PlanWorkshop.sort_order, PlanWorkshop.code)
        )
        return list(rows.all())

    async def list_products(self) -> list[ProductCatalog]:
        rows = await self.session.scalars(
            select(ProductCatalog).where(ProductCatalog.is_deleted.is_(False)).order_by(ProductCatalog.code)
        )
        return list(rows.all())

    async def list_workshop_steps(self) -> list[PlanWorkshopStep]:
        rows = await self.session.scalars(select(PlanWorkshopStep).where(PlanWorkshopStep.is_deleted.is_(False)))
        return list(rows.all())

    async def list_steps(self) -> list[PlanStep]:
        rows = await self.session.scalars(
            select(PlanStep).where(PlanStep.is_deleted.is_(False)).order_by(PlanStep.code)
        )
        return list(rows.all())

    async def list_batch_sizes(self) -> list[StepBatchSize]:
        rows = await self.session.scalars(
            select(StepBatchSize)
            .where(StepBatchSize.is_deleted.is_(False))
            .order_by(StepBatchSize.effective_from.desc())
        )
        return list(rows.all())

    async def get_workshop(self, workshop_id: uuid.UUID) -> PlanWorkshop | None:
        result = await self.session.execute(
            select(PlanWorkshop).where(PlanWorkshop.id == workshop_id, PlanWorkshop.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def get_step(self, step_id: uuid.UUID) -> PlanStep | None:
        result = await self.session.execute(
            select(PlanStep).where(PlanStep.id == step_id, PlanStep.is_deleted.is_(False))
        )
        return result.scalar_one_or_none()

    async def get_step_batch_size(self, batch_size_id: uuid.UUID) -> StepBatchSize | None:
        result = await self.session.execute(
            select(StepBatchSize).where(
                StepBatchSize.id == batch_size_id,
                StepBatchSize.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    async def list_workshops_by_ids(self, workshop_ids: Sequence[uuid.UUID]) -> list[PlanWorkshop]:
        if not workshop_ids:
            return []
        rows = await self.session.scalars(
            select(PlanWorkshop).where(
                PlanWorkshop.id.in_(workshop_ids),
                PlanWorkshop.is_deleted.is_(False),
            )
        )
        return list(rows.all())

    async def list_steps_by_ids(self, step_ids: Sequence[uuid.UUID]) -> list[PlanStep]:
        if not step_ids:
            return []
        rows = await self.session.scalars(
            select(PlanStep).where(PlanStep.id.in_(step_ids), PlanStep.is_deleted.is_(False))
        )
        return list(rows.all())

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

    async def list_step_links(self, step_ids: Sequence[uuid.UUID]) -> list[PlanStepLink]:
        if not step_ids:
            return []
        rows = await self.session.scalars(
            select(PlanStepLink).where(
                (PlanStepLink.upstream_step_id.in_(step_ids)) | (PlanStepLink.downstream_step_id.in_(step_ids)),
                PlanStepLink.is_deleted.is_(False),
            )
        )
        return list(rows.all())

    async def get_step_link(self, upstream_step_id: uuid.UUID, downstream_step_id: uuid.UUID) -> PlanStepLink | None:
        result = await self.session.execute(
            select(PlanStepLink).where(
                PlanStepLink.upstream_step_id == upstream_step_id,
                PlanStepLink.downstream_step_id == downstream_step_id,
                PlanStepLink.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    async def list_step_batch_sizes(self, batch_size_ids: Sequence[uuid.UUID]) -> list[StepBatchSize]:
        if not batch_size_ids:
            return []
        rows = await self.session.scalars(
            select(StepBatchSize).where(
                StepBatchSize.id.in_(batch_size_ids),
                StepBatchSize.is_deleted.is_(False),
            )
        )
        return list(rows.all())

    # ── 销售需求（只读，M3 产销衔接） ────────────────────────────────────

    async def sales_demand_by_product(self, plan_month: str) -> dict[uuid.UUID, Decimal]:
        """同月已提交 / 已批准销售计划的明细需求按产品汇总（KG）。"""
        rows = await self.session.execute(
            select(SalesPlanLine.product_id, func.sum(SalesPlanLine.planned_qty_kg))
            .join(SalesPlan, SalesPlanLine.plan_id == SalesPlan.id)
            .where(
                SalesPlan.plan_month == plan_month,
                SalesPlan.status.in_(["submitted", "approved"]),
                SalesPlan.is_deleted.is_(False),
                SalesPlanLine.is_deleted.is_(False),
            )
            .group_by(SalesPlanLine.product_id)
        )
        return {row[0]: Decimal(row[1]) for row in rows.all() if row[1] is not None}

    async def sales_committed_products(self, plan_month: str) -> set[uuid.UUID]:
        """同月已排定交期（已定交期）的销售需求产品集合。"""
        rows = await self.session.scalars(
            select(SalesPlanLine.product_id)
            .join(SalesPlan, SalesPlanLine.plan_id == SalesPlan.id)
            .where(
                SalesPlan.plan_month == plan_month,
                SalesPlan.status.in_(["submitted", "approved"]),
                SalesPlan.is_deleted.is_(False),
                SalesPlanLine.is_deleted.is_(False),
                SalesPlanLine.delivery_date.is_not(None),
            )
            .distinct()
        )
        return set(rows.all())
