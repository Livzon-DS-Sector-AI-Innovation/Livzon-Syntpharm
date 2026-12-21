"""生成一份「合并版项目报告」样例，用于人工评审版式。

用法（容器内）：

    python scripts/test/render_merged_sample.py                 # 渲染全部研发项目
    python scripts/test/render_merged_sample.py 米诺地尔          # 只渲染名字包含关键字的项目

输出：`/tmp/merged-reports/<项目名>.docx`（容器内），再从宿主机 docker cp 出来查看。
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from sqlalchemy import select, text

from app.core.database import async_session_factory
from app.modules.research.models import RdProject
from app.modules.research.safety_assessment.service import report_project_merged as merged

OUT_DIR = "/tmp/merged-reports"


async def main(keyword: str | None) -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    async with async_session_factory() as db:
        projects = (
            (await db.execute(select(RdProject).where(RdProject.is_deleted.is_(False)).order_by(RdProject.name)))
            .scalars()
            .all()
        )
        rendered = 0
        for project in projects:
            if keyword and keyword not in project.name:
                continue
            count = (
                await db.execute(
                    text(
                        "select count(*) from research.sa_reactions "
                        "where project_id = :pid and is_deleted = false"
                    ),
                    {"pid": str(project.id)},
                )
            ).scalar_one()
            if not count:
                print(f"跳过 {project.name}：没有评估反应")
                continue
            try:
                content, file_name = await merged.build_merged_project_report(db, project.id)
            except Exception as error:  # noqa: BLE001 - 样例脚本，失败打印后继续
                print(f"失败 {project.name}：{error}")
                continue
            path = os.path.join(OUT_DIR, file_name)
            with open(path, "wb") as handle:
                handle.write(content)
            rendered += 1
            print(f"已生成 {path}（{len(content) / 1024:.0f} KB，{count} 个步骤）")
        print(f"完成：{rendered} 份")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="渲染合并版项目报告样例")
    parser.add_argument("keyword", nargs="?", default=None, help="项目名关键字，缺省渲染全部")
    asyncio.run(main(parser.parse_args().keyword))
