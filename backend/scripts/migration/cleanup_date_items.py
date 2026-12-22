"""清理被误建成检验项目的「生产日期 / Mfg. Date」列。

2026-12 之前的解析只排除第一列生产日期，表头里重复出现的日期列会被当成
检验项目写进 `qc_items`，报表上出现一串同名列。本次修正解析后不再产生，
但已导入的品种需要清理一次。

只软删 `qc_items` 中命中日期关键词的记录及其 `qc_values`，不动物种判定与其他项目。
判定结果不受影响——这些列本来就是日期，不该参与标准判定。

用法（容器内）：

    python -m app.modules.quality.qc_report.scripts.cleanup_date_items
    python -m app.modules.quality.qc_report.scripts.cleanup_date_items --apply
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
import logging
from datetime import UTC, datetime

from sqlalchemy import select, update

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from app.core.database import async_session_factory
from app.modules.quality.qc_report.models import QcItem, QcValue
from app.modules.quality.qc_report.service.xlsx_parser import _DATE_COLUMN_CANDIDATES

logger = logging.getLogger(__name__)


def _is_date_item(name: str) -> bool:
    compact = name.replace(" ", "").replace("\n", "").replace("（", "(").replace("）", ")").lower()
    return any(candidate.replace(" ", "").lower() in compact for candidate in _DATE_COLUMN_CANDIDATES)


async def cleanup(dry_run: bool = True) -> int:
    """返回被清理的项目行数。"""
    changed = 0
    async with async_session_factory() as session:
        items = (await session.execute(select(QcItem).where(QcItem.is_deleted.is_(False)))).scalars().all()

        targets = [item for item in items if _is_date_item(item.item_name)]
        now = datetime.now(UTC)
        for item in targets:
            changed += 1
            logger.info("date item: %s (%s)", item.item_name.strip(), item.id)
            if dry_run:
                continue
            item.is_deleted = True
            item.updated_at = now
            await session.execute(
                update(QcValue)
                .where(QcValue.item_id == item.id, QcValue.is_deleted.is_(False))
                .values(is_deleted=True, updated_at=now)
            )

        if dry_run:
            await session.rollback()
        else:
            await session.commit()
    return changed


def main() -> None:
    parser = argparse.ArgumentParser(description="清理被误建的日期项目")
    parser.add_argument("--apply", action="store_true", help="真正写库（默认只统计）")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(message)s")
    changed = asyncio.run(cleanup(dry_run=not args.apply))
    action = "待清理" if not args.apply else "已清理"
    print(f"{action} {changed} 个日期项目")


if __name__ == "__main__":
    main()
