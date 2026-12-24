"""生产计划矩阵服务（M1）。

矩阵：行 = 车间 + 工序，列 = 逐日；当日产量 = ``batch_count × batch_size_kg``，
行合计 = Σ 当日产量（排除事件与备注），实际产量 = ``actual_batch_count × batch_size_kg``。
全部由服务端计算，前端不得自算。

周期双口径只切换视图区间、不改数据：``natural_month`` 取 ``plan_month`` 自然月，
``rolling_window`` 取 ``period_start..period_end``。
"""

from __future__ import annotations

import re
import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, DuplicateException, NotFoundException
from app.modules.production.models import PlanStatus, ProductionPlan
from app.modules.production.plan.models import (
    DELIVERY_NATURES,
    OutsourceStatus,
    PlanCell,
    PlanChangeLog,
    PlanEvent,
    PlanLine,
    PlanNature,
    PlanOutsourceRecord,
)
from app.modules.production.plan.repository import PlanRepository
from app.modules.production.plan.schemas import (
    PlanAchievementResponse,
    PlanAchievementRow,
    PlanActualsUpsert,
    PlanCellsUpsert,
    PlanChangeCreate,
    PlanEventCreate,
    PlanEventResponse,
    PlanEventUpdate,
    PlanHeadCreate,
    PlanHeadUpdate,
    PlanLineCreate,
    PlanLineUpdate,
    PlanMatrixCell,
    PlanMatrixLine,
    PlanMatrixPeriod,
    PlanMatrixResponse,
    PlanOutsourceCreate,
    PlanOutsourceUpdate,
    StepSummaryItem,
    StepSummaryResponse,
    StepSummaryWorkshop,
)
from app.modules.production.plan.validators import PlanValidator, is_valid_shortage_reason

_QUANT = Decimal("0.01")
_LOAD_QUANT = Decimal("0.0001")

_VALID_VIEWS = {"natural_month", "rolling_window"}

# 签批后不可直接编辑的状态
_LOCKED_STATUSES = {
    PlanStatus.APPROVED,
    PlanStatus.EXECUTING,
    PlanStatus.COMPLETED,
    PlanStatus.SUPERSEDED,
    PlanStatus.CANCELLED,
}


def _qty(value: Decimal) -> Decimal:
    return value.quantize(_QUANT, rounding=ROUND_HALF_UP)


def _date_range(start: date, end: date) -> list[date]:
    return [start + timedelta(days=offset) for offset in range((end - start).days + 1)]


def _month_bounds(month: str) -> tuple[date, date] | None:
    try:
        year, mon = int(month[:4]), int(month[5:7])
        start = date(year, mon, 1)
    except (ValueError, IndexError):
        return None
    end = date(year + (1 if mon == 12 else 0), 1 if mon == 12 else mon + 1, 1) - timedelta(days=1)
    return start, end


class PlanService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repository = PlanRepository(session)
        self.validator = PlanValidator(session)

    # ── 通用 ────────────────────────────────────────────────────────────

    @staticmethod
    def _ensure_editable(plan: ProductionPlan) -> None:
        if plan.is_locked or plan.status in _LOCKED_STATUSES:
            raise BadRequestException("计划已签批锁定，改动必须走变更单")

    @staticmethod
    def _resolve_plan_month(plan_month: str | None, period_start: date, period_end: date) -> str:
        """显式传入优先；未传时跨月归属周期结束月（如 10-28~11-27 归 2026-11），同月取开始月。"""
        if plan_month:
            return plan_month
        if period_start.strftime("%Y-%m") != period_end.strftime("%Y-%m"):
            return period_end.strftime("%Y-%m")
        return period_start.strftime("%Y-%m")

    @staticmethod
    def _ensure_in_period(plan: ProductionPlan, plan_dates: list[date]) -> None:
        """日期须落在 [period_start, period_end] 或 plan_month 对应自然月内（双视图同源可写）。"""
        bounds = _month_bounds(plan.plan_month) if plan.plan_month else None
        for plan_date in plan_dates:
            in_period = plan.period_start <= plan_date <= plan.period_end
            in_month = bounds is not None and bounds[0] <= plan_date <= bounds[1]
            if not (in_period or in_month):
                raise BadRequestException(f"日期 {plan_date.isoformat()} 不在计划周期内")

    async def get_plan_or_404(self, plan_id: uuid.UUID) -> ProductionPlan:
        plan = await self.repository.get_plan(plan_id)
        if plan is None:
            raise NotFoundException("生产计划", str(plan_id))
        return plan

    @staticmethod
    def default_plan_name(plan_month: str) -> str:
        matched = re.fullmatch(r"(\d{4})-(\d{2})", plan_month)
        if not matched:
            raise BadRequestException("计划月份格式须为 YYYY-MM")
        return f"{matched.group(1)}年{int(matched.group(2))}月生产计划"

    @staticmethod
    def previous_month(plan_month: str) -> str:
        matched = re.fullmatch(r"(\d{4})-(\d{2})", plan_month)
        if not matched or not 1 <= int(matched.group(2)) <= 12:
            raise BadRequestException("计划月份格式须为 YYYY-MM")
        year, month = int(matched.group(1)), int(matched.group(2))
        if month == 1:
            return f"{year - 1:04d}-12"
        return f"{year:04d}-{month - 1:02d}"

    async def get_previous_locked_reference(
        self, plan_month: str | None, period_start: date | None = None
    ) -> tuple[ProductionPlan, int] | None:
        month = plan_month or (period_start.strftime("%Y-%m") if period_start else None)
        if not month:
            return None
        previous = await self.repository.get_previous_locked_plan(self.previous_month(month))
        if previous is None:
            return None
        lines = await self.repository.list_lines(previous.id)
        return previous, len(lines)

    async def _copy_lines_from_previous_month(self, plan: ProductionPlan, plan_month: str) -> None:
        reference = await self.get_previous_locked_reference(plan_month)
        if reference is None:
            return
        source_plan, _ = reference
        source_lines = await self.repository.list_lines(source_plan.id)
        for source_line in source_lines:
            batch_size = await self.repository.get_step_batch_size(source_line.batch_size_id)
            if (
                batch_size is None
                or batch_size.status != "approved"
                or batch_size.workshop_id != source_line.workshop_id
                or batch_size.step_id != source_line.step_id
            ):
                batch_size = await self.repository.find_approved_batch_size(
                    source_line.workshop_id, source_line.step_id
                )
            if batch_size is None:
                continue
            try:
                await self.create_line(
                    plan.id,
                    PlanLineCreate(
                        workshop_id=source_line.workshop_id,
                        step_id=source_line.step_id,
                        batch_size_id=batch_size.id,
                        plan_nature=PlanNature(source_line.plan_nature),
                        sort_order=source_line.sort_order,
                    ),
                )
            except (BadRequestException, DuplicateException, NotFoundException):
                continue

    async def next_plan_no(self, plan_month: str) -> str:
        """按月份生成下一个计划编号：PRD-PLAN-YYYYMM-000 / -001 ..."""
        matched = re.fullmatch(r"(\d{4})-(\d{2})", plan_month)
        if not matched or not 1 <= int(matched.group(2)) <= 12:
            raise BadRequestException("计划月份格式须为 YYYY-MM")
        prefix = f"PRD-PLAN-{matched.group(1)}{matched.group(2)}-"
        existing = await self.repository.list_plan_nos_by_prefix(prefix)
        max_seq = -1
        for plan_no in existing:
            suffix = plan_no.removeprefix(prefix)
            if suffix.isdigit():
                max_seq = max(max_seq, int(suffix))
        return f"{prefix}{max_seq + 1:03d}"

    async def _get_line_or_404(self, line_id: uuid.UUID) -> PlanLine:
        line = await self.repository.get_line(line_id)
        if line is None:
            raise NotFoundException("计划行", str(line_id))
        return line

    async def _get_event_or_404(self, event_id: uuid.UUID) -> PlanEvent:
        event = await self.repository.get_event(event_id)
        if event is None:
            raise NotFoundException("占产事件", str(event_id))
        return event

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
        return await self.repository.list_plans(
            keyword=keyword,
            status=status,
            plan_month=plan_month,
            page=page,
            page_size=page_size,
        )

    async def create_plan(
        self,
        payload: PlanHeadCreate,
        *,
        user_id: uuid.UUID | None,
        user_name: str | None,
    ) -> ProductionPlan:
        if await self.repository.get_plan_by_no(payload.plan_no) is not None:
            raise DuplicateException("计划编号", payload.plan_no)

        plan = ProductionPlan(
            plan_no=payload.plan_no,
            plan_name=payload.plan_name,
            plan_type=payload.plan_type,
            plan_month=self._resolve_plan_month(payload.plan_month, payload.period_start, payload.period_end),
            status=PlanStatus.DRAFT,
            period_start=payload.period_start,
            period_end=payload.period_end,
            period_type=str(payload.period_type),
            version=1,
            notes=payload.notes,
            prepared_by=user_id,
            prepared_by_name=user_name,
            prepared_at=datetime.now(UTC),
            is_locked=False,
        )
        self.session.add(plan)
        await self.session.flush()
        await self.session.refresh(plan)
        if payload.copy_from_previous and plan.plan_month:
            await self._copy_lines_from_previous_month(plan, plan.plan_month)
        return plan

    async def update_plan(self, plan_id: uuid.UUID, payload: PlanHeadUpdate) -> ProductionPlan:
        plan = await self.get_plan_or_404(plan_id)
        self._ensure_editable(plan)

        start = payload.period_start if payload.period_start is not None else plan.period_start
        end = payload.period_end if payload.period_end is not None else plan.period_end
        if end < start:
            raise BadRequestException("周期结束不能早于周期开始")

        provided = payload.model_fields_set
        if "plan_name" in provided:
            plan.plan_name = payload.plan_name
        if "plan_type" in provided:
            plan.plan_type = payload.plan_type
        if "period_type" in provided and payload.period_type is not None:
            plan.period_type = str(payload.period_type)
        if "notes" in provided:
            plan.notes = payload.notes
        periods_changed = "period_start" in provided or "period_end" in provided
        plan.period_start = start
        plan.period_end = end
        if payload.plan_month is not None:
            plan.plan_month = payload.plan_month
        elif periods_changed:
            plan.plan_month = self._resolve_plan_month(None, start, end)
        await self.session.flush()
        await self.session.refresh(plan)
        return plan

    async def delete_plan(self, plan_id: uuid.UUID) -> ProductionPlan:
        plan = await self.get_plan_or_404(plan_id)
        self._ensure_editable(plan)
        plan.is_deleted = True
        await self.session.flush()
        await self.session.refresh(plan)
        return plan

    # ── 计划行 ──────────────────────────────────────────────────────────

    async def list_lines(self, plan_id: uuid.UUID) -> list[PlanLine]:
        await self.get_plan_or_404(plan_id)
        return await self.repository.list_lines(plan_id)

    async def create_line(self, plan_id: uuid.UUID, payload: PlanLineCreate) -> PlanLine:
        plan = await self.get_plan_or_404(plan_id)
        self._ensure_editable(plan)

        workshop = await self.repository.get_workshop(payload.workshop_id)
        if workshop is None:
            raise NotFoundException("车间", str(payload.workshop_id))
        if not workshop.is_active:
            raise BadRequestException("车间已停用，不能新增计划行")
        step = await self.repository.get_step(payload.step_id)
        if step is None:
            raise NotFoundException("工序", str(payload.step_id))
        if not step.is_active:
            raise BadRequestException("工序已停用，不能新增计划行")
        batch_size = await self.repository.get_step_batch_size(payload.batch_size_id)
        if batch_size is None:
            raise NotFoundException("批量配置", str(payload.batch_size_id))
        if batch_size.status != "approved":
            raise BadRequestException("批量配置未审批通过，不能用于计划行")
        if batch_size.workshop_id != payload.workshop_id or batch_size.step_id != payload.step_id:
            raise BadRequestException("批量配置与车间/工序不匹配")
        if await self.repository.find_line(plan_id, payload.workshop_id, payload.step_id) is not None:
            raise DuplicateException("计划行", f"{workshop.name} / {step.name}")

        line = PlanLine(
            plan_id=plan_id,
            workshop_id=payload.workshop_id,
            step_id=payload.step_id,
            product_id=step.product_id,
            batch_size_id=batch_size.id,
            batch_size_kg=batch_size.batch_size_kg,
            unit="KG",
            plan_nature=str(payload.plan_nature),
            zero_status=str(payload.zero_status) if payload.zero_status else None,
            row_note=payload.row_note,
            sort_order=payload.sort_order,
        )
        self.session.add(line)
        await self.session.flush()
        await self.session.refresh(line)
        return line

    async def update_line(self, line_id: uuid.UUID, payload: PlanLineUpdate) -> PlanLine:
        line = await self._get_line_or_404(line_id)
        plan = await self.get_plan_or_404(line.plan_id)
        self._ensure_editable(plan)

        provided = payload.model_fields_set
        if "plan_nature" in provided and payload.plan_nature is not None:
            line.plan_nature = str(payload.plan_nature)
        if "zero_status" in provided:
            line.zero_status = str(payload.zero_status) if payload.zero_status else None
        if "row_note" in provided:
            line.row_note = payload.row_note
        if "sort_order" in provided and payload.sort_order is not None:
            line.sort_order = payload.sort_order
        await self.session.flush()
        await self.session.refresh(line)
        return line

    async def delete_line(self, line_id: uuid.UUID) -> PlanLine:
        line = await self._get_line_or_404(line_id)
        plan = await self.get_plan_or_404(line.plan_id)
        self._ensure_editable(plan)
        line.is_deleted = True
        await self.session.flush()
        await self.session.refresh(line)
        return line

    # ── 日单元格 ────────────────────────────────────────────────────────

    async def list_cells(self, line_id: uuid.UUID) -> list[PlanCell]:
        await self._get_line_or_404(line_id)
        return await self.repository.list_cells(line_id)

    async def upsert_cells(self, line_id: uuid.UUID, payload: PlanCellsUpsert) -> list[PlanCell]:
        line = await self._get_line_or_404(line_id)
        plan = await self.get_plan_or_404(line.plan_id)
        self._ensure_editable(plan)
        self._ensure_in_period(plan, [item.plan_date for item in payload.cells])

        cells: list[PlanCell] = []
        for item in payload.cells:
            self.validator.ensure_batch_count_integer(item.batch_count)
            if item.batch_count:
                await self.validator.ensure_batches_within_limit(line, item.plan_date, item.batch_count)
                await self.validator.ensure_date_not_in_event(line_id, item.plan_date)
            cell = await self.repository.get_cell(line_id, item.plan_date)
            if cell is None:
                cell = PlanCell(line_id=line_id, plan_date=item.plan_date)
                self.session.add(cell)
            cell.batch_count = item.batch_count
            # 部分更新：只改调用方显式传入的字段，避免保存批数时把备注/欠产原因清空
            provided = item.model_fields_set
            if "note" in provided:
                cell.note = item.note
            if "shortage_reason" in provided:
                cell.shortage_reason = str(item.shortage_reason) if item.shortage_reason else None
            cells.append(cell)
        await self.session.flush()
        for cell in cells:
            await self.session.refresh(cell)
        return cells

    async def upsert_actuals(self, line_id: uuid.UUID, payload: PlanActualsUpsert) -> list[PlanCell]:
        """实际批数回写：执行期的车间填报，不受签批锁定限制。"""
        line = await self._get_line_or_404(line_id)
        plan = await self.get_plan_or_404(line.plan_id)
        self._ensure_in_period(plan, [item.plan_date for item in payload.actuals])

        cells: list[PlanCell] = []
        for item in payload.actuals:
            self.validator.ensure_batch_count_integer(item.actual_batch_count)
            cell = await self.repository.get_cell(line_id, item.plan_date)
            if cell is None:
                cell = PlanCell(line_id=line_id, plan_date=item.plan_date)
                self.session.add(cell)
            cell.actual_batch_count = item.actual_batch_count
            cell.shortage_reason = str(item.shortage_reason) if item.shortage_reason else None
            cells.append(cell)
        await self.session.flush()
        for cell in cells:
            await self.session.refresh(cell)
        return cells

    # ── 占产事件 ────────────────────────────────────────────────────────

    async def list_events(self, line_id: uuid.UUID) -> list[PlanEvent]:
        await self._get_line_or_404(line_id)
        return await self.repository.list_events(line_id)

    async def create_event(self, line_id: uuid.UUID, payload: PlanEventCreate) -> PlanEvent:
        line = await self._get_line_or_404(line_id)
        plan = await self.get_plan_or_404(line.plan_id)
        self._ensure_editable(plan)
        await self.validator.ensure_event_range_free(line_id, payload.start_date, payload.end_date)

        event = PlanEvent(
            line_id=line_id,
            event_type=payload.event_type,
            start_date=payload.start_date,
            end_date=payload.end_date,
            note=payload.note,
        )
        self.session.add(event)
        await self.session.flush()
        await self.session.refresh(event)
        return event

    async def update_event(self, event_id: uuid.UUID, payload: PlanEventUpdate) -> PlanEvent:
        event = await self._get_event_or_404(event_id)
        line = await self._get_line_or_404(event.line_id)
        plan = await self.get_plan_or_404(line.plan_id)
        self._ensure_editable(plan)

        provided = payload.model_fields_set
        if "event_type" in provided and payload.event_type is not None:
            event.event_type = payload.event_type
        if payload.start_date is not None:
            event.start_date = payload.start_date
        if payload.end_date is not None:
            event.end_date = payload.end_date
        if "note" in provided:
            event.note = payload.note
        if event.end_date < event.start_date:
            raise BadRequestException("结束日期不能早于开始日期")
        await self.validator.ensure_event_range_free(event.line_id, event.start_date, event.end_date)
        await self.session.flush()
        await self.session.refresh(event)
        return event

    async def delete_event(self, event_id: uuid.UUID) -> PlanEvent:
        event = await self._get_event_or_404(event_id)
        line = await self._get_line_or_404(event.line_id)
        plan = await self.get_plan_or_404(line.plan_id)
        self._ensure_editable(plan)
        event.is_deleted = True
        await self.session.flush()
        await self.session.refresh(event)
        return event

    # ── 委外 ────────────────────────────────────────────────────────────

    async def list_outsource(self, line_id: uuid.UUID) -> list[PlanOutsourceRecord]:
        await self._get_line_or_404(line_id)
        return await self.repository.list_outsource(line_id)

    @staticmethod
    def _ensure_outsource_operable(plan: ProductionPlan) -> None:
        """委外登记属于执行期动作：仅禁已取消 / 已被替代 / 已完成。"""
        blocked = {str(PlanStatus.CANCELLED), str(PlanStatus.SUPERSEDED), str(PlanStatus.COMPLETED)}
        if plan.status in blocked:
            raise BadRequestException(f"计划当前状态为 {plan.status}，不允许登记委外")

    async def create_outsource(self, line_id: uuid.UUID, payload: PlanOutsourceCreate) -> PlanOutsourceRecord:
        line = await self._get_line_or_404(line_id)
        plan = await self.get_plan_or_404(line.plan_id)
        self._ensure_outsource_operable(plan)

        record = PlanOutsourceRecord(
            line_id=line_id,
            sent_batches=payload.sent_batches,
            sent_qty_kg=payload.sent_qty_kg,
            status="sent",
        )
        self.session.add(record)
        await self.session.flush()
        await self.session.refresh(record)
        return record

    async def update_outsource(
        self,
        record_id: uuid.UUID,
        payload: PlanOutsourceUpdate,
    ) -> PlanOutsourceRecord:
        record = await self.repository.get_outsource(record_id)
        if record is None:
            raise NotFoundException("委外登记", str(record_id))
        line = await self._get_line_or_404(record.line_id)
        plan = await self.get_plan_or_404(line.plan_id)
        self._ensure_outsource_operable(plan)

        provided = payload.model_fields_set
        if "returned_batches" in provided:
            record.returned_batches = payload.returned_batches
        if "returned_qty_kg" in provided:
            record.returned_qty_kg = payload.returned_qty_kg
        if "returned_date" in provided:
            record.returned_date = payload.returned_date
        if "diff_note" in provided:
            record.diff_note = payload.diff_note

        returned_present = record.returned_batches is not None or record.returned_qty_kg is not None
        batches_match = record.returned_batches is None or record.returned_batches == record.sent_batches
        qty_match = record.returned_qty_kg is None or record.returned_qty_kg == record.sent_qty_kg
        consistent = batches_match and qty_match
        if "status" in provided and payload.status is not None:
            closing_with_diff = (
                payload.status == OutsourceStatus.CLOSED
                and returned_present
                and not consistent
                and not record.diff_note
            )
            if closing_with_diff:
                raise BadRequestException("委外回货与发出不一致，关闭前必须填写差异说明（不自动平账）")
            record.status = str(payload.status)
        elif returned_present:
            record.status = str(OutsourceStatus.CLOSED if consistent else OutsourceStatus.PARTIAL)
        await self.session.flush()
        await self.session.refresh(record)
        return record

    # ── 矩阵 ────────────────────────────────────────────────────────────

    @staticmethod
    def _resolve_period(plan: ProductionPlan, view: str) -> tuple[PlanMatrixPeriod, list[date]]:
        if view not in _VALID_VIEWS:
            raise BadRequestException("周期口径只能是 natural_month 或 rolling_window")
        if view == "rolling_window":
            start, end = plan.period_start, plan.period_end
        else:
            month = plan.plan_month or plan.period_start.strftime("%Y-%m")
            bounds = _month_bounds(month)
            start, end = bounds if bounds is not None else (plan.period_start, plan.period_end)
        plan_dates = _date_range(start, end)
        return PlanMatrixPeriod(view=view, start=start, end=end, days=len(plan_dates)), plan_dates

    async def get_matrix(self, plan_id: uuid.UUID, view: str = "natural_month") -> PlanMatrixResponse:
        plan = await self.get_plan_or_404(plan_id)
        period, plan_dates = self._resolve_period(plan, view)

        lines = await self.repository.list_lines(plan_id)
        line_ids = [line.id for line in lines]
        cells = await self.repository.list_cells_for_lines(line_ids)
        events = await self.repository.list_events_for_lines(line_ids)
        workshops = {row.id: row for row in await self.repository.list_workshops_by_ids([x.workshop_id for x in lines])}
        steps = {row.id: row for row in await self.repository.list_steps_by_ids([x.step_id for x in lines])}
        products = {row.id: row for row in await self.repository.list_products_by_ids([x.product_id for x in lines])}

        # 跨月长周期事件：同 (车间, 工序) 在其他有效计划中的占产事件也要在本矩阵可见并锁产
        cross_by_scope: dict[tuple[uuid.UUID, uuid.UUID], list[PlanEvent]] = defaultdict(list)
        if lines and plan_dates:
            for event, workshop_id, step_id in await self.repository.list_cross_plan_events(
                [(line.workshop_id, line.step_id) for line in lines],
                plan_dates[0],
                plan_dates[-1],
            ):
                cross_by_scope[(workshop_id, step_id)].append(event)

        cell_map: dict[tuple[uuid.UUID, date], PlanCell] = {(cell.line_id, cell.plan_date): cell for cell in cells}
        event_map: dict[uuid.UUID, list[PlanEvent]] = defaultdict(list)
        for event in events:
            event_map[event.line_id].append(event)

        matrix_lines: list[PlanMatrixLine] = []
        plan_batches = 0
        plan_output = Decimal("0.00")
        actual_batches = 0
        actual_output = Decimal("0.00")

        for line in lines:
            workshop = workshops.get(line.workshop_id)
            step = steps.get(line.step_id)
            product = products.get(line.product_id)
            seen_event_ids: set[uuid.UUID] = set()
            line_events: list[PlanEvent] = []
            for event in [*event_map.get(line.id, []), *cross_by_scope.get((line.workshop_id, line.step_id), [])]:
                if event.id in seen_event_ids:
                    continue
                seen_event_ids.add(event.id)
                line_events.append(event)
            line_events.sort(key=lambda event: (event.start_date, event.end_date))

            matrix_cells: list[PlanMatrixCell] = []
            line_batches = 0
            line_output = Decimal("0.00")
            line_actual_batches = 0
            line_actual_output = Decimal("0.00")
            for plan_date in plan_dates:
                cell = cell_map.get((line.id, plan_date))
                batch_count = cell.batch_count if cell is not None else None
                actual_count = cell.actual_batch_count if cell is not None else None
                output = _qty(Decimal(batch_count) * line.batch_size_kg) if batch_count else Decimal("0.00")
                actual_qty = _qty(Decimal(actual_count) * line.batch_size_kg) if actual_count else Decimal("0.00")
                in_event = any(event.start_date <= plan_date <= event.end_date for event in line_events)
                matrix_cells.append(
                    PlanMatrixCell(
                        plan_date=plan_date,
                        batch_count=batch_count,
                        output_kg=output,
                        actual_batch_count=actual_count,
                        actual_output_kg=actual_qty,
                        shortage_reason=cell.shortage_reason if cell is not None else None,
                        note=cell.note if cell is not None else None,
                        in_event=in_event,
                    )
                )
                line_batches += batch_count or 0
                line_output += output
                line_actual_batches += actual_count or 0
                line_actual_output += actual_qty

            matrix_lines.append(
                PlanMatrixLine(
                    line_id=line.id,
                    workshop_id=line.workshop_id,
                    workshop_code=workshop.code if workshop is not None else "",
                    workshop_name=workshop.name if workshop is not None else "",
                    workshop_block=workshop.block if workshop is not None else "",
                    step_id=line.step_id,
                    step_code=step.code if step is not None else "",
                    step_name=step.name if step is not None else "",
                    product_id=line.product_id,
                    product_code=product.code if product is not None else "",
                    product_name=product.name if product is not None else "",
                    batch_size_kg=line.batch_size_kg,
                    unit=line.unit,
                    plan_nature=line.plan_nature,
                    zero_status=line.zero_status,
                    row_note=line.row_note,
                    sort_order=line.sort_order,
                    cells=matrix_cells,
                    events=[PlanEventResponse.model_validate(event) for event in line_events],
                    total_batches=line_batches,
                    total_output_kg=_qty(line_output),
                    actual_batches=line_actual_batches,
                    actual_output_kg=_qty(line_actual_output),
                )
            )
            plan_batches += line_batches
            plan_output += line_output
            actual_batches += line_actual_batches
            actual_output += line_actual_output

        return PlanMatrixResponse(
            plan_id=plan.id,
            plan_no=plan.plan_no,
            plan_name=plan.plan_name,
            plan_month=plan.plan_month,
            status=str(plan.status),
            is_locked=plan.is_locked,
            period=period,
            prepared_by_name=plan.prepared_by_name,
            prepared_at=plan.prepared_at,
            approved_by_name=plan.approved_by_name,
            lines=matrix_lines,
            total_batches=plan_batches,
            total_output_kg=_qty(plan_output),
            actual_batches=actual_batches,
            actual_output_kg=_qty(actual_output),
        )

    async def get_step_summary(self, plan_id: uuid.UUID, view: str = "natural_month") -> StepSummaryResponse:
        plan = await self.get_plan_or_404(plan_id)
        period, _ = self._resolve_period(plan, view)

        lines = await self.repository.list_lines(plan_id)
        cells = await self.repository.list_cells_for_lines([line.id for line in lines])
        steps = {row.id: row for row in await self.repository.list_steps_by_ids([x.step_id for x in lines])}
        products = {row.id: row for row in await self.repository.list_products_by_ids([x.product_id for x in lines])}
        workshops = {row.id: row for row in await self.repository.list_workshops_by_ids([x.workshop_id for x in lines])}
        batch_sizes = {
            row.id: row for row in await self.repository.list_step_batch_sizes([x.batch_size_id for x in lines])
        }

        batches_by_line: dict[uuid.UUID, int] = defaultdict(int)
        for cell in cells:
            if cell.plan_date < period.start or cell.plan_date > period.end:
                continue
            batches_by_line[cell.line_id] += cell.batch_count or 0

        # step → workshop → 累计批数 / 产量 / 产能（日批上限 × 天数）
        grouped: dict[uuid.UUID, dict[uuid.UUID, dict[str, Any]]] = defaultdict(dict)
        for line in lines:
            step_id = line.step_id
            workshop_id = line.workshop_id
            bucket = grouped[step_id].setdefault(
                workshop_id,
                {"batches": 0, "output": Decimal("0.00"), "capacity": 0},
            )
            batches = batches_by_line.get(line.id, 0)
            bucket["batches"] = int(bucket["batches"]) + batches
            bucket["output"] = Decimal(bucket["output"]) + _qty(Decimal(batches) * line.batch_size_kg)
            batch_size = batch_sizes.get(line.batch_size_id)
            if batch_size is not None:
                bucket["capacity"] = int(bucket["capacity"]) + batch_size.daily_batch_limit * period.days

        items: list[StepSummaryItem] = []
        for step_id, workshop_map in grouped.items():
            step = steps.get(step_id)
            product = products.get(step.product_id) if step is not None else None
            workshop_rows = [
                StepSummaryWorkshop(
                    workshop_id=workshop_id,
                    workshop_code=workshops[workshop_id].code if workshop_id in workshops else "",
                    workshop_name=workshops[workshop_id].name if workshop_id in workshops else "",
                    batches=int(bucket["batches"]),
                    output_kg=_qty(Decimal(bucket["output"])),
                )
                for workshop_id, bucket in workshop_map.items()
            ]
            total_batches = sum(row.batches for row in workshop_rows)
            total_output = sum((row.output_kg for row in workshop_rows), Decimal("0.00"))
            capacity = sum(int(bucket["capacity"]) for bucket in workshop_map.values())
            load_rate = (
                (Decimal(total_batches) / Decimal(capacity)).quantize(_LOAD_QUANT, rounding=ROUND_HALF_UP)
                if capacity > 0
                else None
            )
            items.append(
                StepSummaryItem(
                    step_id=step_id,
                    step_code=step.code if step is not None else "",
                    step_name=step.name if step is not None else "",
                    product_code=product.code if product is not None else "",
                    product_name=product.name if product is not None else "",
                    total_batches=total_batches,
                    total_output_kg=_qty(total_output),
                    load_rate=load_rate,
                    workshops=workshop_rows,
                )
            )

        items.sort(key=lambda item: (-item.total_batches, item.step_code))
        return StepSummaryResponse(plan_id=plan.id, period=period, items=items)

    # ── 达成率（双口径） ────────────────────────────────────────────────

    @staticmethod
    def _rate(actual: Any, planned: Any) -> Decimal | None:
        planned_value = Decimal(planned)
        if planned_value <= 0:
            return None
        return (Decimal(actual) / planned_value).quantize(_LOAD_QUANT, rounding=ROUND_HALF_UP)

    async def get_achievement(self, plan_id: uuid.UUID, view: str = "natural_month") -> PlanAchievementResponse:
        """批数口径 = Σ实际批数 / Σ计划批数；数量口径 = Σ实际产量 / Σ计划产量。"""
        matrix = await self.get_matrix(plan_id, view)
        rows = [
            PlanAchievementRow(
                workshop_id=line.workshop_id,
                workshop_code=line.workshop_code,
                workshop_name=line.workshop_name,
                step_id=line.step_id,
                step_code=line.step_code,
                step_name=line.step_name,
                plan_batches=line.total_batches,
                actual_batches=line.actual_batches,
                plan_output_kg=line.total_output_kg,
                actual_output_kg=line.actual_output_kg,
                batch_rate=self._rate(line.actual_batches, line.total_batches),
                output_rate=self._rate(line.actual_output_kg, line.total_output_kg),
            )
            for line in matrix.lines
        ]
        rows.sort(key=lambda row: (row.workshop_code, row.step_code))
        mass_lines = [line for line in matrix.lines if line.plan_nature in DELIVERY_NATURES]
        return PlanAchievementResponse(
            plan_id=matrix.plan_id,
            period=matrix.period,
            plan_batches=matrix.total_batches,
            actual_batches=matrix.actual_batches,
            plan_output_kg=matrix.total_output_kg,
            actual_output_kg=matrix.actual_output_kg,
            batch_rate=self._rate(matrix.actual_batches, matrix.total_batches),
            output_rate=self._rate(matrix.actual_output_kg, matrix.total_output_kg),
            mass_batches=sum(line.total_batches for line in mass_lines),
            mass_output_kg=_qty(sum((line.total_output_kg for line in mass_lines), Decimal("0.00"))),
            rows=rows,
        )

    # ── 状态机与签批 ────────────────────────────────────────────────────

    @staticmethod
    def _ensure_status(plan: ProductionPlan, expected: PlanStatus) -> None:
        if plan.status != expected:
            raise BadRequestException(f"计划当前状态为 {plan.status}，不允许该操作")

    async def submit_plan(
        self,
        plan_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
        user_name: str | None = None,
    ) -> ProductionPlan:
        plan = await self.get_plan_or_404(plan_id)
        self._ensure_status(plan, PlanStatus.DRAFT)
        await self.validator.ensure_no_blocking_issue(plan)
        plan.status = PlanStatus.SUBMITTED
        if user_id is not None:
            plan.prepared_by = user_id
            plan.prepared_by_name = user_name
            plan.prepared_at = datetime.now(UTC)
        await self.session.flush()
        await self.session.refresh(plan)
        return plan

    async def review_plan(
        self,
        plan_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
        user_name: str | None = None,
    ) -> ProductionPlan:
        plan = await self.get_plan_or_404(plan_id)
        self._ensure_status(plan, PlanStatus.SUBMITTED)
        plan.status = PlanStatus.REVIEWED
        plan.reviewed_by = user_id
        plan.reviewed_by_name = user_name
        plan.reviewed_at = datetime.now(UTC)
        await self.session.flush()
        await self.session.refresh(plan)
        return plan

    async def approve_plan(
        self,
        plan_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
        user_name: str | None = None,
    ) -> ProductionPlan:
        plan = await self.get_plan_or_404(plan_id)
        self._ensure_status(plan, PlanStatus.REVIEWED)
        await self.validator.ensure_no_blocking_issue(plan)
        plan.status = PlanStatus.APPROVED
        plan.approved_by = user_id
        plan.approved_by_name = user_name
        plan.approved_at = datetime.now(UTC)
        plan.is_locked = True
        await self.session.flush()
        await self.session.refresh(plan)
        return plan

    # ── 变更单 ──────────────────────────────────────────────────────────

    async def list_changes(self, plan_id: uuid.UUID) -> list[PlanChangeLog]:
        await self.get_plan_or_404(plan_id)
        return await self.repository.list_changes(plan_id)

    async def create_change(
        self,
        payload: PlanChangeCreate,
        *,
        user_id: uuid.UUID | None = None,
        user_name: str | None = None,
    ) -> PlanChangeLog:
        plan = await self.get_plan_or_404(payload.plan_id)
        if not plan.is_locked:
            raise BadRequestException("计划未锁定，请直接修改；变更单只用于签批后的改动")
        if payload.line_id is not None:
            line = await self._get_line_or_404(payload.line_id)
            if line.plan_id != plan.id:
                raise BadRequestException("计划行不属于该计划")

        reason = payload.reason.strip()
        if reason == "其他":
            raise BadRequestException("变更原因不能为「其他」，须选择设备故障/物料未到/人员不足/验证占产")
        lowered = payload.field.startswith("cell.") and payload.field.endswith(".batch_count")
        if lowered and payload.old_value and payload.new_value:
            try:
                old_count = int(payload.old_value)
                new_count = int(payload.new_value)
            except ValueError:
                raise BadRequestException("计划批数的原值与新值必须为整数") from None
            if new_count < old_count and not is_valid_shortage_reason(reason):
                raise BadRequestException("下调计划批数必须选择原因：设备故障/物料未到/人员不足/验证占产")

        change = PlanChangeLog(
            plan_id=payload.plan_id,
            line_id=payload.line_id,
            field=payload.field,
            old_value=payload.old_value,
            new_value=payload.new_value,
            reason=payload.reason,
            affected_batches=payload.affected_batches,
            created_by=user_id,
            created_by_name=user_name,
        )
        self.session.add(change)
        await self.session.flush()
        await self.session.refresh(change)
        return change

    async def approve_change(
        self,
        change_id: uuid.UUID,
        *,
        user_name: str | None = None,
    ) -> PlanChangeLog:
        change = await self.repository.get_change(change_id)
        if change is None:
            raise NotFoundException("变更单", str(change_id))
        plan = await self.get_plan_or_404(change.plan_id)
        await self._apply_change(change, plan)
        if user_name and not change.created_by_name:
            change.created_by_name = user_name
        await self.session.flush()
        await self.session.refresh(change)
        return change

    @staticmethod
    def _value_text(value: Any) -> str | None:
        if value is None:
            return None
        if isinstance(value, date):
            return value.isoformat()
        return str(value)

    async def _apply_change(self, change: PlanChangeLog, plan: ProductionPlan) -> None:
        """按 ``field`` 点路径把变更写回（old_value 作为乐观锁基线）。"""
        field = change.field
        if field.startswith("plan."):
            attr = field.removeprefix("plan.")
            if attr not in {"plan_name", "notes", "plan_type", "period_start", "period_end"}:
                raise BadRequestException(f"不支持的变更字段：{field}")
            self._ensure_baseline(self._value_text(getattr(plan, attr)), change.old_value)
            if attr in {"period_start", "period_end"}:
                if not change.new_value:
                    raise BadRequestException("周期字段不能为空")
                setattr(plan, attr, date.fromisoformat(change.new_value))
                if plan.period_end < plan.period_start:
                    raise BadRequestException("周期结束不能早于周期开始")
                plan.plan_month = self._resolve_plan_month(None, plan.period_start, plan.period_end)
            else:
                setattr(plan, attr, change.new_value)
            return

        if change.line_id is None:
            raise BadRequestException("变更单缺少计划行")

        if field.startswith("line."):
            attr = field.removeprefix("line.")
            if attr not in {"zero_status", "row_note", "plan_nature"}:
                raise BadRequestException(f"不支持的变更字段：{field}")
            line = await self._get_line_or_404(change.line_id)
            self._ensure_baseline(self._value_text(getattr(line, attr)), change.old_value)
            setattr(line, attr, change.new_value)
            return

        if field.startswith("cell."):
            parts = field.split(".")
            if len(parts) != 3 or parts[2] not in {"batch_count", "note"}:
                raise BadRequestException(f"不支持的变更字段：{field}")
            try:
                plan_date = date.fromisoformat(parts[1])
            except ValueError as exc:
                raise BadRequestException(f"变更字段日期无效：{parts[1]}") from exc
            cell = await self.repository.get_cell(change.line_id, plan_date)
            current: str | None = None
            if cell is not None:
                current = self._value_text(cell.batch_count if parts[2] == "batch_count" else cell.note)
            self._ensure_baseline(current, change.old_value)
            if cell is None:
                cell = PlanCell(line_id=change.line_id, plan_date=plan_date)
                self.session.add(cell)
            if parts[2] == "batch_count":
                if change.new_value in (None, ""):
                    cell.batch_count = None
                else:
                    try:
                        new_count = int(change.new_value)
                    except ValueError as exc:
                        raise BadRequestException("批数必须为整数") from exc
                    self.validator.ensure_batch_count_integer(new_count)
                    if new_count > 0:
                        self._ensure_in_period(plan, [plan_date])
                        line = await self._get_line_or_404(change.line_id)
                        await self.validator.ensure_batches_within_limit(line, plan_date, new_count)
                        await self.validator.ensure_date_not_in_event(line.id, plan_date)
                    cell.batch_count = new_count
            else:
                cell.note = change.new_value
            return

        raise BadRequestException(f"不支持的变更字段：{field}")

    @staticmethod
    def _ensure_baseline(current: str | None, expected: str | None) -> None:
        if current != expected:
            raise BadRequestException("变更单基于旧值生成，请刷新后重新提交")
