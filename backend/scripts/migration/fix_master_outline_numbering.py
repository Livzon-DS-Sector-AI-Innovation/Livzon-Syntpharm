"""修复公司报告母本里的多级编号缺陷（一次性脚本）。

问题：母本 `4-工艺安全评估报告-keyed.docx` 的编号定义把二级标题写成了
`lvlText="8.%2"`——"8." 是手打的普通文字，不是"一级编号"占位符，
导致所有导出报告的二级标题都显示成 8.1、8.2…，与所在章号无关。

做法（默认只预览，加 `--apply` 才写回）：
1. 备份原母本到 `logs/母本备份-<时间>.docx`；
2. 修正 numbering.xml 里的字面量前缀（8.%2 → %1.%2）；
3. 以**新对象键**写回 MinIO，并把模板记录的 `file_object_key` 指向新文件
   （旧文件不删，随时可以改回去）。

用法：
    python scripts/migration/fix_master_outline_numbering.py            # 预览
    python scripts/migration/fix_master_outline_numbering.py --apply    # 执行
"""

from __future__ import annotations

import argparse
import asyncio
import io
import os
import sys
import uuid
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from docx import Document

from app.core.database import async_session_factory
from app.modules.research.safety_assessment.service import files, report

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def inspect(content: bytes) -> list[tuple[str, str, str | None]]:
    """列出所有带字面量前缀的编号级别：(abstractNumId, ilvl, lvlText)。"""
    doc = Document(io.BytesIO(content))
    try:
        numbering = doc.part.numbering_part.element
    except (KeyError, NotImplementedError):
        return []
    import re

    found: list[tuple[str, str, str | None]] = []
    for abstract in numbering.findall(f"{W}abstractNum"):
        aid = abstract.get(f"{W}abstractNumId") or "?"
        for lvl in abstract.findall(f"{W}lvl"):
            ilvl = lvl.get(f"{W}ilvl")
            node = lvl.find(f"{W}lvlText")
            if ilvl is None or node is None:
                continue
            value = node.get(f"{W}val")
            if value and re.match(r"^\d+[.、．]", value):
                found.append((aid, ilvl, value))
    return found


async def main(apply: bool) -> None:
    async with async_session_factory() as db:
        template = await report.ensure_template(db)
        template_id = template.id
        file_name = template.file_name
        old_key = template.file_object_key
        _row, content, _content_type = await report.load_template_file(db, template_id)

        print("母本:", file_name, f"{len(content)} 字节")
        print("对象键:", old_key)
        before = inspect(content)
        print("修正前的问题级别:", before)
        if not before:
            print("无需修复")
            await db.rollback()
            return

        # 3 层 dirname = /app（容器内），备份放 /app/logs，便于拷出到宿主机归档
        backup_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(
            os.path.abspath(__file__)))), "logs")
        os.makedirs(backup_dir, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        backup_path = os.path.join(backup_dir, f"母本备份-{stamp}.docx")
        with open(backup_path, "wb") as handle:
            handle.write(content)
        print("已备份到:", backup_path)

        doc = Document(io.BytesIO(content))
        fixed = report.fix_literal_outline_numbering(doc)
        buffer = io.BytesIO()
        doc.save(buffer)
        new_content = buffer.getvalue()
        after = inspect(new_content)
        print(f"修正 {fixed} 处；修正后的问题级别:", after, "（空列表=已修好）")

        if not apply:
            print("预览模式：未写回。加 --apply 执行。")
            await db.rollback()
            return

        new_key = f"{files.KEY_PREFIX}/templates/{uuid.uuid4().hex}.docx"
        await files.store_object(new_key, new_content, report.DOCX_CT)
        template.file_object_key = new_key
        template.file_size = len(new_content)
        await db.flush()
        await db.commit()
        print("已写回新对象键:", new_key)
        print("旧文件保留在:", old_key)
        print("回退方式：把 rd_deliverable_templates.file_object_key 改回旧键即可。")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="修复母本多级编号缺陷")
    parser.add_argument("--apply", action="store_true", help="实际写回（默认只预览）")
    asyncio.run(main(parser.parse_args().apply))
