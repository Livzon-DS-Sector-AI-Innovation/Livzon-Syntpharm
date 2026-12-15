"""销售计划服务（M2）。

- 明细录入：``standard`` 由服务端从产品档案取快照；``delivery_status`` 由 ``delivery_date`` 派生。
- 三级汇总：明细 → 品名 + 标准小计（``sales_plan_summaries``）→ 产品汇总（接口聚合，不建表）。
- 内供 / 关联方 / 自用单列：不计对外销量，但计入合计销量；
  ``external_qty_kg = sales_qty_kg - internal_related_qty_kg``。
- 可供销售 = 结账库存 + 本月产能（公式生成不可覆盖）；缺口 = 销量 - 可供。
- 交期「首排写入、有变化才改」留痕进 ``sales_delivery_changes``；
  ``delivery_date`` 为空 = 待排产，不判逾期、不进达成率分母；26 日为排定截止日。
- 一致性校验只提示不拦截（见 validators）。
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, DuplicateException, NotFoundException
from app.modules.production.master_data.models import CustomerCatalog, ProductCatalog, Salesperson
from app.modules.production.sales_plan.models import (
    DeliveryStatus,
    SalesDeliveryChange,
    SalesPlan,
    SalesPlanLine,
    SalesPlanStatus,
    SalesPlanSummary,
)
from app.modules.production.sales_plan.repository import SalesPlanRepository
from app.modules.production.sales_plan.schemas import (
    OverdueDeliveryItem,
    PendingDeliveryItem,
    SalesDeliveryChangeResponse,
    SalesDeliveryCreate,
    SalesDeliveryUpdate,
    SalesLineCreate,
    SalesLineResponse,
    SalesLineUpdate,
    SalesPlanHeadCreate,
    SalesPlanHeadUpdate,
    SalesProductSummary,
    SalesSummaryCreate,
    SalesSummaryResponse,
    SalesSummaryRow,
    SalesSummaryUpdate,
    SalesValidationIssue,
)
from app.modules.production.sales_plan.validators import (
    INTERNAL_CUSTOMER_TYPES,
    QTY_TOLERANCE,
    SalesPlanValidator,
    is_diff_red,
)

_QUANT = Decimal("0.01")
_ZERO = Decimal("0.00")

_EDITABLE_STATUSES = {SalesPlanStatus.DRAFT, SalesPlanStatus.SUBMITTED}


def _qty(value: Decimal | int | None) -> Decimal:
    if value is None:
        return _ZERO
    return Decimal(value).quantize(_QUANT, rounding=ROUND_HALF_UP)


def _month_deadline(plan_month: str) -> date:
    """排定截止日：plan_month（YYYY-MM）的 26 日。"""
    return date(int(plan_month[:4]), int(plan_month[5:7]), 26)


class SalesPlanService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repository = SalesPlanRepository(session)
        self.validator = SalesPlanValidator(session)

    # ── 权限状态辅助 ────────────────────────────────────────────────────

    @staticmethod
    def _ensure_editable(plan: SalesPlan) -> None:
        if plan.status not in _EDITABLE_STATUSES:
            raise BadRequestException(f"销售计划当前状态为 {plan.status}，不允许该操作")

    @staticmethod
    def _ensure_not_superseded(plan: SalesPlan) -> None:
        if plan.status == SalesPlanStatus.SUPERSEDED:
            raise BadRequestException("销售计划已被替代，不可编辑")

    async def get_plan_or_404(self, plan_id: uuid.UUID) -> SalesPlan:
        plan = await self.repository.get_plan(plan_id)
        if plan is None:
            raise NotFoundException("销售计划", str(plan_id))
        return plan

    async def _get_line_or_404(self, line_id: uuid.UUID) -> SalesPlanLine:
        line = await self.repository.get_line(line_id)
        if line is None:
            raise NotFoundException("销售明细", str(line_id))
        return line

    async def _get_summary_or_404(self, summary_id: uuid.UUID) -> SalesPlanSummary:
        summary = await self.repository.get_summary(summary_id)
        if summary is None:
            raise NotFoundException("销售汇总行", str(summary_id))
        return summary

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
        return await self.repository.list_plans(
            keyword=keyword,
            status=status,
            plan_month=plan_month,
            page=page,
            page_size=page_size,
        )

    async def create_plan(
        self,
        payload: SalesPlanHeadCreate,
        *,
        user_id: uuid.UUID | None,
        user_name: str | None,
    ) -> SalesPlan:
        if await self.repository.get_plan_by_no(payload.plan_no) is not None:
            raise DuplicateException("计划编号", payload.plan_no)
        plan = SalesPlan(
            plan_no=payload.plan_no,
            plan_month=payload.plan_month,
            status=SalesPlanStatus.DRAFT,
            version=1,
            remark=payload.remark,
            prepared_by=user_id,
            prepared_by_name=user_name,
            prepared_at=datetime.now(UTC),
        )
        self.session.add(plan)
        await self.session.flush()
        await self.session.refresh(plan)
        return plan

    async def update_plan(self, plan_id: uuid.UUID, payload: SalesPlanHeadUpdate) -> SalesPlan:
        plan = await self.get_plan_or_404(plan_id)
        self._ensure_editable(plan)
        provided = payload.model_fields_set
        if "plan_month" in provided:
            if not payload.plan_month:
                raise BadRequestException("计划月份不能为空")
            plan.plan_month = payload.plan_month
        if "remark" in provided:
            plan.remark = payload.remark
        await self.session.flush()
        await self.session.refresh(plan)
        return plan

    async def delete_plan(self, plan_id: uuid.UUID) -> SalesPlan:
        plan = await self.get_plan_or_404(plan_id)
        self._ensure_editable(plan)
        plan.is_deleted = True
        await self.session.flush()
        await self.session.refresh(plan)
        return plan

    # ── 状态机 ──────────────────────────────────────────────────────────

    async def submit_plan(
        self,
        plan_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
        user_name: str | None = None,
    ) -> SalesPlan:
        plan = await self.get_plan_or_404(plan_id)
        if plan.status != SalesPlanStatus.DRAFT:
            raise BadRequestException(f"销售计划当前状态为 {plan.status}，不允许提交")
        await self.validator.ensure_no_blocking_issue(plan)
        plan.status = SalesPlanStatus.SUBMITTED
        if user_id is not None:
            plan.prepared_by = user_id
            plan.prepared_by_name = user_name
            plan.prepared_at = datetime.now(UTC)
        await self.session.flush()
        await self.session.refresh(plan)
        return plan

    async def approve_plan(
        self,
        plan_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
        user_name: str | None = None,
    ) -> SalesPlan:
        plan = await self.get_plan_or_404(plan_id)
        if plan.status != SalesPlanStatus.SUBMITTED:
            raise BadRequestException(f"销售计划当前状态为 {plan.status}，不允许批准")
        plan.status = SalesPlanStatus.APPROVED
        plan.approved_by = user_id
        plan.approved_by_name = user_name
        plan.approved_at = datetime.now(UTC)
        await self.session.flush()
        await self.session.refresh(plan)
        return plan

    # ── 客户明细 ────────────────────────────────────────────────────────

    async def _lookup_maps(
        self,
        lines: list[SalesPlanLine],
    ) -> tuple[dict[uuid.UUID, ProductCatalog], dict[uuid.UUID, CustomerCatalog], dict[uuid.UUID, Salesperson]]:
        products = {
            row.id: row for row in await self.repository.list_products_by_ids(list({line.product_id for line in lines}))
        }
        customers = {
            row.id: row
            for row in await self.repository.list_customers_by_ids(list({line.customer_id for line in lines}))
        }
        salespeople = {
            row.id: row
            for row in await self.repository.list_salespeople_by_ids(list({line.salesperson_id for line in lines}))
        }
        return products, customers, salespeople

    async def _line_responses(self, lines: list[SalesPlanLine]) -> list[SalesLineResponse]:
        if not lines:
            return []
        products, customers, salespeople = await self._lookup_maps(lines)
        return [self._line_response(line, products, customers, salespeople) for line in lines]

    async def _line_response_one(self, line: SalesPlanLine) -> SalesLineResponse:
        return (await self._line_responses([line]))[0]

    @staticmethod
    def _line_response(
        line: SalesPlanLine,
        products: dict[uuid.UUID, ProductCatalog],
        customers: dict[uuid.UUID, CustomerCatalog],
        salespeople: dict[uuid.UUID, Salesperson],
    ) -> SalesLineResponse:
        product = products.get(line.product_id)
        customer = customers.get(line.customer_id)
        salesperson = salespeople.get(line.salesperson_id)
        return SalesLineResponse(
            id=line.id,
            plan_id=line.plan_id,
            product_id=line.product_id,
            product_code=product.code if product is not None else "",
            product_name=product.name if product is not None else "",
            standard=line.standard,
            customer_id=line.customer_id,
            customer_code=customer.code if customer is not None else "",
            customer_name=customer.name if customer is not None else "",
            customer_type=customer.customer_type if customer is not None else "",
            planned_qty_kg=line.planned_qty_kg,
            salesperson_id=line.salesperson_id,
            salesperson_name=salesperson.name if salesperson is not None else "",
            delivery_date=line.delivery_date,
            delivery_status=line.delivery_status,
            batch_ref=line.batch_ref,
            delivered_qty_kg=line.delivered_qty_kg,
            remark=line.remark,
            created_at=line.created_at,
            updated_at=line.updated_at,
        )

    async def list_lines(self, plan_id: uuid.UUID) -> list[SalesLineResponse]:
        await self.get_plan_or_404(plan_id)
        return await self._line_responses(await self.repository.list_lines(plan_id))

    async def _resolve_product(self, product_id: uuid.UUID) -> ProductCatalog:
        product = await self.repository.get_product(product_id)
        if product is None:
            raise NotFoundException("产品档案", str(product_id))
        return product

    async def _resolve_customer(self, customer_id: uuid.UUID) -> CustomerCatalog:
        customer = await self.repository.get_customer(customer_id)
        if customer is None:
            raise NotFoundException("客户", str(customer_id))
        return customer

    async def _resolve_salesperson(self, salesperson_id: uuid.UUID) -> Salesperson:
        salesperson = await self.repository.get_salesperson(salesperson_id)
        if salesperson is None:
            raise NotFoundException("业务员", str(salesperson_id))
        return salesperson

    async def create_line(
        self,
        plan_id: uuid.UUID,
        payload: SalesLineCreate,
        *,
        user_id: uuid.UUID | None = None,
        user_name: str | None = None,
    ) -> SalesLineResponse:
        plan = await self.get_plan_or_404(plan_id)
        self._ensure_editable(plan)

        product = await self._resolve_product(payload.product_id)
        await self._resolve_customer(payload.customer_id)
        await self._resolve_salesperson(payload.salesperson_id)
        self.validator.ensure_planned_positive(payload.planned_qty_kg)
        self.validator.ensure_delivered_within_planned(payload.planned_qty_kg, payload.delivered_qty_kg)

        scheduled = payload.delivery_date is not None
        line = SalesPlanLine(
            plan_id=plan_id,
            product_id=payload.product_id,
            standard=product.standard,
            customer_id=payload.customer_id,
            planned_qty_kg=_qty(payload.planned_qty_kg),
            salesperson_id=payload.salesperson_id,
            delivery_date=payload.delivery_date,
            delivery_status=str(DeliveryStatus.SCHEDULED if scheduled else DeliveryStatus.PENDING_SCHEDULE),
            batch_ref=payload.batch_ref,
            delivered_qty_kg=_qty(payload.delivered_qty_kg),
            remark=payload.remark,
        )
        self.session.add(line)
        await self.session.flush()

        if payload.delivery_date is not None:
            self.session.add(
                SalesDeliveryChange(
                    line_id=line.id,
                    old_date=None,
                    new_date=payload.delivery_date,
                    reason=None,
                    batch_ref=payload.batch_ref,
                    changed_by=user_id,
                    changed_by_name=user_name,
                    changed_at=datetime.now(UTC),
                )
            )

        await self._refresh_summary(plan_id, line.product_id, line.standard, reset_sales_qty=True)
        await self.session.flush()
        await self.session.refresh(line)
        return await self._line_response_one(line)

    async def update_line(self, line_id: uuid.UUID, payload: SalesLineUpdate) -> SalesLineResponse:
        line = await self._get_line_or_404(line_id)
        plan = await self.get_plan_or_404(line.plan_id)
        self._ensure_not_superseded(plan)

        provided = payload.model_fields_set
        structural_keys = {"product_id", "customer_id", "salesperson_id", "planned_qty_kg"}
        structural_changes = {key for key in provided if key in structural_keys and getattr(payload, key) is not None}
        if plan.status == SalesPlanStatus.APPROVED and structural_changes:
            raise BadRequestException("销售计划已批准，不可修改产品/客户/业务员/计划数量")

        old_scope = (line.product_id, line.standard)
        new_product: ProductCatalog | None = None
        if "product_id" in provided and payload.product_id is not None:
            new_product = await self._resolve_product(payload.product_id)
        if "customer_id" in provided and payload.customer_id is not None:
            await self._resolve_customer(payload.customer_id)
        if "salesperson_id" in provided and payload.salesperson_id is not None:
            await self._resolve_salesperson(payload.salesperson_id)

        planned_changed = "planned_qty_kg" in provided and payload.planned_qty_kg is not None
        planned = _qty(payload.planned_qty_kg) if planned_changed else line.planned_qty_kg
        delivered = (
            _qty(payload.delivered_qty_kg)
            if "delivered_qty_kg" in provided and payload.delivered_qty_kg is not None
            else line.delivered_qty_kg
        )
        self.validator.ensure_planned_positive(planned)
        self.validator.ensure_delivered_within_planned(planned, delivered)

        product_changed = new_product is not None and new_product.id != line.product_id
        customer_changed = (
            "customer_id" in provided and payload.customer_id is not None and payload.customer_id != line.customer_id
        )
        if new_product is not None:
            line.product_id = new_product.id
            line.standard = new_product.standard
        if "customer_id" in provided and payload.customer_id is not None:
            line.customer_id = payload.customer_id
        if "salesperson_id" in provided and payload.salesperson_id is not None:
            line.salesperson_id = payload.salesperson_id
        if "batch_ref" in provided:
            line.batch_ref = payload.batch_ref
        if "remark" in provided:
            line.remark = payload.remark
        line.planned_qty_kg = planned
        line.delivered_qty_kg = delivered

        await self.session.flush()
        if planned_changed or product_changed or customer_changed:
            await self._refresh_summary(
                plan.id,
                old_scope[0],
                old_scope[1],
                reset_sales_qty=planned_changed or product_changed,
                remove_if_empty=True,
            )
            if product_changed:
                await self._refresh_summary(plan.id, line.product_id, line.standard, reset_sales_qty=True)
        await self.session.flush()
        await self.session.refresh(line)
        return await self._line_response_one(line)

    async def delete_line(self, line_id: uuid.UUID) -> SalesLineResponse:
        line = await self._get_line_or_404(line_id)
        plan = await self.get_plan_or_404(line.plan_id)
        self._ensure_editable(plan)
        line.is_deleted = True
        await self.session.flush()
        await self._refresh_summary(plan.id, line.product_id, line.standard, reset_sales_qty=True, remove_if_empty=True)
        await self.session.refresh(line)
        return await self._line_response_one(line)

    # ── 汇总行（自动 upsert + 手工维护） ────────────────────────────────

    @staticmethod
    def _summary_is_pristine(summary: SalesPlanSummary) -> bool:
        return (
            summary.confirmed_qty_kg == 0
            and summary.pending_qty_kg == 0
            and summary.closing_stock_kg is None
            and summary.capacity_qty_kg is None
            and summary.last_month_inbound_kg is None
            and summary.diff_note is None
            and summary.blank_status is None
            and summary.row_remark is None
        )

    async def _refresh_summary(
        self,
        plan_id: uuid.UUID,
        product_id: uuid.UUID,
        standard: str,
        *,
        reset_sales_qty: bool,
        remove_if_empty: bool = False,
    ) -> SalesPlanSummary | None:
        """按 (product_id, standard) 重算自动列；手工列保留不清空。"""
        lines = await self.repository.list_lines_for_scope(plan_id, product_id, standard)
        customers = {
            row.id: row
            for row in await self.repository.list_customers_by_ids(list({line.customer_id for line in lines}))
        }
        detail_sum = _qty(sum((line.planned_qty_kg for line in lines), _ZERO))
        internal_sum = _qty(
            sum(
                (
                    line.planned_qty_kg
                    for line in lines
                    if line.customer_id in customers
                    and customers[line.customer_id].customer_type in INTERNAL_CUSTOMER_TYPES
                ),
                _ZERO,
            )
        )

        summary = await self.repository.find_summary(plan_id, product_id, standard)
        if summary is None:
            if not lines:
                return None
            summary = SalesPlanSummary(plan_id=plan_id, product_id=product_id, standard=standard)
            self.session.add(summary)
        elif not lines and remove_if_empty and self._summary_is_pristine(summary):
            summary.is_deleted = True
            await self.session.flush()
            return None

        if reset_sales_qty:
            summary.sales_qty_kg = detail_sum
        summary.internal_related_qty_kg = internal_sum
        summary.external_qty_kg = _qty(summary.sales_qty_kg - internal_sum)
        stock = summary.closing_stock_kg or _ZERO
        capacity = summary.capacity_qty_kg or _ZERO
        summary.available_qty_kg = _qty(stock + capacity)
        summary.gap_qty_kg = _qty(summary.sales_qty_kg - summary.available_qty_kg)
        await self.session.flush()
        await self.session.refresh(summary)
        return summary

    async def create_summary(self, plan_id: uuid.UUID, payload: SalesSummaryCreate) -> SalesSummaryRow:
        """手工新增空白汇总行（无销售明细的产品/标准）。"""
        plan = await self.get_plan_or_404(plan_id)
        self._ensure_editable(plan)
        product = await self._resolve_product(payload.product_id)
        if await self.repository.find_summary(plan_id, payload.product_id, product.standard) is not None:
            raise DuplicateException("汇总行", f"{product.name} / {product.standard}")

        summary = SalesPlanSummary(
            plan_id=plan_id,
            product_id=product.id,
            standard=product.standard,
            sales_qty_kg=_ZERO,
            internal_related_qty_kg=_ZERO,
            external_qty_kg=_ZERO,
            confirmed_qty_kg=_ZERO,
            pending_qty_kg=_ZERO,
            closing_stock_kg=payload.closing_stock_kg,
            capacity_qty_kg=payload.capacity_qty_kg,
            last_month_inbound_kg=payload.last_month_inbound_kg,
            blank_status=str(payload.blank_status),
            row_remark=payload.row_remark,
        )
        self.validator.ensure_blank_status(summary.sales_qty_kg, summary.blank_status)
        summary.available_qty_kg = _qty((summary.closing_stock_kg or _ZERO) + (summary.capacity_qty_kg or _ZERO))
        summary.gap_qty_kg = _qty(summary.sales_qty_kg - summary.available_qty_kg)
        self.session.add(summary)
        await self.session.flush()
        await self.session.refresh(summary)
        rows = await self._build_summary_rows(plan_id, [summary])
        return rows[0]

    async def update_summary(
        self,
        summary_id: uuid.UUID,
        payload: SalesSummaryUpdate,
    ) -> SalesSummaryRow:
        summary = await self._get_summary_or_404(summary_id)
        plan = await self.get_plan_or_404(summary.plan_id)
        self._ensure_not_superseded(plan)

        provided = payload.model_fields_set
        for required_field in ("sales_qty_kg", "confirmed_qty_kg", "pending_qty_kg"):
            if required_field in provided and getattr(payload, required_field) is None:
                raise BadRequestException(f"{required_field} 不能为空")

        new_sales = (
            _qty(payload.sales_qty_kg)
            if "sales_qty_kg" in provided and payload.sales_qty_kg is not None
            else summary.sales_qty_kg
        )
        new_blank = (
            (str(payload.blank_status) if payload.blank_status is not None else None)
            if "blank_status" in provided
            else summary.blank_status
        )
        self.validator.ensure_blank_status(new_sales, new_blank)

        if "sales_qty_kg" in provided:
            summary.sales_qty_kg = new_sales
        if "confirmed_qty_kg" in provided and payload.confirmed_qty_kg is not None:
            summary.confirmed_qty_kg = _qty(payload.confirmed_qty_kg)
        if "pending_qty_kg" in provided and payload.pending_qty_kg is not None:
            summary.pending_qty_kg = _qty(payload.pending_qty_kg)
        if "closing_stock_kg" in provided:
            summary.closing_stock_kg = _qty(payload.closing_stock_kg) if payload.closing_stock_kg is not None else None
        if "capacity_qty_kg" in provided:
            summary.capacity_qty_kg = _qty(payload.capacity_qty_kg) if payload.capacity_qty_kg is not None else None
        if "last_month_inbound_kg" in provided:
            summary.last_month_inbound_kg = (
                _qty(payload.last_month_inbound_kg) if payload.last_month_inbound_kg is not None else None
            )
        if "diff_note" in provided:
            summary.diff_note = payload.diff_note
        if "blank_status" in provided:
            summary.blank_status = new_blank
        if "row_remark" in provided:
            summary.row_remark = payload.row_remark

        await self.session.flush()
        refreshed = await self._refresh_summary(plan.id, summary.product_id, summary.standard, reset_sales_qty=False)
        target = refreshed if refreshed is not None else summary
        await self.session.refresh(target)
        rows = await self._build_summary_rows(plan.id, [target])
        return rows[0]

    async def _build_summary_rows(
        self,
        plan_id: uuid.UUID,
        summaries: list[SalesPlanSummary],
    ) -> list[SalesSummaryRow]:
        if not summaries:
            return []
        lines = await self.repository.list_lines(plan_id)
        detail_by_scope: dict[tuple[uuid.UUID, str], Decimal] = defaultdict(lambda: _ZERO)
        for line in lines:
            detail_by_scope[(line.product_id, line.standard)] += line.planned_qty_kg
        products = {
            row.id: row
            for row in await self.repository.list_products_by_ids(list({row.product_id for row in summaries}))
        }

        rows: list[SalesSummaryRow] = []
        for summary in summaries:
            product = products.get(summary.product_id)
            detail_sum = _qty(detail_by_scope.get((summary.product_id, summary.standard), _ZERO))
            qty_diff = _qty(summary.sales_qty_kg - detail_sum)
            confirmed_diff = _qty(summary.confirmed_qty_kg + summary.pending_qty_kg - summary.sales_qty_kg)
            has_note = bool(summary.diff_note and summary.diff_note.strip())
            has_diff = abs(qty_diff) > QTY_TOLERANCE or abs(confirmed_diff) > QTY_TOLERANCE
            diff_red = (
                abs(qty_diff) > QTY_TOLERANCE
                and is_diff_red(qty_diff, detail_sum if detail_sum > 0 else summary.sales_qty_kg)
            ) or (
                abs(confirmed_diff) > QTY_TOLERANCE
                and is_diff_red(
                    confirmed_diff,
                    summary.sales_qty_kg if summary.sales_qty_kg > 0 else summary.confirmed_qty_kg,
                )
            )
            backfill_suspected = (
                abs(summary.sales_qty_kg - summary.available_qty_kg) <= QTY_TOLERANCE and abs(qty_diff) > QTY_TOLERANCE
            )
            rows.append(
                SalesSummaryRow(
                    id=summary.id,
                    plan_id=summary.plan_id,
                    product_id=summary.product_id,
                    product_code=product.code if product is not None else "",
                    product_name=product.name if product is not None else "",
                    standard=summary.standard,
                    sales_qty_kg=summary.sales_qty_kg,
                    internal_related_qty_kg=summary.internal_related_qty_kg,
                    external_qty_kg=summary.external_qty_kg,
                    confirmed_qty_kg=summary.confirmed_qty_kg,
                    pending_qty_kg=summary.pending_qty_kg,
                    closing_stock_kg=summary.closing_stock_kg,
                    capacity_qty_kg=summary.capacity_qty_kg,
                    available_qty_kg=summary.available_qty_kg,
                    gap_qty_kg=summary.gap_qty_kg,
                    last_month_inbound_kg=summary.last_month_inbound_kg,
                    diff_note=summary.diff_note,
                    blank_status=summary.blank_status,
                    row_remark=summary.row_remark,
                    detail_qty_kg=detail_sum,
                    confirmed_pending_diff_kg=confirmed_diff,
                    requires_diff_note=has_diff and not has_note,
                    diff_red=diff_red,
                    backfill_suspected=backfill_suspected,
                    created_at=summary.created_at,
                    updated_at=summary.updated_at,
                )
            )
        rows.sort(key=lambda row: (row.product_name, row.product_code, row.standard))
        return rows

    @staticmethod
    def _sum_optional(values: list[Decimal | None]) -> Decimal | None:
        filled = [value for value in values if value is not None]
        if not filled:
            return None
        return _qty(sum(filled, _ZERO))

    async def get_summaries(self, plan_id: uuid.UUID) -> SalesSummaryResponse:
        """第三级（产品汇总）嵌套第二级（品名+标准小计）。"""
        await self.get_plan_or_404(plan_id)
        summaries = await self.repository.list_summaries(plan_id)
        rows = await self._build_summary_rows(plan_id, summaries)

        grouped: dict[str, list[SalesSummaryRow]] = defaultdict(list)
        for row in rows:
            grouped[row.product_name].append(row)

        groups: list[SalesProductSummary] = []
        for product_name, product_rows in grouped.items():
            groups.append(
                SalesProductSummary(
                    product_name=product_name,
                    sales_qty_kg=_qty(sum((row.sales_qty_kg for row in product_rows), _ZERO)),
                    internal_related_qty_kg=_qty(sum((row.internal_related_qty_kg for row in product_rows), _ZERO)),
                    external_qty_kg=_qty(sum((row.external_qty_kg for row in product_rows), _ZERO)),
                    confirmed_qty_kg=_qty(sum((row.confirmed_qty_kg for row in product_rows), _ZERO)),
                    pending_qty_kg=_qty(sum((row.pending_qty_kg for row in product_rows), _ZERO)),
                    closing_stock_kg=self._sum_optional([row.closing_stock_kg for row in product_rows]),
                    capacity_qty_kg=self._sum_optional([row.capacity_qty_kg for row in product_rows]),
                    available_qty_kg=_qty(sum((row.available_qty_kg for row in product_rows), _ZERO)),
                    gap_qty_kg=_qty(sum((row.gap_qty_kg for row in product_rows), _ZERO)),
                    last_month_inbound_kg=self._sum_optional([row.last_month_inbound_kg for row in product_rows]),
                    rows=product_rows,
                )
            )
        groups.sort(key=lambda group: group.product_name)
        return SalesSummaryResponse(plan_id=plan_id, groups=groups, rows=rows)

    # ── 交期 ────────────────────────────────────────────────────────────

    async def schedule_first(
        self,
        line_id: uuid.UUID,
        payload: SalesDeliveryCreate,
        *,
        user_id: uuid.UUID | None = None,
        user_name: str | None = None,
    ) -> SalesLineResponse:
        """首排交期：仅当原交期为空时允许，old_date 留空进入留痕。"""
        line = await self._get_line_or_404(line_id)
        plan = await self.get_plan_or_404(line.plan_id)
        self._ensure_not_superseded(plan)
        if line.delivery_date is not None:
            raise BadRequestException("交期已排定，请使用变更交期")

        self.session.add(
            SalesDeliveryChange(
                line_id=line.id,
                old_date=None,
                new_date=payload.delivery_date,
                reason=payload.reason,
                batch_ref=payload.batch_ref or line.batch_ref,
                changed_by=user_id,
                changed_by_name=user_name,
                changed_at=datetime.now(UTC),
            )
        )
        line.delivery_date = payload.delivery_date
        line.delivery_status = str(DeliveryStatus.SCHEDULED)
        await self.session.flush()
        await self.session.refresh(line)
        return await self._line_response_one(line)

    async def change_delivery(
        self,
        line_id: uuid.UUID,
        payload: SalesDeliveryUpdate,
        *,
        user_id: uuid.UUID | None = None,
        user_name: str | None = None,
    ) -> SalesLineResponse:
        """交期变更：有变化才改，保留原值进入留痕。"""
        line = await self._get_line_or_404(line_id)
        plan = await self.get_plan_or_404(line.plan_id)
        self._ensure_not_superseded(plan)
        if line.delivery_date is None:
            raise BadRequestException("交期尚未排定，请使用首排交期")
        if payload.delivery_date == line.delivery_date:
            raise BadRequestException("交期未发生变化，无需变更")

        old_date = line.delivery_date
        self.session.add(
            SalesDeliveryChange(
                line_id=line.id,
                old_date=old_date,
                new_date=payload.delivery_date,
                reason=payload.reason,
                batch_ref=payload.batch_ref or line.batch_ref,
                changed_by=user_id,
                changed_by_name=user_name,
                changed_at=datetime.now(UTC),
            )
        )
        line.delivery_date = payload.delivery_date
        line.delivery_status = str(DeliveryStatus.SCHEDULED)
        await self.session.flush()
        await self.session.refresh(line)
        return await self._line_response_one(line)

    async def list_delivery_changes(self, line_id: uuid.UUID) -> list[SalesDeliveryChangeResponse]:
        await self._get_line_or_404(line_id)
        changes = await self.repository.list_delivery_changes(line_id)
        return [SalesDeliveryChangeResponse.model_validate(change) for change in changes]

    async def pending_deliveries(
        self,
        *,
        plan_id: uuid.UUID | None = None,
        today: date | None = None,
    ) -> list[PendingDeliveryItem]:
        """待排产清单（= 26 日催办清单）：交期为空且计划月份 ≤ 当前月份；不判逾期。"""
        current = today or date.today()
        max_month = current.strftime("%Y-%m")
        rows = await self.repository.list_pending_lines(max_plan_month=max_month, plan_id=plan_id)
        if not rows:
            return []
        lines = [row[0] for row in rows]
        products, customers, salespeople = await self._lookup_maps(lines)
        items: list[PendingDeliveryItem] = []
        for line, plan in rows:
            product = products.get(line.product_id)
            customer = customers.get(line.customer_id)
            salesperson = salespeople.get(line.salesperson_id)
            deadline = _month_deadline(plan.plan_month)
            items.append(
                PendingDeliveryItem(
                    line_id=line.id,
                    plan_id=plan.id,
                    plan_no=plan.plan_no,
                    plan_month=plan.plan_month,
                    product_id=line.product_id,
                    product_code=product.code if product is not None else "",
                    product_name=product.name if product is not None else "",
                    standard=line.standard,
                    customer_id=line.customer_id,
                    customer_name=customer.name if customer is not None else "",
                    salesperson_id=line.salesperson_id,
                    salesperson_name=salesperson.name if salesperson is not None else "",
                    planned_qty_kg=line.planned_qty_kg,
                    deadline=deadline,
                    past_deadline=current > deadline,
                )
            )
        return items

    async def overdue_deliveries(
        self,
        *,
        plan_id: uuid.UUID | None = None,
        today: date | None = None,
    ) -> list[OverdueDeliveryItem]:
        """逾期清单：已排产（交期 < 今天）且未发完；交期为空不判逾期。"""
        current = today or date.today()
        rows = await self.repository.list_scheduled_lines(plan_id=plan_id)
        overdue = [
            (line, plan)
            for line, plan in rows
            if line.delivery_date is not None
            and line.delivery_date < current
            and line.delivered_qty_kg < line.planned_qty_kg
        ]
        if not overdue:
            return []
        lines = [row[0] for row in overdue]
        products, customers, salespeople = await self._lookup_maps(lines)
        items: list[OverdueDeliveryItem] = []
        for line, plan in overdue:
            product = products.get(line.product_id)
            customer = customers.get(line.customer_id)
            salesperson = salespeople.get(line.salesperson_id)
            delivery_date = line.delivery_date
            assert delivery_date is not None  # 已由过滤条件保证
            items.append(
                OverdueDeliveryItem(
                    line_id=line.id,
                    plan_id=plan.id,
                    plan_no=plan.plan_no,
                    plan_month=plan.plan_month,
                    product_id=line.product_id,
                    product_code=product.code if product is not None else "",
                    product_name=product.name if product is not None else "",
                    standard=line.standard,
                    customer_id=line.customer_id,
                    customer_name=customer.name if customer is not None else "",
                    salesperson_id=line.salesperson_id,
                    salesperson_name=salesperson.name if salesperson is not None else "",
                    planned_qty_kg=line.planned_qty_kg,
                    delivered_qty_kg=line.delivered_qty_kg,
                    remaining_qty_kg=_qty(line.planned_qty_kg - line.delivered_qty_kg),
                    delivery_date=delivery_date,
                    overdue_days=(current - delivery_date).days,
                )
            )
        return items

    # ── 校验面板 ────────────────────────────────────────────────────────

    async def get_validation(self, plan_id: uuid.UUID) -> tuple[bool, list[SalesValidationIssue]]:
        plan = await self.get_plan_or_404(plan_id)
        issues = await self.validator.validate_plan(plan)
        return any(issue.level == "block" for issue in issues), issues
