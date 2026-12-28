"""销售计划（M2）service 层主流程直接单测。

不经 API，直接用 db_session 调用 SalesPlanService 覆盖计划头、明细、汇总、
状态流转/版本、交期留痕、库存快照与缺口同步等业务方法。
"""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, DuplicateException, NotFoundException
from app.modules.production.master_data.models import CustomerCatalog, ProductCatalog, Salesperson
from app.modules.production.master_data.schemas import (
    CustomerCatalogUpsert,
    ProductCatalogUpsert,
    SalespersonUpsert,
)
from app.modules.production.master_data.service import MasterDataService
from app.modules.production.sales_plan.models import (
    BlankStatus,
    GapStatus,
    SalesPlanLine,
    SalesPlanStatus,
    ShipmentRecord,
)
from app.modules.production.sales_plan.schemas import (
    SalesDeliveryCancel,
    SalesDeliveryCreate,
    SalesDeliveryUpdate,
    SalesLineCreate,
    SalesLineUpdate,
    SalesPlanHeadCreate,
    SalesPlanHeadUpdate,
    SalesSummaryCreate,
    SalesSummaryUpdate,
    StockSnapshotCreate,
    StockSnapshotUpdate,
)
from app.modules.production.sales_plan.service import SalesPlanService


@pytest.fixture
def svc(db_session) -> SalesPlanService:
    return SalesPlanService(db_session)


async def _seed_master(
    session: AsyncSession,
) -> tuple[ProductCatalog, CustomerCatalog, CustomerCatalog, Salesperson]:
    master = MasterDataService(session)
    suffix = uuid.uuid4().hex[:6]
    product = await master.create_product(
        ProductCatalogUpsert(
            code=f"P-{suffix}",
            name=f"产品-{suffix}",
            standard="export",
            product_type="finished",
            block="cephalosporin",
        )
    )
    customer = await master.create_customer(
        CustomerCatalogUpsert(code=f"C-{suffix}", name=f"客户-{suffix}", customer_type="external")
    )
    internal_customer = await master.create_customer(
        CustomerCatalogUpsert(code=f"CI-{suffix}", name=f"内供-{suffix}", customer_type="internal_supply")
    )
    salesperson = await master.create_salesperson(SalespersonUpsert(name=f"业务员-{suffix}", is_external=True))
    return product, customer, internal_customer, salesperson


async def _create_plan(svc: SalesPlanService, month: str = "2026-12"):
    return await svc.create_plan(
        SalesPlanHeadCreate(plan_no=f"XS-{uuid.uuid4().hex[:8]}", plan_month=month),
        user_id=None,
        user_name="测试员",
    )


async def _add_line(
    svc: SalesPlanService,
    plan_id: uuid.UUID,
    product_id: uuid.UUID,
    customer_id: uuid.UUID,
    salesperson_id: uuid.UUID,
    planned_qty_kg: str = "1000.00",
):
    return await svc.create_line(
        plan_id,
        SalesLineCreate(
            product_id=product_id,
            customer_id=customer_id,
            salesperson_id=salesperson_id,
            planned_qty_kg=Decimal(planned_qty_kg),
        ),
    )


async def test_plan_head_lifecycle_and_guards(svc: SalesPlanService, db_session) -> None:
    first_no = await svc.next_plan_no("2026-12")
    assert first_no == "SAL-PLAN-202612-000"
    with pytest.raises(BadRequestException):
        await svc.next_plan_no("2026-13")

    created = await svc.create_plan(
        SalesPlanHeadCreate(plan_no=first_no, plan_month="2026-12", remark="初始"),
        user_id=None,
        user_name="测试员",
    )
    assert created.status == SalesPlanStatus.DRAFT
    assert (await svc.next_plan_no("2026-12")) == "SAL-PLAN-202612-001"

    with pytest.raises(DuplicateException):
        await svc.create_plan(SalesPlanHeadCreate(plan_no=first_no, plan_month="2026-12"), user_id=None, user_name=None)

    listed, total = await svc.list_plans(
        keyword=created.plan_no, status=None, plan_month="2026-12", page=1, page_size=20
    )
    assert total == 1 and listed[0].id == created.id

    updated = await svc.update_plan(created.id, SalesPlanHeadUpdate(plan_month="2027-01", remark="更新备注"))
    assert updated.plan_month == "2027-01"
    assert updated.remark == "更新备注"

    removed = await svc.delete_plan(created.id)
    assert removed.is_deleted is True
    with pytest.raises(NotFoundException):
        await svc.get_plan_or_404(created.id)
    with pytest.raises(NotFoundException):
        await svc.list_lines(uuid.uuid4())


async def test_line_summary_flow_and_scope_totals(svc: SalesPlanService, db_session) -> None:
    product, customer, internal_customer, salesperson = await _seed_master(db_session)
    plan = await _create_plan(svc)

    external_line = await _add_line(svc, plan.id, product.id, customer.id, salesperson.id, "1000.00")
    assert external_line.standard == "export"
    assert external_line.delivery_status == "pending_schedule"
    assert external_line.product_name == product.name

    rows = (await svc.get_summaries(plan.id)).rows
    assert len(rows) == 1
    assert rows[0].sales_qty_kg == Decimal("1000.00")
    assert rows[0].external_qty_kg == Decimal("1000.00")
    assert rows[0].internal_related_qty_kg == Decimal("0.00")

    await _add_line(svc, plan.id, product.id, internal_customer.id, salesperson.id, "200.00")
    row = (await svc.get_summaries(plan.id)).rows[0]
    assert row.sales_qty_kg == Decimal("1200.00")
    assert row.external_qty_kg == Decimal("1000.00")
    assert row.internal_related_qty_kg == Decimal("200.00")

    with pytest.raises(BadRequestException):
        await svc.update_line(external_line.id, SalesLineUpdate(delivered_qty_kg=Decimal("5000.00")))
    updated = await svc.update_line(
        external_line.id, SalesLineUpdate(planned_qty_kg=Decimal("1500.00"), remark="调整数量")
    )
    assert updated.planned_qty_kg == Decimal("1500.00")
    assert updated.remark == "调整数量"

    assert len(await svc.list_lines(plan.id)) == 2
    await svc.delete_line(external_line.id)
    row = (await svc.get_summaries(plan.id)).rows[0]
    assert row.sales_qty_kg == Decimal("200.00")
    await svc.delete_line(next(line.id for line in await svc.list_lines(plan.id)))
    assert (await svc.get_summaries(plan.id)).rows == []


async def test_summary_manual_fields_and_blank_row_guard(svc: SalesPlanService, db_session) -> None:
    product, customer, _internal, salesperson = await _seed_master(db_session)
    plan = await _create_plan(svc)

    blank = await svc.create_summary(
        plan.id,
        SalesSummaryCreate(
            product_id=product.id,
            blank_status=BlankStatus.NO_DEMAND,
            row_remark="暂无需求",
        ),
    )
    assert blank.sales_qty_kg == Decimal("0.00")
    assert blank.blank_status == "no_demand"

    with pytest.raises(BadRequestException):
        await svc.update_summary(blank.id, SalesSummaryUpdate(blank_status=None))
    with pytest.raises(BadRequestException):
        await svc.update_summary(blank.id, SalesSummaryUpdate(sales_qty_kg=None))

    # 已建汇总行的产品再加明细会汇总到同一行（不重复建行）
    await _add_line(svc, plan.id, product.id, customer.id, salesperson.id, "800.00")
    rows = (await svc.get_summaries(plan.id)).rows
    assert len(rows) == 1
    summary_id = rows[0].id

    manual = await svc.update_summary(
        summary_id,
        SalesSummaryUpdate(
            sales_qty_kg=Decimal("900.00"),
            confirmed_qty_kg=Decimal("600.00"),
            pending_qty_kg=Decimal("300.00"),
            diff_note="客户待确认",
            row_remark="手工覆盖",
        ),
    )
    assert manual.sales_qty_kg == Decimal("900.00")
    assert manual.confirmed_qty_kg == Decimal("600.00")
    assert manual.pending_qty_kg == Decimal("300.00")
    assert manual.diff_note == "客户待确认"
    assert manual.detail_qty_kg == Decimal("800.00")
    assert manual.confirmed_pending_diff_kg == Decimal("0.00")
    assert manual.requires_diff_note is False


async def test_submit_approve_revise_supersede_and_locked_edit(svc: SalesPlanService, db_session) -> None:
    product, customer, _internal, salesperson = await _seed_master(db_session)
    plan = await _create_plan(svc)
    line = await _add_line(svc, plan.id, product.id, customer.id, salesperson.id, "1000.00")

    rows = (await svc.get_summaries(plan.id)).rows
    await svc.update_summary(
        rows[0].id,
        SalesSummaryUpdate(confirmed_qty_kg=Decimal("1000.00"), pending_qty_kg=Decimal("0.00")),
    )

    has_block, issues = await svc.get_validation(plan.id)
    assert has_block is False
    assert issues == []

    submitted = await svc.submit_plan(plan.id, user_id=None, user_name="张三")
    assert submitted.status == SalesPlanStatus.SUBMITTED
    with pytest.raises(BadRequestException):
        await svc.submit_plan(plan.id)

    approved = await svc.approve_plan(plan.id, user_id=None, user_name="李四")
    assert approved.status == SalesPlanStatus.APPROVED
    assert approved.approved_by_name == "李四"

    with pytest.raises(BadRequestException):
        await svc.update_plan(plan.id, SalesPlanHeadUpdate(remark="锁定后改备注"))
    with pytest.raises(BadRequestException):
        await _add_line(svc, plan.id, product.id, customer.id, salesperson.id, "100.00")
    with pytest.raises(BadRequestException):
        await svc.update_line(line.id, SalesLineUpdate(planned_qty_kg=Decimal("900.00")))

    # 已批准仍可改非结构字段（备注）
    remark_updated = await svc.update_line(line.id, SalesLineUpdate(remark="已批准改备注"))
    assert remark_updated.remark == "已批准改备注"

    v2 = await svc.revise_plan(plan.id, user_id=None, user_name="王五")
    assert v2.version == 2
    assert v2.status == SalesPlanStatus.DRAFT
    assert v2.parent_version_id == plan.id
    versions = await svc.list_versions(v2.id)
    assert sorted(row.version for row in versions) == [1, 2]
    lines_v2 = await svc.list_lines(v2.id)
    assert len(lines_v2) == 1
    assert lines_v2[0].planned_qty_kg == Decimal("1000.00")

    rows_v2 = (await svc.get_summaries(v2.id)).rows
    assert rows_v2[0].sales_qty_kg == Decimal("1000.00")
    await svc.update_summary(
        rows_v2[0].id,
        SalesSummaryUpdate(confirmed_qty_kg=Decimal("1000.00"), pending_qty_kg=Decimal("0.00")),
    )
    await svc.submit_plan(v2.id)
    await svc.approve_plan(v2.id)

    old_plan = await svc.get_plan_or_404(plan.id)
    assert old_plan.status == SalesPlanStatus.SUPERSEDED
    with pytest.raises(BadRequestException):
        await svc.revise_plan(plan.id)


async def test_delivery_schedule_change_cancel_and_lists(svc: SalesPlanService, db_session) -> None:
    product, customer, _internal, salesperson = await _seed_master(db_session)
    plan = await _create_plan(svc)
    line = await _add_line(svc, plan.id, product.id, customer.id, salesperson.id, "1000.00")
    rows = (await svc.get_summaries(plan.id)).rows
    await svc.update_summary(
        rows[0].id,
        SalesSummaryUpdate(confirmed_qty_kg=Decimal("1000.00"), pending_qty_kg=Decimal("0.00")),
    )
    await svc.submit_plan(plan.id)

    scheduled = await svc.schedule_first(
        line.id,
        SalesDeliveryCreate(delivery_date=date(2026, 12, 10), reason="首排", batch_ref="B-001"),
        user_name="张三",
    )
    assert scheduled.delivery_date == date(2026, 12, 10)
    assert scheduled.delivery_status == "scheduled"
    assert scheduled.batch_ref == "B-001"
    with pytest.raises(BadRequestException):
        await svc.schedule_first(line.id, SalesDeliveryCreate(delivery_date=date(2026, 12, 12)))

    with pytest.raises(BadRequestException):
        await svc.change_delivery(line.id, SalesDeliveryUpdate(delivery_date=date(2026, 12, 10), reason="相同日期"))
    changed = await svc.change_delivery(
        line.id, SalesDeliveryUpdate(delivery_date=date(2026, 12, 15), reason="客户改期")
    )
    assert changed.delivery_date == date(2026, 12, 15)

    overdue = await svc.overdue_deliveries(plan_id=plan.id, today=date(2026, 12, 20))
    assert len(overdue) == 1
    assert overdue[0].line_id == line.id
    assert overdue[0].overdue_days == 5

    cancelled = await svc.cancel_delivery(line.id, SalesDeliveryCancel(reason="取消排期"))
    assert cancelled.delivery_date is None
    assert cancelled.delivery_status == "pending_schedule"
    with pytest.raises(BadRequestException):
        await svc.cancel_delivery(line.id, SalesDeliveryCancel(reason="重复取消"))

    changes = await svc.list_delivery_changes(line.id)
    assert len(changes) == 3
    assert {(item.old_date, item.new_date) for item in changes} == {
        (None, date(2026, 12, 10)),
        (date(2026, 12, 10), date(2026, 12, 15)),
        (date(2026, 12, 15), None),
    }

    pending = await svc.pending_deliveries(plan_id=plan.id, today=date(2026, 12, 20))
    assert len(pending) == 1
    assert pending[0].line_id == line.id
    assert pending[0].past_deadline is False
    data_dir = await svc.pending_deliveries(plan_id=plan.id, today=date(2026, 12, 26))
    assert data_dir[0].past_deadline is True


async def test_snapshot_gap_sync_push_resolve_and_list(svc: SalesPlanService, db_session) -> None:
    product, customer, _internal, salesperson = await _seed_master(db_session)
    plan = await _create_plan(svc)
    await _add_line(svc, plan.id, product.id, customer.id, salesperson.id, "300.00")

    snapshot = await svc.create_stock_snapshot(
        StockSnapshotCreate(plan_month="2026-12", product_id=product.id, closing_stock_kg=Decimal("100.00"))
    )
    assert snapshot.closing_stock_kg == Decimal("100.00")
    with pytest.raises(DuplicateException):
        await svc.create_stock_snapshot(
            StockSnapshotCreate(plan_month="2026-12", product_id=product.id, closing_stock_kg=Decimal("1.00"))
        )

    row = (await svc.get_summaries(plan.id)).rows[0]
    assert row.closing_stock_kg == Decimal("100.00")
    assert row.available_qty_kg == Decimal("100.00")
    assert row.gap_qty_kg == Decimal("200.00")

    gaps = await svc.list_gap_items(plan_id=plan.id, plan_month=None, status=None)
    assert len(gaps) == 1
    gap = gaps[0]
    assert gap.gap_qty_kg == Decimal("200.00")
    assert gap.status == GapStatus.OPEN
    assert len(gap.affected_customers) == 1
    assert gap.affected_customers[0].customer_id == customer.id
    assert gap.affected_customers[0].planned_qty_kg == Decimal("300.00")

    pushed = await svc.push_gap(gap.id)
    assert pushed.status == GapStatus.PUSHED
    assert pushed.pushed_at is not None

    updated = await svc.update_stock_snapshot(
        snapshot.id, StockSnapshotUpdate(closing_stock_kg=Decimal("500.00"), remark="补录")
    )
    assert updated.closing_stock_kg == Decimal("500.00")
    assert updated.remark == "补录"

    resolved = await svc.list_gap_items(plan_id=plan.id, plan_month=None, status=None)
    assert resolved[0].status == GapStatus.RESOLVED
    assert resolved[0].gap_qty_kg == Decimal("0.00")
    with pytest.raises(BadRequestException):
        await svc.push_gap(resolved[0].id)
    with pytest.raises(NotFoundException):
        await svc.push_gap(uuid.uuid4())

    snapshots, total = await svc.list_stock_snapshots(plan_month="2026-12", product_id=None, page=1, page_size=20)
    assert total == 1
    assert snapshots[0].id == snapshot.id
    with pytest.raises(NotFoundException):
        await svc.update_stock_snapshot(uuid.uuid4(), StockSnapshotUpdate(closing_stock_kg=Decimal("1.00")))


async def test_sync_delivered_allocation_refresh_scopes_and_undo_batch(svc: SalesPlanService, db_session) -> None:
    product, customer, _internal, salesperson = await _seed_master(db_session)
    plan = await _create_plan(svc)
    first_line = await _add_line(svc, plan.id, product.id, customer.id, salesperson.id, "100.00")
    await _add_line(svc, plan.id, product.id, customer.id, salesperson.id, "100.00")

    db_session.add(
        ShipmentRecord(
            shipment_no=f"SH-{uuid.uuid4().hex[:8]}",
            customer_id=customer.id,
            product_id=product.id,
            standard=product.standard,
            shipped_qty_kg=Decimal("150.00"),
            shipped_date=date(2026, 12, 5),
            import_batch_id="IMP-001",
            raw_fields={},
        )
    )
    await db_session.flush()

    await svc.sync_delivered_for_month("2026-12")
    lines = await svc.list_lines(plan.id)
    assert sorted(line.delivered_qty_kg for line in lines) == [Decimal("50.00"), Decimal("100.00")]

    # 月发货超过同范围计划总量 -> 拒绝回填
    db_session.add(
        ShipmentRecord(
            shipment_no=f"SH-{uuid.uuid4().hex[:8]}",
            customer_id=customer.id,
            product_id=product.id,
            standard=product.standard,
            shipped_qty_kg=Decimal("100.00"),
            shipped_date=date(2026, 12, 6),
            import_batch_id="IMP-002",
            raw_fields={},
        )
    )
    await db_session.flush()
    with pytest.raises(BadRequestException):
        await svc.sync_delivered_for_month("2026-12")

    # 模拟导入行并按批撤销
    line_model = await db_session.get(SalesPlanLine, first_line.id)
    line_model.import_batch_id = "B-IMP"
    await db_session.flush()

    assert await svc.undo_lines_batch("B-IMP") == 1
    assert await svc.undo_lines_batch("B-NOT-EXIST") == 0
    assert len(await svc.list_lines(plan.id)) == 1
    row = (await svc.get_summaries(plan.id)).rows[0]
    assert row.sales_qty_kg == Decimal("100.00")

    await svc.refresh_scopes(plan.id, {(product.id, product.standard)}, reset_sales_qty=True, remove_if_empty=True)
    row = (await svc.get_summaries(plan.id)).rows[0]
    assert row.sales_qty_kg == Decimal("100.00")
