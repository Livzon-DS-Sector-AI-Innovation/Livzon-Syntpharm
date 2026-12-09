#!/usr/bin/env python3
"""培训管理板块留档导出（只读）。

需求文档《取消人事管理-培训管理板块》要求：板块既有数据不做物理删除，先导出为一份
可核对字段与条数的台账交人事行政部存档。本脚本只 SELECT，不写库、不改任何数据。

用法：
    uv run python scripts/export_training_archive.py --out /tmp/training-archive
    # 或 .venv/bin/python scripts/export_training_archive.py --out ...

输出：<out>/ 下每张表一个 CSV，外加 _summary.csv（表名 / 字段清单 / 行数 / 导出时间 / 文件 SHA256）。
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import logging
import hashlib
import pathlib
import sys
from datetime import datetime

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

from sqlalchemy import text  # noqa: E402

from app.core.database import async_session_factory  # noqa: E402

# 留档导出是只读批处理，不需要逐条 SQL 日志（开发环境 engine 默认 echo=True）。
logging.getLogger("sqlalchemy.engine").setLevel(logging.WARNING)

import app.core.database as _db  # noqa: E402

_db.async_session_factory.kw["bind"].echo = False

TABLES: tuple[str, ...] = (
    "training_ledgers",
    "training_ledger_pages",
    "training_sessions",
    "training_specialists",
    "training_teams",
    "annual_training_plans",
    "annual_training_plan_items",
    "prejob_training_plan_templates",
)

SCHEMA = "hr"


def _sha256(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


async def export(out_dir: pathlib.Path) -> list[dict[str, str]]:
    out_dir.mkdir(parents=True, exist_ok=True)
    rows_summary: list[dict[str, str]] = []

    async with async_session_factory() as session:
        for table in TABLES:
            cols = (
                (
                    await session.execute(
                        text(
                            "SELECT column_name FROM information_schema.columns "
                            "WHERE table_schema = :s AND table_name = :t ORDER BY ordinal_position"
                        ),
                        {"s": SCHEMA, "t": table},
                    )
                )
                .scalars()
                .all()
            )

            result = await session.execute(text(f'SELECT * FROM "{SCHEMA}"."{table}"'))
            data = result.mappings().all()

            path = out_dir / f"{SCHEMA}.{table}.csv"
            with path.open("w", newline="", encoding="utf-8-sig") as fh:
                writer = csv.DictWriter(fh, fieldnames=list(cols))
                writer.writeheader()
                for row in data:
                    writer.writerow({k: row[k] for k in cols})

            rows_summary.append(
                {
                    "table": f"{SCHEMA}.{table}",
                    "columns": "|".join(cols),
                    "column_count": str(len(cols)),
                    "row_count": str(len(data)),
                    "file": path.name,
                    "sha256": _sha256(path),
                    "exported_at": datetime.now().isoformat(timespec="seconds"),
                }
            )
            print(f"{SCHEMA}.{table}: {len(data)} 行 / {len(cols)} 列 -> {path.name}")

    return rows_summary


def main() -> None:
    parser = argparse.ArgumentParser(description="导出 hr 培训板块留档台账（只读）")
    parser.add_argument("--out", default="training-archive", help="输出目录")
    args = parser.parse_args()

    summary = asyncio.run(export(pathlib.Path(args.out)))
    summary_path = pathlib.Path(args.out) / "_summary.csv"
    with summary_path.open("w", newline="", encoding="utf-8-sig") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(summary[0].keys()))
        writer.writeheader()
        writer.writerows(summary)

    total = sum(int(r["row_count"]) for r in summary)
    print(f"\n汇总：{len(summary)} 张表 / 合计 {total} 行 -> {summary_path}")
    print("核对方式：逐表比对 row_count 与 column_count，文件完整性看 sha256。")


if __name__ == "__main__":
    main()
