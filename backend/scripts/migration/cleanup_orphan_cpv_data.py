"""清理 CPV 侧悬挂在已删品种上的工艺数据。

历史缺陷：删除 CPV 品种时只软删了品种与标准绑定，
它自己的 `cpv_parameters` / `cpv_batches` / `cpv_values` 仍留在库里。
这些数据用户已经看不到，但一直占库，也会让统计口径变脏。

本脚本做两件事（默认只统计，加 --apply 才写入）：

1. 软删「所属 CPV 品种已删」的工艺参数、批次与实测值（先值 → 再批次 → 再参数）
2. 软删「所属 CPV 品种已删」的标准绑定（防御性，正常应为空）

用法（容器内）：

    python -m app.modules.quality.cpv.scripts.cleanup_orphan_cpv_data
    python -m app.modules.quality.cpv.scripts.cleanup_orphan_cpv_data --apply
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
import logging
from datetime import UTC, datetime

from sqlalchemy import func, select, update

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from app.core.database import async_session_factory
from app.modules.quality.cpv.models.cpv_batch import CpvBatch
from app.modules.quality.cpv.models.cpv_parameter import CpvParameter
from app.modules.quality.cpv.models.cpv_product import CpvProduct
from app.modules.quality.cpv.models.cpv_product_standard import CpvProductStandard
from app.modules.quality.cpv.models.cpv_value import CpvValue

logger = logging.getLogger(__name__)


async def cleanup(dry_run: bool = True) -> tuple[int, int, int, int]:
    """返回 (批次, 值, 参数, 绑定) 的清理条数。"""
    now = datetime.now(UTC)
    async with async_session_factory() as session:
        dead_ids = list(
            (await session.execute(select(CpvProduct.id, CpvProduct.name).where(CpvProduct.is_deleted.is_(True)))).all()
        )
        dead_product_ids = [row[0] for row in dead_ids]
        if not dead_product_ids:
            logger.info("没有已删除的 CPV 品种，无需清理")
            return 0, 0, 0, 0

        for product_id, name in dead_ids:
            params = (
                await session.execute(
                    select(func.count())
                    .select_from(CpvParameter)
                    .where(
                        CpvParameter.product_id == str(product_id),
                        CpvParameter.is_deleted.is_(False),
                    )
                )
            ).scalar_one()
            batches = (
                await session.execute(
                    select(func.count())
                    .select_from(CpvBatch)
                    .where(
                        CpvBatch.product_id == str(product_id),
                        CpvBatch.is_deleted.is_(False),
                    )
                )
            ).scalar_one()
            logger.info("已删品种 %s：参数 %d、批次 %d", name, params, batches)

        str_ids = [str(item) for item in dead_product_ids]
        batch_ids = list(
            (
                await session.execute(
                    select(CpvBatch.id).where(
                        CpvBatch.product_id.in_(str_ids),
                        CpvBatch.is_deleted.is_(False),
                    )
                )
            )
            .scalars()
            .all()
        )

        value_count = 0
        if batch_ids:
            value_count = int(
                (
                    await session.execute(
                        select(func.count())
                        .select_from(CpvValue)
                        .where(
                            CpvValue.batch_id.in_([str(item) for item in batch_ids]),
                            CpvValue.is_deleted.is_(False),
                        )
                    )
                ).scalar_one()
            )

        param_count = int(
            (
                await session.execute(
                    select(func.count())
                    .select_from(CpvParameter)
                    .where(
                        CpvParameter.product_id.in_(str_ids),
                        CpvParameter.is_deleted.is_(False),
                    )
                )
            ).scalar_one()
        )
        binding_count = int(
            (
                await session.execute(
                    select(func.count())
                    .select_from(CpvProductStandard)
                    .where(
                        CpvProductStandard.cpv_product_id.in_(dead_product_ids),
                        CpvProductStandard.is_deleted.is_(False),
                    )
                )
            ).scalar_one()
        )
        logger.info(
            "待清理：批次 %d、值 %d、参数 %d、绑定 %d",
            len(batch_ids),
            value_count,
            param_count,
            binding_count,
        )

        if not dry_run:
            if batch_ids:
                await session.execute(
                    update(CpvValue)
                    .where(
                        CpvValue.batch_id.in_([str(item) for item in batch_ids]),
                        CpvValue.is_deleted.is_(False),
                    )
                    .values(is_deleted=True, updated_at=now)
                )
            await session.execute(
                update(CpvBatch)
                .where(CpvBatch.product_id.in_(str_ids), CpvBatch.is_deleted.is_(False))
                .values(is_deleted=True, updated_at=now)
            )
            await session.execute(
                update(CpvParameter)
                .where(CpvParameter.product_id.in_(str_ids), CpvParameter.is_deleted.is_(False))
                .values(is_deleted=True, updated_at=now)
            )
            await session.execute(
                update(CpvProductStandard)
                .where(
                    CpvProductStandard.cpv_product_id.in_(dead_product_ids),
                    CpvProductStandard.is_deleted.is_(False),
                )
                .values(is_deleted=True, updated_at=now)
            )
            await session.commit()
        else:
            await session.rollback()

        return len(batch_ids), value_count, param_count, binding_count


async def main() -> None:
    parser = argparse.ArgumentParser(description="清理挂在已删 CPV 品种上的工艺数据")
    parser.add_argument("--apply", action="store_true", help="真正写入（默认只统计）")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(message)s")
    dry_run = not args.apply
    batches, values, params, bindings = await cleanup(dry_run=dry_run)
    mode = "统计" if dry_run else "已清理"
    print(f"[cleanup] {mode}：批次 {batches}、值 {values}、参数 {params}、绑定 {bindings}")
    if dry_run and (batches or params):
        print("[cleanup] 确认无误后加 --apply 执行")


if __name__ == "__main__":
    asyncio.run(main())
