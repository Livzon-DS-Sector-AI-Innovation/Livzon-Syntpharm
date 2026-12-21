"""项目报告合并：切片边界与标题处理的回归测试。

这两个 bug 都真实发生过：
1. 「取到文末」时删错了方向，导致概览与附录重复拼进报告；
2. 附录结束标记写成「附录 A」，而公司母本里叫「附录 C：结构式」，附录被当成尾部章节带进来。
"""

from __future__ import annotations

import io

from docx import Document

from app.modules.research.safety_assessment.service import report_project_docx as rpd


def _doc_bytes(headings: list[str]) -> bytes:
    doc = Document()
    for text in headings:
        doc.add_heading(text, level=1)
        doc.add_paragraph(f"{text} 的正文内容")
    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


def test_find_paragraph_ignores_toc_style() -> None:
    """目录条目文本与正文标题一样，但样式是 toc，不能被选中。"""
    doc = Document()
    # 空文档没有 toc 样式，这里用普通段落模拟「目录条目」：文本相同但不是 Heading
    toc = doc.add_paragraph("附录 A：HAZOP 分析\t8")
    heading = doc.add_heading("附录 A：HAZOP 分析", level=1)

    found = rpd._find_paragraph(doc, "附录 A")

    assert found is not None
    assert found is heading._p  # noqa: SLF001
    assert toc is not None


def test_slice_without_stop_keeps_from_start() -> None:
    """没有结束标记 = 取到文末，不能把开始之后的内容删掉。"""
    content = _doc_bytes(["封面", "参考文献", "变更历史"])

    sliced = rpd.slice_document(content, "参考文献", None)
    texts = [p.text for p in sliced.paragraphs if p.text.strip()]

    assert texts[0].startswith("参考文献")
    assert any("变更历史" in text for text in texts)
    assert not any("封面" in text for text in texts)


def test_slice_between_markers() -> None:
    content = _doc_bytes(["项目介绍", "结论", "参考文献"])

    sliced = rpd.slice_document(content, "项目介绍", "参考文献")
    texts = [p.text for p in sliced.paragraphs if p.text.strip()]

    assert any("项目介绍" in text for text in texts)
    assert any("结论" in text for text in texts)
    assert not any("参考文献" in text for text in texts)


def test_rename_heading_changes_text() -> None:
    doc = Document()
    doc.add_heading("附录 C：结构式", level=1)

    assert rpd._rename_heading(doc, "附录", "附录 D-1：结构式（第1步）")
    assert doc.paragraphs[0].text == "附录 D-1：结构式（第1步）"


def test_rename_heading_returns_false_when_missing() -> None:
    doc = Document()
    doc.add_heading("正文", level=1)

    assert not rpd._rename_heading(doc, "附录", "附录 D-1")


def test_demote_headings_skips_step_divider() -> None:
    doc = Document()
    doc.add_heading("第1步 MN-IN1", level=1)
    doc.add_heading("项目介绍", level=1)

    rpd._demote_headings(doc)

    assert doc.paragraphs[0].text == "第1步 MN-IN1"
    style_first = doc.paragraphs[0].style
    assert style_first is not None
    assert style_first.name == "Heading 1"
    style_second = doc.paragraphs[1].style
    assert style_second is not None
    assert style_second.name == "Heading 2"


def test_set_update_fields_writes_flag() -> None:
    doc = Document()

    rpd._set_update_fields(doc)

    xml = doc.settings.element.xml
    assert "updateFields" in xml
