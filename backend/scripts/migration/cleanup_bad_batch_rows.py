"""清理被当成批次导入的说明行 / 表头行。

结果表里「结果项」「企业标准…贮存期限：3个月」这类行曾被当成批次写进
`qc_batches`，导致「最近入库批次」显示「结果项」、批次数虚高。

解析层已加过滤（关键词 + 批号形态校验），存量数据用本脚本清一次。

判定规则：批号含空白/换行、超过 40 字符、或命中说明行关键词。

用法（容器内）：

    python -m app.modules.quality.qc_report.scripts.cleanup_bad_batch_rows
    python -m app.modules.quality.qc_report.scripts.cleanup_bad_batch_rows --apply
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
from app.modules.quality.qc_report.models import QcBatch, QcValue
from app.modules.quality.qc_report.service.xlsx_parser import (
    _MARKER_KEYWORDS,
    _looks_like_batch_no,
)

logger = logging.getLogger(__name__)


def is_bad_batch_no(value: str) -> bool:
    """形态不合法，或命中说明行关键词，都视为误导入的批次。"""
    if any(keyword in value for keyword in _MARKER_KEYWORDS):
        return True
    return not _looks_like_batch_no(value)


async def cleanup(dry_run: bool = True) -> int:
    """返回被清理的批次行数。"""
    changed = 0
    async with async_session_factory() as session:
        rows = (
            await session.execute(
                select(QcBatch.id, QcBatch.batch_no, QcBatch.product_id, QcBatch.standard_id).where(
                    QcBatch.is_deleted.is_(False)
                )
            )
        ).all()

        targets = [row for row in rows if is_bad_batch_no(row[1])]
        now = datetime.now(UTC)
        for row in targets:
            changed += 1
            logger.info("异常批号: %r (品种 %s, 标准 %s)", row[1], row[2], row[3])
            if dry_run:
                continue
            await session.execute(
                update(QcValue)
                .where(QcValue.batch_id == row[0], QcValue.is_deleted.is_(False))
                .values(is_deleted=True, updated_at=now)
            )
            await session.execute(
                update(QcBatch)
                .where(QcBatch.id == row[0], QcBatch.is_deleted.is_(False))
                .values(is_deleted=True, updated_at=now)
            )

        if dry_run:
            await session.rollback()
        else:
            await session.commit()
    return changed


async def main() -> None:
    parser = argparse.ArgumentParser(description="清理被误导入的说明行批次")
    parser.add_argument("--apply", action="store_true", help="真正写入（默认只统计）")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(message)s")
    dry_run = not args.apply
    count = await cleanup(dry_run=dry_run)
    mode = "统计" if dry_run else "已清理"
    print(f"[cleanup] {mode} {count} 条异常批次")
    if dry_run and count:
        print("[cleanup] 确认无误后加 --apply 执行")


if __name__ == "__main__":
    asyncio.run(main())
