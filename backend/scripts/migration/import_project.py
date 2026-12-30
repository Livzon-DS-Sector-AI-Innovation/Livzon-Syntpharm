"""把项目压缩包导入当前环境（本地与 UAT 之间对齐数据用）。

用法（在 backend 容器内执行，工作目录 /app）：

    # 合并导入：目标环境已有同名项目就复用，缺什么补什么（推荐，可重复执行）
    python scripts/migration/import_project.py --bundle /app/storage/bundles/mnd.bundle.zip

    # 建副本：目标环境里新建一个项目，名字加后缀，用于对照排查
    python scripts/migration/import_project.py --bundle mnd.bundle.zip --mode create --project-name 米诺地尔-对照

导入规则：

1. 项目按名称匹配（merge 复用、create 新建）。
2. 反应按「步骤号」、物料与危害档案按「CAS 号」、SDS 按「CAS + 文件名」判重，已存在则跳过。
3. 评估历史（运行记录/投料风险/三废/HAZOP）按步骤整组重建，重复导入不会堆叠。
4. 附件已存在则不重复写入对象存储。
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

_BACKEND_DIR = Path(__file__).resolve().parents[2]
for _path in (_BACKEND_DIR, Path(__file__).resolve().parent):
    if str(_path) not in sys.path:
        sys.path.insert(0, str(_path))

from app.core.database import async_session_factory  # noqa: E402
from project_portable import import_bundle, read_bundle  # noqa: E402


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="导入安全评估项目压缩包")
    parser.add_argument("--bundle", required=True, help="压缩包路径")
    parser.add_argument(
        "--mode",
        default="merge",
        choices=("merge", "create"),
        help="merge=复用同名项目（默认）；create=新建项目副本",
    )
    parser.add_argument("--project-name", help="覆盖目标项目名（mode=create 时用于区分副本）")
    return parser.parse_args()


async def main() -> int:
    args = _parse_args()
    path = Path(args.bundle)
    if not path.exists():
        raise SystemExit(f"压缩包不存在：{path}")

    bundle = read_bundle(path)
    async with async_session_factory() as db:
        stats = await import_bundle(
            db,
            bundle,
            mode=args.mode,
            project_name=args.project_name,
        )
        await db.commit()

    print(f"已导入：{stats['project_name']}（项目 ID {stats['project_id']}）")
    print(f"  附件：新写入 {stats['files_written']} 个，已存在跳过 {stats['files_skipped']} 个")
    for table, detail in sorted(stats["tables"].items()):
        print(f"    {table:28s} 新建 {detail['created']:5d} 行 / 跳过 {detail['skipped']:5d} 行")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
