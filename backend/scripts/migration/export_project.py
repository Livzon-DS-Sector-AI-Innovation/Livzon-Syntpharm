"""导出安全评估项目为可搬运的压缩包（本地与 UAT 之间对齐数据用）。

用法（在 backend 容器内执行，工作目录 /app）：

    # 按项目名导出（默认输出到 storage/bundles/）
    python scripts/migration/export_project.py --project 米诺地尔

    # 按项目 ID 导出并指定输出路径
    python scripts/migration/export_project.py --project-id 448b6507-... --out /app/storage/bundles/mnd.zip

产物：zip 包，包含

- ``manifest.json``：摘要（项目名、各表行数、文件数），用于人工确认
- ``data.json``：项目主数据 + 各关联表全部行
- ``files/``：SDS、结构文件、工艺描述、放热报告等附件原件

不包含：法规清单（全局共享）、已导出的报告（可重新生成）。
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import uuid
from datetime import datetime
from pathlib import Path

_BACKEND_DIR = Path(__file__).resolve().parents[2]
for _path in (_BACKEND_DIR, Path(__file__).resolve().parent):
    if str(_path) not in sys.path:
        sys.path.insert(0, str(_path))

from sqlalchemy import select  # noqa: E402  (必须放在 sys.path 调整之后)

from app.core.database import async_session_factory  # noqa: E402
from app.modules.research.models import RdProject  # noqa: E402
from project_portable import collect_project, write_bundle  # noqa: E402

_SAFE_CHARS = str.maketrans({"/": "_", "\\": "_", ":": "_", "*": "_", "?": "_", '"': "_", "<": "_", ">": "_", "|": "_"})


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="导出安全评估项目为压缩包")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--project", help="项目名称（精确匹配未删除项目）")
    group.add_argument("--project-id", help="项目 UUID")
    parser.add_argument("--out", help="输出文件路径（默认 storage/bundles/<项目名>-<时间>.bundle.zip）")
    return parser.parse_args()


async def _resolve_project_id(db: object, args: argparse.Namespace) -> uuid.UUID:
    if args.project_id:
        return uuid.UUID(args.project_id)
    row = (
        (
            await db.execute(  # type: ignore[attr-defined]
                select(RdProject).where(RdProject.name == args.project, RdProject.is_deleted.is_(False))
            )
        )
        .scalars()
        .first()
    )
    if row is None:
        raise SystemExit(f"找不到项目：{args.project}")
    return uuid.UUID(str(row.id))


async def main() -> int:
    args = _parse_args()
    async with async_session_factory() as db:
        project_id = await _resolve_project_id(db, args)
        bundle = await collect_project(db, project_id)

    project_name = str(bundle.payload["project"].get("name") or "project")
    if args.out:
        out_path = Path(args.out)
    else:
        stamp = datetime.now().strftime("%Y%m%d%H%M")
        out_path = Path("storage/bundles") / f"{project_name.translate(_SAFE_CHARS)}-{stamp}.bundle.zip"

    write_bundle(bundle, out_path)
    counts = bundle.payload["counts"]
    print(f"已导出：{project_name}")
    print(f"  文件：{out_path}")
    print(f"  数据：{sum(counts.values())} 行 | 附件：{len(bundle.files)} 个")
    for table, count in sorted(counts.items()):
        print(f"    {table:28s} {count:5d} 行")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
