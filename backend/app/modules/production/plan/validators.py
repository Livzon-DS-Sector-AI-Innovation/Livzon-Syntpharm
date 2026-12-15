"""生产计划校验（M1，开发计划 §7「PP」规则）。

强度口径（不得与销售侧「只提示不拦截」互抄）：
- 拦截：批数整数、日批上限、事件区间内不得有批数、全月 0 批必须有零计划状态、
  工序链缺口、销售下限缺口（M1 待销售计划接入）、签批锁定（在 service）。
- 提示：跨车间同工序合计、委外回货差异。

链条缺口与跨车间缺口的「必填差异说明」复用 ``plan_lines.row_note``
（文档未给独立字段），未填时校验判为阻塞。
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import date
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException
from app.modules.production.master_data.models import PlanStep, PlanStepLink, StepBatchSize
from app.modules.production.models import ProductionPlan
from app.modules.production.plan.models import PlanCell, PlanEvent, PlanLine
from app.modules.production.plan.repository import PlanRepository
from app.modules.production.plan.schemas import PlanValidationIssue


def _issue(
    code: str,
    level: str,
    message: str,
    *,
    line_id: uuid.UUID | None = None,
    plan_date: date | None = None,
    requires_note: bool = False,
) -> PlanValidationIssue:
    return PlanValidationIssue(
        code=code,
        level=level,
        message=message,
        line_id=line_id,
        plan_date=plan_date,
        requires_note=requires_note,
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
            # 日批上限只在主数据页维护，错误信息不回显上限数值
            raise BadRequestException(f"{plan_date.isoformat()} 批数 {batch_count} 超过该车间该工序日批上限")

    async def ensure_date_not_in_event(self, line_id: uuid.UUID, plan_date: date) -> None:
        for event in await self.repository.list_events(line_id):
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
        total = sum(cell.batch_count or 0 for cell in await self.repository.list_cells(line.id))
        if total == 0 and not line.zero_status:
            raise BadRequestException("全月 0 批的计划行必须选择零计划状态")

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

        issues: list[PlanValidationIssue] = []
        issues.extend(self._check_daily_limit(lines, cells_by_line, batch_sizes))
        issues.extend(self._check_event_conflict(lines, cells_by_line, events_by_line))
        issues.extend(self._check_zero_status(lines, cells_by_line))
        issues.extend(self._check_chain(lines, cells_by_line, steps, links))
        issues.extend(await self._check_outsource(lines))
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
                            f"{cell.plan_date.isoformat()} 批数 {cell.batch_count} 超过该车间该工序日批上限",
                            line_id=line.id,
                            plan_date=cell.plan_date,
                        )
                    )
        return issues

    @staticmethod
    def _check_event_conflict(
        lines: list[PlanLine],
        cells_by_line: dict[uuid.UUID, list[PlanCell]],
        events_by_line: dict[uuid.UUID, list[PlanEvent]],
    ) -> list[PlanValidationIssue]:
        issues: list[PlanValidationIssue] = []
        for line in lines:
            line_events = events_by_line.get(line.id, [])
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
    ) -> list[PlanValidationIssue]:
        issues: list[PlanValidationIssue] = []
        for line in lines:
            total = sum(cell.batch_count or 0 for cell in cells_by_line.get(line.id, []))
            if total == 0 and not line.zero_status:
                issues.append(
                    _issue(
                        "zero_plan_status",
                        "block",
                        "全月 0 批的计划行必须选择零计划状态",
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
        for line in lines:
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
            if upstream_batches == 0:
                issues.append(
                    _issue(
                        "chain_shortage",
                        "block",
                        f"上游工序未排产，下游需要 {downstream_batches} 批，缺口 {downstream_batches} 批",
                        requires_note=True,
                    )
                )
                continue

            upstream_step = steps.get(link.upstream_step_id)
            yield_rate = upstream_step.yield_rate if upstream_step is not None else None
            if yield_rate is None:
                issues.append(
                    _issue(
                        "chain_missing_yield",
                        "warn",
                        "上游工序未配置收率，链条折算已跳过",
                    )
                )
                continue

            consumption = link.consumption_kg_per_batch
            if consumption <= 0:
                issues.append(_issue("chain_invalid_consumption", "warn", "工序链单批耗量未配置，链条折算已跳过"))
                continue
            supported = int(output_by_step.get(link.upstream_step_id, Decimal("0.00")) * yield_rate / consumption)
            if supported < downstream_batches:
                issues.append(
                    _issue(
                        "chain_shortage",
                        "block",
                        f"工序链缺口 {downstream_batches - supported} 批"
                        f"（下游 {downstream_batches} 批可支撑 {supported} 批）",
                        requires_note=True,
                    )
                )
            if upstream_batches < downstream_batches:
                issues.append(
                    _issue(
                        "cross_workshop_total",
                        "warn",
                        f"同工序各车间合计 {upstream_batches} 批低于下游需求 {downstream_batches} 批",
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
