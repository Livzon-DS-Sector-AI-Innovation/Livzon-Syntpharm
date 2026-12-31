"""生产计划 / 销售计划 service、validator 与 analytics 的直接单测。

覆盖评审指出的 service 层业务逻辑：PlanService 纯逻辑、PlanValidator / SalesPlanValidator
静态拦截、SalesAnalyticsService 口径计算、MasterDataService 审批留痕。
"""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal
from types import SimpleNamespace
from typing import Any, cast

import pytest

from app.core.exceptions import BadRequestException
from app.modules.production.master_data.models import BatchSizeStatus, StepBatchSize
from app.modules.production.master_data.service import MasterDataService
from app.modules.production.plan import service as plan_service_module
from app.modules.production.plan.service import PlanService
from app.modules.production.plan.validators import PlanValidator, is_valid_shortage_reason
from app.modules.production.sales_plan.analytics import SalesAnalyticsService, _qty, _rate
from app.modules.production.sales_plan.validators import SalesPlanValidator

# ── PlanService 纯逻辑 ──────────────────────────────────────────────────


def test_default_plan_name_and_invalid_month() -> None:
    assert PlanService.default_plan_name("2026-12") == "2026年12月生产计划"
    with pytest.raises(BadRequestException):
        PlanService.default_plan_name("2026/12")


def test_previous_month_crosses_year() -> None:
    assert PlanService.previous_month("2026-01") == "2025-12"
    assert PlanService.previous_month("2026-12") == "2026-11"
    with pytest.raises(BadRequestException):
        PlanService.previous_month("2026-13")


def test_resolve_plan_month_prefers_end_month_when_crossing() -> None:
    assert PlanService._resolve_plan_month(None, date(2026, 11, 28), date(2026, 12, 27)) == "2026-12"
    assert PlanService._resolve_plan_month(None, date(2026, 12, 1), date(2026, 12, 31)) == "2026-12"
    assert PlanService._resolve_plan_month("2026-10", date(2026, 11, 1), date(2026, 11, 30)) == "2026-10"


def test_ensure_editable_blocks_locked_plan() -> None:
    locked = SimpleNamespace(is_locked=True, status="approved")
    with pytest.raises(BadRequestException):
        PlanService._ensure_editable(cast(Any, locked))
    editable = SimpleNamespace(is_locked=False, status="draft")
    PlanService._ensure_editable(cast(Any, editable))


def test_ensure_in_period_accepts_period_or_plan_month() -> None:
    plan = SimpleNamespace(period_start=date(2026, 11, 28), period_end=date(2026, 12, 27), plan_month="2026-12")
    PlanService._ensure_in_period(cast(Any, plan), [date(2026, 12, 1), date(2026, 12, 31)])
    with pytest.raises(BadRequestException):
        PlanService._ensure_in_period(cast(Any, plan), [date(2027, 1, 1)])


def test_rate_and_value_text_and_baseline() -> None:
    assert plan_service_module._qty(Decimal("1.005")) == Decimal("1.01")
    assert PlanService._rate(Decimal("3"), Decimal("4")) == Decimal("0.7500")
    assert PlanService._rate(Decimal("3"), Decimal("0")) is None
    assert PlanService._value_text(None) is None
    assert PlanService._value_text(date(2026, 12, 1)) == "2026-12-01"
    assert PlanService._value_text(2) == "2"
    PlanService._ensure_baseline("1", "1")
    with pytest.raises(BadRequestException):
        PlanService._ensure_baseline("2", "1")


def test_month_bounds_and_date_range() -> None:
    assert plan_service_module._month_bounds("2026-02") == (date(2026, 2, 1), date(2026, 2, 28))
    assert plan_service_module._month_bounds("bad") is None
    assert len(plan_service_module._date_range(date(2026, 12, 1), date(2026, 12, 3))) == 3


# ── PlanValidator ───────────────────────────────────────────────────────


def test_ensure_batch_count_integer_rejects_non_int() -> None:
    PlanValidator.ensure_batch_count_integer(None)
    PlanValidator.ensure_batch_count_integer(2)
    with pytest.raises(BadRequestException):
        PlanValidator.ensure_batch_count_integer(cast(Any, "2"))
    with pytest.raises(BadRequestException):
        PlanValidator.ensure_batch_count_integer(True)


def test_is_valid_shortage_reason_accepts_codes_and_labels() -> None:
    assert is_valid_shortage_reason("equipment_failure") is True
    assert is_valid_shortage_reason(" 设备故障 ") is True
    assert is_valid_shortage_reason("其他") is False
    assert is_valid_shortage_reason("") is False
    assert is_valid_shortage_reason(None) is False


# ── SalesPlanValidator ──────────────────────────────────────────────────


def test_sales_plan_validator_static_guards() -> None:
    SalesPlanValidator.ensure_planned_positive(Decimal("1"))
    with pytest.raises(BadRequestException):
        SalesPlanValidator.ensure_planned_positive(Decimal("0"))

    SalesPlanValidator.ensure_delivered_within_planned(Decimal("10"), Decimal("10"))
    with pytest.raises(BadRequestException):
        SalesPlanValidator.ensure_delivered_within_planned(Decimal("10"), Decimal("-1"))
    with pytest.raises(BadRequestException):
        SalesPlanValidator.ensure_delivered_within_planned(Decimal("10"), Decimal("11"))

    SalesPlanValidator.ensure_blank_status(Decimal("0"), "no_demand")
    with pytest.raises(BadRequestException):
        SalesPlanValidator.ensure_blank_status(Decimal("0"), None)
    SalesPlanValidator.ensure_blank_status(Decimal("1"), None)


# ── SalesAnalyticsService ───────────────────────────────────────────────


def test_analytics_helpers() -> None:
    assert _qty(Decimal("1.005")) == Decimal("1.01")
    assert _rate(Decimal("1"), Decimal("3")) == Decimal("0.3333")
    assert _rate(Decimal("1"), Decimal("0")) is None


async def test_plan_accuracy_aggregates_planned_and_actual(db_session) -> None:
    product_id = uuid.uuid4()
    summary = SimpleNamespace(product_id=product_id, standard="internal_normal", external_qty_kg=Decimal("100.00"))
    other_plan = SimpleNamespace(id=uuid.uuid4())

    class _StubRepository:
        async def list_summaries_by_month(self, _month):
            return [(summary, other_plan)]

        async def sum_shipments_by_scope(self, _start, _end):
            return {(product_id, "internal_normal"): Decimal("50.00")}

        async def list_products_by_ids(self, _ids):
            return [SimpleNamespace(id=product_id, code="P001", name="产品一")]

    service = SalesAnalyticsService(db_session)
    service.repository = cast(Any, _StubRepository())

    result = await service.plan_accuracy("2026-12")

    assert result.plan_month == "2026-12"
    assert len(result.rows) == 1
    row = result.rows[0]
    assert row.product_code == "P001"
    assert row.planned_qty_kg == Decimal("100.00")
    assert row.actual_qty_kg == Decimal("50.00")
    assert row.achievement_rate == Decimal("0.5000")


# ── MasterDataService ───────────────────────────────────────────────────


def test_stamp_approval_only_when_approved_and_unset() -> None:
    service = MasterDataService(cast(Any, None))
    item = StepBatchSize()
    actor = SimpleNamespace(id=uuid.uuid4(), name="张三")

    service._stamp_approval(item, "draft", actor)
    assert item.approved_at is None

    service._stamp_approval(item, str(BatchSizeStatus.APPROVED), actor)
    assert item.approved_at is not None
    assert item.approved_by == actor.id
    assert item.approved_by_name == "张三"

    stamped_at = item.approved_at
    service._stamp_approval(item, str(BatchSizeStatus.APPROVED), actor)
    assert item.approved_at == stamped_at
