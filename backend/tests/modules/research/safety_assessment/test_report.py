"""报告渲染：21 键完整性、占位符替换、空列表与格式处理。"""

from __future__ import annotations

import io

from docx import Document

from app.modules.research.safety_assessment.service import report

EXPECTED_KEYS = {
    "project_name",
    "api_name",
    "cas_number",
    "step_no",
    "step_name",
    "equation_text",
    "is_balanced",
    "process_description",
    "materials",
    "thermal_params",
    "grade",
    "grade_label",
    "indicators",
    "hazards",
    "regulatory_hits",
    "feeding_risks",
    "wastes",
    "findings",
    "conclusion",
    "assessor",
    "assessed_at",
}


def _context(**overrides):
    base = {
        "project_name": "测试品种",
        "api_name": "测试 API",
        "cas_number": "50-00-0",
        "step_no": 2,
        "step_name": "还原",
        "equation_text": "A + B = C",
        "is_balanced": True,
        "process_description": "控温滴加",
        "materials": [
            {
                "no": 1,
                "name": "甲醛",
                "role_label": "反应物",
                "cas_number": "50-00-0",
                "equivalents": "1",
                "mass": "30",
            },
            {"no": 2, "name": "甲醇", "role_label": "溶剂", "cas_number": "67-56-1", "equivalents": "", "mass": "200"},
        ],
        "thermal_params": [{"label": "MTSR", "value": "80"}],
        "grade": "medium",
        "grade_label": "中风险",
        "indicators": [{"label": "绝热温升", "value": "60", "grade_label": "中风险", "threshold_hint": "≤50 为低"}],
        "hazards": [{"name": "甲醛", "cas_number": "50-00-0", "ghs": "H301", "statements": "吞咽有毒"}],
        "regulatory_hits": [
            {
                "list_name": "重点监管危险化学品",
                "material_name": "甲醇",
                "matched_item": "甲醇",
                "category": "溶剂",
                "limit_value": "-",
            }
        ],
        "feeding_risks": [
            {"step_desc": "滴加甲醛", "risk_level_label": "中风险", "reason": "放热集中", "suggestion": "控速"}
        ],
        "wastes": [],
        "findings": [
            {"category_label": "热风险", "severity_label": "高", "title": "MTSR 高于 MTT", "detail": "需降温"}
        ],
        "conclusion": "综合评级：中风险",
        "assessor": "梁学超",
        "assessed_at": "2026-12-03 10:00",
    }
    base.update(overrides)
    return base


def test_report_keys_are_21() -> None:
    assert len(report.REPORT_KEYS) == 21
    assert set(report.REPORT_KEY_NAMES) == EXPECTED_KEYS
    assert len(report.LIST_KEY_NAMES) == 8


def test_default_template_covers_every_key() -> None:
    content = report.build_default_template()
    doc = Document(io.BytesIO(content))
    text = report.document_text(doc)
    for key in EXPECTED_KEYS:
        assert f"{{{{ {key}" in text, f"内置母本缺少 {{ {key} }}"


def test_render_replaces_all_placeholders() -> None:
    content = report.render_report(report.build_default_template(), _context())
    text = report.document_text(Document(io.BytesIO(content)))

    assert "{{" not in text
    assert "测试品种" in text
    assert "甲醛" in text
    assert "中风险" in text
    assert "MTSR 高于 MTT" in text
    assert "梁学超" in text


def test_empty_list_removes_template_row() -> None:
    content = report.render_report(report.build_default_template(), _context())
    doc = Document(io.BytesIO(content))
    # 内置母本表格顺序：基本信息 / 物料 / 放热参数 / 指标 / 危害 / 法规 / 投料 / 三废 / 发现
    waste_table = doc.tables[7]
    assert len(waste_table.rows) == 1  # 只剩表头
    material_table = doc.tables[1]
    assert len(material_table.rows) == 3  # 表头 + 2 条物料


def test_render_formats_bool_and_float() -> None:
    content = report.render_report(report.build_default_template(), _context(is_balanced=False, step_no=3))
    text = report.document_text(Document(io.BytesIO(content)))
    assert "否" in text
    assert "3" in text
