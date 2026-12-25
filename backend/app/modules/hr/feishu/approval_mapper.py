"""Mapping helpers for Feishu offboarding approval node names and form fields."""

from __future__ import annotations

import re
from collections.abc import Iterator
from datetime import date
from typing import Any

from app.modules.hr.offboarding_domain import APPROVAL_NODE_NAME_BY_CODE

_KEYWORD_RULES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("apply", ("发起", "员工申请", "提交申请", "申请人")),
    ("dept_leader", ("部门负责人", "直属上级", "部门主管", "部门经理")),
    ("exec_leader", ("分管领导", "副总", "分管副总", "分管")),
    ("ehss", ("安全环保", "安环", "ehs", "ehss", "环保部")),
    ("employee_confirm", ("员工确认", "本人确认", "离职确认")),
    ("hr_admin", ("人事行政", "人力资源", "hr", "人事部", "行政部")),
    ("gm", ("总经理", "总裁")),
)

_FORM_KEY_MAP: dict[str, str] = {
    "姓名": "name",
    "员工姓名": "name",
    "申请人": "name",
    "性别": "gender",
    "岗位": "position",
    "职位": "position",
    "一级部门": "department_level1",
    "部门": "department_level1",
    "二级部门": "department_level2",
    "班组": "department_level2",
    "岗位层级": "position_level",
    "职级": "position_level",
    "层级": "position_level",
    "人员身份": "personnel_identity",
    "员工类型": "personnel_identity",
    "用工类别": "personnel_identity",
    "学历": "education",
    "年龄": "age",
    "身份证号": "id_card_no",
    "身份证号码": "id_card_no",
    "证件号码": "id_card_no",
    "入职日期": "hire_date",
    "入职时间": "hire_date",
    "集团月报表人员分类": "group_classification",
    "离职类别": "leave_category",
    "离职类型": "leave_category",
    "离职原因": "leave_reason",
    "主动离职类别": "leave_reason",
    "被动离职类别": "leave_reason",
    "预计离职日期": "expect_leave_date",
    "期望离职日期": "expect_leave_date",
    "申请离职时间": "expect_leave_date",
    "最后工作日": "leave_date",
    "实际离职日期": "leave_date",
    "离职日期": "leave_date",
    "社保终止月份": "social_insurance_end_month",
    "社保停缴月": "social_insurance_end_month",
    "公积金终止月份": "housing_fund_end_month",
    "公积金停缴月": "housing_fund_end_month",
}


def _slugify(raw: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9\u4e00-\u9fff]+", "_", raw.strip().lower()).strip("_")
    return cleaned[:48] or "node"


def map_approval_node(
    raw_name: str,
    custom_mapping: dict[str, str] | None = None,
) -> tuple[str, str, bool]:
    """Map Feishu approval node name to ``(node_code, normalized_name, is_unknown)``."""
    name = (raw_name or "").strip()
    if not name:
        return "unknown_empty", "未知节点", True

    if custom_mapping and name in custom_mapping:
        code = custom_mapping[name].strip()
        label = APPROVAL_NODE_NAME_BY_CODE.get(code, name)
        return code, label, False

    lower = name.lower()
    for code, keywords in _KEYWORD_RULES:
        if any(kw in name or kw in lower for kw in keywords):
            return code, APPROVAL_NODE_NAME_BY_CODE.get(code, name), False

    return f"unknown_{_slugify(name)}", name, True


def _parse_date(value: Any) -> date | None:
    if value is None or value == "":
        return None
    if isinstance(value, date):
        return value
    text = str(value).strip()
    if not text:
        return None
    try:
        return date.fromisoformat(text[:10])
    except ValueError:
        return None


def _parse_int(value: Any) -> int | None:
    if value is None or value == "":
        return None
    try:
        return int(str(value).strip())
    except ValueError:
        return None


def _iter_form_widgets(form_raw: Any) -> Iterator[dict[str, Any]]:
    """Flatten a Feishu approval form payload into individual widgets.

    Two layouts are produced by Feishu approval definitions:
    - flat: ``[{"name": "...", "value": ...}, ...]``
    - grouped: ``[{"name": "<group>", "value": [[{widget}, ...]]}]`` (newer definitions,
      e.g. the 合成公司员工离职审批 form uses a single 「离职申请」 group)
    """
    if not isinstance(form_raw, list):
        return
    for item in form_raw:
        if not isinstance(item, dict):
            continue
        value = item.get("value")
        if isinstance(value, list) and value and all(isinstance(row, list) for row in value):
            for row in value:
                yield from _iter_form_widgets(row)
            continue
        yield item


def extract_form_fields(form_raw: Any) -> dict[str, Any]:
    """Extract normalized offboarding fields from a Feishu approval form JSON array."""
    extracted: dict[str, Any] = {}
    for widget in _iter_form_widgets(form_raw):
        label = str(widget.get("name") or widget.get("label") or "").strip()
        target = _FORM_KEY_MAP.get(label)
        if not target:
            continue
        value = widget.get("value")
        if isinstance(value, dict):
            value = value.get("text") or value.get("value") or value.get("name")
        if isinstance(value, list):
            value = value[0] if value else None
        if isinstance(value, (dict, list)):
            # contact / department / attachment widgets carry structured payloads,
            # not plain text values; those fields are resolved from the profile mirror.
            continue
        if target in {"hire_date", "expect_leave_date", "leave_date"}:
            parsed_date = _parse_date(value)
            if parsed_date is not None:
                extracted[target] = parsed_date
        elif target == "age":
            parsed_age = _parse_int(value)
            if parsed_age is not None:
                extracted[target] = parsed_age
        else:
            text = str(value).strip() if value is not None else ""
            if text:
                extracted[target] = text
    return extracted
