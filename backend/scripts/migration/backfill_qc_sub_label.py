"""按规则回填检验项目的子列名（表头第二行）。

只处理合并组（`column_group_start` 相同的项目 ≥ 2 个）里 `sub_label` 为空的行，
已有名称（毛 / 点（总数≤5个）/ 备注）一律不动。规则见 `service/sub_label_rules.py`。

只改 `qc_items.sub_label` 一个字段，不触碰判定结果，回填后无需重新判定。

用法（容器内）：

    python scripts/migration/backfill_qc_sub_label.py
    python scripts/migration/backfill_qc_sub_label.py --apply
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import os
import sys
from collections import defaultdict

from sqlalchemy import select

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from app.core.database import async_session_factory
from app.modules.quality.qc_report.models import QcItem
from app.modules.quality.qc_report.service.sub_label_rules import fallback_sub_label

logger = logging.getLogger(__name__)


async def backfill(dry_run: bool = True) -> int:
    """返回被回填的项目行数。"""
    changed = 0
    async with async_session_factory() as session:
        items = (await session.execute(select(QcItem).where(QcItem.is_deleted.is_(False)))).scalars().all()

        grouped: dict[tuple[object, int], list[QcItem]] = defaultdict(list)
        for item in items:
            if item.column_group_start is None:
                continue
            grouped[(item.product_id, item.column_group_start)].append(item)

        for (_product_id, _group), members in grouped.items():
            if len(members) < 2:
                continue
            members.sort(key=lambda entry: entry.item_no)
            group_name = members[0].item_name
            for offset, member in enumerate(members):
                if member.sub_label:
                    continue
                label = fallback_sub_label(group_name, offset)
                if not label:
                    continue
                changed += 1
                logger.info(
                    "sub_label: %s / %s -> %s",
                    group_name.replace("\n", ""),
                    member.column_group_start,
                    label,
                )
                if not dry_run:
                    member.sub_label = label[:64]

        if dry_run:
            await session.rollback()
        else:
            await session.commit()
    return changed


def main() -> None:
    parser = argparse.ArgumentParser(description="回填检验项目子列名")
    parser.add_argument("--apply", action="store_true", help="真正写库（默认只统计）")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(message)s")
    changed = asyncio.run(backfill(dry_run=not args.apply))
    action = "待回填" if not args.apply else "已回填"
    print(f"{action} {changed} 行")


if __name__ == "__main__":
    main()
