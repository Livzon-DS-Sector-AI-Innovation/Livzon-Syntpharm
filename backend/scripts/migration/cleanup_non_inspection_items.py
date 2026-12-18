"""清理被误建成检验项目的「来源」「收样日期」。

这两个是结果表自带的信息列，2026-12 之前不在默认忽略名单里，
新建品种时会被当成检验项目建进 `qc_items`，台账上多出两列。
解析层已修正（`RESULT_TABLE_SKIP_COLUMN_HEADERS`），存量数据需要清一次。

只软删命中项目及其 `qc_values`、`qc_standard_items`，不动 `qc_batches`。
符合平台规范：全程 `is_deleted = true`，不做物理删除。

用法（容器内）：

    python -m app.modules.quality.qc_report.scripts.cleanup_non_inspection_items
    python -m app.modules.quality.qc_report.scripts.cleanup_non_inspection_items --apply
    python -m app.modules.quality.qc_report.scripts.cleanup_non_inspection_items --apply --product-id <uuid>
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
import logging
import uuid
from datetime import UTC, datetime

from sqlalchemy import ColumnElement, select, update

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from app.core.database import async_session_factory
from app.modules.quality.qc_report.constants import RESULT_TABLE_SKIP_COLUMN_HEADERS
from app.modules.quality.qc_report.models import QcItem, QcStandardItem, QcValue

logger = logging.getLogger(__name__)


def _normalize(name: str) -> str:
    return name.replace(" ", "").replace("\n", "").replace("（", "(").replace("）", ")").lower()


def is_skippable_item(name: str) -> bool:
    """项目名是否属于默认忽略的信息列（精确匹配，避免误删「收样日期备注」之类的真项目）。"""
    compact = _normalize(name)
    return any(_normalize(candidate) == compact for candidate in RESULT_TABLE_SKIP_COLUMN_HEADERS)


async def cleanup(dry_run: bool = True, product_id: uuid.UUID | None = None) -> int:
    """返回被清理的项目行数。"""
    changed = 0
    async with async_session_factory() as session:
        conditions: list[ColumnElement[bool]] = [QcItem.is_deleted.is_(False)]
        if product_id is not None:
            conditions.append(QcItem.product_id == product_id)
        items = (await session.execute(select(QcItem).where(*conditions))).scalars().all()

        targets = [item for item in items if is_skippable_item(item.item_name)]
        now = datetime.now(UTC)
        for item in targets:
            changed += 1
            logger.info(
                "non-inspection item: %s (product=%s, item=%s)",
                item.item_name.strip(),
                item.product_id,
                item.id,
            )
            if dry_run:
                continue
            item.is_deleted = True
            item.updated_at = now
            # 先软删实测值与标准关联，避免残留行让 list_items 读到已删项目
            await session.execute(
                update(QcValue)
                .where(QcValue.item_id == item.id, QcValue.is_deleted.is_(False))
                .values(is_deleted=True, updated_at=now)
            )
            await session.execute(
                update(QcStandardItem)
                .where(QcStandardItem.item_id == item.id, QcStandardItem.is_deleted.is_(False))
                .values(is_deleted=True, updated_at=now)
            )

        if dry_run:
            await session.rollback()
        else:
            await session.commit()
    return changed


async def main() -> None:
    parser = argparse.ArgumentParser(description="清理被误建成检验项目的来源 / 收样日期列")
    parser.add_argument("--apply", action="store_true", help="真正写入（默认只统计）")
    parser.add_argument("--product-id", default=None, help="只处理指定品种")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(message)s")
    product_id = uuid.UUID(args.product_id) if args.product_id else None
    dry_run = not args.apply
    count = await cleanup(dry_run=dry_run, product_id=product_id)
    mode = "统计" if dry_run else "已清理"
    print(f"[cleanup] {mode} {count} 个多余项目")
    if dry_run and count:
        print("[cleanup] 确认无误后加 --apply 执行")


if __name__ == "__main__":
    asyncio.run(main())
