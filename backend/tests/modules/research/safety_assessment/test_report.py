"""报告渲染：21 键完整性、占位符替换、空列表与格式处理。"""

from __future__ import annotations

import io
from typing import Any

import pytest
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


def _context(**overrides: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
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


# ------------------------------------------------------------ 火灾危险性判级
@pytest.mark.parametrize(
    ("flash_point", "expected"),
    [
        ("13 °C（闭杯）", "甲类"),
        ("13", "甲类"),
        ("28", "乙类"),
        ("45 ℃", "乙类"),
        ("60", "乙类"),
        ("61", "丙类"),
        ("120 ℃", "丙类"),
        # 无闪点数据按原系统口径写「不适用」；非数值文本写「无数据资料」
        (None, "不适用"),
        ("", "不适用"),
        ("未提供", "无数据资料"),
    ],
)
def test_fire_class_of(flash_point, expected) -> None:
    """GB 50160：闪点 <28 甲类、28~60 乙类、>60 丙类；缺失按原系统口径写文字。"""
    assert report.fire_class_of(flash_point) == expected


def test_fire_class_of_converts_fahrenheit() -> None:
    """华氏度要先换算再看区间：140 ℉ = 60 ℃，属乙类。"""
    assert report.fire_class_of("140 ℉") == "乙类"


# ------------------------------------------------------ 方程式 SMILES 抽取
def test_equation_smiles_from_substances() -> None:
    from app.modules.research.safety_assessment.service import files

    substances: list[dict[str, object]] = [
        {"role": "reactant", "smiles": "OO"},
        {"role": "reactant", "smiles": "Nc1nc(Cl)nc(O)c1"},
        {"role": "product", "smiles": "O"},
    ]
    result = files._equation_smiles(substances)

    assert result == {"reactants": ["OO", "Nc1nc(Cl)nc(O)c1"], "products": ["O"]}


def test_equation_smiles_dedupes() -> None:
    from app.modules.research.safety_assessment.service import files

    substances: list[dict[str, object]] = [
        {"role": "reactant", "smiles": "OO"},
        {"role": "reactant", "smiles": "OO"},
        {"role": "product", "smiles": "O"},
    ]
    result = files._equation_smiles(substances)

    assert result is not None
    assert result["reactants"] == ["OO"]


def test_equation_smiles_requires_both_sides() -> None:
    """只有一侧有 SMILES 时不画图——半张方程式会误导。"""
    from app.modules.research.safety_assessment.service import files

    assert files._equation_smiles([{"role": "reactant", "smiles": "OO"}]) is None
    assert files._equation_smiles([{"role": "product", "smiles": "O"}]) is None
    assert files._equation_smiles([{"role": "reactant", "smiles": ""}]) is None


def test_render_equation_returns_data_uri() -> None:
    from app.modules.research.safety_assessment.service import structure

    uri = structure.render_equation_data_uri(["CO"], ["CC=O"])

    assert uri.startswith("data:image/png;base64,")
    assert len(uri) > 1000


def test_render_equation_empty_when_unrenderable() -> None:
    from app.modules.research.safety_assessment.service import structure

    assert structure.render_equation_data_uri([], ["CO"]) == ""
    assert structure.render_equation_data_uri(["@@@bad"], ["CO"]) == ""


# ------------------------------------------------------ 物料行按 CAS 合并
def test_merge_material_rows_by_cas() -> None:
    """同一物质两条物料行（H2O2 / 双氧水 同 CAS）在报告里合并成一行。"""
    rows = [
        {"no": 1, "name": "H2O2", "cas_number": "7722-84-1", "mass": "", "equivalents": ""},
        {"no": 2, "name": "双氧水", "cas_number": "7722-84-1", "mass": "158.4", "equivalents": ""},
        {"no": 3, "name": "甲醇", "cas_number": "67-56-1", "mass": "", "equivalents": ""},
    ]

    merged = report.merge_material_rows(rows)

    assert len(merged) == 2
    assert merged[0]["name"] == "H2O2（双氧水）"
    assert merged[0]["mass"] == "158.4"  # 取非空值，不相加
    assert merged[0]["no"] == 1 and merged[1]["no"] == 2


def test_merge_material_rows_keeps_missing_cas_separate() -> None:
    """没有 CAS 的物料按名称区分，不能互相吞掉。"""
    rows = [
        {"no": 1, "name": "MN-SMA DM002 B", "cas_number": "", "mass": "", "equivalents": ""},
        {"no": 2, "name": "MN-IN1 DM003 A", "cas_number": "", "mass": "", "equivalents": ""},
    ]

    merged = report.merge_material_rows(rows)

    assert len(merged) == 2


def test_merge_material_rows_dedupes_same_name() -> None:
    rows = [
        {"no": 1, "name": "水", "cas_number": "", "mass": "", "equivalents": ""},
        {"no": 2, "name": "水", "cas_number": "", "mass": "", "equivalents": ""},
    ]

    merged = report.merge_material_rows(rows)

    assert len(merged) == 1


def test_merge_material_rows_by_name_after_translation() -> None:
    """中文化后同一物质可能一条有 CAS、一条没有，名字相同也要合并。"""
    rows = [
        {"no": 1, "name": "碳酸钾", "cas_number": "584-08-7", "mass": "", "equivalents": ""},
        {"no": 2, "name": "碳酸钾", "cas_number": "", "mass": "22.08", "equivalents": "0.89"},
    ]

    merged = report.merge_material_rows(rows)

    assert len(merged) == 1
    assert merged[0]["mass"] == "22.08"
    assert merged[0]["equivalents"] == "0.89"
