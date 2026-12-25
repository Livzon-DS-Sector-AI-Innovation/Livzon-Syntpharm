"""Unit tests for HR offboarding pure domain rules."""

from __future__ import annotations

from datetime import UTC, date, datetime

from app.modules.hr.feishu.approval_mapper import extract_form_fields, map_approval_node
from app.modules.hr.offboarding_domain import (
    compute_deadline,
    is_node_stuck,
    is_transition_allowed,
    mask_id_card,
    notice_days_hint,
    should_skip_gm,
    workdays_between,
)


def test_state_machine_allows_valid_and_blocks_regressions() -> None:
    assert is_transition_allowed("draft", "approving")
    assert is_transition_allowed("approving", "handover_pending")
    assert is_transition_allowed("handover_pending", "clearance_in_progress")
    assert is_transition_allowed("clearance_in_progress", "closing")
    assert is_transition_allowed("closing", "clearance_in_progress")
    assert is_transition_allowed("closing", "closed")
    assert is_transition_allowed("closed", "archived")
    # Idempotent same-state
    assert is_transition_allowed("closed", "closed")
    # Disallowed regressions / terminal exits
    assert not is_transition_allowed("clearance_in_progress", "handover_pending")
    assert not is_transition_allowed("closed", "approving")
    assert not is_transition_allowed("withdrawn", "approving")
    assert not is_transition_allowed("archived", "closed")


def test_workdays_between_respects_holidays_and_makeup_workdays() -> None:
    holidays = frozenset({date(2026, 5, 1), date(2026, 5, 4), date(2026, 5, 5)})
    makeups = frozenset({date(2026, 5, 9)})  # Saturday makeup workday
    # Apr 30 (Thu) -> May 9 (Sat): May 6 (Wed), 7 (Thu), 8 (Fri), 9 (Sat makeup) = 4 workdays
    assert workdays_between(date(2026, 4, 30), date(2026, 5, 9), holidays, makeups) == 4


def test_is_node_stuck_and_sla_pause() -> None:
    entered = datetime(2026, 12, 1, 2, 0, tzinfo=UTC)  # 2026-12-01 10:00 CST (Tue)
    now = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)  # 2026-12-04 11:00 CST (Fri) -> 3 workdays
    stuck, days = is_node_stuck(
        entered,
        now=now,
        threshold_workdays=2,
        holidays=frozenset(),
        makeups=frozenset(),
    )
    assert stuck is True
    assert days == 3

    paused_stuck, paused_days = is_node_stuck(
        entered,
        now=now,
        threshold_workdays=2,
        holidays=frozenset(),
        makeups=frozenset(),
        sla_paused_reason="安环部职业健康体检排队中",
    )
    assert paused_stuck is False
    assert paused_days == 3


def test_mask_id_card_and_gm_skip_and_notice_hint() -> None:
    assert mask_id_card("440402199001011234") == "440402********1234"
    assert mask_id_card("123456") == "****"
    assert mask_id_card(None) is None

    assert should_skip_gm("员工级") is True
    assert should_skip_gm("主管级") is False
    assert should_skip_gm("经理级") is False
    assert should_skip_gm("总经理级") is False

    assert notice_days_hint("正式工") == 30
    assert notice_days_hint("实习生") == 3
    assert notice_days_hint("试用期") == 3

    base = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
    assert compute_deadline(base, 24) == datetime(2026, 12, 2, 8, 0, tzinfo=UTC)


def test_approval_mapper_custom_keyword_and_unknown() -> None:
    code, label, is_unknown = map_approval_node("自定义HR节点", {"自定义HR节点": "hr_admin"})
    assert (code, label, is_unknown) == ("hr_admin", "人事行政部", False)

    code2, _label2, unknown2 = map_approval_node("部门负责人审批")
    assert code2 == "dept_leader"
    assert unknown2 is False

    code3, _label3, unknown3 = map_approval_node("法务特殊复核")
    assert code3.startswith("unknown_")
    assert unknown3 is True

    parsed = extract_form_fields(
        [
            {"name": "姓名", "value": "张三"},
            {"name": "离职类别", "value": "主动离职"},
            {"name": "最后工作日", "value": "2026-12-31"},
            {"name": "年龄", "value": "29"},
        ]
    )
    assert parsed["name"] == "张三"
    assert parsed["leave_category"] == "主动离职"
    assert parsed["leave_date"] == date(2026, 12, 31)
    assert parsed["age"] == 29
