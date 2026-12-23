"""生产计划校验（M1，开发计划 §7「PP」规则）。

强度口径（不得与销售侧「只提示不拦截」互抄）：
- 拦截：批数整数、日批上限、事件区间内不得有批数、
  工序链缺口、销售下限缺口（拦截 + 分级审批 + 必选原因）、签批锁定（在 service）。
- 提示：全月 0 批未选零计划状态（允许提交）、跨车间同工序合计、委外回货差异。

链条缺口与跨车间缺口的「必填差异说明」复用 ``plan_lines.row_note``
（文档未给独立字段），未填时校验判为阻塞。

销售下限校验（M3/TC-PP-15）：量产（mass_production）与正式（formal）计入；
成品计划量 < 销售需求 → 拦截 + 分级审批（≤5% 车间主任；>5% 或影响已定交期 生产部负责人；>10% 会签）
+ 必选原因（设备故障/物料未到/人员不足/验证占产，禁「其他」，复用 ``plan_lines.row_note``）。
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException
from app.modules.production.master_data.models import PlanStep, PlanStepLink, StepBatchSize
from app.modules.production.models import ProductionPlan
from app.modules.production.plan.models import DELIVERY_NATURES, PlanCell, PlanEvent, PlanLine, ShortageReason
from app.modules.production.plan.repository import PlanRepository
from app.modules.production.plan.schemas import PlanValidationIssue

SHORTAGE_REASON_CHOICES: dict[str, str] = {
    str(ShortageReason.EQUIPMENT_FAILURE): "设备故障",
    str(ShortageReason.MATERIAL_SHORTAGE): "物料未到",
    str(ShortageReason.STAFF_SHORTAGE): "人员不足",
    str(ShortageReason.VALIDATION_OCCUPIED): "验证占产",
}
SHORTAGE_REASON_LABELS: set[str] = set(SHORTAGE_REASON_CHOICES.values())

APPROVER_WORKSHOP_DIRECTOR = "车间主任"
APPROVER_DEPT_HEAD = "生产部负责人"
APPROVER_JOINT_SIGN = "会签"

_QUANT = Decimal("0.01")


def is_valid_shortage_reason(value: str | None) -> bool:
    """缺口原因必须是 4 值之一（编码或中文），禁「其他」。"""
    if not value:
        return False
    cleaned = value.strip()
    return cleaned in SHORTAGE_REASON_CHOICES or cleaned in SHORTAGE_REASON_LABELS


def _issue(
    code: str,
    level: str,
    message: str,
    *,
    line_id: uuid.UUID | None = None,
    plan_date: date | None = None,
    requires_note: bool = False,
    product_id: uuid.UUID | None = None,
    sales_demand_kg: Decimal | None = None,
    planned_qty_kg: Decimal | None = None,
    gap_qty_kg: Decimal | None = None,
    approval_level: str | None = None,
    required_approver: str | None = None,
) -> PlanValidationIssue:
    return PlanValidationIssue(
        code=code,
        level=level,
        message=message,
        line_id=line_id,
        plan_date=plan_date,
        requires_note=requires_note,
        product_id=product_id,
        sales_demand_kg=sales_demand_kg,
        planned_qty_kg=planned_qty_kg,
        gap_qty_kg=gap_qty_kg,
        approval_level=approval_level,
        required_approver=required_approver,
    )


class PlanValidator:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repository = PlanRepository(session)

    # ── 单点拦截（保存时调用，均为硬拦截） ─────────────────────────────

    @staticmethod
    def ensure_batch_count_integer(batch_count: int | None) -> None:
        if batch_count is None:
            return
        if not isinstance(batch_count, int) or isinstance(batch_count, bool):
            raise BadRequestException("批数必须为整数")

    async def ensure_batches_within_limit(self, line: PlanLine, plan_date: date, batch_count: int) -> None:
        batch_size = await self.repository.get_step_batch_size(line.batch_size_id)
        if batch_size is None:
            return
        if batch_count > batch_size.daily_batch_limit:
            raise BadRequestException(
                f"{plan_date.isoformat()} 批数 {batch_count} 超过该车间该工序日批上限"
                f"（上限 {batch_size.daily_batch_limit} 批）"
            )

    async def ensure_date_not_in_event(self, line_id: uuid.UUID, plan_date: date) -> None:
        events = await self.repository.list_events(line_id)
        line = await self.repository.get_line(line_id)
        if line is not None:
            events = events + await self.repository.list_events_for_scope(line.workshop_id, line.step_id)
        for event in events:
            if event.start_date <= plan_date <= event.end_date:
                raise BadRequestException(f"{plan_date.isoformat()} 已被占产事件占用，不得填写批数")

    async def ensure_event_range_free(self, line_id: uuid.UUID, start_date: date, end_date: date) -> None:
        occupied = [
            cell.plan_date.isoformat()
            for cell in await self.repository.list_cells(line_id)
            if cell.batch_count and start_date <= cell.plan_date <= end_date
        ]
        if occupied:
            raise BadRequestException(f"事件区间内已有批数：{', '.join(occupied[:5])}")

    async def ensure_zero_status(self, line: PlanLine) -> None:
        if await self._has_events(line):
            return
        total = sum(cell.batch_count or 0 for cell in await self.repository.list_cells(line.id))
        if total == 0 and not line.zero_status:
            raise BadRequestException("全月 0 批的计划行必须选择零计划状态")

    async def _has_events(self, line: PlanLine) -> bool:
        """行或其 (车间, 工序) 上存在有效占产事件（含跨计划）时，整月 0 批不再要求零计划状态。"""
        if await self.repository.list_events(line.id):
            return True
        return bool(await self.repository.list_events_for_scope(line.workshop_id, line.step_id))

    # ── 全量校验（校验面板 / 提交 / 审批） ────────────────────────────

    async def validate_plan(self, plan: ProductionPlan) -> list[PlanValidationIssue]:
        lines = await self.repository.list_lines(plan.id)
        line_ids = [line.id for line in lines]
        cells = await self.repository.list_cells_for_lines(line_ids)
        events = await self.repository.list_events_for_lines(line_ids)
        batch_sizes = {
            row.id: row for row in await self.repository.list_step_batch_sizes([line.batch_size_id for line in lines])
        }
        steps = {row.id: row for row in await self.repository.list_steps_by_ids([line.step_id for line in lines])}
        links = await self.repository.list_step_links([line.step_id for line in lines])

        cells_by_line: dict[uuid.UUID, list[PlanCell]] = defaultdict(list)
        for cell in cells:
            cells_by_line[cell.line_id].append(cell)
        events_by_line: dict[uuid.UUID, list[PlanEvent]] = defaultdict(list)
        for event in events:
            events_by_line[event.line_id].append(event)

        cross_by_scope: dict[tuple[uuid.UUID, uuid.UUID], list[PlanEvent]] = defaultdict(list)
        if lines:
            cell_dates = [cell.plan_date for cell in cells]
            range_start = min([plan.period_start, *cell_dates])
            range_end = max([plan.period_end, *cell_dates])
            cross_events = await self.repository.list_cross_plan_events(
                [(line.workshop_id, line.step_id) for line in lines], range_start, range_end
            )
            for event, workshop_id, step_id in cross_events:
                cross_by_scope[(workshop_id, step_id)].append(event)

        issues: list[PlanValidationIssue] = []
        issues.extend(self._check_daily_limit(lines, cells_by_line, batch_sizes))
        issues.extend(self._check_event_conflict(lines, cells_by_line, events_by_line, cross_by_scope))
        issues.extend(self._check_zero_status(lines, cells_by_line, events_by_line, cross_by_scope))
        issues.extend(self._check_chain(lines, cells_by_line, steps, links))
        issues.extend(await self._check_outsource(lines))
        issues.extend(await self._check_sales_shortage(plan, lines, cells_by_line))
        return issues

    async def _check_sales_shortage(
        self,
        plan: ProductionPlan,
        lines: list[PlanLine],
        cells_by_line: dict[uuid.UUID, list[PlanCell]],
    ) -> list[PlanValidationIssue]:
        """成品计划量 < 销售需求：拦截 + 分级审批 + 必选原因（量产 / 正式计入）。"""
        if not plan.plan_month:
            return []
        demand_map = await self.repository.sales_demand_by_product(plan.plan_month)
        if not demand_map:
            return []
        committed_products = await self.repository.sales_committed_products(plan.plan_month)

        output_by_product: dict[uuid.UUID, Decimal] = defaultdict(lambda: Decimal("0.00"))
        lines_by_product: dict[uuid.UUID, list[PlanLine]] = defaultdict(list)
        for line in lines:
            lines_by_product[line.product_id].append(line)
            if line.plan_nature not in DELIVERY_NATURES:
                continue
            batches = sum(cell.batch_count or 0 for cell in cells_by_line.get(line.id, []))
            output_by_product[line.product_id] += Decimal(batches) * line.batch_size_kg

        issues: list[PlanValidationIssue] = []
        tolerance = Decimal("0.01")
        for product_id, raw_demand in demand_map.items():
            if product_id not in lines_by_product:
                continue
            demand_qty = raw_demand.quantize(_QUANT, rounding=ROUND_HALF_UP)
            planned_qty = output_by_product.get(product_id, Decimal("0.00")).quantize(_QUANT, rounding=ROUND_HALF_UP)
            gap = demand_qty - planned_qty
            if demand_qty <= 0 or gap <= tolerance:
                continue
            ratio = gap / demand_qty
            affects_committed = product_id in committed_products
            if ratio > Decimal("0.10"):
                approval_level = "joint_sign"
                approver = APPROVER_JOINT_SIGN
            elif ratio > Decimal("0.05") or affects_committed:
                approval_level = "dept_head"
                approver = APPROVER_DEPT_HEAD
            else:
                approval_level = "workshop_director"
                approver = APPROVER_WORKSHOP_DIRECTOR
            product_lines = lines_by_product.get(product_id, [])
            has_reason = any(is_valid_shortage_reason(line.row_note) for line in product_lines)
            line_id = next(
                (line.id for line in product_lines if line.plan_nature in DELIVERY_NATURES),
                product_lines[0].id if product_lines else None,
            )
            pct = (ratio * Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            issues.append(
                _issue(
                    "sales_demand_shortage",
                    "warn" if has_reason else "block",
                    f"成品计划量 {planned_qty} KG 低于销售需求 {demand_qty} KG，缺口 {gap} KG（{pct}%），"
                    f"需{approver}审批；行备注须选择缺口原因：设备故障/物料未到/人员不足/验证占产",
                    line_id=line_id,
                    requires_note=not has_reason,
                    product_id=product_id,
                    sales_demand_kg=demand_qty,
                    planned_qty_kg=planned_qty,
                    gap_qty_kg=gap,
                    approval_level=approval_level,
                    required_approver=approver,
                )
            )
        return issues

    @staticmethod
    def _check_daily_limit(
        lines: list[PlanLine],
        cells_by_line: dict[uuid.UUID, list[PlanCell]],
        batch_sizes: dict[uuid.UUID, StepBatchSize],
    ) -> list[PlanValidationIssue]:
        issues: list[PlanValidationIssue] = []
        for line in lines:
            batch_size = batch_sizes.get(line.batch_size_id)
            if batch_size is None:
                continue
            for cell in cells_by_line.get(line.id, []):
                if cell.batch_count and cell.batch_count > batch_size.daily_batch_limit:
                    issues.append(
                        _issue(
                            "daily_batch_limit",
                            "block",
                            f"{cell.plan_date.isoformat()} 批数 {cell.batch_count} 超过该车间该工序日批上限"
                            f"（上限 {batch_size.daily_batch_limit} 批）",
                            line_id=line.id,
                            plan_date=cell.plan_date,
                        )
                    )
        return issues

    @staticmethod
    def _merged_events(
        line: PlanLine,
        events_by_line: dict[uuid.UUID, list[PlanEvent]],
        cross_by_scope: dict[tuple[uuid.UUID, uuid.UUID], list[PlanEvent]],
    ) -> list[PlanEvent]:
        """本行事件 + 同 (车间, 工序) 跨计划事件，按事件 id 去重。"""
        seen: set[uuid.UUID] = set()
        merged: list[PlanEvent] = []
        for event in [*events_by_line.get(line.id, []), *cross_by_scope.get((line.workshop_id, line.step_id), [])]:
            if event.id in seen:
                continue
            seen.add(event.id)
            merged.append(event)
        return merged

    @staticmethod
    def _check_event_conflict(
        lines: list[PlanLine],
        cells_by_line: dict[uuid.UUID, list[PlanCell]],
        events_by_line: dict[uuid.UUID, list[PlanEvent]],
        cross_by_scope: dict[tuple[uuid.UUID, uuid.UUID], list[PlanEvent]],
    ) -> list[PlanValidationIssue]:
        issues: list[PlanValidationIssue] = []
        for line in lines:
            line_events = PlanValidator._merged_events(line, events_by_line, cross_by_scope)
            if not line_events:
                continue
            for cell in cells_by_line.get(line.id, []):
                if not cell.batch_count:
                    continue
                for event in line_events:
                    if event.start_date <= cell.plan_date <= event.end_date:
                        issues.append(
                            _issue(
                                "event_conflict",
                                "block",
                                f"{cell.plan_date.isoformat()} 落在占产事件（{event.event_type}）区间内",
                                line_id=line.id,
                                plan_date=cell.plan_date,
                            )
                        )
                        break
        return issues

    @staticmethod
    def _check_zero_status(
        lines: list[PlanLine],
        cells_by_line: dict[uuid.UUID, list[PlanCell]],
        events_by_line: dict[uuid.UUID, list[PlanEvent]],
        cross_by_scope: dict[tuple[uuid.UUID, uuid.UUID], list[PlanEvent]],
    ) -> list[PlanValidationIssue]:
        issues: list[PlanValidationIssue] = []
        for line in lines:
            if PlanValidator._merged_events(line, events_by_line, cross_by_scope):
                continue
            total = sum(cell.batch_count or 0 for cell in cells_by_line.get(line.id, []))
            if total == 0 and not line.zero_status:
                issues.append(
                    _issue(
                        "zero_plan_status",
                        "warn",
                        "全月 0 批的计划行建议选择零计划状态（不阻止提交）",
                        line_id=line.id,
                    )
                )
        return issues

    @staticmethod
    def _check_chain(
        lines: list[PlanLine],
        cells_by_line: dict[uuid.UUID, list[PlanCell]],
        steps: dict[uuid.UUID, PlanStep],
        links: list[PlanStepLink],
    ) -> list[PlanValidationIssue]:
        issues: list[PlanValidationIssue] = []
        batches_by_step: dict[uuid.UUID, int] = defaultdict(int)
        output_by_step: dict[uuid.UUID, Decimal] = defaultdict(lambda: Decimal("0.00"))
        lines_by_step: dict[uuid.UUID, list[PlanLine]] = defaultdict(list)
        for line in lines:
            lines_by_step[line.step_id].append(line)
            line_batches = sum(cell.batch_count or 0 for cell in cells_by_line.get(line.id, []))
            batches_by_step[line.step_id] += line_batches
            output_by_step[line.step_id] += Decimal(line_batches) * line.batch_size_kg

        seen: set[tuple[uuid.UUID, uuid.UUID]] = set()
        for link in links:
            key = (link.upstream_step_id, link.downstream_step_id)
            if key in seen:
                continue
            seen.add(key)

            downstream_batches = batches_by_step.get(link.downstream_step_id, 0)
            upstream_batches = batches_by_step.get(link.upstream_step_id, 0)
            if downstream_batches == 0:
                continue
            upstream_step = steps.get(link.upstream_step_id)
            downstream_step = steps.get(link.downstream_step_id)
            upstream_name = upstream_step.name if upstream_step is not None else str(link.upstream_step_id)
            downstream_name = downstream_step.name if downstream_step is not None else str(link.downstream_step_id)
            downstream_lines = lines_by_step.get(link.downstream_step_id, [])
            downstream_line_id = downstream_lines[0].id if downstream_lines else None
            if upstream_batches == 0:
                issues.append(
                    _issue(
                        "chain_shortage",
                        "block",
                        f"上游工序「{upstream_name}」未排产，下游工序「{downstream_name}」需要"
                        f" {downstream_batches} 批，缺口 {downstream_batches} 批",
                        line_id=downstream_line_id,
                        requires_note=True,
                    )
                )
                continue

            yield_rate = upstream_step.yield_rate if upstream_step is not None else None
            if yield_rate is None:
                issues.append(
                    _issue(
                        "chain_missing_yield",
                        "warn",
                        f"上游工序「{upstream_name}」未配置收率，链条折算已跳过",
                        line_id=downstream_line_id,
                    )
                )
                continue

            consumption = link.consumption_kg_per_batch
            if consumption <= 0:
                issues.append(
                    _issue(
                        "chain_invalid_consumption",
                        "warn",
                        f"工序链「{upstream_name} → {downstream_name}」单批耗量未配置，链条折算已跳过",
                        line_id=downstream_line_id,
                    )
                )
                continue
            supported = int(output_by_step.get(link.upstream_step_id, Decimal("0.00")) * yield_rate / consumption)
            if supported < downstream_batches:
                issues.append(
                    _issue(
                        "chain_shortage",
                        "block",
                        f"上游工序「{upstream_name}」可支撑下游工序「{downstream_name}」{supported} 批，"
                        f"下游需求 {downstream_batches} 批，工序链缺口 {downstream_batches - supported} 批",
                        line_id=downstream_line_id,
                        requires_note=True,
                    )
                )
            if upstream_batches < downstream_batches:
                issues.append(
                    _issue(
                        "cross_workshop_total",
                        "warn",
                        f"上游工序「{upstream_name}」各车间合计 {upstream_batches} 批低于下游工序"
                        f"「{downstream_name}」需求 {downstream_batches} 批",
                        line_id=downstream_line_id,
                        requires_note=True,
                    )
                )
        return issues

    async def _check_outsource(self, lines: list[PlanLine]) -> list[PlanValidationIssue]:
        issues: list[PlanValidationIssue] = []
        for line in lines:
            for record in await self.repository.list_outsource(line.id):
                if record.returned_batches is None and record.returned_qty_kg is None:
                    continue
                batches_diff = (record.returned_batches or 0) != record.sent_batches
                qty_diff = record.returned_qty_kg is not None and record.returned_qty_kg != record.sent_qty_kg
                if (batches_diff or qty_diff) and not record.diff_note:
                    issues.append(
                        _issue(
                            "outsource_diff",
                            "block",
                            "委外回货与发出不一致，必须填写差异说明（不自动平账）",
                            line_id=line.id,
                            requires_note=True,
                        )
                    )
        return issues

    # ── 提交闸门 ────────────────────────────────────────────────────────

    async def ensure_no_blocking_issue(self, plan: ProductionPlan) -> None:
        blocking = [issue for issue in await self.validate_plan(plan) if issue.level == "block"]
        if blocking:
            raise BadRequestException(f"计划存在 {len(blocking)} 项阻塞问题，请先处理校验面板：{blocking[0].message}")
