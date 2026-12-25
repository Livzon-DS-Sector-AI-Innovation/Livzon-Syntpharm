"""Unit tests for Feishu approval form field mapping (flat + grouped layouts)."""

from __future__ import annotations

from datetime import date

from app.modules.hr.feishu.approval_mapper import extract_form_fields


def test_flat_widget_array_is_supported() -> None:
    form = [
        {"name": "离职类别", "value": "主动离职"},
        {"name": "入职日期", "value": "2024-03-01"},
        {"name": "年龄", "value": "30"},
        {"name": "公司", "value": "丽珠合成"},
    ]
    fields = extract_form_fields(form)
    assert fields["leave_category"] == "主动离职"
    assert fields["hire_date"] == date(2024, 3, 1)
    assert fields["age"] == 30
    assert "公司" not in fields


def test_grouped_offboarding_form_is_flattened() -> None:
    form = [
        {
            "name": "离职申请",
            "value": [
                [
                    {"id": "w1", "name": "离职类别", "type": "radioV2", "value": "被动离职"},
                    {
                        "id": "w2",
                        "name": "申请离职时间",
                        "type": "date",
                        "value": "2026-12-27T00:00:00+08:00",
                    },
                    {
                        "id": "w3",
                        "name": "被动离职类别",
                        "type": "radioV2",
                        "value": "法定退休",
                    },
                    {
                        "id": "w4",
                        "name": "离职人",
                        "type": "contact",
                        "value": ["liwei12"],
                        "open_ids": ["ou_643f9284a1663e8b30890ec89481147e"],
                    },
                    {
                        "id": "w5",
                        "name": "部门",
                        "type": "department",
                        "value": [{"name": "炊事班", "open_id": "od-xxx"}],
                    },
                    {"id": "w6", "name": "岗位", "type": "input", "value": "厨师"},
                    {"id": "w7", "name": "层级", "type": "radioV2", "value": "主管以下"},
                    {"id": "w8", "name": "用工类别", "type": "radioV2", "value": "正式工"},
                    {"id": "w9", "name": "入职时间", "type": "date", "value": "2020-06-01T00:00:00+08:00"},
                ]
            ],
        }
    ]
    fields = extract_form_fields(form)
    assert fields["leave_category"] == "被动离职"
    assert fields["leave_reason"] == "法定退休"
    assert fields["expect_leave_date"] == date(2026, 12, 27)
    assert fields["position"] == "厨师"
    assert fields["position_level"] == "主管以下"
    assert fields["personnel_identity"] == "正式工"
    assert fields["hire_date"] == date(2020, 6, 1)
    # Structured contact/department payloads must not be flattened into text fields.
    assert "department_level1" not in fields
    assert "name" not in fields
