"""Offboarding certificate (.docx) generator and object storage helpers."""

from __future__ import annotations

import logging
from datetime import date
from io import BytesIO
from pathlib import Path

from docx import Document
from docx.shared import Pt

from app.core.config import get_settings
from app.core.storage import get_object, is_enabled, upload_object

logger = logging.getLogger(__name__)

_MODULE_BUCKET = "hr"
_TEMPLATE_DIR = Path(__file__).resolve().parent / "templates" / "offboarding"


def _replace_in_paragraph(paragraph: object, replacements: dict[str, str]) -> None:
    runs = getattr(paragraph, "runs", None)
    if not runs:
        return
    full_text = "".join(run.text for run in runs)
    updated = full_text
    for placeholder, val in replacements.items():
        if placeholder in updated:
            updated = updated.replace(placeholder, val)
    if updated == full_text:
        return
    runs[0].text = updated
    for run in runs[1:]:
        run.text = ""


def _build_fallback_docx(replacements: dict[str, str]) -> bytes:
    doc = Document()
    title = doc.add_heading("离职证明", level=1)
    title.alignment = 1
    doc.add_paragraph(f"证明编号：{replacements['{证明编号}']}")
    body = doc.add_paragraph()
    run = body.add_run(
        f"兹证明 {replacements['{姓名}']}（性别：{replacements['{性别}']}，"
        f"身份证号：{replacements['{身份证号}']}）于 {replacements['{入职日期}']} "
        f"入职珠海保税区丽珠合成制药有限公司，现于 {replacements['{离职日期}']} "
        "正式办理完成离职手续，双方劳动关系已依法解除。"
    )
    run.font.size = Pt(12)
    doc.add_paragraph("")
    doc.add_paragraph("特此证明。")
    doc.add_paragraph("")
    doc.add_paragraph("珠海保税区丽珠合成制药有限公司")
    doc.add_paragraph(f"日期：{replacements['{离职日期}']}")
    buf = BytesIO()
    doc.save(buf)
    return buf.getvalue()


def generate_offboarding_certificate_docx(
    *,
    certificate_no: str,
    name: str,
    gender: str,
    id_card_no: str,
    hire_date: date,
    leave_date: date,
    template_name: str = "offboarding_certificate.docx",
) -> bytes:
    """Render an offboarding certificate using template (or programmatic fallback)."""
    replacements = {
        "{证明编号}": certificate_no,
        "{姓名}": name,
        "{性别}": gender,
        "{身份证号}": id_card_no,
        "{入职日期}": hire_date.isoformat(),
        "{离职日期}": leave_date.isoformat(),
    }
    safe_name = Path(template_name).name
    template_path = _TEMPLATE_DIR / safe_name
    if not template_path.exists():
        logger.warning(
            "offboarding certificate template not found, using programmatic layout",
            extra={"template": safe_name, "biz_module": "hr"},
        )
        return _build_fallback_docx(replacements)

    doc = Document(str(template_path))
    for paragraph in doc.paragraphs:
        _replace_in_paragraph(paragraph, replacements)
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                for paragraph in cell.paragraphs:
                    _replace_in_paragraph(paragraph, replacements)

    buf = BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _local_path(object_key: str) -> Path:
    root = Path(get_settings().STORAGE_ROOT).resolve()
    target = (root / _MODULE_BUCKET / object_key).resolve()
    if root not in target.parents:
        raise ValueError("Invalid certificate storage path")
    return target


def save_certificate_bytes(object_key: str, content: bytes) -> str:
    """Store certificate bytes in MinIO hr bucket, falling back to STORAGE_ROOT when disabled."""
    if is_enabled():
        upload_object(
            _MODULE_BUCKET,
            object_key,
            content,
            len(content),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
        return "minio"

    dest = _local_path(object_key)
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(content)
    return "local"


def load_certificate_bytes(object_key: str, storage_backend: str) -> bytes | None:
    """Load certificate bytes from MinIO or STORAGE_ROOT fallback."""
    if storage_backend == "minio" and is_enabled():
        loaded = get_object(_MODULE_BUCKET, object_key)
        if loaded is None:
            return None
        return loaded[0]

    dest = _local_path(object_key)
    if not dest.exists():
        return None
    return dest.read_bytes()
