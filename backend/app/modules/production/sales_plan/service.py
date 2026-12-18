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

import re
import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, DuplicateException, NotFoundException
from app.modules.production.master_data.models import CustomerCatalog, ProductCatalog, Salesperson
from app.modules.production.sales_plan.models import (
    DeliveryStatus,
    GapStatus,
    PlanGapItem,
    SalesDeliveryChange,
    SalesPlan,
    SalesPlanLine,
    SalesPlanStatus,
    SalesPlanSummary,
    SalesStockSnapshot,
    StockSnapshotSource,
)
from app.modules.production.sales_plan.repository import SalesPlanRepository
from app.modules.production.sales_plan.schemas import (
    GapAffectedCustomer,
    OverdueDeliveryItem,
    PendingDeliveryItem,
    SalesDeliveryCancel,
    SalesDeliveryChangeResponse,
    SalesDeliveryCreate,
    SalesDeliveryUpdate,
    SalesGapItemResponse,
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
    StockSnapshotCreate,
    StockSnapshotResponse,
    StockSnapshotUpdate,
)
from app.modules.production.sales_plan.validators import (
    INTERNAL_CUSTOMER_TYPES,
    QTY_TOLERANCE,
    SalesPlanValidator,
    is_backfill_suspected,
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


def _month_range(plan_month: str) -> tuple[date, date]:
    """plan_month（YYYY-MM）自然月起止日。"""
    year, mon = int(plan_month[:4]), int(plan_month[5:7])
    start = date(year, mon, 1)
    end = date(year + (1 if mon == 12 else 0), 1 if mon == 12 else mon + 1, 1) - timedelta(days=1)
    return start, end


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

    async def next_plan_no(self, plan_month: str) -> str:
        """按月份生成下一个销售计划编号：SAL-PLAN-YYYYMM-000 / -001 ..."""
        matched = re.fullmatch(r"(\d{4})-(\d{2})", plan_month)
        if not matched or not 1 <= int(matched.group(2)) <= 12:
            raise BadRequestException("计划月份格式须为 YYYY-MM")
        prefix = f"SAL-PLAN-{matched.group(1)}{matched.group(2)}-"
        existing = await self.repository.list_plan_nos_by_prefix(prefix)
        max_seq = -1
        for plan_no in existing:
            suffix = plan_no.removeprefix(prefix)
            if suffix.isdigit():
                max_seq = max(max_seq, int(suffix))
        return f"{prefix}{max_seq + 1:03d}"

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
        await self.validator.ensure_no_blocking_issue(plan)
        plan.status = SalesPlanStatus.APPROVED
        plan.approved_by = user_id
        plan.approved_by_name = user_name
        plan.approved_at = datetime.now(UTC)
        if plan.parent_version_id is not None:
            parent = await self.repository.get_plan(plan.parent_version_id)
            if parent is not None and parent.status != SalesPlanStatus.SUPERSEDED:
                parent.status = SalesPlanStatus.SUPERSEDED
        await self.session.flush()
        await self.session.refresh(plan)
        return plan

    async def revise_plan(
        self,
        plan_id: uuid.UUID,
        *,
        user_id: uuid.UUID | None = None,
        user_name: str | None = None,
    ) -> SalesPlan:
        """滚动更新：基于最新版本生成新版本草稿（version + 1），历史版本保留可查。"""
        plan = await self.get_plan_or_404(plan_id)
        if plan.status not in {SalesPlanStatus.SUBMITTED, SalesPlanStatus.APPROVED}:
            raise BadRequestException("仅已提交或已批准的计划可滚动更新生成新版本")
        versions = await self.repository.list_versions(plan.plan_no)
        latest_version = max(row.version for row in versions)
        latest = next((row for row in versions if row.version == latest_version), plan)
        if latest.id != plan.id:
            raise BadRequestException(f"仅最新版本（v{latest_version}）可滚动更新")

        new_plan = SalesPlan(
            plan_no=plan.plan_no,
            plan_month=plan.plan_month,
            status=SalesPlanStatus.DRAFT,
            version=latest_version + 1,
            parent_version_id=plan.id,
            remark=plan.remark,
            prepared_by=user_id,
            prepared_by_name=user_name,
            prepared_at=datetime.now(UTC),
        )
        self.session.add(new_plan)
        await self.session.flush()

        lines = await self.repository.list_lines(plan.id)
        for line in lines:
            self.session.add(
                SalesPlanLine(
                    plan_id=new_plan.id,
                    product_id=line.product_id,
                    standard=line.standard,
                    customer_id=line.customer_id,
                    planned_qty_kg=line.planned_qty_kg,
                    salesperson_id=line.salesperson_id,
                    delivery_date=line.delivery_date,
                    delivery_status=line.delivery_status,
                    batch_ref=line.batch_ref,
                    delivered_qty_kg=_ZERO,
                    remark=line.remark,
                )
            )
        summaries = await self.repository.list_summaries(plan.id)
        for summary in summaries:
            self.session.add(
                SalesPlanSummary(
                    plan_id=new_plan.id,
                    product_id=summary.product_id,
                    standard=summary.standard,
                    sales_qty_kg=summary.sales_qty_kg,
                    confirmed_qty_kg=summary.confirmed_qty_kg,
                    pending_qty_kg=summary.pending_qty_kg,
                    capacity_qty_kg=summary.capacity_qty_kg,
                    last_month_inbound_kg=summary.last_month_inbound_kg,
                    diff_note=summary.diff_note,
                    blank_status=summary.blank_status,
                    row_remark=summary.row_remark,
                )
            )
        await self.session.flush()
        for summary in summaries:
            await self._refresh_summary(new_plan.id, summary.product_id, summary.standard, reset_sales_qty=False)
        await self.session.flush()
        await self.session.refresh(new_plan)
        return new_plan

    async def list_versions(self, plan_id: uuid.UUID) -> list[SalesPlan]:
        plan = await self.get_plan_or_404(plan_id)
        return await self.repository.list_versions(plan.plan_no)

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
        if not product.is_active:
            raise BadRequestException("产品档案已停用，不能新增销售明细")
        customer = await self._resolve_customer(payload.customer_id)
        if not customer.is_active:
            raise BadRequestException("客户已停用，不能新增销售明细")
        salesperson = await self._resolve_salesperson(payload.salesperson_id)
        if not salesperson.is_active:
            raise BadRequestException("业务员已停用，不能新增销售明细")
        self.validator.ensure_planned_positive(payload.planned_qty_kg)
        self.validator.ensure_delivered_within_planned(payload.planned_qty_kg, payload.delivered_qty_kg)

        line = SalesPlanLine(
            plan_id=plan_id,
            product_id=payload.product_id,
            standard=product.standard,
            customer_id=payload.customer_id,
            planned_qty_kg=_qty(payload.planned_qty_kg),
            salesperson_id=payload.salesperson_id,
            delivery_date=None,
            delivery_status=str(DeliveryStatus.PENDING_SCHEDULE),
            batch_ref=payload.batch_ref,
            delivered_qty_kg=_qty(payload.delivered_qty_kg),
            remark=payload.remark,
        )
        self.session.add(line)
        await self.session.flush()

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
            and summary.last_month_inbound_kg is None
            and summary.diff_note is None
            and summary.blank_status is None
            and summary.row_remark is None
        )

    async def _month_linkage_maps(
        self, plan_month: str | None
    ) -> tuple[dict[tuple[uuid.UUID, str], Decimal], dict[uuid.UUID, Decimal]]:
        """读取当月结账库存快照与生产下达量（KG）。"""
        if not plan_month:
            return {}, {}
        snapshots = await self.repository.list_snapshots_by_month(plan_month)
        stock_map = {(row.product_id, row.standard): _qty(row.closing_stock_kg) for row in snapshots}
        capacity_map = {
            product_id: _qty(value)
            for product_id, value in (await self.repository.production_capacity_by_product(plan_month)).items()
        }
        return stock_map, capacity_map

    async def _refresh_summary(
        self,
        plan_id: uuid.UUID,
        product_id: uuid.UUID,
        standard: str,
        *,
        reset_sales_qty: bool,
        remove_if_empty: bool = False,
    ) -> SalesPlanSummary | None:
        """按 (product_id, standard) 重算自动列；手工列保留不清空。

        M3：结账库存取当月快照，产能取同月已批准 / 执行中生产计划量产下达量（只读）。
        """
        plan = await self.repository.get_plan(plan_id)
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
            if plan is not None:
                await self.sync_plan_gaps(plan)
            return None

        stock_map, capacity_map = await self._month_linkage_maps(plan.plan_month if plan is not None else None)
        if reset_sales_qty:
            summary.sales_qty_kg = detail_sum
        summary.internal_related_qty_kg = internal_sum
        summary.external_qty_kg = _qty(summary.sales_qty_kg - internal_sum)
        stock = stock_map.get((product_id, standard), _ZERO)
        # 生产下达量存在时以生产计划为准；无生产计划时保留导入/手工产能（汇总表 11月产能）
        capacity = capacity_map.get(product_id)
        if capacity is None:
            capacity = summary.capacity_qty_kg if summary.capacity_qty_kg is not None else _ZERO
        summary.closing_stock_kg = stock
        summary.capacity_qty_kg = capacity
        summary.available_qty_kg = _qty(stock + capacity)
        summary.gap_qty_kg = _qty(summary.sales_qty_kg - summary.available_qty_kg)
        await self.session.flush()
        await self.session.refresh(summary)
        if plan is not None:
            await self.sync_plan_gaps(plan)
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
            last_month_inbound_kg=payload.last_month_inbound_kg,
            blank_status=str(payload.blank_status),
            row_remark=payload.row_remark,
        )
        self.validator.ensure_blank_status(summary.sales_qty_kg, summary.blank_status)
        self.session.add(summary)
        await self.session.flush()
        target = await self._refresh_summary(plan_id, product.id, product.standard, reset_sales_qty=False)
        if target is None:
            target = summary
        await self.session.refresh(target)
        rows = await self._build_summary_rows(plan_id, [target])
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
        plan = await self.repository.get_plan(plan_id)
        plan_month = plan.plan_month if plan is not None else None
        stock_map, capacity_map = await self._month_linkage_maps(plan_month)
        shipped_map: dict[tuple[uuid.UUID, str], Decimal] = {}
        invoiced_map: dict[tuple[uuid.UUID, str], Decimal] = {}
        if plan_month:
            start, end = _month_range(plan_month)
            shipped_map = await self.repository.sum_shipments_by_scope(start, end)
            invoiced_map = await self.repository.sum_invoices_by_scope(start, end)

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
            scope = (summary.product_id, summary.standard)
            closing_stock = stock_map.get(scope, _ZERO)
            capacity = capacity_map.get(summary.product_id)
            if capacity is None:
                capacity = summary.capacity_qty_kg if summary.capacity_qty_kg is not None else _ZERO
            available = _qty(closing_stock + capacity)
            gap = _qty(summary.sales_qty_kg - available)
            shipped = shipped_map.get(scope, _ZERO)
            invoiced = invoiced_map.get(scope, _ZERO)
            detail_sum = _qty(detail_by_scope.get(scope, _ZERO))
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
            backfill_suspected = is_backfill_suspected(summary.sales_qty_kg, available, qty_diff)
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
                    closing_stock_kg=closing_stock,
                    capacity_qty_kg=capacity,
                    available_qty_kg=available,
                    gap_qty_kg=gap,
                    last_month_inbound_kg=summary.last_month_inbound_kg,
                    diff_note=summary.diff_note,
                    blank_status=summary.blank_status,
                    row_remark=summary.row_remark,
                    detail_qty_kg=detail_sum,
                    confirmed_pending_diff_kg=confirmed_diff,
                    requires_diff_note=has_diff and not has_note,
                    diff_red=diff_red,
                    backfill_suspected=backfill_suspected,
                    delivered_qty_kg=_qty(shipped),
                    invoiced_qty_kg=_qty(invoiced),
                    shipped_not_invoiced_kg=_qty(shipped - invoiced),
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
        if payload.batch_ref:
            line.batch_ref = payload.batch_ref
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
        if payload.batch_ref:
            line.batch_ref = payload.batch_ref
        await self.session.flush()
        await self.session.refresh(line)
        return await self._line_response_one(line)

    async def cancel_delivery(
        self,
        line_id: uuid.UUID,
        payload: SalesDeliveryCancel,
        *,
        user_id: uuid.UUID | None = None,
        user_name: str | None = None,
    ) -> SalesLineResponse:
        """取消排期：交期置回待排产，必填原因并留痕（TC-XS-11）。"""
        line = await self._get_line_or_404(line_id)
        plan = await self.get_plan_or_404(line.plan_id)
        self._ensure_not_superseded(plan)
        if line.delivery_date is None:
            raise BadRequestException("交期尚未排定，无需取消")

        old_date = line.delivery_date
        self.session.add(
            SalesDeliveryChange(
                line_id=line.id,
                old_date=old_date,
                new_date=None,
                reason=payload.reason,
                batch_ref=payload.batch_ref or line.batch_ref,
                changed_by=user_id,
                changed_by_name=user_name,
                changed_at=datetime.now(UTC),
            )
        )
        line.delivery_date = None
        line.delivery_status = str(DeliveryStatus.PENDING_SCHEDULE)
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
                    past_deadline=current >= deadline,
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

    # ── 结账库存快照（M3） ──────────────────────────────────────────────

    async def _snapshot_response(self, snapshot: SalesStockSnapshot) -> StockSnapshotResponse:
        product = await self.repository.get_product(snapshot.product_id)
        return StockSnapshotResponse(
            id=snapshot.id,
            plan_month=snapshot.plan_month,
            product_id=snapshot.product_id,
            product_code=product.code if product is not None else "",
            product_name=product.name if product is not None else "",
            standard=snapshot.standard,
            closing_stock_kg=snapshot.closing_stock_kg,
            source=snapshot.source,
            import_batch_id=snapshot.import_batch_id,
            remark=snapshot.remark,
            created_at=snapshot.created_at,
            updated_at=snapshot.updated_at,
        )

    async def list_stock_snapshots(
        self,
        *,
        plan_month: str | None,
        product_id: uuid.UUID | None,
        page: int,
        page_size: int,
    ) -> tuple[list[StockSnapshotResponse], int]:
        rows, total = await self.repository.list_snapshots(
            plan_month=plan_month, product_id=product_id, page=page, page_size=page_size
        )
        products = {
            row.id: row for row in await self.repository.list_products_by_ids(list({row.product_id for row in rows}))
        }
        responses = [
            StockSnapshotResponse(
                id=row.id,
                plan_month=row.plan_month,
                product_id=row.product_id,
                product_code=products[row.product_id].code if row.product_id in products else "",
                product_name=products[row.product_id].name if row.product_id in products else "",
                standard=row.standard,
                closing_stock_kg=row.closing_stock_kg,
                source=row.source,
                import_batch_id=row.import_batch_id,
                remark=row.remark,
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in rows
        ]
        return responses, total

    async def create_stock_snapshot(self, payload: StockSnapshotCreate) -> StockSnapshotResponse:
        product = await self._resolve_product(payload.product_id)
        standard = payload.standard or product.standard
        if standard != product.standard:
            raise BadRequestException("标准与产品档案不一致")
        if await self.repository.find_snapshot(payload.plan_month, product.id, standard) is not None:
            raise DuplicateException("结账库存快照", f"{payload.plan_month} / {product.name} / {standard}")
        snapshot = SalesStockSnapshot(
            plan_month=payload.plan_month,
            product_id=product.id,
            standard=standard,
            closing_stock_kg=_qty(payload.closing_stock_kg),
            source=str(StockSnapshotSource.MANUAL),
            remark=payload.remark,
        )
        self.session.add(snapshot)
        await self.session.flush()
        await self.session.refresh(snapshot)
        await self.sync_gaps_for_month(payload.plan_month)
        return await self._snapshot_response(snapshot)

    async def update_stock_snapshot(
        self, snapshot_id: uuid.UUID, payload: StockSnapshotUpdate
    ) -> StockSnapshotResponse:
        snapshot = await self.repository.get_snapshot(snapshot_id)
        if snapshot is None:
            raise NotFoundException("结账库存快照", str(snapshot_id))
        provided = payload.model_fields_set
        if "closing_stock_kg" in provided:
            if payload.closing_stock_kg is None:
                raise BadRequestException("结账库存不能为空")
            snapshot.closing_stock_kg = _qty(payload.closing_stock_kg)
        if "remark" in provided:
            snapshot.remark = payload.remark
        await self.session.flush()
        await self.session.refresh(snapshot)
        await self.sync_gaps_for_month(snapshot.plan_month)
        return await self._snapshot_response(snapshot)

    # ── 产销衔接：已发数量回填（M3） ────────────────────────────────────

    async def sync_delivered_for_month(
        self,
        plan_month: str,
        scopes: set[tuple[uuid.UUID, uuid.UUID, str]] | None = None,
    ) -> None:
        """按 (客户, 产品, 标准) 汇总当月发货，再按计划行顺序分配到各计划行。

        同月存在多张计划时，月发货总额只算一次：先校验当月总发货不超过总计划，再跨计划逐行分配，
        避免每张计划都拿到全月发货量而误报「已发超计划」（TC-XS-14）。
        """
        start, end = _month_range(plan_month)
        sums = await self.repository.sum_shipments_by_customer_scope(start, end)
        lines = await self.repository.list_lines_by_month(plan_month)
        scope_groups: dict[tuple[uuid.UUID, uuid.UUID, str], list[SalesPlanLine]] = defaultdict(list)
        for line in lines:
            key = (line.customer_id, line.product_id, line.standard)
            if scopes is not None and key not in scopes:
                continue
            scope_groups[key].append(line)

        updates: list[tuple[SalesPlanLine, Decimal]] = []
        for (customer_id, product_id, standard), scope_lines in scope_groups.items():
            shipped = _qty(sums.get((customer_id, product_id, standard), _ZERO))
            planned_total = _qty(sum((line.planned_qty_kg for line in scope_lines), _ZERO))
            if shipped > planned_total:
                raise BadRequestException(
                    f"已发数量超过计划数量，须先变更计划：计划数量 {planned_total} KG，发货累计 {shipped} KG"
                )
            scope_lines.sort(key=lambda line: (line.created_at, str(line.id)))
            remaining = shipped
            for line in scope_lines:
                allocated = min(remaining, line.planned_qty_kg)
                updates.append((line, _qty(allocated)))
                remaining -= allocated
        for line, delivered in updates:
            line.delivered_qty_kg = delivered
        await self.session.flush()

    async def refresh_scopes(
        self,
        plan_id: uuid.UUID,
        scopes: set[tuple[uuid.UUID, str]],
        *,
        reset_sales_qty: bool = True,
        remove_if_empty: bool = False,
    ) -> None:
        """批量重算受影响 (产品, 标准) 汇总行（明细导入 / 撤销后调用）。"""
        for product_id, standard in scopes:
            await self._refresh_summary(
                plan_id,
                product_id,
                standard,
                reset_sales_qty=reset_sales_qty,
                remove_if_empty=remove_if_empty,
            )
        await self.session.flush()

    async def undo_lines_batch(self, batch_id: str) -> int:
        """撤销明细导入批次：软删除该批明细行并重算受影响汇总（TC-XS-06）。"""
        lines = await self.repository.list_lines_by_batch(batch_id)
        if not lines:
            return 0
        affected: set[tuple[uuid.UUID, uuid.UUID, str]] = set()
        for line in lines:
            line.is_deleted = True
            affected.add((line.plan_id, line.product_id, line.standard))
        await self.session.flush()
        for plan_id, product_id, standard in affected:
            await self._refresh_summary(plan_id, product_id, standard, reset_sales_qty=True, remove_if_empty=True)
        await self.session.flush()
        return len(lines)

    # ── 产销衔接：缺口清单（M3） ────────────────────────────────────────

    async def sync_plan_gaps(self, plan: SalesPlan) -> None:
        """按汇总自动生成 / 更新缺口项；缺口消除自动 resolved（不可人工改写）。"""
        summaries = await self.repository.list_summaries(plan.id)
        rows = await self._build_summary_rows(plan.id, summaries)
        lines = await self.repository.list_lines(plan.id)
        customers = {
            row.id: row
            for row in await self.repository.list_customers_by_ids(list({line.customer_id for line in lines}))
        }
        gaps_by_scope = {(row.product_id, row.standard): row.gap_qty_kg for row in rows}
        existing_items = await self.repository.list_gap_items(plan_id=plan.id, plan_month=None, status=None)

        for row in rows:
            gap = row.gap_qty_kg
            affected = self._affected_customers(lines, customers, row.product_id, row.standard)
            item = await self.repository.find_gap_item(plan.id, row.product_id, row.standard)
            if gap > 0:
                if item is None:
                    self.session.add(
                        PlanGapItem(
                            sales_plan_id=plan.id,
                            product_id=row.product_id,
                            standard=row.standard,
                            gap_qty_kg=gap,
                            affected_customers=affected,
                            status=str(GapStatus.OPEN),
                        )
                    )
                else:
                    item.gap_qty_kg = gap
                    item.affected_customers = affected
                    if item.status == GapStatus.RESOLVED:
                        item.status = str(GapStatus.OPEN)
                        item.resolved_at = None
            elif item is not None and item.status != GapStatus.RESOLVED:
                item.gap_qty_kg = _ZERO
                item.affected_customers = affected
                item.status = str(GapStatus.RESOLVED)
                item.resolved_at = datetime.now(UTC)

        for item, _plan in existing_items:
            if (item.product_id, item.standard) in gaps_by_scope:
                continue
            if item.status != GapStatus.RESOLVED:
                item.gap_qty_kg = _ZERO
                item.status = str(GapStatus.RESOLVED)
                item.resolved_at = datetime.now(UTC)
        await self.session.flush()

    @staticmethod
    def _affected_customers(
        lines: list[SalesPlanLine],
        customers: dict[uuid.UUID, CustomerCatalog],
        product_id: uuid.UUID,
        standard: str,
    ) -> list[dict[str, str]]:
        buckets: dict[uuid.UUID, Decimal] = defaultdict(lambda: _ZERO)
        for line in lines:
            if line.product_id != product_id or line.standard != standard:
                continue
            customer = customers.get(line.customer_id)
            if customer is None or customer.customer_type in INTERNAL_CUSTOMER_TYPES:
                continue
            buckets[line.customer_id] += line.planned_qty_kg
        result = [
            {
                "customer_id": str(customer_id),
                "customer_name": customers[customer_id].name,
                "planned_qty_kg": str(_qty(qty)),
                "external_qty_kg": str(_qty(qty)),
            }
            for customer_id, qty in buckets.items()
        ]
        result.sort(key=lambda entry: entry["customer_name"])
        return result

    async def sync_gaps_for_month(self, plan_month: str) -> None:
        for plan in await self.repository.list_sales_plans_by_month(plan_month):
            await self.sync_plan_gaps(plan)

    async def list_gap_items(
        self,
        *,
        plan_id: uuid.UUID | None,
        plan_month: str | None,
        status: str | None,
    ) -> list[SalesGapItemResponse]:
        if plan_id is not None:
            plan = await self.get_plan_or_404(plan_id)
            await self.sync_plan_gaps(plan)
        else:
            for plan in await self.repository.list_sales_plans_by_month(plan_month):
                await self.sync_plan_gaps(plan)
        rows = await self.repository.list_gap_items(plan_id=plan_id, plan_month=plan_month, status=status)
        products = {
            row.id: row
            for row in await self.repository.list_products_by_ids(list({item.product_id for item, _ in rows}))
        }
        return [self._gap_response(item, plan, products) for item, plan in rows]

    async def push_gap(self, gap_id: uuid.UUID) -> SalesGapItemResponse:
        item = await self.repository.get_gap_item(gap_id)
        if item is None:
            raise NotFoundException("缺口项", str(gap_id))
        if item.status == GapStatus.RESOLVED:
            raise BadRequestException("缺口已消除，无需推送")
        if item.status == GapStatus.OPEN:
            item.status = str(GapStatus.PUSHED)
            item.pushed_at = datetime.now(UTC)
        await self.session.flush()
        await self.session.refresh(item)
        plan = await self.get_plan_or_404(item.sales_plan_id)
        products = {row.id: row for row in await self.repository.list_products_by_ids([item.product_id])}
        return self._gap_response(item, plan, products)

    @staticmethod
    def _gap_response(
        item: PlanGapItem,
        plan: SalesPlan,
        products: dict[uuid.UUID, ProductCatalog],
    ) -> SalesGapItemResponse:
        product = products.get(item.product_id)
        affected = [
            GapAffectedCustomer(
                customer_id=uuid.UUID(entry["customer_id"])
                if isinstance(entry["customer_id"], str)
                else entry["customer_id"],
                customer_name=entry["customer_name"],
                planned_qty_kg=Decimal(entry["planned_qty_kg"]),
                external_qty_kg=Decimal(entry["external_qty_kg"]),
            )
            for entry in (item.affected_customers or [])
        ]
        return SalesGapItemResponse(
            id=item.id,
            sales_plan_id=item.sales_plan_id,
            plan_no=plan.plan_no,
            plan_month=plan.plan_month,
            product_id=item.product_id,
            product_code=product.code if product is not None else "",
            product_name=product.name if product is not None else "",
            standard=item.standard,
            gap_qty_kg=item.gap_qty_kg,
            affected_customers=affected,
            status=GapStatus(item.status),
            pushed_at=item.pushed_at,
            resolved_at=item.resolved_at,
            created_at=item.created_at,
            updated_at=item.updated_at,
        )
