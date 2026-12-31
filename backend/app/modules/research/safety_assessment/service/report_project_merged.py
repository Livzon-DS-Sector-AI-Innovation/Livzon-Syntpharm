"""项目级「合并版」报告：同类内容按维度合并，不再按步骤各写一遍。

与旧版式的差异：
- 旧版式（report_project_docx）：把各步骤的单步报告拼接，投料/物料储存/三废/建议
  按步骤重复出现；
- 本版式：先由 `project_aggregate` 把数据重排成「按维度」，正文每节只出现一次，
  每条都带「适用步骤」列以保持可追溯；分步骤原文放在附录 A。

版式来源（重要）：**以公司母本为底稿**。打开母本后删掉「第一个标题及其后」的正文，
保留封面、签批表、目录、样式表、页面设置与页眉页脚，再往里写合并后的正文。
这样正文的字体（宋体 + Times New Roman）、字号（12pt）、标题样式、A4 页面与页边距
全部自动继承母本，不需要在代码里逐个设字体。母本不可用时退回「新建空白文档」。

标题编号由母本样式自带（1 / 1.1），因此本模块的标题文案**不带"一、""4.3"这类手写序号**。
"""

from __future__ import annotations

import io
import logging
import re
import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Any

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt
from docx.text.paragraph import Paragraph
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment.service import project_aggregate as aggregate
from app.modules.research.safety_assessment.service import report as report_service
from app.modules.research.safety_assessment.service import thermal as thermal_service
from app.modules.research.safety_assessment.service.report import (
    _apply_table_layout,
    fix_literal_outline_numbering,
)
from app.modules.research.safety_assessment.service.report_project_docx import _set_update_fields

logger = logging.getLogger(__name__)

DOCX_CT = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

#: 母本 A4 竖版版心宽度：21 - 左右各 2.5 = 16cm。
#: 总宽必须**小于**版心（留 0.4cm 余量），否则 WPS/Word 会"自动适应窗口"，
#: 把最窄的列压成单字竖排（原辅材料表的「序号」「火灾危险性」就是这么被压扁的）。
_PAGE_USABLE_CM = 16.0
_MAX_TABLE_CM = 15.6

#: 正文表格列宽（cm）——每列都保证至少"两字宽"，短列不再被压成竖排
_W_EQUATION = (2.8, 1.6, 8.0, 3.2)  # = 15.6
_W_MATERIAL = (1.5, 2.7, 2.2, 1.7, 3.8, 2.1, 1.6)  # 序号/名称/CAS/角色/各步骤用量/火灾危险性/形态 = 15.6
_W_HAZARD = (1.5, 3.0, 2.2, 6.6, 2.3)  # = 15.6，危险特性单列 6.6cm 放长文本
_W_FEEDING = (1.2, 2.2, 1.1, 2.3, 4.4, 4.4)  # = 15.6
_W_WASTE = (1.2, 1.3, 3.0, 3.2, 2.4, 4.5)  # = 15.6
_W_THERMAL = (1.2, 1.9, 1.6, 1.7, 1.7, 1.8, 1.5, 1.3, 1.3, 1.6)  # 10 列 = 15.6
_W_MEASURE = (1.2, 2.4, 8.6, 3.4)  # = 15.6

#: 表格正文字号（母本正文用 12pt，表格统一压到 9pt 以免挤行）
_TABLE_FONT_PT = 9


def _h_codes(ghs: str | None) -> str:
    """只保留 H 码（危险说明），去掉 P 码（防范说明）。

    SDS 解析结果里 `H272、P210、P220…` 混在一起，全塞进表格会变成 300 字；
    老报告的危险特性列只列 H 码 + 描述，这里按同一口径过滤。
    """
    text = (ghs or "").strip()
    if not text:
        return ""
    parts = [part.strip() for part in text.replace("、", ",").replace("；", ",").split(",") if part.strip()]
    hazard = [part for part in parts if part.upper().startswith("H")]
    if hazard:
        return "、".join(hazard)
    return text


def _hazard_text(item: aggregate.MaterialHazardGroup) -> str:
    """危险特性列：H 码 + 危险说明，二者都没有时写「无资料」。"""
    codes = _h_codes(item.ghs)
    statements = (item.statements or "").strip()
    return "；".join(part for part in (codes, statements) if part) or "无资料"


#: 母本里的「文档级章节」起点：这些章节与数据无关，合并版要原样保留
_DOC_LEVEL_SECTIONS = ("参考文献", "附件", "变更历史")


#: 母本 `settings.xml` 里带的 Word-2007 兼容开关。WPS 遇到这些会忽略固定列宽
#: （`autofitToFirstFixedWidthCell` / `doNotAutofitConstrainedTables` 就是干这个的），
#: 结果整张表被"自动调整"成一字一行。用户用 WPS 另存后这些开关会被自动清掉，
#: 这里在生成时主动移除，保证与用户手工版一致。
_COMPAT_TAGS_TO_DROP = (
    "allowSpaceOfSameStyleInTable",
    "autofitToFirstFixedWidthCell",
    "cachedColBalance",
    "displayHangulFixedWidth",
    "doNotAutofitConstrainedTables",
    "doNotBreakConstrainedForcedTable",
    "doNotBreakWrappedTables",
    "doNotSuppressIndentation",
    "doNotUseEastAsianBreakRules",
    "doNotUseIndentAsNumberingTabStop",
    "doNotVertAlignCellWithSp",
    "doNotVertAlignInTxbx",
    "doNotWrapTextWithPunct",
    "splitPgBreakAndParaMark",
    "useAltKinsokuLineBreakRules",
    "useAnsiKerningPairs",
    "useNormalStyleForList",
)


def _align_compat_settings(doc: Any) -> None:
    """移除母本里的 Word-2007 表格兼容开关，让 WPS 按固定列宽渲染。"""
    settings = doc.settings.element
    compat = settings.find(qn("w:compat"))
    if compat is None:
        return
    removed = 0
    for tag in _COMPAT_TAGS_TO_DROP:
        for node in compat.findall(qn(f"w:{tag}")):
            compat.remove(node)
            removed += 1
    if removed:
        logger.info(
            "merged report: dropped %d compat switches for WPS table layout",
            removed,
            extra={"biz_module": "research", "removed_count": removed},
        )


#: 母本尾部章节（参考文献/附件）里的中文占位符：合并版必须自己填，
#: 否则导出的文件里会原样出现 `{{附件1_MSDS数据}}` 这种花括号。
_TAIL_PLACEHOLDERS = ("参考文献", "附件1_MSDS数据", "附件2_易制爆注意事项")


def _tail_values(
    contexts: Sequence[dict[str, Any]],
    hazards: Sequence[aggregate.MaterialHazardGroup],
) -> dict[str, str]:
    """算出尾部章节三个占位符的内容（项目级，跨步骤合并）。"""
    lines: list[str] = []
    for index, item in enumerate(hazards, start=1):
        detail = "；".join(
            part
            for part in (
                _h_codes(item.ghs),
                (item.statements or "").strip(),
                f"火灾危险性 {item.fire_class}" if item.fire_class else "",
            )
            if part
        )
        lines.append(f"{index}. {item.name}（CAS {item.cas_number or '—'}）：{detail or '无资料'}")
    msds_text = "\n".join(lines) or "尚未录入物质 SDS，MSDS 数据待补充。"

    explosive: list[str] = []
    for context in contexts:
        for row in context.get("regulatory_hits") or []:
            list_name = str(row.get("list_name") or "")
            material = str(row.get("material_name") or "").strip()
            if "易制爆" in list_name and material and material not in explosive:
                explosive.append(material)
    if explosive:
        explosive_text = (
            "本项目涉及易制爆化学品（" + "、".join(explosive) + "）。\n"
            "1. 储存：专库（专柜）储存，双人双锁，如实登记出入库数量与流向，按规定向公安机关备案。\n"
            "2. 操作：避免撞击、摩擦、高温与阳光直射，远离还原剂、酸类、可燃物；"
            "使用不产生火花的工具，禁止在储存区动火。\n"
            "3. 防护：佩戴防护眼镜、防渗手套与防护服；作业区设置洗眼器与应急喷淋。\n"
            "4. 应急：泄漏用惰性材料吸附收集，不得直接冲入下水道；按应急预案处置并上报。"
        )
    else:
        explosive_text = "本项目未涉及《易制爆危险化学品名录》所列化学品。"

    # 参考文献由使用方按项目补录，这里清空占位符（与单步报告口径一致）
    return {"参考文献": "", "附件1_MSDS数据": msds_text, "附件2_易制爆注意事项": explosive_text}


def _fill_tail_placeholders(
    doc: Any,
    contexts: Sequence[dict[str, Any]],
    hazards: Sequence[aggregate.MaterialHazardGroup],
) -> None:
    """替换尾部章节残留的中文占位符（保留段落样式与字体）。"""
    values = _tail_values(contexts, hazards)
    for paragraph in doc.paragraphs:
        text = paragraph.text or ""
        if "{{" not in text:
            continue
        replaced = text
        for key, value in values.items():
            replaced = re.sub(r"\{\{\s*" + re.escape(key) + r"\s*\}\}", value.replace("\\", "\\\\"), replaced)
        if replaced == text:
            continue
        # 只改文字，不动段落样式：清空原 run，写入一个新 run 并沿用首个 run 的字号
        size = None
        for run in paragraph.runs:
            if run.font.size is not None:
                size = run.font.size
                break
        for run in list(paragraph.runs):
            run._element.getparent().remove(run._element)  # noqa: SLF001
        new_run = paragraph.add_run(replaced)
        if size is not None:
            new_run.font.size = size


def _open_master_shell(template_bytes: bytes | None) -> tuple[Any, str, str | None, list[Any]]:
    """以母本为底稿：删掉数据章节，保留封面/签批/目录 + 文档级章节 + 样式与页面设置。

    返回 (文档对象, 正文表格样式名, 被摘下的文档级章节元素)。
    文档级章节（参考文献/附件/变更历史）先摘下来，等正文写完再挂回文末，
    这样它们仍然排在报告的最后一章，而不是插在合并正文中间。
    母本不可用时返回新建文档 + ``Table Grid`` + 空章节。
    """
    doc: Any = None
    if template_bytes:
        try:
            doc = Document(io.BytesIO(template_bytes))
        except Exception:  # noqa: BLE001 - 母本损坏不应阻断导出
            logger.warning(
                "merged report: master template unreadable, use blank document",
                exc_info=True,
                extra={"biz_module": "research"},
            )
            doc = None

    if doc is None:
        return Document(), "Table Grid", None, []

    body = doc.element.body
    started = False
    tail_started = False
    removed = 0
    tail: list[Any] = []

    for child in list(body.iterchildren()):
        if child.tag == qn("w:sectPr"):
            continue
        is_heading = False
        heading_text = ""
        if child.tag == qn("w:p"):
            paragraph = Paragraph(child, doc)
            is_heading = bool(paragraph.style and paragraph.style.name.startswith("Heading"))
            heading_text = paragraph.text.strip()

        if not started:
            if is_heading:
                started = True
                body.remove(child)
                removed += 1
            continue

        if is_heading and not tail_started and heading_text.startswith(_DOC_LEVEL_SECTIONS):
            tail_started = True

        body.remove(child)
        removed += 1
        if tail_started:
            tail.append(child)

    # 母本标题不一定带「段前分页」，目录之后手动分页，避免正文挤在目录页
    if removed:
        doc.add_page_break()

    table_style = next((table.style.name for table in doc.tables if table.style), "Normal Table")
    # 母本表格的样式 id（如 "21"）：WPS 只认显式 tblStyle，缺了它就忽略列宽、回退自动布局
    style_id = None
    for table in doc.tables:
        node = table._tbl.tblPr.find(qn("w:tblStyle"))  # noqa: SLF001
        if node is not None and node.get(qn("w:val")):
            style_id = node.get(qn("w:val"))
            break
    return doc, table_style, style_id, tail


def _ensure_table_style(doc: Any, name: str) -> str:
    """样式不存在时退回 ``Table Grid``，避免因母本缺样式直接报错。"""
    try:
        doc.styles[name]
    except KeyError:
        return "Table Grid"
    return name


def _shrink_cell_fonts(table: Any, size_pt: int = _TABLE_FONT_PT) -> None:
    """表格内容统一压到小字号；中文字体沿用样式继承，这里只改字号。"""
    for row in table.rows:
        for cell in row.cells:
            for paragraph in cell.paragraphs:
                for run in paragraph.runs:
                    run.font.size = Pt(size_pt)


#: OOXML 规定 `w:tblPr` 子元素顺序。顺序错了 Word 能容忍，WPS 会判表格无效、
#: 回退成"自动调整"，表现为列被压成一字一行（序号、角色一栏全竖排）。
_TBL_PR_ORDER = (
    "tblStyle",
    "tblpPr",
    "tblOverlap",
    "bidiVisual",
    "tblStyleRowBandSize",
    "tblStyleColBandSize",
    "tblW",
    "jc",
    "tblCellSpacing",
    "tblInd",
    "tblBorders",
    "shd",
    "tblLayout",
    "tblCellMar",
    "tblLook",
    "tblCaption",
    "tblDescription",
)


def _normalize_tbl_pr(table: Any) -> None:
    """把 `w:tblPr` 的子元素按规范顺序重排，缺的 `tblCellMar` 补默认值。"""
    tbl_pr = table._tbl.tblPr  # noqa: SLF001
    children = list(tbl_pr.iterchildren())
    seen: dict[str, Any] = {}
    for child in children:
        name = child.tag.split("}")[-1]
        seen.setdefault(name, child)
        tbl_pr.remove(child)

    if "tblCellMar" not in seen:
        margins = OxmlElement("w:tblCellMar")
        for edge, value in (("top", "0"), ("left", "108"), ("bottom", "0"), ("right", "108")):
            element = OxmlElement(f"w:{edge}")
            element.set(qn("w:w"), value)
            element.set(qn("w:type"), "dxa")
            margins.append(element)
        seen["tblCellMar"] = margins

    for name in _TBL_PR_ORDER:
        child = seen.pop(name, None)
        if child is not None:
            tbl_pr.append(child)
    # 规范之外的未知元素原样保留在最后，避免丢配置
    for child in seen.values():
        tbl_pr.append(child)


def _add_table_borders(table: Any, size_eighth_pt: int = 4, color: str = "808080") -> None:
    """给表格加细单线边框（0.5pt）。

    母本风格是无框线表格，但无框线在长内容换行时很难看出行边界，
    实测按"细边框 + 居中 + 灰表头"最易读，这里统一按该样式输出。
    """
    tbl_pr = table._tbl.tblPr  # noqa: SLF001
    for existing in tbl_pr.findall(qn("w:tblBorders")):
        tbl_pr.remove(existing)
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        element = OxmlElement(f"w:{edge}")
        element.set(qn("w:val"), "single")
        element.set(qn("w:sz"), str(size_eighth_pt))
        element.set(qn("w:space"), "0")
        element.set(qn("w:color"), color)
        borders.append(element)

    # OOXML 的 tblPr 子元素有固定顺序（… tblW → jc → tblInd → tblBorders → shd → tblLayout …）。
    # 直接 append 会排到 tblLayout 之后，Word 容忍、WPS 可能据此判定表格无效并重排，
    # 表现为"序号列被挤没"。所以插到 tblLayout 之前。
    layout = tbl_pr.find(qn("w:tblLayout"))
    if layout is not None:
        layout.addprevious(borders)
    else:
        tbl_pr.append(borders)

    # 表格左缩进清零：母本里若带 tblInd，WPS 会把整表右移，首列被推出可视区。
    # 顺序上 tblInd 必须在 tblBorders 之前（…tblW → jc → tblInd → tblBorders → tblLayout…）。
    for existing in tbl_pr.findall(qn("w:tblInd")):
        tbl_pr.remove(existing)
    indent = OxmlElement("w:tblInd")
    indent.set(qn("w:type"), "dxa")
    indent.set(qn("w:w"), "0")
    borders_node = tbl_pr.find(qn("w:tblBorders"))
    if borders_node is not None:
        borders_node.addprevious(indent)
    elif layout is not None:
        layout.addprevious(indent)
    else:
        tbl_pr.append(indent)


def _clear_cell_indent(table: Any) -> None:
    """清掉表格单元格段落的左缩进与首行缩进。

    母本 `Normal` 样式带 `w:ind w:left="680"`（1.2cm 左缩进），单元格会继承它：
    1.5cm 宽的「序号」列扣掉 1.2cm 缩进后几乎没有可用宽度，文字被挤成一字一行，
    肉眼看就是"文字前面有几个空格、后面显示不全"。用户手工版能在 WPS 里正常显示，
    正是因为它把每个单元格段落都显式写成了 `ind = 0`。这里照做。
    """
    for row in table.rows:
        for cell in row.cells:
            for paragraph in cell.paragraphs:
                p_pr = paragraph._p.get_or_add_pPr()  # noqa: SLF001
                for existing in p_pr.findall(qn("w:ind")):
                    p_pr.remove(existing)
                indent = OxmlElement("w:ind")
                indent.set(qn("w:left"), "0")
                indent.set(qn("w:leftChars"), "0")
                indent.set(qn("w:firstLine"), "0")
                indent.set(qn("w:firstLineChars"), "0")
                # pPr 顺序：… spacing → ind → jc …
                spacing = p_pr.find(qn("w:spacing"))
                alignment = p_pr.find(qn("w:jc"))
                if spacing is not None:
                    spacing.addnext(indent)
                elif alignment is not None:
                    alignment.addprevious(indent)
                else:
                    p_pr.append(indent)


def _decorate_table(table: Any, left_cols: Sequence[int] = ()) -> None:
    """表格观感：单元格垂直居中，水平方向**默认全部居中**，只把指定列（图片列）左对齐。

    按用户手工修改版的口径统一成"全居中"，避免同一张表里列对齐不一致。
    """
    _clear_cell_indent(table)
    left = set(left_cols)
    for row_index, row in enumerate(table.rows):
        for column, cell in enumerate(row.cells):
            tc_pr = cell._tc.get_or_add_tcPr()  # noqa: SLF001
            for existing in tc_pr.findall(qn("w:vAlign")):
                tc_pr.remove(existing)
            v_align = OxmlElement("w:vAlign")
            v_align.set(qn("w:val"), "center")
            tc_pr.append(v_align)
            for paragraph in cell.paragraphs:
                paragraph.alignment = WD_ALIGN_PARAGRAPH.LEFT if column in left else WD_ALIGN_PARAGRAPH.CENTER


def _add_unnumbered_heading(doc: Any, text: str, level: int) -> Any:
    """加「不带自动编号」的标题（附录、步骤小节用，避免出现「7.1 第1步 …」）。"""
    paragraph = doc.add_heading(text, level=level)
    ppr = paragraph._p.get_or_add_pPr()  # noqa: SLF001
    for num in ppr.findall(qn("w:numPr")):
        ppr.remove(num)
    return paragraph


def _apply_master_style(table: Any, style_id: str | None) -> None:
    """显式写入母本的表格样式 id（例如 "21"）。

    WPS 只看 `w:tblStyle`：没有它就不认 `tblLayout=fixed` 与列宽，改用自动布局，
    于是每列被压成一字一行。母本表格本身都带这个 id，这里照抄。
    """
    if not style_id:
        return
    tbl_pr = table._tbl.tblPr  # noqa: SLF001
    for existing in tbl_pr.findall(qn("w:tblStyle")):
        tbl_pr.remove(existing)
    node = OxmlElement("w:tblStyle")
    node.set(qn("w:val"), style_id)
    tbl_pr.insert(0, node)


def _fit_widths(widths: Sequence[float]) -> tuple[float, ...]:
    """总宽超过版心时按比例缩回，避免 WPS「自动适应窗口」把短列压成竖排。

    缩尾不缩头没有意义（列宽是相对的），所以整体等比缩放，并记 WARNING 便于发现
    表定义写得太宽。
    """
    # 浮点求和会带出 15.600000000001 这种值，留一点容差，避免"没超也报警"
    total = sum(widths)
    if total <= _MAX_TABLE_CM + 1e-6:
        return tuple(widths)
    factor = _MAX_TABLE_CM / total
    scaled = tuple(round(width * factor, 2) for width in widths)
    logger.warning(
        "merged table wider than page usable width, scaled: %.2fcm -> %.2fcm",
        total,
        sum(scaled),
        extra={
            "biz_module": "research",
            "total_width_cm": round(total, 2),
            "scaled_width_cm": round(sum(scaled), 2),
        },
    )
    return scaled


def _add_table(
    doc: Any,
    headers: Sequence[str],
    rows: Sequence[Sequence[Any]],
    widths: Sequence[float],
    style_name: str,
    style_id: str | None = None,
) -> Any:
    widths = _fit_widths(widths)
    table = doc.add_table(rows=1, cols=len(headers))
    table.style = style_name
    for index, header in enumerate(headers):
        table.cell(0, index).text = header
    for row in rows:
        cells = table.add_row().cells
        for index, value in enumerate(row):
            cells[index].text = str(value)
    _apply_table_layout(table, tuple(widths))
    _shrink_cell_fonts(table)
    _add_table_borders(table)
    _apply_master_style(table, style_id)
    _normalize_tbl_pr(table)
    _decorate_table(table)
    return table


def _add_equation_table(
    doc: Any, rows: Sequence[aggregate.EquationRow], style_name: str, style_id: str | None = None
) -> None:
    """方程式单独成表：图放单元格里，列宽固定，避免图片溢到列外被裁。

    不再设「备注」列——它永远是空的；配平说明并入「配平状态」，无图时才用文本兜底。
    """
    equation_widths = _fit_widths(_W_EQUATION)
    table = doc.add_table(rows=1, cols=len(equation_widths))
    table.style = style_name
    for index, header in enumerate(["步骤", "反应类型", "化学方程式", "配平状态"]):
        table.cell(0, index).text = header
    for row in rows:
        cells = table.add_row().cells
        cells[0].text = row.step_label
        cells[1].text = row.reaction_kind
        if row.png:
            paragraph = cells[2].paragraphs[0]
            paragraph.add_run().add_picture(io.BytesIO(row.png), width=Inches(3.0))
        else:
            cells[2].text = row.equation_text[:500] or "未上传方程式文件"
        cells[3].text = row.balance_text + (f"：{row.balance_message[:80]}" if row.balance_message else "")
    _apply_table_layout(table, equation_widths)
    _shrink_cell_fonts(table)
    _add_table_borders(table)
    _apply_master_style(table, style_id)
    _normalize_tbl_pr(table)
    _decorate_table(table, left_cols=(2,))


def _conclusion(
    project: Any,
    contexts: Sequence[dict[str, Any]],
    feeding: Sequence[aggregate.FeedingGroup],
    wastes: Sequence[aggregate.WasteGroup],
    thermal: Sequence[aggregate.ThermalRow],
    sentences: Sequence[str],
) -> str:
    parts = [f"本项目（{project.name}）共 {len(contexts)} 个反应步骤："]
    parts.append("；".join(f"{row.step_label} 综合风险等级 {row.grade_label}" for row in thermal) + "。")
    grades = [row.grade_label for row in thermal if row.grade_label not in ("—", "未评估", "免评估")]
    order = {"低": 1, "中": 2, "高": 3}
    worst = max(grades, key=lambda item: order.get(item, 0)) if grades else "未评估"
    parts.append(f"全项目最高综合风险等级：{worst}。")
    high = [item for item in feeding if item.level == "high"]
    parts.append(
        f"共识别投料风险关注 {len(feeding)} 类" + (f"（其中高风险 {len(high)} 类）" if high else "") + "，"
        f"三废 {len(wastes)} 项。"
    )
    if sentences:
        parts.append("".join(sentences))
    parts.append("综合评级口径为热释放（GB/T 42300-2022 风险矩阵）；工艺危险度与投料风险单独列示，不参与综合评级。")
    return "".join(parts)


def render_merged(
    project: Any,
    contexts: Sequence[dict[str, Any]],
    *,
    generated_at: datetime | None = None,
    template_bytes: bytes | None = None,
) -> bytes:
    """把「每步上下文」渲染成合并版项目报告（纯函数：只依赖入参）。

    template_bytes 传入公司母本时，正文完全沿用母本的字体、字号、页面与标题样式；
    不传则用 python-docx 默认版式生成（仅作降级路径）。
    """
    materials = aggregate.aggregate_materials(contexts)
    hazards = aggregate.aggregate_material_hazards(contexts)
    feeding = aggregate.aggregate_feeding(contexts)
    wastes = aggregate.aggregate_wastes(contexts)
    measures = aggregate.aggregate_measures(contexts)
    equations = aggregate.aggregate_equations(contexts)
    thermal_table = aggregate.thermal_rows(contexts)
    sentences = aggregate.regulation_sentences(contexts)

    doc, style_name, style_id, doc_level_sections = _open_master_shell(template_bytes)
    _align_compat_settings(doc)
    fix_literal_outline_numbering(doc)
    style_name = _ensure_table_style(doc, style_name)
    used_master = template_bytes is not None

    if not used_master:
        doc.add_heading(f"{project.name} 工艺安全评估报告", level=0)
    doc.add_paragraph(
        f"项目：{project.name}｜品种：{project.api_name or '—'}｜CAS：{project.cas_number or '—'}｜"
        f"步骤数：{len(contexts)}｜生成时间：{(generated_at or datetime.now()).strftime('%Y-%m-%d %H:%M')}"
    )
    doc.add_paragraph("本报告为合并版：同一类内容按维度汇总，来源步骤见各表「适用步骤」列。")

    doc.add_heading("项目介绍", level=1)
    intro = next((str(ctx.get("prose_intro") or "").strip() for ctx in contexts if ctx.get("prose_intro")), "")
    doc.add_paragraph(
        intro
        or f"本报告为「{project.name}」原料药生产工艺的安全评估报告，覆盖 {len(contexts)} 个反应步骤，"
        "依据 GB/T 42300-2022 对反应热风险、物料危害、投料风险与三废进行辨识与分析。"
    )

    doc.add_heading("主要原辅材料情况", level=1)
    _add_table(
        doc,
        ["序号", "名称", "CAS 号", "角色", "各步骤用量", "火灾危险性", "形态"],
        [
            (
                index + 1,
                item.name,
                item.cas_number or "—",
                "/".join(item.role_labels) or "—",
                "；".join(f"{step}：{text}" for step, text in item.usage_by_step.items()) or "—",
                item.fire_class or "—",
                item.physical_state or "—",
            )
            for index, item in enumerate(materials)
        ],
        _W_MATERIAL,
        style_name,
        style_id,
    )

    doc.add_heading("工艺流程及设备", level=1)
    doc.add_heading("化学方程式", level=2)
    _add_equation_table(doc, equations, style_name, style_id)
    doc.add_heading("工艺描述", level=2)
    for context in contexts:
        text = str(context.get("process_description") or "").strip()
        doc.add_paragraph(f"{aggregate.step_label(context)}：")
        # 不截断工艺描述（老报告是全文）；只做 2 万字上限兜底，防止异常数据把报告撑爆
        doc.add_paragraph(text[:20000] if text else "未录入工艺描述。")

    doc.add_heading("危险有害因素的辨识与分析", level=1)
    doc.add_heading("危险化学品及其理化特性", level=2)
    _add_table(
        doc,
        ["序号", "名称", "CAS 号", "危险特性（H 码 / 说明）", "适用步骤"],
        [
            (index + 1, item.name, item.cas_number or "—", _hazard_text(item), "、".join(item.steps))
            for index, item in enumerate(hazards)
        ],
        _W_HAZARD,
        style_name,
        style_id,
    )
    doc.add_heading("法规清单辨识", level=2)
    for sentence in sentences:
        doc.add_paragraph(sentence)

    doc.add_heading("重点投料风险", level=2)
    doc.add_paragraph("同一关注点在多个步骤出现时合并为一条，等级取较严的一档。")
    _add_table(
        doc,
        ["序号", "关注点", "等级", "适用步骤", "判断依据", "建议措施"],
        [
            (index + 1, item.step_desc, item.level_label, "、".join(item.steps), item.reason, item.suggestion)
            for index, item in enumerate(feeding)
        ],
        _W_FEEDING,
        style_name,
        style_id,
    )

    doc.add_heading("物料储存与使用风险", level=2)
    doc.add_paragraph("同一物质跨步骤只列一次；危险特性取自 SDS 解析结果（H 码与危险说明）。")
    _add_table(
        doc,
        ["序号", "物质", "CAS 号", "危险特性（H 码 / 说明）", "适用步骤"],
        [
            (index + 1, item.name, item.cas_number or "—", _hazard_text(item), "、".join(item.steps))
            for index, item in enumerate(hazards)
        ],
        _W_HAZARD,
        style_name,
        style_id,
    )

    doc.add_heading("产生三废情况", level=2)
    _add_table(
        doc,
        ["序号", "类型", "主要成分", "产生环节", "产生量", "处置方式"],
        [
            (index + 1, item.type_label, item.component, "、".join(item.steps), item.amount_text, item.handling or "—")
            for index, item in enumerate(wastes)
        ],
        _W_WASTE,
        style_name,
        style_id,
    )

    doc.add_heading("反应热风险评估", level=1)
    doc.add_heading("热风险辨识结果", level=2)
    _add_table(
        doc,
        [
            "序号",
            "反应步骤",
            "综合评价",
            "工艺危险度",
            "失控严重度",
            "失控可能性",
            "风险矩阵",
            "MTSR(℃)",
            "TD24(℃)",
            "评估报告页码",
        ],
        [
            (
                index + 1,
                item.step_label,
                item.grade_label,
                item.hazard_level,
                item.severity,
                item.likelihood,
                item.matrix,
                item.mtsr,
                item.td24,
                item.report_page,
            )
            for index, item in enumerate(thermal_table)
        ],
        _W_THERMAL,
        style_name,
        style_id,
    )
    doc.add_paragraph("注：表中「综合评价」取热释放风险矩阵等级；工艺危险度单独列示，不参与综合评级。")

    doc.add_heading("评估结论", level=2)
    for context in contexts:
        params = context.get("thermal_raw_params") or {}
        if not params:
            doc.add_paragraph(
                f"{aggregate.step_label(context)}：未开展量热测试"
                + (f"（理由：{context.get('thermal_waive_reason')}）" if context.get("thermal_waive_reason") else "。")
            )
            continue
        levels = dict(context.get("gbt_levels") or {})
        doc.add_paragraph(thermal_service.build_judgement(str(context.get("step_name") or ""), params, levels))

    doc.add_heading("建议措施", level=2)
    _add_table(
        doc,
        ["序号", "措施类别", "措施内容", "适用步骤"],
        [
            (index + 1, item.category, "；".join(line for _label, line in item.items), "、".join(item.steps))
            for index, item in enumerate(measures)
        ],
        _W_MEASURE,
        style_name,
        style_id,
    )

    doc.add_heading("结论", level=1)
    doc.add_paragraph(_conclusion(project, contexts, feeding, wastes, thermal_table, sentences))

    # 附录不带自动编号：母本会给「N. 附录」「N.1 第1步」这种编号，读起来像正文章节
    _add_unnumbered_heading(doc, "附录 A：分步骤明细", 1)
    doc.add_paragraph("正文按维度合并，本附录保留各步骤原始条目，用于追溯与复核。")
    for context in contexts:
        _add_unnumbered_heading(doc, aggregate.step_label(context), 2)
        feeding_lines = [
            f"{index + 1}. {row.get('step_desc')}（{row.get('risk_level_label')}）：{row.get('reason')}"
            for index, row in enumerate(context.get("feeding_risks") or [])
        ]
        waste_lines = [
            f"{index + 1}. {row.get('type_label')}｜{row.get('component')}｜{row.get('amount') or '未估算'}"
            for index, row in enumerate(context.get("wastes") or [])
        ]
        doc.add_paragraph("投料风险：")
        for line in feeding_lines or ["无"]:
            doc.add_paragraph(line)
        doc.add_paragraph("三废：")
        for line in waste_lines or ["无"]:
            doc.add_paragraph(line)

    # 文档级章节（参考文献/附件/变更历史）挂回文末，保持在报告最后一章
    if doc_level_sections:
        sect_pr = doc.element.body.find(qn("w:sectPr"))
        for element in doc_level_sections:
            if sect_pr is not None:
                sect_pr.addprevious(element)
            else:
                doc.element.body.append(element)

    # 尾部章节（参考文献/附件）来自母本，里面的中文占位符要在这里补上，
    # 否则文件里会原样留着 `{{附件1_MSDS数据}}`
    _fill_tail_placeholders(doc, contexts, hazards)

    # 目录是域代码，页码与章号依赖正文；让 Word 打开时自动刷新。
    # （表格被压扁的真因是单元格继承了 Normal 的 1.2cm 左缩进，已由
    #  `_clear_cell_indent()` 处理，与本标记无关。）
    _set_update_fields(doc)
    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


async def _load_master_bytes(db: AsyncSession) -> bytes | None:
    """取公司母本字节；取不到返回 None（正文退化用默认版式）。"""
    try:
        template = await report_service.ensure_template(db)
        _row, content, _content_type = await report_service.load_template_file(db, template.id)
        return content
    except Exception:  # noqa: BLE001 - 母本不可用不能阻断导出
        logger.warning(
            "merged report: company template unavailable",
            exc_info=True,
            extra={"biz_module": "research"},
        )
        return None


async def build_merged_project_report(db: AsyncSession, project_id: uuid.UUID) -> tuple[bytes, str]:
    """读取项目下全部步骤的数据，生成合并版项目报告。"""
    project = await repo.get_project(db, project_id)
    if project is None:
        raise AppException(status_code=404, message="研发项目不存在或已删除")

    reactions = sorted(await repo.list_reactions(db, project_id), key=lambda item: item.step_no)
    if not reactions:
        raise AppException(status_code=400, message="该项目下还没有评估反应，无法生成报告")

    contexts = [await report_service.build_context(db, reaction.id) for reaction in reactions]
    content = render_merged(project, contexts, template_bytes=await _load_master_bytes(db))
    file_name = f"{project.name}-工艺安全评估报告-合并版-{datetime.now().strftime('%Y%m%d')}.docx"
    logger.info(
        "merged project report rendered",
        extra={"biz_module": "research", "project_id": str(project_id), "steps": len(contexts)},
    )
    return content, file_name


__all__ = ["DOCX_CT", "build_merged_project_report", "render_merged"]
