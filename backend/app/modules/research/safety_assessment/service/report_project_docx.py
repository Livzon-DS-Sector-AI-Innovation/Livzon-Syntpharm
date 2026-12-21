"""项目级报告（母本合并版）：把每一步的单反应报告按公司母本拼成一份项目报告。

为什么这么做：单反应报告用公司母本渲染（封面、签字表、目录、1~9 章），
项目报告此前是平台自建的 4 节汇总表，两份报告版式不一致。这里以母本为外壳，
把各步骤的正文按「第N步」分节依次合并，再补项目概览与附录，做到：

- 版式/术语与单步报告完全一致（同一份母本，改一次两处生效）
- 每步正文与归档的单步报告 100% 同源，不维护第二套模板映射
- 每步只保留正文 1~6 章；参考文献/附件/变更历史属文档级，只在末尾出现一次
- 附录 A/B/C 用项目级汇总（来自汇总版报告），不按步骤重复

已知约束：
- 母本标题是 Word 自动编号，直接追加第二步会继续编成 10、11…，
  所以每步正文标题统一降一级并去掉 numPr，编号交给「第N步」这一层表达；
- 目录是 TOC 域，合并后缓存页码失效，设置 updateFields 让 Word 打开时更新。
"""

from __future__ import annotations

import io
import logging
from typing import Any

from docx.enum.text import WD_BREAK
from docx.oxml.ns import qn

logger = logging.getLogger(__name__)

#: 每步只合并到「结论」为止（第七章起是文档级章节）
_STEP_START = "项目介绍"
_STEP_STOP = "参考文献"
#: 文档级章节（参考文献/附件/变更历史）与附录
_TAIL_START = "参考文献"
_APPENDIX_START = "附录 A"
#: 项目概览（来自汇总版报告）：风险汇总 → 附录之前
_OVERVIEW_START = "二、各步骤风险汇总"


def _body(doc: Any) -> Any:
    return doc.element.body


def _find_paragraph(doc: Any, prefix: str) -> Any | None:
    """按文本前缀找**标题**段落。

    母本目录里的条目文本和正文标题一样（「附录 A：HAZOP 分析\t8」），
    只按文本匹配会命中目录行、把正文误删。所以要求段落样式是 Heading，
    目录条目用的是 toc 1 / toc 2，自然被排除。
    """
    for paragraph in doc.paragraphs:
        text = paragraph.text.strip()
        if not text.startswith(prefix):
            continue
        style = paragraph.style.name if paragraph.style else ""
        if not style.startswith("Heading"):
            continue
        return paragraph._p  # noqa: SLF001
    return None


def _drop_from(doc: Any, element: Any) -> None:
    """删除该元素及其后的全部内容（保留 sectPr）。"""
    hit = False
    for child in list(_body(doc).iterchildren()):
        if child is element:
            hit = True
        if not hit or child.tag == qn("w:sectPr"):
            continue
        _body(doc).remove(child)


def _drop_before(doc: Any, element: Any) -> None:
    """删除该元素之前的全部内容（保留 sectPr）。"""
    for child in list(_body(doc).iterchildren()):
        if child is element:
            break
        if child.tag == qn("w:sectPr"):
            continue
        _body(doc).remove(child)


def _keep_between(doc: Any, start: Any, stop: Any | None) -> None:
    """只保留 [start, stop) 之间的内容。"""
    keep = False
    for child in list(_body(doc).iterchildren()):
        if child is start:
            keep = True
        if stop is not None and child is stop:
            keep = False
        if child.tag == qn("w:sectPr"):
            continue
        if not keep:
            _body(doc).remove(child)


def slice_document(content: bytes, start_prefix: str, stop_prefix: str | None) -> Any:
    """截取 [start_prefix, stop_prefix) 之间的正文，返回独立文档。"""
    doc = _load_document(content)
    start = _find_paragraph(doc, start_prefix)
    if start is None:
        raise ValueError(f"文档里找不到「{start_prefix}」这一节")
    stop = _find_paragraph(doc, stop_prefix) if stop_prefix else None
    if stop is None:
        # 没有结束标记 = 取到文末；此时要删的是「开始之前」的内容。
        # 早期版本错写成 _drop_from(start)，等于把要保留的部分删掉、留下前面的，导致
        # 概览与附录被重复拼进项目报告。
        _drop_before(doc, start)
    else:
        _keep_between(doc, start, stop)
    return doc


def _load_document(content: bytes) -> Any:
    from docx import Document as _Document

    return _Document(io.BytesIO(content))


def _make_sections_continuous(doc: Any) -> None:
    """把切片的节属性改成「连续」，避免每追加一步就强制分页。"""
    for child in list(_body(doc).iterchildren()):
        if child.tag != qn("w:sectPr"):
            continue
        for existing in child.findall(qn("w:type")):
            child.remove(existing)
        section_type = child.makeelement(qn("w:type"), {qn("w:val"): "continuous"})
        child.insert(0, section_type)


def _demote_headings(doc: Any) -> int:
    """标题降一级并去掉自动编号；「第N步 ×××」分隔标题保持不动。"""
    changed = 0
    for paragraph in doc.paragraphs:
        style = paragraph.style.name if paragraph.style else ""
        if style not in {"Heading 1", "Heading 2", "Heading 3"}:
            continue
        text = paragraph.text.strip()
        if text.startswith("第") and "步" in text[:6]:
            continue
        level = int(style.split()[-1])
        try:
            paragraph.style = doc.styles[f"Heading {level + 1}"]
        except KeyError:
            continue
        ppr = paragraph._p.pPr  # noqa: SLF001
        if ppr is not None:
            for num in ppr.findall(qn("w:numPr")):
                ppr.remove(num)
        changed += 1
    return changed


def _rename_heading(doc: Any, prefix: str, new_text: str) -> bool:
    """把以 prefix 开头的标题文本换掉（用于「附录 C：结构式」按步骤区分）。"""
    for paragraph in doc.paragraphs:
        if not paragraph.text.strip().startswith(prefix):
            continue
        style = paragraph.style.name if paragraph.style else ""
        if not style.startswith("Heading"):
            continue
        for run in paragraph.runs:
            run.text = ""
        if paragraph.runs:
            paragraph.runs[0].text = new_text
        else:
            paragraph.add_run(new_text)
        return True
    return False


def _prepend_step_divider(doc: Any, text: str) -> None:
    """在正文最前面插入「第N步 ×××」分隔标题（Heading 1，无自动编号，单独起页）。"""
    paragraph = doc.add_paragraph(style="Heading 1")
    ppr = paragraph._p.get_or_add_pPr()  # noqa: SLF001
    for num in ppr.findall(qn("w:numPr")):
        ppr.remove(num)
    paragraph.add_run().add_break(WD_BREAK.PAGE)
    paragraph.add_run(text)
    first = doc.paragraphs[0]._p if doc.paragraphs else None  # noqa: SLF001
    if first is not None and first is not paragraph._p:  # noqa: SLF001
        first.addprevious(paragraph._p)  # noqa: SLF001


def _set_update_fields(doc: Any) -> None:
    """让 Word 打开时更新目录域（合并后目录缓存页码已失效）。"""
    settings = doc.settings.element
    for existing in settings.findall(qn("w:updateFields")):
        settings.remove(existing)
    settings.append(settings.makeelement(qn("w:updateFields"), {qn("w:val"): "true"}))


def build_merged_project_report(
    *,
    template_bytes: bytes,
    step_documents: list[tuple[str, bytes]],
    summary_bytes: bytes,
) -> bytes:
    """把多步报告合成一份项目报告。

    step_documents：[(步骤名, 单步报告字节)]，按步骤顺序给；
    summary_bytes：汇总版项目报告字节，用来切出「项目概览」与「附录 A/B/C」。
    """
    if not step_documents:
        raise ValueError("没有可合并的步骤报告")

    from docxcompose.composer import Composer  # type: ignore[import-untyped]  # docxcompose 无 py.typed

    first_name, first_content = step_documents[0]

    # 1) 基准文档：封面 + 签字表 + 目录 + 第1步正文（1~6 章），去掉尾部章节与附录
    base = _load_document(first_content)
    # 单步报告的附录（结构式）在合并版里按步骤重挂，这里先去掉
    appendix = _find_paragraph(base, "附录")
    if appendix is not None:
        _drop_from(base, appendix)
    tail_start = _find_paragraph(base, _TAIL_START)
    if tail_start is not None:
        _drop_from(base, tail_start)
    _demote_headings(base)
    _prepend_step_divider(base, f"第1步 {first_name}")

    composer = Composer(base)

    # 2) 后续步骤：正文 1~6 章 + 分隔标题
    for order, (name, content) in enumerate(step_documents[1:], start=2):
        piece = slice_document(content, _STEP_START, _STEP_STOP)
        _make_sections_continuous(piece)
        _demote_headings(piece)
        _prepend_step_divider(piece, f"第{order}步 {name}")
        composer.append(piece)

    # 3) 项目概览（风险汇总 / 三废与投料 / 结论）来自汇总版
    overview = slice_document(summary_bytes, _OVERVIEW_START, "附录")
    _make_sections_continuous(overview)
    composer.append(overview)

    # 4) 文档级章节（参考文献 / 附件 / 变更历史）只出现一次
    # 结束标记用「附录」而非「附录 A」：公司母本单步报告里结构式附录叫「附录 C：结构式」，
    # 用「附录 A」匹配不到，会把附录一起当作尾部章节带进来
    tail = slice_document(first_content, _TAIL_START, "附录")
    _make_sections_continuous(tail)
    composer.append(tail)

    # 5) 附录 A/B/C（项目级汇总）
    appendix_doc = slice_document(summary_bytes, _APPENDIX_START, None)
    _make_sections_continuous(appendix_doc)
    composer.append(appendix_doc)

    # 6) 每步的结构式附录（单步报告里叫「附录 C：结构式」，合并后避免重名，按步骤编号）
    for order, (name, content) in enumerate(step_documents, start=1):
        structure = slice_document(content, "附录", None)
        if not structure.paragraphs:
            continue
        _make_sections_continuous(structure)
        _rename_heading(structure, "附录", f"附录 D-{order}：结构式（第{order}步 {name}）")
        composer.append(structure)

    buffer = io.BytesIO()
    composer.save(buffer)
    content = buffer.getvalue()

    merged = _load_document(content)
    _set_update_fields(merged)
    buffer = io.BytesIO()
    merged.save(buffer)

    logger.info(
        "project report merged",
        extra={
            "biz_module": "research",
            "steps": len(step_documents),
            "tables": len(merged.tables),
            "kb": round(len(buffer.getvalue()) / 1024),
        },
    )
    return buffer.getvalue()
