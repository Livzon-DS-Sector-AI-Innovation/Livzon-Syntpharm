"""清理 CPV 侧的孤儿绑定与孤儿标准。

历史缺陷：删除质检品种时只软删了品种、项目、批次与实测值，
没有软删它的标准，也没有解除 CPV 绑定，于是 CPV 的 CQA 页留下
指向已删品种的空壳页签（典型表现：页签里有 ChP、USP，点进去没有内容）。

本脚本做三件事（默认只统计，加 --apply 才写入）：

1. 软删「绑定有效、但标准所属品种已删」的 cpv_product_standards
2. 软删「所属品种已删」的 qc_standards 及其 qc_standard_items
3. --repoint 时把 cpv_products.qc_product_id 按同名且未删的 QC 品种重新指向，
   同名多条时跳过并报告，不做猜测

用法（容器内）：

    python -m app.modules.quality.qc_report.scripts.cleanup_cpv_orphan_bindings
    python -m app.modules.quality.qc_report.scripts.cleanup_cpv_orphan_bindings --apply
    python -m app.modules.quality.qc_report.scripts.cleanup_cpv_orphan_bindings --apply --repoint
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
from app.modules.quality.cpv.models.cpv_product import CpvProduct
from app.modules.quality.cpv.models.cpv_product_standard import CpvProductStandard
from app.modules.quality.qc_report.models import QcProduct, QcStandard, QcStandardItem

logger = logging.getLogger(__name__)


async def cleanup(dry_run: bool = True, repoint: bool = False) -> tuple[int, int, int]:
    """返回 (解除绑定数, 软删标准数, 重指向品种数)。"""
    detached = 0
    deleted_standards = 0
    repointed = 0
    now = datetime.now(UTC)

    async with async_session_factory() as session:
        # 1) 标准所属品种已删 → 这些标准全部视为孤儿
        orphan_standards = (
            await session.execute(
                select(QcStandard.id, QcStandard.code, QcStandard.product_id)
                .join(QcProduct, QcProduct.id == QcStandard.product_id)
                .where(
                    QcStandard.is_deleted.is_(False),
                    QcProduct.is_deleted.is_(True),
                )
            )
        ).all()
        orphan_ids = [row[0] for row in orphan_standards]
        for row in orphan_standards:
            logger.info("孤儿标准: %s (品种 %s 已删)", row[1], row[2])

        if orphan_ids:
            bindings = (
                await session.execute(
                    select(func.count())
                    .select_from(CpvProductStandard)
                    .where(
                        CpvProductStandard.qc_standard_id.in_(orphan_ids),
                        CpvProductStandard.is_deleted.is_(False),
                    )
                )
            ).scalar_one()
            detached = int(bindings)
            logger.info("待解除的 CPV 绑定: %d 条", detached)

            if not dry_run:
                await session.execute(
                    update(CpvProductStandard)
                    .where(
                        CpvProductStandard.qc_standard_id.in_(orphan_ids),
                        CpvProductStandard.is_deleted.is_(False),
                    )
                    .values(is_deleted=True, updated_at=now)
                )
                await session.execute(
                    update(QcStandardItem)
                    .where(
                        QcStandardItem.standard_id.in_(orphan_ids),
                        QcStandardItem.is_deleted.is_(False),
                    )
                    .values(is_deleted=True, updated_at=now)
                )
                await session.execute(
                    update(QcStandard)
                    .where(QcStandard.id.in_(orphan_ids), QcStandard.is_deleted.is_(False))
                    .values(is_deleted=True, updated_at=now)
                )
            deleted_standards = len(orphan_ids)

        # 2) CPV 品种指向已删的质检品种 → 按同名唯一匹配重新指向
        if repoint:
            pairs = (
                await session.execute(
                    select(CpvProduct.id, CpvProduct.name, CpvProduct.qc_product_id)
                    .join(QcProduct, QcProduct.id == CpvProduct.qc_product_id)
                    .where(
                        CpvProduct.is_deleted.is_(False),
                        QcProduct.is_deleted.is_(True),
                    )
                )
            ).all()
            for cpv_id, name, old_qc in pairs:
                candidates = (
                    (
                        await session.execute(
                            select(QcProduct.id).where(
                                QcProduct.name == name,
                                QcProduct.is_deleted.is_(False),
                            )
                        )
                    )
                    .scalars()
                    .all()
                )
                if len(candidates) != 1:
                    logger.warning(
                        "跳过重指向: CPV 品种 %s 找到 %d 个同名在库质检品种，需人工确认",
                        name,
                        len(candidates),
                    )
                    continue
                logger.info("重指向: %s（%s → %s）", name, old_qc, candidates[0])
                if not dry_run:
                    await session.execute(
                        update(CpvProduct)
                        .where(CpvProduct.id == cpv_id)
                        .values(qc_product_id=candidates[0], updated_at=now)
                    )
                repointed += 1

        if dry_run:
            await session.rollback()
        else:
            await session.commit()

    return detached, deleted_standards, repointed


async def main() -> None:
    parser = argparse.ArgumentParser(description="清理 CPV 孤儿绑定与孤儿标准")
    parser.add_argument("--apply", action="store_true", help="真正写入（默认只统计）")
    parser.add_argument("--repoint", action="store_true", help="按同名品种重新指向 CPV 品种")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(message)s")
    dry_run = not args.apply
    detached, standards, repointed = await cleanup(dry_run=dry_run, repoint=args.repoint)
    mode = "统计" if dry_run else "已处理"
    print(f"[cleanup] {mode}：孤儿标准 {standards} 个、CPV 绑定 {detached} 条、重指向 {repointed} 个品种")
    if dry_run and (standards or repointed):
        print("[cleanup] 确认无误后加 --apply 执行（重指向再加 --repoint）")


if __name__ == "__main__":
    asyncio.run(main())
