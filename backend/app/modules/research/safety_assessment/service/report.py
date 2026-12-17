"""反应安全评估报告：21 个键位、母本生成、渲染与导出。

取舍说明
--------
1. 不引入 docxtpl：当前内网无法安全重解析 ``uv.lock``（会把整份锁文件的源地址
   改写为公网直连）。这里用已在依赖里的 python-docx 直接替换 ``{{ 键名 }}``。
2. 表格用「模板行」约定：表格中含占位符的那一行视为模板行，占位符第一段必须是
   列表键（如 ``{{ materials.name }}``），该行按数据条数复制；数据为空则删除该行，
   文档里不会残留占位符。
3. 母本双源：代码内置生成器保证任何环境都能导出；DB 里的母本文件可由用户上传
   替换。播种幂等——DB 已有母本时不覆盖用户版本。
"""

from __future__ import annotations

import copy
import io
import logging
import re
import uuid
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

from docx import Document
from docx.document import Document as DocxDocument
from docx.enum.section import WD_ORIENT, WD_SECTION
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Inches, Pt
from docx.table import Table, _Cell
from docx.text.paragraph import Paragraph
from fastapi import UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.modules.research.models import RdDeliverableTemplate
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment.constants import (
    FINDING_CATEGORY_LABELS,
    GRADE_LABELS,
    GRADE_UNKNOWN,
    MATERIAL_ROLE_LABELS,
    RUN_STATUS_SUCCEEDED,
    SEVERITY_LABELS,
    THERMAL_INDICATOR_LABELS,
    THERMAL_PARAM_KEYS,
    THERMAL_PARAM_LABELS,
    WASTE_LABELS,
)
from app.modules.research.safety_assessment.models import SaReportExport
from app.modules.research.safety_assessment.schemas import ReportExportResponse, TemplateFileInfo
from app.modules.research.safety_assessment.service import files, hazop_risk, report_zh
from app.modules.research.safety_assessment.service import overall as overall_service
from app.modules.research.safety_assessment.service import prose as prose_service
from app.modules.research.safety_assessment.service import structure as structure_service
from app.modules.research.safety_assessment.service import thermal as thermal_service

logger = logging.getLogger(__name__)

DOCX_CT = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
DELIVERABLE_TYPE = "safety_assessment_report"
TEMPLATE_NAME = "反应安全评估报告模板"
DEFAULT_TEMPLATE_FILE = f"{TEMPLATE_NAME}.docx"
TEMPLATE_KEY_PREFIX = f"{files.KEY_PREFIX}/templates"
REPORT_KEY_PREFIX = f"{files.KEY_PREFIX}/reports"
#: 报告里 HAZOP 只列「很高/高」档的偏差，且限条数——一次分析常有数百条，
#: 全塞进 docx 会变成上百页，评审根本看不完
HAZOP_REPORT_LIMIT = 40

# 占位符形如 {{ key }} 或 {{ list.field }}；键名只允许字母数字下划线
PLACEHOLDER_RE = re.compile(r"\{\{\s*([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*)\s*\}\}")


@dataclass(frozen=True)
class ReportKeyDef:
    key: str
    label: str
    is_list: bool = False


#: 报告母本必须提供的 21 个键（顺序即文档中出现顺序）
REPORT_KEYS: tuple[ReportKeyDef, ...] = (
    ReportKeyDef("project_name", "项目名称"),
    ReportKeyDef("api_name", "品种"),
    ReportKeyDef("cas_number", "CAS 号"),
    ReportKeyDef("step_no", "步骤序号"),
    ReportKeyDef("step_name", "步骤名称"),
    ReportKeyDef("equation_text", "反应方程式"),
    ReportKeyDef("is_balanced", "配平结论"),
    ReportKeyDef("process_description", "工艺描述"),
    ReportKeyDef("materials", "物料清单", True),
    ReportKeyDef("thermal_params", "放热参数", True),
    ReportKeyDef("grade", "综合评级", False),
    ReportKeyDef("grade_label", "综合评级文字", False),
    ReportKeyDef("indicators", "热风险指标", True),
    ReportKeyDef("hazards", "物质危害", True),
    ReportKeyDef("regulatory_hits", "法规命中", True),
    ReportKeyDef("feeding_risks", "投料风险", True),
    ReportKeyDef("wastes", "三废", True),
    ReportKeyDef("findings", "评估发现", True),
    ReportKeyDef("conclusion", "结论与建议"),
    ReportKeyDef("assessor", "评估人"),
    ReportKeyDef("assessed_at", "评估时间"),
)

REPORT_KEY_NAMES: tuple[str, ...] = tuple(k.key for k in REPORT_KEYS)
LIST_KEY_NAMES: tuple[str, ...] = tuple(k.key for k in REPORT_KEYS if k.is_list)


# ------------------------------------------------------------------ 渲染
def _resolve(ctx: Mapping[str, Any], path: str) -> Any:
    current: Any = ctx
    for part in path.split("."):
        if not isinstance(current, Mapping):
            return None
        current = current.get(part)
    return current


def _stringify(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "是" if value else "否"
    if isinstance(value, float):
        return f"{value:g}"
    if isinstance(value, (list, tuple)):
        return f"共 {len(value)} 条"
    if isinstance(value, Mapping):
        return ""
    return str(value)


def _fill_paragraph(paragraph: Paragraph, ctx: Mapping[str, Any]) -> None:
    text = paragraph.text
    if "{{" not in text:
        return
    rendered = PLACEHOLDER_RE.sub(lambda m: _stringify(_resolve(ctx, m.group(1))), text)
    runs = paragraph.runs
    if not runs:
        paragraph.add_run(rendered)
        return
    # Word 常把 {{ key }} 拆到多个 run：整体写回首个 run，其余清空
    runs[0].text = rendered
    for run in runs[1:]:
        run.text = ""


def _iter_cells(table: Table) -> Iterable[_Cell]:
    # 用 lxml 元素本身去重（合并单元格会被 row.cells 重复返回）；
    # 不能用 id()——lxml 代理对象会被回收，id 复用会导致合法单元格被误跳过
    seen: set[Any] = set()
    for row in table.rows:
        for cell in row.cells:
            if cell._tc in seen:
                continue
            seen.add(cell._tc)
            yield cell


def _find_template_row(table: Table) -> tuple[int, str] | None:
    for index, row in enumerate(table.rows):
        for cell in row.cells:
            for paragraph in cell.paragraphs:
                match = PLACEHOLDER_RE.search(paragraph.text)
                if match:
                    return index, match.group(1).split(".")[0]
    return None


def _fill_table(table: Table, ctx: Mapping[str, Any]) -> None:
    found = _find_template_row(table)
    data: Any = None
    if found is not None:
        data = ctx.get(found[1])

    if found is None or not isinstance(data, list):
        # 无模板行，或占位符第一段不是列表键：按普通文本处理
        for cell in _iter_cells(table):
            for paragraph in cell.paragraphs:
                _fill_paragraph(paragraph, ctx)
        return

    template_index, list_key = found
    template_tr = table.rows[template_index]._tr
    for _item in data:
        template_tr.addnext(copy.deepcopy(template_tr))
    template_tr.getparent().remove(template_tr)

    for offset, item in enumerate(data):
        row = table.rows[template_index + offset]
        row_ctx: dict[str, Any] = {**ctx, list_key: item}
        seen: set[Any] = set()
        for cell in row.cells:
            if cell._tc in seen:
                continue
            seen.add(cell._tc)
            for paragraph in cell.paragraphs:
                _fill_paragraph(paragraph, row_ctx)


def _all_paragraphs(doc: DocxDocument) -> Iterable[Paragraph]:
    yield from doc.paragraphs
    for table in doc.tables:
        for cell in _iter_cells(table):
            yield from cell.paragraphs
    for section in doc.sections:
        parts = (section.header, section.footer, section.first_page_header, section.first_page_footer)
        for part in parts:
            if part is None:
                continue
            yield from part.paragraphs
            for table in part.tables:
                for cell in _iter_cells(table):
                    yield from cell.paragraphs


def document_text(doc: DocxDocument) -> str:
    """取出文档全部文本（段落 + 表格），用于占位符体检。"""
    return "\n".join(p.text for p in _all_paragraphs(doc))


#: 插图宽度（A4 正文宽度约 6.3 英寸，留一点边距）
_PICTURE_WIDTH_INCH = 5.6

#: 附录大表字号：6 列长文本在 A4 里只有降到 8.5pt 才不至于每行占十几行
_TABLE_FONT_PT = 8.5
#: 1 厘米 = 566.93 twips（1 英寸 1440 twips），写 gridCol 用
_CM_TO_TWIPS = 1440 / 2.54
#: 附录 A 各列宽度（cm）：合计 24.7，正好占满横向 A4 的可用宽度（29.7 - 2×2）
_HAZOP_COL_WIDTHS = (2.2, 3.2, 2.3, 5.6, 5.6, 5.8)
#: 附录 C 各列宽度（cm）：竖版可用 16cm，结构图列留 4.2 给图片
_STRUCTURE_COL_WIDTHS = (4.2, 3.6, 3.6, 4.2)
#: 附录 B 两列表
_KV_COL_WIDTHS = (5.0, 11.0)


def _switch_section(doc: DocxDocument, landscape: bool) -> None:
    """新开一节并切换纸张方向（附录 A 的大表需要横向页）。"""
    section = doc.add_section(WD_SECTION.NEW_PAGE)
    width, height = section.page_width, section.page_height
    if landscape and width < height:
        section.page_width, section.page_height = height, width
    if not landscape and width > height:
        section.page_width, section.page_height = height, width
    section.orientation = WD_ORIENT.LANDSCAPE if landscape else WD_ORIENT.PORTRAIT
    # 横向页收窄边距，把空间让给表格
    margin = Cm(2.0) if landscape else Cm(2.5)
    section.left_margin = margin
    section.right_margin = margin


def _apply_table_layout(
    table: Any,
    widths_cm: tuple[float, ...],
    font_pt: float = _TABLE_FONT_PT,
    repeat_header: bool = True,
) -> None:
    """固定列宽 + 缩小字号 + 表头重复 + 单行不跨页。

    三个细节缺一不可：
    - `autofit=False` 且写入 `w:tblLayout=fixed`，否则 Word 打开会按内容重排，列宽形同虚设；
    - 列宽要写到**每个单元格**上（python-docx 没有整列宽度接口）；
    - 表头 `w:tblHeader` 让表格跨页后每页仍有列名。
    """
    table.autofit = False
    tbl_pr = table._tbl.tblPr  # noqa: SLF001 - python-docx 未暴露 tblLayout
    for existing in tbl_pr.findall(qn("w:tblLayout")):
        tbl_pr.remove(existing)
    layout = OxmlElement("w:tblLayout")
    layout.set(qn("w:type"), "fixed")
    tbl_pr.append(layout)

    # 关键：Word 排版以 tblGrid 的 gridCol 为准，只改 tcW（单元格宽度）不起作用，
    # 会出现「列宽看着没变、图片溢到列外被裁掉」。必须把网格宽度一并对齐。
    total_twips = int(sum(widths_cm) * _CM_TO_TWIPS)
    table_width = tbl_pr.find(qn("w:tblW"))
    if table_width is None:
        table_width = OxmlElement("w:tblW")
        tbl_pr.append(table_width)
    table_width.set(qn("w:type"), "dxa")
    table_width.set(qn("w:w"), str(total_twips))

    grid = table._tbl.tblGrid  # noqa: SLF001
    if grid is not None:
        for column in list(grid.findall(qn("w:gridCol"))):
            grid.remove(column)
        for width in widths_cm:
            grid_col = OxmlElement("w:gridCol")
            grid_col.set(qn("w:w"), str(int(width * _CM_TO_TWIPS)))
            grid.append(grid_col)

    for row_index, row in enumerate(table.rows):
        tr_pr = row._tr.get_or_add_trPr()  # noqa: SLF001
        if row_index == 0 and repeat_header:
            tr_pr.append(OxmlElement("w:tblHeader"))
        tr_pr.append(OxmlElement("w:cantSplit"))

        for column, width in enumerate(widths_cm):
            if column >= len(row.cells):
                break
            cell = row.cells[column]
            cell.width = Cm(width)
            if row_index == 0:
                shd = OxmlElement("w:shd")
                shd.set(qn("w:fill"), "D9D9D9")
                cell._tc.get_or_add_tcPr().append(shd)  # noqa: SLF001
            for paragraph in cell.paragraphs:
                fmt = paragraph.paragraph_format
                fmt.space_before = Pt(0)
                fmt.space_after = Pt(0)
                fmt.line_spacing = 1.0
                for run in paragraph.runs:
                    run.font.size = Pt(font_pt)
                    run.font.name = "宋体"
                    rpr = run._element.get_or_add_rPr()  # noqa: SLF001
                    rfonts = rpr.find(qn("w:rFonts"))
                    if rfonts is None:
                        rfonts = OxmlElement("w:rFonts")
                        rpr.append(rfonts)
                    rfonts.set(qn("w:eastAsia"), "宋体")
                    if row_index == 0:
                        run.font.bold = True


def _fill_picture_placeholders(doc: DocxDocument, images: Mapping[str, Any]) -> None:
    """把含 `{{ equation_image }}` 的段落替换成图片。

    Word 无法用"文本替换"插图，只能定位到段落、清空文字后 add_picture。
    """
    if not images:
        return
    for paragraph in _all_paragraphs(doc):
        text = paragraph.text
        if "equation_image" not in text:
            continue
        png = images.get("equation")
        if not png:
            continue
        for run in paragraph.runs:
            run.text = ""
        run = paragraph.add_run()
        run.add_picture(io.BytesIO(png), width=Inches(_PICTURE_WIDTH_INCH))  # type: ignore[attr-defined]


def append_structure_appendix(content: bytes, context: Mapping[str, Any]) -> bytes:
    """在文末追加结构图附录（方程式图 + 物料结构式）。

    放在导出流程的最后调用：中文母本会先生成附录 A（HAZOP）、附录 B（综合评价），
    结构图必须排在它们之后，编号才是 A→B→C。
    """
    rows: list[dict[str, Any]] = list(context.get("_material_images") or [])
    images: Mapping[str, Any] = context.get("_images") or {}
    equation_png = images.get("equation")
    if not rows and not equation_png:
        return content

    doc = Document(io.BytesIO(content))
    doc.add_heading("附录 C：结构式", level=1)

    if equation_png:
        doc.add_paragraph("反应方程式")
        doc.add_paragraph().add_run().add_picture(  # type: ignore[attr-defined]
            io.BytesIO(equation_png), width=Inches(_PICTURE_WIDTH_INCH)
        )

    if rows:
        doc.add_paragraph("物料结构式")
        table = doc.add_table(rows=1, cols=4)
        table.style = "Table Grid"
        for index, header in enumerate(["物料名称", "分子式", "CAS 号", "结构式"]):
            table.cell(0, index).text = header
        for row in rows:
            cells = table.add_row().cells
            cells[0].text = str(row.get("name") or "")
            cells[1].text = str(row.get("formula") or "")
            cells[2].text = str(row.get("cas") or "")
            png = row.get("png")
            if png:
                cells[3].paragraphs[0].add_run().add_picture(  # type: ignore[attr-defined]
                    io.BytesIO(png), width=Inches(1.25)
                )
        _apply_table_layout(table, _STRUCTURE_COL_WIDTHS)

    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


def render_report(template_bytes: bytes, context: Mapping[str, Any]) -> bytes:
    """按 21 键上下文渲染母本，返回 docx 字节。"""
    try:
        doc = Document(io.BytesIO(template_bytes))
    except Exception as exc:  # noqa: BLE001 - 上传文件可能是坏包，统一转 400
        raise AppException(status_code=400, message="报告母本不是有效的 docx 文件") from exc

    # 中文键母本（原系统/公司现用版式）先翻译成平台英文路径，再走统一渲染
    if report_zh.is_chinese_template(doc):
        report_zh.apply_chinese_template(doc, context)

    for table in doc.tables:
        _fill_table(table, context)
    for paragraph in _all_paragraphs(doc):
        _fill_paragraph(paragraph, context)

    # 图片占位符（{{ equation_image }}）与物料结构式附录：docx 无法用文本替换插图，单独处理
    _fill_picture_placeholders(doc, context.get("_images") or {})

    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


# ------------------------------------------------------------------ 内置母本
def _add_kv_table(doc: DocxDocument, rows: list[tuple[str, str]]) -> None:
    table = doc.add_table(rows=len(rows), cols=2)
    table.style = "Table Grid"
    for index, (label, value) in enumerate(rows):
        table.cell(index, 0).text = label
        table.cell(index, 1).text = value


def _add_list_table(doc: DocxDocument, headers: list[str], placeholders: list[str]) -> None:
    table = doc.add_table(rows=2, cols=len(headers))
    table.style = "Table Grid"
    for index, header in enumerate(headers):
        table.cell(0, index).text = header
        table.cell(1, index).text = placeholders[index]


def build_default_template() -> bytes:
    """生成内置母本（含全部 21 个键位）。"""
    doc = Document()
    doc.add_heading("反应安全评估报告", level=0)
    doc.add_paragraph("本报告依据 GB/T 42300《精细化工反应安全风险评估规范》编制，综合评级取热释放评级。")

    doc.add_heading("一、基本信息", level=1)
    _add_kv_table(
        doc,
        [
            ("项目名称", "{{ project_name }}"),
            ("品种", "{{ api_name }}"),
            ("CAS 号", "{{ cas_number }}"),
            ("步骤序号", "{{ step_no }}"),
            ("步骤名称", "{{ step_name }}"),
            ("反应方程式", "{{ equation_text }}"),
            ("配平结论", "{{ is_balanced }}"),
            ("工艺描述", "{{ process_description }}"),
        ],
    )

    doc.add_heading("二、物料清单", level=1)
    _add_list_table(
        doc,
        ["序号", "物料名称", "角色", "CAS 号", "当量", "投料量(g)"],
        [
            "{{ materials.no }}",
            "{{ materials.name }}",
            "{{ materials.role_label }}",
            "{{ materials.cas_number }}",
            "{{ materials.equivalents }}",
            "{{ materials.mass }}",
        ],
    )

    doc.add_heading("三、放热参数", level=1)
    _add_list_table(
        doc,
        ["参数", "数值"],
        ["{{ thermal_params.label }}", "{{ thermal_params.value }}"],
    )

    doc.add_heading("四、热风险评级", level=1)
    doc.add_paragraph("综合评级：{{ grade_label }}（{{ grade }}）")
    _add_list_table(
        doc,
        ["指标", "数值", "评级", "判定说明"],
        [
            "{{ indicators.label }}",
            "{{ indicators.value }}",
            "{{ indicators.grade_label }}",
            "{{ indicators.threshold_hint }}",
        ],
    )

    doc.add_heading("五、物质危害", level=1)
    _add_list_table(
        doc,
        ["物质", "CAS 号", "GHS 类别", "H 码描述"],
        [
            "{{ hazards.name }}",
            "{{ hazards.cas_number }}",
            "{{ hazards.ghs }}",
            "{{ hazards.statements }}",
        ],
    )

    doc.add_heading("六、法规比对", level=1)
    _add_list_table(
        doc,
        ["清单", "物质", "命中条目", "类别", "限值"],
        [
            "{{ regulatory_hits.list_name }}",
            "{{ regulatory_hits.material_name }}",
            "{{ regulatory_hits.matched_item }}",
            "{{ regulatory_hits.category }}",
            "{{ regulatory_hits.limit_value }}",
        ],
    )

    doc.add_heading("七、投料风险", level=1)
    _add_list_table(
        doc,
        ["投料步骤", "风险等级", "原因", "控制建议"],
        [
            "{{ feeding_risks.step_desc }}",
            "{{ feeding_risks.risk_level_label }}",
            "{{ feeding_risks.reason }}",
            "{{ feeding_risks.suggestion }}",
        ],
    )

    doc.add_heading("八、三废", level=1)
    _add_list_table(
        doc,
        ["类型", "主要成分", "估算量", "处置建议"],
        [
            "{{ wastes.type_label }}",
            "{{ wastes.component }}",
            "{{ wastes.amount }}",
            "{{ wastes.handling }}",
        ],
    )

    doc.add_heading("九、评估发现", level=1)
    _add_list_table(
        doc,
        ["分类", "严重度", "标题", "详细说明"],
        [
            "{{ findings.category_label }}",
            "{{ findings.severity_label }}",
            "{{ findings.title }}",
            "{{ findings.detail }}",
        ],
    )

    doc.add_heading("十、结论与建议", level=1)
    doc.add_paragraph("{{ conclusion }}")
    doc.add_paragraph("评估人：{{ assessor }}")
    doc.add_paragraph("评估时间：{{ assessed_at }}")

    _switch_section(doc, landscape=True)
    doc.add_heading("附录 A：HAZOP 分析", level=1)
    doc.add_paragraph(
        "本次 HAZOP 共 {{ hazop_summary.nodes }} 个节点、{{ hazop_summary.deviations }} 条偏差"
        "（其中适用 {{ hazop_summary.applicable }} 条）；当前档位分布：{{ hazop_summary.distribution }}；"
        "最高档位 {{ hazop_summary.top_band }}。"
    )
    doc.add_paragraph("下表列出档位为「很高 / 高」的偏差，其余档位以统计形式体现，完整清单见系统内 HAZOP 页签。")
    _add_list_table(
        doc,
        ["节点", "偏差", "档位", "原因", "后果", "建议措施"],
        [
            "{{ hazop.node }}",
            "{{ hazop.deviation }}",
            "{{ hazop.band }}（{{ hazop.score }}）",
            "{{ hazop.causes }}",
            "{{ hazop.consequences }}",
            "{{ hazop.recommendation }}",
        ],
    )
    _apply_table_layout(doc.tables[-1], _HAZOP_COL_WIDTHS)

    _switch_section(doc, landscape=False)
    doc.add_heading("附录 B：综合评价", level=1)
    _add_kv_table(
        doc,
        [
            ("综合风险等级", "{{ overall.grade_label }}"),
            ("热释放（风险矩阵）", "{{ overall.heat_label }}"),
            ("HAZOP 评级", "{{ overall.hazop_label }}"),
            ("工艺危险度", "{{ overall.hazard_level }}"),
        ],
    )
    _apply_table_layout(doc.tables[-1], _KV_COL_WIDTHS)
    doc.add_paragraph("{{ overall.note }}")

    doc.add_paragraph("本报告的综合结论以附录 B 的综合评价为准；正文第四节为热释放维度单独评级，不等同于综合风险等级。")

    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


# ------------------------------------------------------------------ 上下文
def _fmt_dt(value: datetime | date | None) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d %H:%M")
    return value.strftime("%Y-%m-%d")


def _fmt_number(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, float):
        return f"{value:g}"
    return str(value)


#: 闪点（℃）→ 火灾危险性类别：GB 50160 按闪点划分甲/乙/丙类
#: 闪点字段里的"没数据"表述（SDS 常见写法）
_NO_DATA_HINTS = ("无数据", "无资料", "无相关", "未知", "n/a", "na", "not available", "-")


def merge_material_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """把同一物质的重复物料行合并成一行（展示层去重，不改物料表）。

    解析方程式时按分子式建了一条（H2O2），补全 CAS 时又按中文名建了一条（双氧水），
    两者 CAS 相同。报告里若原样列出，评审会以为有 9 种物料，实际只有 7 种。

    合并规则：优先按 CAS 归并，没有 CAS 的按名称；名称保留首条，其余写进括号，
    当量/质量取第一个非空值（同一行数据的两种写法，不相加，避免数量翻倍）。
    """
    buckets: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for row in rows:
        cas = str(row.get("cas_number") or "").strip()
        key = cas or f"name:{row.get('name')}"
        bucket = buckets.get(key)
        if bucket is None:
            buckets[key] = {"row": dict(row), "aliases": []}
            order.append(key)
            continue
        alias = str(row.get("name") or "")
        if alias and alias != bucket["row"]["name"] and alias not in bucket["aliases"]:
            bucket["aliases"].append(alias)
        for field in ("equivalents", "mass"):
            if not bucket["row"].get(field) and row.get(field):
                bucket["row"][field] = row[field]

    merged: list[dict[str, Any]] = []
    for key in order:
        bucket = buckets[key]
        row = bucket["row"]
        if bucket["aliases"]:
            row["name"] = f"{row['name']}（{'、'.join(bucket['aliases'])}）"
        merged.append(row)

    # 第二层：中文化之后，同一物质可能一条有 CAS、一条没有（方程式来的补了 CAS，
    # 工艺描述来的没补），按 CAS 归并会漏。名字相同就再合一次。
    by_name: dict[str, dict[str, Any]] = {}
    final: list[dict[str, Any]] = []
    for row in merged:
        name = str(row.get("name") or "")
        existing = by_name.get(name)
        if existing is None:
            by_name[name] = row
            final.append(row)
            continue
        for field in ("cas_number", "equivalents", "mass"):
            if not existing.get(field) and row.get(field):
                existing[field] = row[field]

    for index, row in enumerate(final, start=1):
        row["no"] = index
    return final


def fire_class_of(flash_point: Any, has_sds: bool = True) -> str:
    """把 SDS 里的闪点转成火灾危险性类别（口径对齐原系统报告）。

    甲类：闪点 < 28 ℃；乙类：28 ℃ ≤ 闪点 ≤ 60 ℃；丙类：闪点 > 60 ℃。

    非数值的情况原系统是这么写的，报告评审看惯了这一套，照搬：
    - 没有 SDS 记录 → 「未上传 SDS」
    - 有 SDS 但闪点写着"无数据资料" → 「无数据资料」
    - 有 SDS 且闪点为空（无机盐、水、双氧水等不燃物） → 「不适用」
    """
    if not has_sds:
        return "未上传 SDS"
    if flash_point is None:
        return "不适用"
    text = str(flash_point).strip()
    if not text:
        return "不适用"
    lowered = text.lower()
    if "不适用" in text or "无闪点" in text:
        return "不适用"
    if any(hint in lowered for hint in _NO_DATA_HINTS):
        return "无数据资料"
    numbers = re.findall(r"-?\d+(?:\.\d+)?", text)
    if not numbers:
        return "无数据资料"
    value = float(numbers[0])
    if "℉" in text or text.upper().endswith("F"):
        value = (value - 32) * 5 / 9
    if value < 28:
        return "甲类"
    if value <= 60:
        return "乙类"
    return "丙类"


def _build_conclusion(
    grade: str,
    findings: list[Any],
    hazop_high_total: int = 0,
    heat_grade: str | None = None,
    hazop_grade: str | None = None,
) -> str:
    """结论以综合等级为主，并把 HAZOP 需要处置的条数写进来。

    以前这里只写热释放评级，会出现「结论说未发现高风险、HAZOP 却有上百条高风险」
    这种自相矛盾，评审第一眼就会质疑报告。
    """
    label = GRADE_LABELS.get(grade, GRADE_LABELS[GRADE_UNKNOWN])
    heat = GRADE_LABELS.get(heat_grade, "未录入热释放参数") if heat_grade else "未录入热释放参数"
    hazop = GRADE_LABELS.get(hazop_grade, "未生成 HAZOP") if hazop_grade else "未生成 HAZOP"
    text = f"综合风险等级：{label}（热释放：{heat}；HAZOP：{hazop}，取更差）。"

    high = [f.title for f in findings if f.severity == "high"]
    if high:
        text += f"评估发现中需重点关注 {len(high)} 项：" + "；".join(high[:5]) + "。"
    if hazop_high_total:
        text += f"HAZOP 有 {hazop_high_total} 条偏差处于「很高 / 高」档位，须按建议措施逐条落实。"
    if not high and not hazop_high_total:
        text += "未发现高风险项。"
    return text


async def build_context(db: AsyncSession, reaction_id: uuid.UUID) -> dict[str, Any]:
    """组装 21 键上下文；列表键的值是行字典列表。"""
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")

    project = await repo.get_project(db, reaction.project_id)
    materials = list(await repo.list_materials(db, reaction_id))
    study = await repo.get_thermal_study(db, reaction_id)

    run = await repo.get_run(db, reaction.latest_run_id) if reaction.latest_run_id else None
    if run is None:
        runs = await repo.list_runs(db, reaction_id)
        run = next((r for r in runs if r.status == RUN_STATUS_SUCCEEDED), None)

    findings = list(await repo.list_findings(db, run.id)) if run else []
    feeding = list(await repo.list_feeding_risks(db, run.id)) if run else []
    wastes = list(await repo.list_waste_streams(db, run.id)) if run else []

    cas_list = [m.cas_number for m in materials if m.cas_number]
    hazards = list(await repo.list_hazards_by_cas(db, cas_list)) if cas_list else []
    hits = list(await repo.list_hits_by_cas(db, cas_list)) if cas_list else []
    list_names = {item.id: item.name for item in await repo.list_regulatory_lists(db)}

    grade = (run.grade if run else None) or reaction.latest_grade or GRADE_UNKNOWN
    snapshot = (run.snapshot or {}) if run else {}
    thermal = snapshot.get("thermal") if isinstance(snapshot.get("thermal"), dict) else {}

    assessor_id = (run.created_by if run else None) or reaction.updated_by
    assessor = await repo.get_user_name(db, assessor_id) if assessor_id else None

    #: CAS → SDS 里抽到的理化信息（闪点、形态），供「闪点/火灾危险性/物料形态」列使用
    hazard_props: dict[str, Mapping[str, Any]] = {
        (h.cas_number or "").strip(): (h.physical_properties or {}) for h in hazards if h.cas_number
    }

    # 表1 是「主要原辅材料情况表」——产物是生成出来的，不是投进去的料，
    # 不该出现在这张表里；数据仍保留在物料清单（结构式、方程式还要用）。
    # 只列原辅料（反应物/试剂/溶剂/催化剂/杂质）；若某步只有产物，则原样输出避免空表。
    table_materials = [m for m in materials if (m.role or "") != "product"] or list(materials)

    material_rows = [
        {
            "no": index + 1,
            "name": m.name,
            "role_label": MATERIAL_ROLE_LABELS.get(m.role, m.role),
            "cas_number": m.cas_number or "",
            "equivalents": _fmt_number(m.equivalents),
            "mass": _fmt_number(m.mass),
            "fire_class": fire_class_of(
                (hazard_props.get((m.cas_number or "").strip()) or {}).get("flash_point"),
                has_sds=(m.cas_number or "").strip() in hazard_props,
            ),
            "physical_state": str(
                (hazard_props.get((m.cas_number or "").strip()) or {}).get("physical_state") or "无资料"
            ),
        }
        for index, m in enumerate(table_materials)
    ]
    # 同一 CAS 的重复物料在报告里合并成一行（H2O2 / 双氧水 → H2O2（双氧水））
    material_rows = merge_material_rows(material_rows)

    params = (study.params or {}) if study else {}
    thermal_param_rows = [
        {"label": THERMAL_PARAM_LABELS.get(key, key), "value": _fmt_number(params.get(key))}
        for key in THERMAL_PARAM_KEYS
    ]

    indicator_rows = [
        {
            "label": item.get("label") or THERMAL_INDICATOR_LABELS.get(item.get("key", ""), ""),
            "value": _fmt_number(item.get("value")),
            "grade_label": GRADE_LABELS.get(item.get("grade", ""), item.get("grade") or ""),
            "threshold_hint": item.get("threshold_hint") or "",
        }
        for item in (thermal.get("indicators") or [])
        if isinstance(item, dict)
    ]

    # 没跑过完整评估（没有 run 快照）时，用已录入的放热参数**现算**五项评级。
    # 否则会出现「页面有评级、报告写未评估」的自相矛盾——报告只能比页面更完整，不能更少。
    live_grading = thermal_service.derive_gbt_ratings(params) if params else None
    if not indicator_rows and live_grading is not None and live_grading.ratings:
        indicator_rows = [
            {
                "label": item.label,
                "value": _fmt_number(item.value),
                "grade_label": item.level or "",
                "threshold_hint": item.hint or "",
            }
            for item in live_grading.ratings
        ]
        if live_grading.risk_grade and grade == GRADE_UNKNOWN:
            grade = live_grading.risk_grade

    hazard_rows = [
        {
            "no": index + 1,
            "name": h.name,
            "cas_number": h.cas_number or "",
            "ghs": "、".join(h.ghs_codes or []),
            "statements": "、".join(h.hazard_statements or []),
            "flash_point": str((h.physical_properties or {}).get("flash_point") or ""),
            "fire_class": fire_class_of((h.physical_properties or {}).get("flash_point"), has_sds=True),
        }
        for index, h in enumerate(hazards)
    ]

    hit_rows = [
        {
            "list_name": list_names.get(h.list_id, ""),
            "material_name": h.material_name,
            "matched_item": h.matched_item,
            "category": h.category or "",
            "limit_value": h.limit_value or "",
        }
        for h in hits
    ]

    feeding_rows = [
        {
            "step_desc": f.step_desc,
            "risk_level_label": GRADE_LABELS.get(f.risk_level, f.risk_level),
            "reason": f.reason or "",
            "suggestion": f.suggestion or "",
        }
        for f in feeding
    ]

    waste_rows = [
        {
            "type_label": WASTE_LABELS.get(w.waste_type, w.waste_type),
            "component": w.component,
            "amount": w.amount or "",
            "handling": w.handling or "",
        }
        for w in wastes
    ]

    finding_rows = [
        {
            "category_label": FINDING_CATEGORY_LABELS.get(f.category, f.category),
            "severity_label": SEVERITY_LABELS.get(f.severity, f.severity),
            "title": f.title,
            "detail": f.detail or "",
        }
        for f in findings
    ]

    # ---------------------------------------------------------- HAZOP 与综合评价
    overall = await overall_service.compute(db, reaction_id)
    nodes = list(await repo.list_hazop_nodes(db, reaction_id))
    hazop_deviations = list(await repo.list_hazop_deviations(db, [n.id for n in nodes])) if nodes else []
    node_by_id = {n.id: n for n in nodes}

    hazop_rows: list[dict[str, Any]] = []
    for deviation in hazop_deviations:
        if not deviation.applicable:
            continue
        judgment = overall_service.current_judgment(deviation)
        if judgment is None:
            continue
        band = hazop_risk.band_for(hazop_risk.score_for(*judgment))
        # 报告只列需要处置的档位：很高 / 高（中低档结论在统计里体现）
        if band not in ("很高", "高"):
            continue
        node = node_by_id.get(deviation.node_id)
        hazop_rows.append(
            {
                "node": f"节点{node.step_index}·{node.operation or ''}" if node else "",
                "deviation": deviation.deviation_text,
                "band": band,
                "score": f"L{judgment[0]}×{judgment[1]}={hazop_risk.score_for(*judgment)}",
                "causes": deviation.causes or "",
                "consequences": deviation.consequences or "",
                "safeguards": deviation.existing_safeguards or "",
                "recommendation": deviation.recommendation or "",
            }
        )
    # 先按档位（很高在前）再按节点顺序
    hazop_rows.sort(key=lambda row: (0 if row["band"] == "很高" else 1, row["node"]))
    hazop_high_total = len(hazop_rows)
    hazop_rows = hazop_rows[:HAZOP_REPORT_LIMIT]

    counts = overall.get("hazop_counts") or {}
    unconfirmed = int(overall.get("hazop_unconfirmed") or 0)
    # 没人工确认时，档位分布全是 0，读者会以为「没有风险」；这里直接写明待确认条数与模型建议
    if unconfirmed and not (overall.get("hazop_grade")):
        suggested = GRADE_LABELS.get(overall.get("hazop_suggested_grade") or "", "—")
        distribution = f"尚未人工确认（待确认 {unconfirmed} 条，模型建议 {suggested}）"
        top_band_text = f"{overall.get('hazop_suggested_top_band') or '—'}（未确认）"
    else:
        distribution = " · ".join(f"{band} {counts.get(band, 0)}" for band in ("很高", "高", "中", "低"))
        if unconfirmed:
            distribution += f"（另有待确认 {unconfirmed} 条）"
        top_band_text = overall.get("hazop_top_band") or "—"

    hazop_summary = {
        "nodes": len(nodes),
        "deviations": len(hazop_deviations),
        "applicable": overall.get("hazop_deviations") or 0,
        "top_band": top_band_text,
        "distribution": distribution,
        "high_total": hazop_high_total,
        "listed": len(hazop_rows),
    }

    def _grade_label(value: str | None, fallback: str) -> str:
        if not value:
            return fallback
        return GRADE_LABELS.get(value, value)

    # HAZOP 评级只算人工确认过的偏差；未确认的要写清「待确认 N 条、模型建议 X」
    hazop_confirmed = overall.get("hazop_grade")
    hazop_unconfirmed = int(overall.get("hazop_unconfirmed") or 0)
    hazop_suggested = overall.get("hazop_suggested_grade")
    if hazop_confirmed:
        hazop_label = _grade_label(hazop_confirmed, "未生成 HAZOP")
        if hazop_unconfirmed:
            hazop_label += f"（另有 {hazop_unconfirmed} 条待确认）"
    elif hazop_unconfirmed:
        hazop_label = (
            f"待确认 {hazop_unconfirmed} 条"
            f"（模型建议 {_grade_label(hazop_suggested, '—')}，确认后计入评级）"
        )
    else:
        hazop_label = "未生成 HAZOP"

    heat_label = _grade_label(overall.get("heat_grade"), "未录入放热参数")
    if overall.get("thermal_waived") and not overall.get("heat_grade"):
        heat_label = "免于量热测试（已说明理由）"

    overall_block = {
        "grade_label": _grade_label(overall.get("overall_grade"), GRADE_LABELS[GRADE_UNKNOWN]),
        "heat_label": heat_label,
        "hazop_label": hazop_label,
        "hazard_level": overall.get("hazard_level") or "—",
        "note": "综合等级取热释放（风险矩阵）与 HAZOP 评级中更差的一个；"
        "HAZOP 评级只统计经人工确认的偏差，未确认的不计入；工艺危险度单独列出，不参与综合等级。",
    }

    context: dict[str, Any] = {
        "project_name": project.name if project else "",
        "api_name": project.api_name if project else "",
        "cas_number": (project.cas_number if project else None) or "",
        "step_no": reaction.step_no,
        "step_name": reaction.step_name,
        "equation_text": reaction.equation_text or "",
        "is_balanced": reaction.is_balanced,
        "process_description": reaction.process_description or "",
        "materials": material_rows,
        "thermal_params": thermal_param_rows,
        "grade": grade,
        "grade_label": GRADE_LABELS.get(grade, GRADE_LABELS[GRADE_UNKNOWN]),
        "indicators": indicator_rows,
        "hazards": hazard_rows,
        "regulatory_hits": hit_rows,
        "feeding_risks": feeding_rows,
        "wastes": waste_rows,
        "findings": finding_rows,
        "overall": overall_block,
        "hazop_summary": hazop_summary,
        "hazop": hazop_rows,
        "prose_intro": (reaction.intro_draft or "").strip(),
        "conclusion": (reaction.conclusion_draft or "").strip() or _build_conclusion(
            overall.get("overall_grade") or grade,
            findings,
            hazop_high_total,
            overall.get("heat_grade"),
            overall.get("hazop_grade"),
        ),
        "assessor": assessor or "",
        "assessed_at": _fmt_dt(reaction.assessed_at or (run.finished_at if run else None)),
    }
    # 中文母本需要的槽位文案（项目介绍、易制毒辨识、热评估导语…）由已有数据即时拼
    # 判据句要按温度关系表述，直接给原始参数；页码用于表4「评估报告页码」列
    context["thermal_raw_params"] = params or {}
    # 免于量热测试：报告热评估章节要据此输出说明句，而不是留空
    context["thermal_waived"] = bool(getattr(reaction, "thermal_waived", False))
    context["thermal_waive_reason"] = (getattr(reaction, "thermal_waive_reason", "") or "")
    # 五项等级现算一份：评估运行的快照可能没有 indicators（旧数据），
    # 判据句不能因此写成「工艺危险度 —」
    live_grading = thermal_service.derive_gbt_ratings(params) if params else None
    context["gbt_levels"] = (
        {item.key: item.level for item in live_grading.ratings if item.level} if live_grading else {}
    )
    context["report_page"] = (study.report_page if study else "") or ""

    context.update(report_zh.build_zh_values(context))

    # 结构图：docx 里不能放 data URI，这里直接准备 PNG 字节，交由 render_report 插图
    smiles_pair = reaction.equation_smiles or {}
    equation_image = structure_service.equation_png(
        [str(item) for item in (smiles_pair.get("reactants") or [])],
        [str(item) for item in (smiles_pair.get("products") or [])],
    )
    material_images: list[dict[str, Any]] = []
    for material in materials:
        png = structure_service.structure_png(material.smiles or "")
        if png:
            material_images.append(
                {
                    "name": material.name,
                    "formula": material.molecular_formula or "",
                    "cas": material.cas_number or "",
                    "png": png,
                }
            )
    context["_images"] = {"equation": equation_image} if equation_image else {}
    context["_material_images"] = material_images
    return context


# ------------------------------------------------------------------ 母本与导出
def _append_hazop_overall(content: bytes, context: Mapping[str, Any]) -> bytes:
    """给没有新章节占位符的母本补上 HAZOP 与综合评价。

    用户上传的母本是他自己的版式，不能强行替换；但 HAZOP 与综合评价是本期新增的
    必读结论，缺了报告就不完整。所以只在母本确实没有这两个占位符时，把渲染好的
    内容追加到文末——母本里有占位符的，走正常渲染，不会重复。
    """
    doc = Document(io.BytesIO(content))

    summary = context.get("hazop_summary") or {}
    # 6 列长文本在竖版 A4（可用 16cm）里必然挤压，附录 A 单独用横向页
    _switch_section(doc, landscape=True)
    doc.add_heading("附录 A：HAZOP 分析", level=1)
    doc.add_paragraph(
        f"本次 HAZOP 共 {summary.get('nodes', 0)} 个节点、{summary.get('deviations', 0)} 条偏差"
        f"（其中适用 {summary.get('applicable', 0)} 条）；当前档位分布：{summary.get('distribution', '—')}；"
        f"最高档位 {summary.get('top_band', '—')}。"
    )
    doc.add_paragraph("下表列出档位为「很高 / 高」的偏差，其余档位以统计形式体现，完整清单见系统内 HAZOP 页签。")
    rows = context.get("hazop") or []
    headers = ["节点", "偏差", "档位", "原因", "后果", "建议措施"]
    table = doc.add_table(rows=1, cols=len(headers))
    table.style = "Table Grid"
    for index, header in enumerate(headers):
        table.cell(0, index).text = header
    for row in rows:
        cells = table.add_row().cells
        cells[0].text = str(row.get("node", ""))
        cells[1].text = str(row.get("deviation", ""))
        cells[2].text = f"{row.get('band', '')}（{row.get('score', '')}）"
        cells[3].text = str(row.get("causes", ""))
        cells[4].text = str(row.get("consequences", ""))
        cells[5].text = str(row.get("recommendation", ""))
    _apply_table_layout(table, _HAZOP_COL_WIDTHS)

    overall = context.get("overall") or {}
    # 附录 B/C 是普通文本表，切回竖版
    _switch_section(doc, landscape=False)
    doc.add_heading("附录 B：综合评价", level=1)
    _add_kv_table(
        doc,
        [
            ("综合风险等级", str(overall.get("grade_label", ""))),
            ("热释放（风险矩阵）", str(overall.get("heat_label", ""))),
            ("HAZOP 评级", str(overall.get("hazop_label", ""))),
            ("工艺危险度", str(overall.get("hazard_level", ""))),
        ],
    )
    _apply_table_layout(doc.tables[-1], _KV_COL_WIDTHS)
    doc.add_paragraph(str(overall.get("note", "")))
    doc.add_paragraph("本报告的综合结论以附录 B 的综合评价为准；正文中的热释放评级为单维度结果，不等同于综合风险等级。")

    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


async def ensure_template(db: AsyncSession) -> RdDeliverableTemplate:
    """幂等播种：DB 已有可用母本时直接返回，不覆盖用户上传的版本。"""
    existing = await repo.get_template_by_type(db, DELIVERABLE_TYPE)
    if existing is not None and existing.file_object_key:
        return existing

    content = build_default_template()
    object_key = f"{TEMPLATE_KEY_PREFIX}/{uuid.uuid4().hex}.docx"
    await files.store_object(object_key, content, DOCX_CT)

    if existing is None:
        existing = RdDeliverableTemplate(
            name=TEMPLATE_NAME,
            deliverable_type=DELIVERABLE_TYPE,
            stage="research",
            description="内置母本，可在交付物模板页上传替换",
            file_object_key=object_key,
            file_name=DEFAULT_TEMPLATE_FILE,
            file_size=len(content),
            is_active=True,
        )
        db.add(existing)
    else:
        existing.file_object_key = object_key
        existing.file_name = DEFAULT_TEMPLATE_FILE
        existing.file_size = len(content)
        existing.is_active = True
    await db.flush()
    logger.info("safety assessment template seeded", extra={"biz_module": "research"})
    return existing


async def replace_template(db: AsyncSession, file: UploadFile, user_id: uuid.UUID | None) -> TemplateFileInfo:
    """上传替换母本：必须是 docx 且包含全部 21 个键位，否则拒收。"""
    if not (file.filename or "").lower().endswith(".docx"):
        raise AppException(status_code=400, message="报告母本仅支持 .docx 格式")
    content = await file.read()
    if not content:
        raise AppException(status_code=400, message="文件是空的")
    if len(content) > files.MAX_BYTES:
        raise AppException(status_code=400, message=f"文件超过 {files.MAX_BYTES // (1024 * 1024)}MB 上限")

    try:
        probe = Document(io.BytesIO(content))
    except Exception as exc:  # noqa: BLE001 - 坏包统一 400
        raise AppException(status_code=400, message="报告母本不是有效的 docx 文件") from exc

    found = {m.group(1).split(".")[0] for m in PLACEHOLDER_RE.finditer(document_text(probe))}
    missing = [key for key in REPORT_KEY_NAMES if key not in found]

    # 中文键母本（原系统版式）不要求英文键齐全：只要能认出足够多的中文槽位就放行，
    # 渲染时由 report_zh 翻译。用户不必改母本一个字。
    zh_found = report_zh.chinese_keys_found(probe)
    if missing and len(zh_found) < report_zh.ZH_KEY_MIN_HITS:
        raise AppException(status_code=400, message=f"母本缺少占位符：{'、'.join(missing)}")
    if missing:
        logger.info(
            "report template accepted as chinese-keyed",
            extra={"biz_module": "research", "zh_keys": len(zh_found)},
        )

    object_key = f"{TEMPLATE_KEY_PREFIX}/{uuid.uuid4().hex}.docx"
    await files.store_object(object_key, content, DOCX_CT)

    template = await repo.get_template_by_type(db, DELIVERABLE_TYPE)
    if template is None:
        template = RdDeliverableTemplate(
            name=TEMPLATE_NAME,
            deliverable_type=DELIVERABLE_TYPE,
            stage="research",
            creator_id=user_id,
        )
        db.add(template)
    template.file_object_key = object_key
    template.file_name = file.filename or DEFAULT_TEMPLATE_FILE
    template.file_size = len(content)
    template.is_active = True
    template.updated_by = user_id
    await db.flush()
    # updated_at 是数据库端默认值，flush 后处于过期状态；异步会话里再访问会触发
    # 懒加载并报 MissingGreenlet，所以先 refresh 再序列化
    await db.refresh(template)
    logger.info("safety assessment template replaced", extra={"biz_module": "research"})
    return TemplateFileInfo.model_validate(template)


async def list_templates(db: AsyncSession) -> list[TemplateFileInfo]:
    await ensure_template(db)
    return [TemplateFileInfo.model_validate(t) for t in await repo.list_templates(db, DELIVERABLE_TYPE)]


async def delete_template(db: AsyncSession, template_id: uuid.UUID, user_id: uuid.UUID | None = None) -> None:
    """作废当前母本。

    只做软删除：母本是覆盖式记录，直接物理删会丢审计线索；列表接口在
    `ensure_template` 里发现没有可用母本时会重新播种内置母本，因此删完仍能导出。
    """
    template = await repo.get_template(db, template_id)
    if template is None:
        raise AppException(status_code=404, message="报告母本不存在或已删除")
    template.is_deleted = True
    template.updated_by = user_id
    await db.flush()
    logger.info(
        "safety assessment template deleted",
        extra={"biz_module": "research", "template_id": str(template_id)},
    )


async def load_template_file(db: AsyncSession, template_id: uuid.UUID) -> tuple[RdDeliverableTemplate, bytes, str]:
    """读取母本文件内容，供下载接口使用。"""
    template = await repo.get_template(db, template_id)
    if template is None or not template.file_object_key:
        raise AppException(status_code=404, message="报告母本不存在")
    content, _content_type = await files.load_object(template.file_object_key)
    return template, content, DOCX_CT


def _safe_file_stem(text: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|\r\n\t]+', "_", text).strip("_ ")
    return cleaned[:80] or "反应安全评估报告"


async def export_report(db: AsyncSession, reaction_id: uuid.UUID, user_id: uuid.UUID | None) -> ReportExportResponse:
    """渲染并落盘一份报告，返回对象键（下载走统一的附件下载接口）。"""
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")

    template = await repo.get_template_by_type(db, DELIVERABLE_TYPE)
    if template is None or not template.file_object_key:
        template = await ensure_template(db)
    template_bytes, _ = await files.load_object(template.file_object_key or "")

    # 正文（项目介绍/结论）用模型起草：没有草稿才生成，失败则退回规则文案
    await prose_service.ensure_prose(db, reaction_id)
    context = await build_context(db, reaction_id)
    content = render_report(template_bytes, context)

    # 母本若没有 HAZOP / 综合评价的占位符（用户上传的老母本），把这两章补到文末：
    # 版式仍按用户的来，但不能因此丢掉本期新增的必读结论。
    template_text = document_text(Document(io.BytesIO(template_bytes)))
    if "{{ hazop." not in template_text and "{{ overall." not in template_text:
        content = _append_hazop_overall(content, context)

    # 结构图附录放最后，保证编号顺序 A（HAZOP）→ B（综合评价）→ C（结构式）
    content = append_structure_appendix(content, context)

    object_key = f"{REPORT_KEY_PREFIX}/{reaction_id}/{uuid.uuid4().hex}.docx"
    await files.store_object(object_key, content, DOCX_CT)
    stem = _safe_file_stem(f"{context['project_name']}-{context['step_name']}-反应安全评估报告")
    file_name = f"{stem}-{datetime.now().strftime('%Y%m%d')}.docx"

    # 留一条导出记录：导出完还能在页面回看/再下载（文件留在 MinIO，记录软删）
    await repo.create_report_export(
        db,
        SaReportExport(
            scope="reaction",
            project_id=reaction.project_id,
            reaction_id=reaction_id,
            step_name=reaction.step_name,
            file_name=file_name,
            object_key=object_key,
            file_size=len(content),
            template_name=getattr(template, "file_name", None),
            created_by=user_id,
            updated_by=user_id,
        ),
    )
    logger.info(
        "safety assessment report exported",
        extra={
            "reaction_id": str(reaction_id),
            "object_key": object_key,
            "user_id": str(user_id) if user_id else None,
            "biz_module": "research",
        },
    )
    return ReportExportResponse(object_key=object_key, file_name=file_name, file_size=len(content))


async def cleanup_report_exports(
    db: AsyncSession,
    *,
    project_id: uuid.UUID | None = None,
    reaction_id: uuid.UUID | None = None,
    keep_latest: int = 20,
    before_days: int | None = None,
    remove_files: bool = False,
    user_id: uuid.UUID | None = None,
) -> dict[str, Any]:
    """批量清理导出记录。

    两种口径二选一：
    - ``keep_latest``：只保留最近 N 条（按项目/反应过滤后），其余软删；
    - ``before_days``：删除 N 天前的全部记录（给定时忽略 keep_latest）。
    默认只软删记录、不动对象存储里的文件（误删可恢复）；``remove_files=True`` 才真删文件。
    """
    rows = list(
        await repo.list_report_exports_for_cleanup(
            db, project_id=project_id, reaction_id=reaction_id
        )
    )
    if before_days is not None:
        cutoff = datetime.now(UTC) - timedelta(days=before_days)
        targets = [row for row in rows if row.created_at and row.created_at < cutoff]
    else:
        targets = rows[max(keep_latest, 0) :]

    files_removed = 0
    for row in targets:
        row.is_deleted = True
        row.updated_by = user_id
        if remove_files and row.object_key:
            try:
                from app.core import storage

                storage.delete_object("research", row.object_key)
                files_removed += 1
            except Exception as error:  # noqa: BLE001 - 文件删不掉不该阻断清理
                logger.warning(
                    "report export file removal failed",
                    extra={"biz_module": "research", "object_key": row.object_key, "reason": str(error)[:150]},
                )
    if targets:
        await db.flush()
    logger.info(
        "report exports cleaned",
        extra={
            "biz_module": "research",
            "deleted": len(targets),
            "kept": len(rows) - len(targets),
            "files_removed": files_removed,
        },
    )
    return {
        "deleted": len(targets),
        "kept": len(rows) - len(targets),
        "files_removed": files_removed,
    }
