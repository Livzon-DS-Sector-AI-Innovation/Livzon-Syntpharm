"""离职证明 docx 生成（模板存在则替换占位符，否则按标准版式即时生成）。"""

from __future__ import annotations

import logging
from datetime import date
from pathlib import Path

from docx import Document
from docx.document import Document as DocxDocument
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt

logger = logging.getLogger(__name__)

_BACKEND_ROOT = Path(__file__).resolve().parent.parent.parent.parent
_ASSETS_DIR = _BACKEND_ROOT / "assets" / "hr"
_OUTPUT_DIR = _ASSETS_DIR / "generated" / "offboarding"

_PLACEHOLDER_KEYS = ("{姓名}", "{性别}", "{身份证号}", "{入职日期}", "{离职日期}", "{证明编号}")


def _template_path(template_name: str) -> Path:
    candidate = Path(template_name)
    if candidate.is_absolute():
        return candidate
    return _ASSETS_DIR / candidate


def _replace_placeholders(document: DocxDocument, values: dict[str, str]) -> None:
    for paragraph in document.paragraphs:
        for key, value in values.items():
            if key in paragraph.text:
                paragraph.text = paragraph.text.replace(key, value)
    for table in document.tables:
        for row in table.rows:
            for cell in row.cells:
                for paragraph in cell.paragraphs:
                    for key, value in values.items():
                        if key in paragraph.text:
                            paragraph.text = paragraph.text.replace(key, value)


def _build_default_document(values: dict[str, str]) -> DocxDocument:
    document = Document()
    title = document.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = title.add_run("离职证明")
    run.bold = True
    run.font.size = Pt(18)

    body = document.add_paragraph()
    body.paragraph_format.first_line_indent = Pt(24)
    body.add_run(
        f"兹证明 {values['{姓名}']}（性别：{values['{性别}']}，身份证号：{values['{身份证号}']}）"
        f"于 {values['{入职日期}']} 入职本公司，"
        f"至 {values['{离职日期}']} 因个人原因离职，双方劳动关系已依法解除。"
    )

    second = document.add_paragraph()
    second.paragraph_format.first_line_indent = Pt(24)
    second.add_run("特此证明。")

    tail = document.add_paragraph()
    tail.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    tail.add_run("（盖章）")

    stamp = document.add_paragraph()
    stamp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    stamp.add_run(values["{离职日期}"])

    note = document.add_paragraph()
    note.alignment = WD_ALIGN_PARAGRAPH.LEFT
    note.add_run(f"证明编号：{values['{证明编号}']}")
    return document


def generate_offboarding_certificate(
    *,
    template_name: str,
    flow_no: str,
    version: int,
    name: str,
    gender: str,
    id_card_no: str,
    hire_date: date,
    leave_date: date,
) -> tuple[str, str]:
    """生成离职证明，返回 (相对后端根目录的文件路径, 下载文件名)。"""
    values = {
        "{姓名}": name,
        "{性别}": gender,
        "{身份证号}": id_card_no or "（缺）",
        "{入职日期}": hire_date.isoformat(),
        "{离职日期}": leave_date.isoformat(),
        "{证明编号}": f"{flow_no}-V{version}",
    }
    template = _template_path(template_name)
    if template.exists():
        document = Document(str(template))
        _replace_placeholders(document, values)
    else:
        logger.warning(
            "离职证明模板不存在，改用标准版式生成",
            extra={"biz_module": "hr", "template": template_name},
        )
        document = _build_default_document(values)

    _OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    file_name = f"离职证明-{name}-{flow_no}-V{version}.docx"
    output = _OUTPUT_DIR / f"{flow_no}-v{version}.docx"
    document.save(str(output))
    try:
        relative = str(output.relative_to(_BACKEND_ROOT))
    except ValueError:
        relative = str(output)
    return relative, file_name


def resolve_certificate_file(file_path: str) -> Path:
    path = Path(file_path)
    if not path.is_absolute():
        path = _BACKEND_ROOT / path
    return path
