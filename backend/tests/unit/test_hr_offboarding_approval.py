"""飞书审批映射与解析单测（不触网）。"""

from __future__ import annotations

from datetime import UTC, datetime

from app.modules.hr.feishu.approval import _parse_form, _parse_ms
from app.modules.hr.feishu.approval_mapper import (
    approval_node_sort_key,
    resolve_approval_node_code,
    resolve_clearance_node_code,
)


def test_resolve_node_code_prefers_runtime_mapping() -> None:
    mapping = {"飞书自定义节点": "ehss"}
    assert resolve_approval_node_code("飞书自定义节点", "", mapping) == "ehss"
    assert resolve_approval_node_code("", "custom-1", {"custom-1": "gm"}) == "gm"


def test_resolve_node_code_falls_back_to_keywords() -> None:
    assert resolve_approval_node_code("部门负责人审批") == "dept_leader"
    assert resolve_approval_node_code("安全环保部评估") == "ehss"
    assert resolve_approval_node_code("人事行政部复核") == "hr_admin"
    assert resolve_approval_node_code("总经理审批") == "gm"
    assert resolve_approval_node_code("发起人提交") == "apply"


def test_resolve_node_code_unknown_is_degraded_not_dropped() -> None:
    code = resolve_approval_node_code("某个新加的节点/第2步")
    assert code.startswith("unknown_")
    assert " " not in code and "/" not in code
    assert approval_node_sort_key(code) == 99
    assert approval_node_sort_key("dept_leader") == 2


def test_resolve_clearance_node_code() -> None:
    assert resolve_clearance_node_code("网络管理员") == "network_admin"
    assert resolve_clearance_node_code("不存在节点") is None


def test_parse_ms_handles_zero_and_invalid() -> None:
    assert _parse_ms("0") is None
    assert _parse_ms("") is None
    assert _parse_ms(None) is None
    assert _parse_ms("not-a-number") is None
    parsed = _parse_ms("1732669200000")
    assert parsed is not None
    assert parsed.tzinfo == UTC
    assert parsed == datetime(2024, 11, 27, 1, 0, tzinfo=UTC)


def test_parse_form_accepts_json_string_and_skips_invalid() -> None:
    raw = '[{"custom_id":"leave_type","name":"离职类别","type":"radio","value":"主动离职"}]'
    fields = _parse_form(raw)
    assert len(fields) == 1
    assert fields[0].name == "离职类别"
    assert _parse_form("{not-json") == []
    assert _parse_form(None) == []
