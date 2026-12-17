"""SDS 支持 docx：文本抽取要同时读正文与表格，并按后缀分派。"""

from __future__ import annotations

import io

import pytest
from docx import Document

from app.core.exceptions import AppException
from app.modules.research.safety_assessment.service import sds_parser


def _sds_docx() -> bytes:
    doc = Document()
    doc.add_paragraph("安全数据表（SDS）")
    doc.add_paragraph("产品名称：甲醇")
    doc.add_paragraph("CAS 号：67-56-1")
    table = doc.add_table(rows=0, cols=2)
    for key, value in (("外观", "无色液体"), ("闪点", "11 °C"), ("沸点", "64.7 °C")):
        cells = table.add_row().cells
        cells[0].text = key
        cells[1].text = value
    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


def test_extract_docx_reads_paragraphs_and_tables() -> None:
    text = sds_parser.extract_docx_text(_sds_docx())

    assert "产品名称：甲醇" in text
    assert "67-56-1" in text
    # 表格内容（第 9 节理化特性常在表格里）
    assert "外观" in text and "无色液体" in text
    assert "闪点" in text and "11 °C" in text


def test_extract_dispatch_by_suffix() -> None:
    content = _sds_docx()

    assert "甲醇" in sds_parser.extract_sds_text(content, "甲醇-sds.docx")
    # 后缀大写也要认
    assert "甲醇" in sds_parser.extract_sds_text(content, "甲醇-SDS.DOCX")


def test_extract_dispatch_by_content_type() -> None:
    content = _sds_docx()

    text = sds_parser.extract_sds_text(
        content, "no-extension", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
    assert "甲醇" in text


def test_broken_docx_reports_readable_error() -> None:
    with pytest.raises(AppException) as error:
        sds_parser.extract_docx_text(b"not a docx")

    assert "读取失败" in error.value.message


def test_empty_docx_reports_no_text() -> None:
    doc = Document()
    doc.add_paragraph("")
    buffer = io.BytesIO()
    doc.save(buffer)

    with pytest.raises(AppException) as error:
        sds_parser.extract_docx_text(buffer.getvalue())

    assert "没有可提取的文字" in error.value.message

