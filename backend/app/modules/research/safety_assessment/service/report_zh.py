"""兼容原系统的中文占位符母本。

原 safety-assessment 的报告母本是「中文键」版式：`{{化学方程式}}`、`{{原辅材料行}}`、
`{{易制毒辨识}}`……公司现用的 `4-工艺安全评估报告-keyed.docx` 就是这种。

平台自己的键是英文点号路径（`{{ equation_text }}`、`{{ materials.name }}`）。为了不逼
用户改母本，这里做一层翻译：把文档里的中文占位符改写成等价的英文路径（表格行标记
改写成整行的逐列占位符），之后照常用平台渲染器填充。

翻译只动占位符文本，不动版式；中文键里那些平台没有对应字段的（项目介绍、热评估导语、
易制毒辨识…），由 `build_zh_values()` 依据已有数据即时拼一段文字。
"""

from __future__ import annotations

import copy
import logging
from collections.abc import Iterable, Mapping
from typing import Any

from docx.document import Document as DocxDocument
from docx.table import Table, _Cell
from docx.text.paragraph import Paragraph

from app.modules.research.safety_assessment.service import thermal as thermal_service

logger = logging.getLogger(__name__)

#: 中文键 → 平台上下文路径（这些是「一一对应」的，直接换名即可）
SIMPLE_MAP: dict[str, str] = {
    "化学方程式": "equation_text",
    "工艺描述": "process_description",
    "结论": "conclusion",
}

#: 需要即时拼文字的中文键 → 上下文里预先算好的 ASCII 键
COMPUTED_MAP: dict[str, str] = {
    "项目介绍": "zh_intro",
    "易制毒辨识": "zh_precursor",
    "易制爆辨识": "zh_explosive",
    "监控化学品辨识": "zh_monitored",
    "剧毒辨识": "zh_highly_toxic",
    "每步危险因素分析": "zh_feeding",
    "储存使用风险": "zh_storage",
    "三废情况": "zh_waste",
    "易燃液体危险特性": "zh_flammable",
    "附件1_MSDS数据": "zh_msds",
    "附件2_易制爆注意事项": "zh_explosive_note",
    "热评估导语": "zh_thermal_intro",
    "热评估结论": "zh_thermal_conclusion",
    "热评估措施": "zh_thermal_measures",
}

#: 原系统留空的键（人工填写），平台不提供内容
BLANK_KEYS: set[str] = {"车间", "生产设备", "参考文献"}

#: 表格行标记 → 数据源 + 「表头关键词 → 字段」匹配规则
#:
#: 必须按表头文字匹配，不能按列顺序：真实母本里标记常放在第 2 列，且列名与平台字段
#: 并不一一对应（如「火险分类」「物料形态」平台没有），按位置填会把数据错行。
ROW_SOURCES: dict[str, str] = {
    "原辅材料行": "materials",
    "危化品辨识行": "hazards",
}

#: 列匹配规则：任一关键词命中表头即取该字段；命中不了就留空
MATERIAL_COLUMNS: list[tuple[tuple[str, ...], str]] = [
    (("序号", "编号"), "no"),
    # 「物料形态」里含「物料」二字，必须先判成形态，否则会被当成名称填进去
    (("形态", "性状", "状态"), "physical_state"),
    (("火险", "火灾危险性"), "fire_class"),
    (("名称", "原辅料", "物料"), "name"),
    (("角色", "用途"), "role_label"),
    (("CAS",), "cas_number"),
    (("当量", "摩尔"), "equivalents"),
    (("投料量", "用量", "质量", "重量"), "mass"),
]

HAZARD_COLUMNS: list[tuple[tuple[str, ...], str]] = [
    (("序号", "编号"), "no"),
    (("名称", "物质"), "name"),
    (("CAS",), "cas_number"),
    (("危险特性", "危害", "GHS", "H 码", "H码"), "statements"),
    (("闪点",), "flash_point"),
    (("火灾危险性", "火灾危险类别", "危险性类别", "火险"), "fire_class"),
]

COLUMN_RULES: dict[str, list[tuple[tuple[str, ...], str]]] = {
    "materials": MATERIAL_COLUMNS,
    "hazards": HAZARD_COLUMNS,
}

#: 「热评估行」是一张**步骤汇总表**（一行一个反应步骤），不是指标明细列表，
#: 所以单独处理：按表头关键词从五项评级与放热参数里取单个值。
THERMAL_SUMMARY_RULES: list[tuple[tuple[str, ...], str]] = [
    (("反应步骤", "工序", "步骤"), "step"),
    (("工艺危险度",), "hazard_level"),
    (("失控严重度", "严重度"), "severity"),
    (("失控可能性", "可能性"), "likelihood"),
    (("风险矩阵", "矩阵"), "matrix"),
    (("MTSR",), "mtsr"),
    (("TD24", "T_D24", "TD 24"), "td24"),
    (("页码", "附件"), "report_page"),
]

#: 平台字段 → 取值（供表头匹配后使用）
ROW_MARKERS: dict[str, str] = {"原辅材料行": "materials", "危化品辨识行": "hazards", "热评估行": "thermal"}

#: 认定「这是一份中文母本」的最小键数：原系统 DATA_KEYS + PROSE_KEYS 里至少命中这么多
ZH_KEY_MIN_HITS = 8

ALL_ZH_KEYS: tuple[str, ...] = (*SIMPLE_MAP, *COMPUTED_MAP, *(k for k in BLANK_KEYS), *ROW_MARKERS)


def _iter_cells(table: Table) -> Iterable[_Cell]:
    seen: set[Any] = set()
    for row in table.rows:
        for cell in row.cells:
            if cell._tc in seen:  # noqa: SLF001 - 合并单元格会重复返回，按底层元素去重
                continue
            seen.add(cell._tc)  # noqa: SLF001
            yield cell


def _all_paragraphs(doc: DocxDocument) -> Iterable[Paragraph]:
    yield from doc.paragraphs
    for table in doc.tables:
        for cell in _iter_cells(table):
            yield from cell.paragraphs


def _replace_in_paragraph(paragraph: Paragraph, mapping: Mapping[str, str]) -> None:
    """把段落里的中文占位符换成对应文本；Word 会把 `{{ }}` 拆到多个 run，需整体写回。"""
    text = paragraph.text
    if "{{" not in text:
        return
    rendered = text
    for zh, target in mapping.items():
        # 翻译成平台占位符（必须带花括号），空目标表示这个槽位留空
        replacement = "{{ " + target + " }}" if target else ""
        rendered = rendered.replace("{{" + zh + "}}", replacement).replace("{{ " + zh + " }}", replacement)
    if rendered == text:
        return
    runs = paragraph.runs
    if not runs:
        paragraph.add_run(rendered)
        return
    runs[0].text = rendered
    for run in runs[1:]:
        run.text = ""


def _column_field(header: str, rules: list[tuple[tuple[str, ...], str]]) -> str | None:
    """按表头文字判断这一列该填哪个字段。"""
    text = header.replace("\n", "").replace(" ", "")
    if not text:
        return None
    for keywords, field in rules:
        if any(keyword in text for keyword in keywords):
            return None if field == "__skip__" else field
    return None


def _thermal_summary_values(context: Mapping[str, Any]) -> dict[str, str]:
    """把五项评级与放热参数摊平成「一步」的汇总值。"""
    indicators = context.get("indicators") or []
    params = context.get("thermal_params") or []

    def find_indicator(keyword: str) -> str:
        for row in indicators:
            if not isinstance(row, Mapping):
                continue
            if keyword in str(row.get("label") or ""):
                return str(row.get("grade_label") or "")
        return ""

    def find_param(keyword: str) -> str:
        for row in params:
            if not isinstance(row, Mapping):
                continue
            if keyword in str(row.get("label") or ""):
                return str(row.get("value") or "")
        return ""

    return {
        "step": str(context.get("step_name") or ""),
        "hazard_level": find_indicator("工艺危险度"),
        "severity": find_indicator("严重度"),
        "likelihood": find_indicator("可能性"),
        "matrix": find_indicator("风险矩阵"),
        "mtsr": find_param("MTSR"),
        "td24": find_param("T_D24") or find_param("TD24"),
        "report_page": str(context.get("report_page") or ""),
    }


def _fill_marker_table(table: Table, marker: str, context: Mapping[str, Any]) -> bool:
    """按表头把含中文行标记的表格填好，返回是否处理了该表。"""
    marker_text = "{{" + marker + "}}"
    marker_row_index = None
    for index, row in enumerate(table.rows):
        if any(marker_text in cell.text or "{{ " + marker + " }}" in cell.text for cell in row.cells):
            marker_row_index = index
            break
    if marker_row_index is None:
        return False

    headers = [cell.text for cell in table.rows[0].cells]
    marker_row = table.rows[marker_row_index]

    if marker == "热评估行":
        values = _thermal_summary_values(context)
        for offset, header in enumerate(headers):
            field = _column_field(header, THERMAL_SUMMARY_RULES)
            if field and offset < len(marker_row.cells):
                marker_row.cells[offset].text = values.get(field, "")
        return True

    source = ROW_SOURCES.get(marker)
    rules = COLUMN_RULES.get(source or "", [])
    rows_data = [item for item in (context.get(source) or []) if isinstance(item, Mapping)]

    # 按表头算出每列取哪个字段，先把取值定下来，避免逐行重复匹配
    fields = [_column_field(header, rules) for header in headers]

    template_tr = marker_row._tr  # noqa: SLF001 - python-docx 没有公开的行复制接口
    created: list[Any] = []
    for _item in rows_data:
        new_tr = copy.deepcopy(template_tr)
        (created[-1] if created else template_tr).addnext(new_tr)
        created.append(new_tr)

    # 副本插在模板行之后，按索引依次回填；填完再删模板行，否则占位符会留在文档里
    for index, item in enumerate(rows_data):
        row = table.rows[marker_row_index + 1 + index]
        for offset in range(len(headers)):
            field = fields[offset]
            if field is None or offset >= len(row.cells):
                continue
            row.cells[offset].text = str(item.get(field) or "")

    template_tr.getparent().remove(template_tr)
    return True


def trim_trailing_blank_rows(table: Table) -> int:
    """删掉表格尾部完全空白的行（母本里给人工预留的行）。

    母本的表 1 通常预留了十来个空行方便手填；平台按数据展开后，这些预留行会留在
    报告里变成一片空白，评审会以为数据缺了。只删尾部连续空行，中间的空行不动
    （中间空行可能是有意的分隔）。
    """
    removed = 0
    while len(table.rows) > 1:
        last_row = table.rows[-1]
        if any(cell.text.strip() for cell in last_row.cells):
            break
        last_row._tr.getparent().remove(last_row._tr)  # noqa: SLF001 - python-docx 未公开删行
        removed += 1
    return removed


def is_chinese_template(doc: DocxDocument) -> bool:
    """判断母本是不是中文键版式。"""
    text = "\n".join(p.text for p in _all_paragraphs(doc))
    return "{{" in text and sum(1 for key in ALL_ZH_KEYS if "{{" + key + "}}" in text.replace(" ", "")) > 0


def chinese_keys_found(doc: DocxDocument) -> set[str]:
    """母本里实际出现的中文键（用于上传校验）。"""
    text = "\n".join(p.text for p in _all_paragraphs(doc)).replace(" ", "")
    return {key for key in ALL_ZH_KEYS if "{{" + key + "}}" in text}


def apply_chinese_template(doc: DocxDocument, context: Mapping[str, Any]) -> int:
    """把中文键母本就地填好，返回处理的键数量。

    两件事：
    1. 表格行标记（原辅材料行/危化品辨识行/热评估行）按表头匹配直接填值并展开行；
    2. 其余中文占位符翻译成平台英文路径，交给统一渲染器填充。
    """
    handled: set[str] = set()

    for table in doc.tables:
        for marker in ROW_MARKERS:
            if _fill_marker_table(table, marker, context):
                handled.add(marker)
                trim_trailing_blank_rows(table)

    for paragraph in _all_paragraphs(doc):
        _replace_in_paragraph(paragraph, SIMPLE_MAP)
        _replace_in_paragraph(paragraph, COMPUTED_MAP)
        for key in BLANK_KEYS:
            _replace_in_paragraph(paragraph, {key: ""})

    logger.info(
        "report template filled from chinese keys",
        extra={"biz_module": "research", "handled": sorted(handled)},
    )
    return len(handled)


# ---------------------------------------------------------------- 中文槽位内容
_NONE_TEXT = "不涉及"


def _hit_items(context: Mapping[str, Any], list_keyword: str) -> list[str]:
    """按清单名关键字筛法规命中，返回「物质（命中条目）」描述。"""
    rows = context.get("regulatory_hits") or []
    found: list[str] = []
    for row in rows:
        if not isinstance(row, Mapping):
            continue
        name = str(row.get("list_name") or "")
        if list_keyword not in name:
            continue
        material = str(row.get("material_name") or "")
        item = str(row.get("matched_item") or "")
        # 章节名本身常带含量括号（过氧化氢溶液（含量>8%）），再套一层就变成
        # 「过氧化氢溶液（含量>8%）（过氧化氢溶液（含量>8%））」——重复时只留章节名
        text = material if (not item or item in material) else f"{material}（{item}）"
        if text and text not in found:
            found.append(text)
    return found


def _identify_text(context: Mapping[str, Any], keyword: str, law: str) -> str:
    items = _hit_items(context, keyword)
    if not items:
        return _NONE_TEXT
    return f"本项目涉及{'、'.join(items[:10])}，须按{law}的相关要求管理。"


def _find_indicator(indicators: list[Any], keyword: str) -> str:
    """从指标行里按关键字取等级（如「工艺危险度」→ 3级）。"""
    for row in indicators:
        if isinstance(row, Mapping) and keyword in str(row.get("label") or ""):
            return str(row.get("grade_label") or "")
    return ""


def build_zh_values(context: Mapping[str, Any]) -> dict[str, str]:
    """依据平台已有数据，拼出中文母本需要、但平台没有独立字段的那些槽位。"""
    project = str(context.get("project_name") or "")
    api = str(context.get("api_name") or "")
    step = str(context.get("step_name") or "")
    materials = context.get("materials") or []
    hazards = context.get("hazards") or []
    wastes = context.get("wastes") or []
    feeding = context.get("feeding_risks") or []
    indicators = context.get("indicators") or []
    grade_label = str(context.get("grade_label") or "")

    names = [str(m.get("name")) for m in materials if isinstance(m, Mapping) and m.get("name")]
    if project and api and project != api:
        owner = f"{project}（{api}）"
    else:
        owner = project or api
    intro_parts = [f"本项目为{owner}的{step}工序" if owner else f"{step}工序"]
    if names:
        intro_parts.append(f"涉及原料及助剂 {len(names)} 种：{'、'.join(names[:8])}")
    # 有 AI 草稿就用草稿（多段叙述）；没有则退回模板句
    draft_intro = str(context.get("prose_intro") or "").strip()
    intro = draft_intro or ("，".join(intro_parts) + "。")

    feeding_text = _NONE_TEXT
    if feeding:
        step = str(context.get("step_name") or "本工序")
        items = [
            f"{index}. {row.get('step_desc')}：{row.get('reason')}（{row.get('risk_level_label')}）"
            for index, row in enumerate(
                (row for row in feeding if isinstance(row, Mapping)), start=1
            )
        ]
        feeding_text = f"本工序重点投料风险共 {len(items)} 条：\n（1）{step}：\n" + "\n".join(items)

    storage_text = "尚未录入物质 SDS，暂无储存与使用风险数据。"
    if hazards:
        lines = []
        for row in hazards:
            if not isinstance(row, Mapping):
                continue
            name = row.get("name") or ""
            statements = row.get("statements") or ""
            if name:
                lines.append(f"{name}：{statements or '见 SDS'}")
        storage_text = "\n".join(lines) if lines else _NONE_TEXT

    waste_text = "尚未生成三废清单（需先完成一次完整评估）。"
    if wastes:
        step = str(context.get("step_name") or "本工序")
        items = [
            f"{index}. {row.get('type_label')}：包含物质 {row.get('component')}；"
            f"产生量 {row.get('amount') or '未估算'}；处置 {row.get('handling')}"
            for index, row in enumerate(
                (row for row in wastes if isinstance(row, Mapping)), start=1
            )
        ]
        if items:
            waste_text = f"本项目共产生废料 {len(items)} 项：\n（1）{step}：\n" + "\n".join(items)

    flammable = [
        str(row.get("name"))
        for row in hazards
        if isinstance(row, Mapping) and row.get("name")
    ]
    flammable_text = (
        f"本项目涉及{'、'.join(flammable[:10])}等物料，其危险特性见本节 MSDS 数据，"
        "应远离火源、控制静电并配备相应消防器材。"
        if flammable
        else "尚未录入物质 SDS，暂无易燃液体危险特性数据。"
    )

    msds_text = "尚未录入物质 SDS，MSDS 数据待补充。"
    if hazards:
        lines = []
        for row in hazards:
            if not isinstance(row, Mapping):
                continue
            ghs = row.get("ghs") or ""
            statements = row.get("statements") or ""
            lines.append(f"{row.get('name')}（CAS {row.get('cas_number') or '—'}）：{ghs}；{statements}")
        msds_text = "\n".join(lines) if lines else _NONE_TEXT

    indicator_text = "；".join(
        (
            f"{row.get('label')} {row.get('value')} → {row.get('grade_label')}"
            if row.get("value")
            else f"{row.get('label')} → {row.get('grade_label')}"
        )
        for row in indicators
        if isinstance(row, Mapping)
    )
    thermal_intro = (
        "依据 GB/T 42300-2022《精细化工反应安全风险评估规范》，"
        "根据反应量热与绝热加速量热数据计算工艺危险度。"
    )
    thermal_conclusion = indicator_text or "尚无可用的放热参数，无法给出热风险评估结论。"

    # 免于量热测试：低热风险步骤可以不做 RC1/DSC，但报告必须说明「为什么没做」，
    # 否则这一章空着，评审一定会追问。
    waived = bool(context.get("thermal_waived"))
    waive_reason = str(context.get("thermal_waive_reason") or "").strip()
    if waived:
        # 免量热时不用「各项指标 → 未评估」这种话：没有量热数据本就评不了，
        # 应直接说明为什么没做，以及什么情况下要补做。
        thermal_intro = (
            "依据 GB/T 42300-2022《精细化工反应安全风险评估规范》，"
            "本步骤经工艺风险评估判定为低热风险，未开展量热测试。"
        )
        thermal_conclusion = (
            "本步骤未开展量热测试（RC1/DSC），依据如下："
            + (f"{waive_reason}。" if waive_reason else "工艺风险评估判定为低热风险。")
            + "如后续工艺条件（投料量、浓度、温度）发生变更，需重新评估是否需要量热。"
        )
    # 判据句与建议措施由参数规则生成（带具体数值），比通用套话更有说服力
    raw_params = context.get("thermal_raw_params") or {}
    live_levels = context.get("gbt_levels") or {}
    levels = {
        "hazard": str(live_levels.get("hazard") or "") or _find_indicator(indicators, "工艺危险度"),
        "severity": str(live_levels.get("severity") or "") or _find_indicator(indicators, "严重度"),
        "likelihood": str(live_levels.get("likelihood") or "") or _find_indicator(indicators, "可能性"),
        "matrix": str(live_levels.get("matrix") or "") or _find_indicator(indicators, "风险矩阵"),
    }
    if raw_params:
        step = str(context.get("step_name") or "本工序")
        judgement = thermal_service.build_judgement(step, raw_params, levels)
        thermal_conclusion = f"{judgement}\n{indicator_text}" if indicator_text else judgement
        bullets = thermal_service.build_measures(raw_params, levels)
        marks = "①②③④⑤⑥⑦⑧⑨⑩"
        thermal_measures = "\n".join(
            f"{marks[index] if index < len(marks) else '-'} {text}" for index, text in enumerate(bullets)
        )
    else:
        thermal_measures = (
            f"综合评级为{grade_label}。" if grade_label else "综合评级待评估。"
        ) + "应按评估结论控制工艺温度与加料速率，必要时设置紧急冷却与泄放设施。"
        if waived:
            thermal_measures = (
                "虽未开展量热测试，仍应控制工艺温度与加料速率，"
                "保持冷却与搅拌有效，并落实偏差管理；工艺条件变更后重新评估。"
            )

    if waived:
        thermal_measures = (
            "虽未开展量热测试，仍应控制工艺温度与加料速率，保持冷却与搅拌有效，"
            "落实偏差管理；工艺条件变更后重新评估。"
        )

    explosive_items = _hit_items(context, "易制爆")
    explosive_note = (
        "本项目涉及易制爆化学品（"
        + "、".join(explosive_items[:10])
        + "），应专库储存、双人双锁、如实登记出入库并按规定备案。"
        if explosive_items
        else _NONE_TEXT
    )

    return {
        "zh_intro": intro,
        "zh_precursor": _identify_text(context, "易制毒", "《易制毒化学品管理条例》"),
        "zh_explosive": _identify_text(context, "易制爆", "《易制爆危险化学品名录》"),
        "zh_monitored": _identify_text(context, "监控化学品", "《各类监控化学品名录》"),
        # 剧毒清单（148 条）已随代码内置，可以给出确定结论
        "zh_highly_toxic": _identify_text(context, "剧毒", "《剧毒化学品目录（2015 版）》"),
        "zh_feeding": feeding_text,
        "zh_storage": storage_text,
        "zh_waste": waste_text,
        "zh_flammable": flammable_text,
        "zh_msds": msds_text,
        "zh_explosive_note": explosive_note,
        "zh_thermal_intro": thermal_intro,
        "zh_thermal_conclusion": thermal_conclusion,
        "zh_thermal_measures": thermal_measures,
    }
