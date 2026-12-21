"""中文键母本适配的纯逻辑测试。"""

from io import BytesIO

from docx import Document
from docx.document import Document as DocxDocument

from app.modules.research.safety_assessment.service import report_zh


def _doc(paragraphs: list[str], table_marker: str | None = None) -> DocxDocument:
    doc = Document()
    for text in paragraphs:
        doc.add_paragraph(text)
    if table_marker:
        table = doc.add_table(rows=2, cols=3)
        table.cell(0, 0).text = "列1"
        table.cell(1, 0).text = "{{" + table_marker + "}}"
    return doc


def test_is_chinese_template_detects_zh_keys() -> None:
    doc = _doc(["{{化学方程式}}", "{{工艺描述}}"])

    assert report_zh.is_chinese_template(doc) is True


def test_is_chinese_template_false_for_english_keys() -> None:
    doc = _doc(["{{ equation_text }}", "{{ process_description }}"])

    assert report_zh.is_chinese_template(doc) is False


def test_chinese_keys_found_counts_hits() -> None:
    doc = _doc(["{{化学方程式}}", "{{项目介绍}}", "{{ store }}"])

    found = report_zh.chinese_keys_found(doc)

    assert "化学方程式" in found
    assert "项目介绍" in found
    assert "store" not in found


def test_translate_replaces_simple_keys_with_placeholders() -> None:
    doc = _doc(["{{化学方程式}}", "{{结论}}"])

    report_zh.apply_chinese_template(doc, {})

    text = "\n".join(p.text for p in doc.paragraphs)
    assert "{{ equation_text }}" in text
    assert "{{ conclusion }}" in text
    assert "化学方程式" not in text


def test_translate_maps_computed_keys() -> None:
    doc = _doc(["{{易制毒辨识}}", "{{热评估导语}}"])

    report_zh.apply_chinese_template(doc, {})

    text = "\n".join(p.text for p in doc.paragraphs)
    assert "{{ zh_precursor }}" in text
    assert "{{ zh_thermal_intro }}" in text


def test_translate_blanks_manual_keys() -> None:
    """车间/生产设备/参考文献 是人工填写的，翻译后应为空而不是留下占位符。"""
    doc = _doc(["车间：{{车间}}"])

    report_zh.apply_chinese_template(doc, {})

    assert doc.paragraphs[0].text == "车间："


def _doc_with_headers(headers: list[str], marker: str) -> DocxDocument:
    doc = Document()
    doc.add_paragraph("表格：")
    table = doc.add_table(rows=2, cols=len(headers))
    for index, header in enumerate(headers):
        table.cell(0, index).text = header
    table.cell(1, 0).text = "{{" + marker + "}}"
    return doc


def test_material_rows_filled_by_header() -> None:
    """按表头把物料填进对应列，而不是按列顺序硬塞。"""
    doc = _doc_with_headers(["序号", "原辅料名称", "火险分类", "物料形态"], "原辅材料行")
    context = {"materials": [{"no": 1, "name": "H2O2", "role_label": "反应物"}]}

    report_zh.apply_chinese_template(doc, context)

    assert len(doc.tables[0].rows) == 2  # 表头 + 1 条数据
    row = doc.tables[0].rows[1].cells
    assert row[0].text == "1"
    assert row[1].text == "H2O2"
    # 平台没有「火险分类」「物料形态」，必须留空，不能把名称塞进形态列
    assert row[2].text == ""
    assert row[3].text == ""


def test_material_marker_row_is_removed() -> None:
    doc = _doc_with_headers(["序号", "名称"], "原辅材料行")

    report_zh.apply_chinese_template(doc, {"materials": []})

    texts = [c.text for row in doc.tables[0].rows for c in row.cells]
    assert all("原辅材料行" not in text for text in texts)


def test_thermal_marker_fills_single_summary_row() -> None:
    """热评估行是步骤汇总表：一行填完，不按指标条数展开。"""
    doc = _doc_with_headers(["反应步骤", "工艺危险度", "失控严重度", "风险矩阵", "MTSR(℃)"], "热评估行")
    context = {
        "step_name": "MN-IN1",
        "indicators": [
            {"label": "工艺危险度评估", "value": "", "grade_label": "3级"},
            {"label": "失控严重度评估", "value": "86", "grade_label": "2级"},
            {"label": "风险矩阵评估", "value": "", "grade_label": "I"},
        ],
        "thermal_params": [
            {"label": "最高合成反应温度 MTSR", "value": "88.6"},
        ],
    }

    report_zh.apply_chinese_template(doc, context)

    assert len(doc.tables[0].rows) == 2
    row = [cell.text for cell in doc.tables[0].rows[1].cells]
    assert row == ["MN-IN1", "3级", "2级", "I", "88.6"]


def test_build_zh_values_identify_absent_lists() -> None:
    values = report_zh.build_zh_values({"regulatory_hits": []})

    assert values["zh_precursor"] == "不涉及"


def test_build_zh_values_identify_hits() -> None:
    context = {
        "regulatory_hits": [{"list_name": "易制毒化学品管理条例", "material_name": "丙酮", "matched_item": "第三类"}]
    }

    values = report_zh.build_zh_values(context)

    assert "丙酮" in values["zh_precursor"]
    assert "易制毒" in values["zh_precursor"]


def test_build_zh_values_waste_without_data_is_not_absent() -> None:
    """没有三废数据时不能写「不涉及」——那是没有依据的结论。"""
    values = report_zh.build_zh_values({"wastes": []})

    assert values["zh_waste"] != "不涉及"
    assert "尚未" in values["zh_waste"]


def test_build_zh_values_intro_avoids_duplicate_name() -> None:
    context = {"project_name": "米诺地尔", "api_name": "米诺地尔", "step_name": "MN-IN1"}

    values = report_zh.build_zh_values(context)

    assert "米诺地尔（米诺地尔）" not in values["zh_intro"]
    assert "MN-IN1" in values["zh_intro"]


def test_build_zh_values_thermal_conclusion_skips_empty_value() -> None:
    context = {
        "indicators": [
            {"label": "风险矩阵评估", "value": "", "grade_label": "I"},
        ]
    }

    values = report_zh.build_zh_values(context)

    assert "→" in values["zh_thermal_conclusion"]
    assert "评估  →" not in values["zh_thermal_conclusion"]


def test_doc_bytes_roundtrip_after_translate() -> None:
    """翻译后的文档必须仍是可正常保存的 docx。"""
    doc = _doc(["{{化学方程式}}"], table_marker="原辅材料行")

    report_zh.apply_chinese_template(doc, {})

    buffer = BytesIO()
    doc.save(buffer)
    assert buffer.getvalue()[:2] == b"PK"


# ---------------------------------------------------------- 判据句与建议措施
def test_judgement_uses_measured_relation() -> None:
    """判据句要把温度关系写出来，评审能核对结论是否站得住。"""
    from app.modules.research.safety_assessment.service import thermal

    params = {"mtt": 64.7, "mtsr": 88.6, "td24": 107.9}
    levels = {"hazard": "3级", "severity": "2级", "likelihood": "1级", "matrix": "I"}

    text = thermal.build_judgement("MN-IN1", params, levels)

    assert "工艺危险度 3级" in text
    assert "64.7" in text and "88.6" in text and "107.9" in text
    assert "≤ MTSR" in text


def test_judgement_without_params_is_honest() -> None:
    from app.modules.research.safety_assessment.service import thermal

    text = thermal.build_judgement("X", {}, {"hazard": "—"})

    assert "无法给出判据" in text


def test_measures_include_interlock_when_mtsr_over_mtt() -> None:
    from app.modules.research.safety_assessment.service import thermal

    measures = thermal.build_measures({"mtt": 64.7, "mtsr": 88.6, "td24": 107.9}, {})

    assert any("联锁" in item for item in measures)
    assert any("64.7" in item for item in measures)


def test_measures_add_emergency_when_margin_small() -> None:
    from app.modules.research.safety_assessment.service import thermal

    measures = thermal.build_measures({"mtt": 60, "mtsr": 88.6, "td24": 100}, {})

    assert any("应急方案" in item for item in measures)


def test_measures_fallback_when_nothing_triggered() -> None:
    from app.modules.research.safety_assessment.service import thermal

    measures = thermal.build_measures({"mtt": 100, "mtsr": 50, "td24": 200, "tmrad": 48}, {})

    assert len(measures) == 1
    assert "未触发专项措施" in measures[0]


# ------------------------------------------------------ 三废/投料 分组编号
def test_waste_text_is_numbered_per_step() -> None:
    context = {
        "step_name": "MN-IN1",
        "wastes": [
            {"type_label": "废液", "component": "甲醇、水", "amount": "3.2 kg", "handling": "委外处置"},
            {"type_label": "废渣", "component": "滤饼", "amount": "0.4 kg", "handling": "焚烧"},
        ],
    }

    text = report_zh.build_zh_values(context)["zh_waste"]

    assert "共产生废料 2 项" in text
    assert "（1）MN-IN1" in text
    assert text.count("\n1. ") + text.count("1. 废液") >= 1
    assert "3.2 kg" in text


def test_feeding_text_is_numbered() -> None:
    context = {
        "step_name": "MN-IN1",
        "feeding_risks": [
            {"step_desc": "滴加双氧水", "reason": "加料过快", "risk_level_label": "中风险"},
        ],
    }

    text = report_zh.build_zh_values(context)["zh_feeding"]

    assert "共 1 条" in text
    assert "1. 滴加双氧水" in text


def test_thermal_summary_includes_report_page() -> None:
    context = {
        "step_name": "MN-IN1",
        "report_page": "第23、25页",
        "indicators": [{"label": "工艺危险度评估", "value": "", "grade_label": "3级"}],
    }
    doc = Document()
    table = doc.add_table(rows=2, cols=2)
    table.cell(0, 0).text = "反应步骤"
    table.cell(0, 1).text = "评估报告页码"
    table.cell(1, 0).text = "{{热评估行}}"

    report_zh.apply_chinese_template(doc, context)

    assert table.rows[1].cells[1].text == "第23、25页"


# ---------------------------------------------------------- 火险分类口径
def test_fire_class_marks_missing_sds() -> None:
    from app.modules.research.safety_assessment.service.report import fire_class_of

    assert fire_class_of(None, has_sds=False) == "未上传 SDS"
    assert fire_class_of("9.7 °C", has_sds=False) == "未上传 SDS"


def test_fire_class_not_applicable_without_flash_point() -> None:
    """无机盐、水、双氧水这类没闪点的，原系统写「不适用」。"""
    from app.modules.research.safety_assessment.service.report import fire_class_of

    assert fire_class_of(None, has_sds=True) == "不适用"
    assert fire_class_of("", has_sds=True) == "不适用"


def test_fire_class_no_data_text() -> None:
    from app.modules.research.safety_assessment.service.report import fire_class_of

    assert fire_class_of("无数据资料", has_sds=True) == "无数据资料"
    assert fire_class_of("N/A", has_sds=True) == "无数据资料"


def test_fire_class_by_flash_point() -> None:
    from app.modules.research.safety_assessment.service.report import fire_class_of

    assert fire_class_of("9.7 °C", has_sds=True) == "甲类"
    assert fire_class_of("35 ℃", has_sds=True) == "乙类"
    assert fire_class_of("120 ℃", has_sds=True) == "丙类"
    assert fire_class_of("140 ℉", has_sds=True) == "乙类"
