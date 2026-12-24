"""销售计划校验（M2，开发计划 §7「XS」规则）。

强度口径（与生产侧「拦截保存」相反，不得互抄）：
- 拦截（400）：``planned_qty_kg > 0``、``delivered_qty_kg <= planned_qty_kg``、
  空白行必须选 ``blank_status``。
- 提示不拦截：明细合计 ≠ 汇总销量、已定 + 待定 ≠ 销量、销量疑似按可供量倒填；
  超容差（0.01KG）必须填 ``diff_note``（仅提示 requires_note，不阻断保存与提交）；
  差异率 >5% 或绝对量 >1000KG 标红（level="red"）。
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException
from app.modules.production.master_data.models import CustomerType
from app.modules.production.models import ProductionPlan  # noqa: F401  (保持与 plan 子包一致的导入面)
from app.modules.production.sales_plan.models import SalesPlan, SalesPlanLine, SalesPlanSummary
from app.modules.production.sales_plan.repository import SalesPlanRepository
from app.modules.production.sales_plan.schemas import SalesValidationIssue

# 两位小数下的容差：任何超过 1 分 KG 的实际差异都算不一致
QTY_TOLERANCE = Decimal("0.01")
# 标红阈值：差异率 > 5% 或 绝对量 > 1000KG
RED_RATE = Decimal("0.05")
RED_ABS = Decimal("1000.00")
# 倒填检测容差：供销量与可供量相差 ≤ max(10KG, 可供量×0.1%) 视为「刚好填成可供量」
BACKFILL_ABS_TOLERANCE = Decimal("10.00")
BACKFILL_RATE_TOLERANCE = Decimal("0.001")

# 不计对外销量的客户类型：内供 / 关联方 / 自用
INTERNAL_CUSTOMER_TYPES = {
    CustomerType.INTERNAL_SUPPLY,
    CustomerType.RELATED_PARTY,
    CustomerType.SELF_USE,
}


def is_backfill_suspected(sales_qty: Decimal, available_qty: Decimal, qty_diff: Decimal) -> bool:
    """销量疑似按可供量倒填：销量 ≈ 可供量（容差内）、可供量 > 0 且销量与明细合计存在实质差异。"""
    if available_qty <= 0:
        return False
    if abs(qty_diff) <= QTY_TOLERANCE:
        return False
    tolerance = max(BACKFILL_ABS_TOLERANCE, available_qty * BACKFILL_RATE_TOLERANCE)
    return abs(sales_qty - available_qty) <= tolerance


def is_diff_red(diff: Decimal, base: Decimal) -> bool:
    """差异率 >5% 或绝对量 >1000KG 标红。"""
    absolute = abs(diff)
    if absolute > RED_ABS:
        return True
    if base > 0 and absolute / base > RED_RATE:
        return True
    return False


def _issue(
    code: str,
    level: str,
    message: str,
    *,
    summary: SalesPlanSummary | None = None,
    line_id: uuid.UUID | None = None,
    requires_note: bool = False,
) -> SalesValidationIssue:
    return SalesValidationIssue(
        code=code,
        level=level,
        message=message,
        summary_id=summary.id if summary is not None else None,
        product_id=summary.product_id if summary is not None else None,
        standard=summary.standard if summary is not None else None,
        line_id=line_id,
        requires_note=requires_note,
    )


class SalesPlanValidator:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repository = SalesPlanRepository(session)

    # ── 保存时硬拦截（400） ─────────────────────────────────────────────

    @staticmethod
    def ensure_planned_positive(planned_qty_kg: Decimal) -> None:
        if planned_qty_kg <= 0:
            raise BadRequestException("计划数量必须大于 0")

    @staticmethod
    def ensure_delivered_within_planned(planned_qty_kg: Decimal, delivered_qty_kg: Decimal) -> None:
        if delivered_qty_kg < 0:
            raise BadRequestException("已发数量不能为负数")
        if delivered_qty_kg > planned_qty_kg:
            raise BadRequestException("已发数量超过计划数量，须先变更计划")

    @staticmethod
    def ensure_blank_status(sales_qty_kg: Decimal, blank_status: str | None) -> None:
        """空白行（销量为 0）必须选择 blank_status。"""
        if sales_qty_kg == 0 and not blank_status:
            raise BadRequestException("空白行必须选择空白行状态（blank_status）")

    # ── 全量校验（校验面板 / 提交闸门） ────────────────────────────────

    async def validate_plan(self, plan: SalesPlan) -> list[SalesValidationIssue]:
        lines = await self.repository.list_lines(plan.id)
        summaries = await self.repository.list_summaries(plan.id)

        lines_by_scope: dict[tuple[uuid.UUID, str], list[SalesPlanLine]] = defaultdict(list)
        for line in lines:
            lines_by_scope[(line.product_id, line.standard)].append(line)

        stock_map: dict[tuple[uuid.UUID, str], Decimal] = {}
        capacity_map: dict[uuid.UUID, Decimal] = {}
        if plan.plan_month:
            for snapshot in await self.repository.list_snapshots_by_month(plan.plan_month):
                stock_map[(snapshot.product_id, snapshot.standard)] = snapshot.closing_stock_kg
            capacity_map = await self.repository.production_capacity_by_product(plan.plan_month)

        issues: list[SalesValidationIssue] = []
        issues.extend(self._check_delivered(lines))
        issues.extend(self._check_summaries(summaries, lines_by_scope, stock_map, capacity_map))
        return issues

    @staticmethod
    def _check_delivered(lines: list[SalesPlanLine]) -> list[SalesValidationIssue]:
        issues: list[SalesValidationIssue] = []
        for line in lines:
            if line.planned_qty_kg <= 0:
                issues.append(
                    SalesValidationIssue(
                        code="planned_qty_not_positive",
                        level="block",
                        message=f"计划行 {line.id} 计划数量必须大于 0",
                        line_id=line.id,
                    )
                )
            if line.delivered_qty_kg > line.planned_qty_kg:
                issues.append(
                    SalesValidationIssue(
                        code="delivered_exceeds_plan",
                        level="block",
                        message="已发数量超过计划数量，须先变更计划",
                        line_id=line.id,
                    )
                )
        return issues

    @staticmethod
    def _check_summaries(
        summaries: list[SalesPlanSummary],
        lines_by_scope: dict[tuple[uuid.UUID, str], list[SalesPlanLine]],
        stock_map: dict[tuple[uuid.UUID, str], Decimal],
        capacity_map: dict[uuid.UUID, Decimal],
    ) -> list[SalesValidationIssue]:
        issues: list[SalesValidationIssue] = []
        for summary in summaries:
            scope_lines = lines_by_scope.get((summary.product_id, summary.standard), [])
            detail_sum = sum((line.planned_qty_kg for line in scope_lines), Decimal("0.00"))
            sales_qty = summary.sales_qty_kg
            qty_diff = sales_qty - detail_sum
            has_note = bool(summary.diff_note and summary.diff_note.strip())
            # 可供销售实时计算（结账库存 + 本月产能），不读汇总表上可能陈旧的持久化列
            available_qty = (
                stock_map.get((summary.product_id, summary.standard), Decimal("0.00"))
                + capacity_map.get(summary.product_id, Decimal("0.00"))
            ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

            if abs(qty_diff) > QTY_TOLERANCE:
                red = is_diff_red(qty_diff, detail_sum if detail_sum > 0 else sales_qty)
                issues.append(
                    _issue(
                        "sales_qty_diff",
                        "red" if red else "warn",
                        f"销量 {sales_qty} KG 与明细合计 {detail_sum} KG 不一致（差异 {qty_diff} KG）",
                        summary=summary,
                        requires_note=not has_note,
                    )
                )

            confirmed_diff = summary.confirmed_qty_kg + summary.pending_qty_kg - sales_qty
            if abs(confirmed_diff) > QTY_TOLERANCE:
                red = is_diff_red(confirmed_diff, sales_qty if sales_qty > 0 else summary.confirmed_qty_kg)
                issues.append(
                    _issue(
                        "confirmed_pending_diff",
                        "red" if red else "warn",
                        f"已定 {summary.confirmed_qty_kg} + 待定 {summary.pending_qty_kg} 与销量 {sales_qty} KG 不一致"
                        f"（差异 {confirmed_diff} KG）",
                        summary=summary,
                        requires_note=not has_note,
                    )
                )

            if is_backfill_suspected(sales_qty, available_qty, qty_diff):
                issues.append(
                    _issue(
                        "backfill_suspected",
                        "red",
                        f"销量 {sales_qty} KG 接近可供销售 {available_qty} KG 但与明细合计 "
                        f"{detail_sum} KG 不一致，疑似按可供量倒填",
                        summary=summary,
                    )
                )

            if sales_qty == 0 and detail_sum == 0 and not summary.blank_status:
                issues.append(
                    _issue(
                        "blank_row_requires_status",
                        "block",
                        "空白行必须选择空白行状态（blank_status）",
                        summary=summary,
                    )
                )
        return issues

    async def ensure_no_blocking_issue(self, plan: SalesPlan) -> None:
        """提交 / 批准闸门。

        - block 级硬约束一律拦截；
        - 超容差但未填写差异说明的提示项（``requires_note``）在提交 / 批准时拦截，
          对应需求「不拦截保存，但必须填写差异说明并留存」。
        """
        issues = await self.validate_plan(plan)
        blocking = [issue for issue in issues if issue.level == "block"]
        if blocking:
            raise BadRequestException(f"销售计划存在 {len(blocking)} 项阻塞问题：{blocking[0].message}")
        missing_notes = [issue for issue in issues if issue.requires_note]
        if missing_notes:
            raise BadRequestException(
                f"销售计划存在 {len(missing_notes)} 项超容差差异未填写差异说明，补填后方可提交："
                f"{missing_notes[0].message}"
            )
