"""离职流程领域规则单测：状态机、工作日、停留时长、清退与审批节点定义。"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from app.modules.hr.offboarding_domain import (
    AFTER_ACTIONS,
    ALLOWED_TRANSITIONS,
    APPROVAL_NODES,
    CLEARANCE_NODES,
    FEISHU_STATUS_TO_FLOW_STATUS,
    FLOW_STATUS_LABELS,
    can_transition,
    count_business_days,
    deadline_at,
    elapsed_hours,
    is_stuck,
)


def test_approval_nodes_are_the_seven_documented_steps() -> None:
    codes = [code for code, _ in APPROVAL_NODES]
    assert codes == ["apply", "dept_leader", "exec_leader", "ehss", "employee_confirm", "hr_admin", "gm"]


def test_clearance_nodes_are_ten_serial_steps() -> None:
    assert len(CLEARANCE_NODES) == 10
    assert CLEARANCE_NODES[0][1] == "部门负责人"
    assert CLEARANCE_NODES[-1][1] == "人事行政部"


def test_after_actions_cover_four_items() -> None:
    assert [code for code, _ in AFTER_ACTIONS] == [
        "social_insurance_reduction",
        "housing_fund_seal",
        "archive_transfer",
        "certificate_filing",
    ]


def test_status_machine_allows_forward_path_and_rejects_rollback() -> None:
    assert can_transition("approving", "withdrawn")
    assert can_transition("approving", "handover_pending")
    assert can_transition("rejected", "approving")  # 驳回重提
    assert can_transition("closed", "archived")
    assert can_transition("approving", "approving")  # 幂等
    # 已撤回是终态，不允许被同步"复活"
    assert not can_transition("withdrawn", "approving")
    # 审核中不能直接跳到已办结
    assert not can_transition("approving", "closed")
    assert ALLOWED_TRANSITIONS["archived"] == frozenset()


def test_feishu_status_mapping_matches_status_machine() -> None:
    assert FEISHU_STATUS_TO_FLOW_STATUS["APPROVED"] == "handover_pending"
    assert FEISHU_STATUS_TO_FLOW_STATUS["CANCELED"] == "withdrawn"
    for target in FEISHU_STATUS_TO_FLOW_STATUS.values():
        assert target in FLOW_STATUS_LABELS


def test_deadline_and_elapsed_hours() -> None:
    entered = datetime(2026, 11, 27, 9, 0, tzinfo=UTC)
    assert deadline_at(entered, 24) == entered + timedelta(hours=24)
    assert elapsed_hours(entered, entered + timedelta(hours=2, minutes=30)) == Decimal("2.50")
    assert elapsed_hours(None) == Decimal("0.00")


def test_count_business_days_skips_weekend_and_holidays() -> None:
    # 2026-11-27 是周五；到周一（11-30）跨一个周末 = 1 个工作日
    start = datetime(2026, 11, 27, 9, 0, tzinfo=UTC)
    end = datetime(2026, 11, 30, 10, 0, tzinfo=UTC)
    assert count_business_days(start, end, frozenset()) == 1
    holidays = frozenset({date(2026, 11, 30)})
    assert count_business_days(start, end, holidays) == 0
    assert count_business_days(end, start, frozenset()) == 0


def test_is_stuck_threshold_is_strictly_greater_than_configured_days() -> None:
    now = datetime.now(UTC)
    assert is_stuck(now - timedelta(days=1), 2, frozenset()) is False
    assert is_stuck(now - timedelta(days=10), 2, frozenset()) is True
    assert is_stuck(None, 2, frozenset()) is False
