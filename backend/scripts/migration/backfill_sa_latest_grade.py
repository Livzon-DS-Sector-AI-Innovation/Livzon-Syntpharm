"""按新口径回填反应安全评估的 `sa_reactions.latest_grade`（需求 #255）。

背景：HAZOP 已剔除，综合评级 = 热释放（风险矩阵）评级。历史数据里的
`latest_grade` 是旧口径 `max(热释放, HAZOP)` 算出来的，会比新口径更严重；
项目总览的步骤色块读的正是这个字段，不回填就仍然显示旧颜色。

本脚本只改 `latest_grade` 一个字段，不动其它数据：

- 有热释放参数 → 写成热释放评级（low / medium / high）；
- 没有热释放参数 → 写成 unknown（页面显示「未评估」），
  与 `overall.compute()` 的返回值保持一致。注意 `overall.sync_grade()` 会
  跳过 unknown（避免把已有结论抹掉），所以这条分支只能由本脚本处理。

用法（容器内）：

    python scripts/migration/backfill_sa_latest_grade.py            # 只打印将要改什么
    python scripts/migration/backfill_sa_latest_grade.py --apply    # 真正写库

回退：写库前先备份表（容器外执行）：

    pg_dump -U <user> -d <db> -n research -t 'research.sa_reactions' > sa_reactions.sql
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import os
import sys

from sqlalchemy import select

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from app.core.database import async_session_factory
from app.modules.research.safety_assessment.models import SaReaction
from app.modules.research.safety_assessment.service import overall as overall_service

logger = logging.getLogger(__name__)


async def backfill(dry_run: bool = True) -> int:
    """返回被（或将）更新的反应行数。"""
    changed = 0
    async with async_session_factory() as session:
        reactions = (await session.execute(select(SaReaction).where(SaReaction.is_deleted.is_(False)))).scalars().all()

        for reaction in reactions:
            data = await overall_service.compute(session, reaction.id)
            new_grade = data["overall_grade"]
            old_grade = reaction.latest_grade
            if old_grade == new_grade:
                continue

            changed += 1
            print(
                f"[{'DRY' if dry_run else 'APPLY'}] 步骤 {reaction.step_no} {reaction.step_name}: "
                f"{old_grade!r} -> {new_grade!r}（热释放={data['heat_grade']!r}, "
                f"有放热参数={data['has_thermal']}）"
            )
            if not dry_run:
                reaction.latest_grade = new_grade

        if dry_run:
            await session.rollback()
        else:
            await session.commit()
        print(f"共 {changed} 条{'（未写入，仅预览）' if dry_run else '已更新'}")
    return changed


def main() -> None:
    parser = argparse.ArgumentParser(description="回填 sa_reactions.latest_grade 为热释放口径")
    parser.add_argument("--apply", action="store_true", help="真正写库；缺省只预览")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    asyncio.run(backfill(dry_run=not args.apply))


if __name__ == "__main__":
    main()
