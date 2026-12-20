"""CPV 模块对外契约：标准绑定的查询与解除。

质检台账删除标准或删除品种时，需要知道「谁还绑着这些标准」并顺手解除。
这里只依赖 CPV 自身的模型，不 import qc_report，避免与
`cpv.service.*`（已模块级依赖 qc_report.public_api）形成循环导入。
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.cpv.models.cpv_product import CpvProduct
from app.modules.quality.cpv.models.cpv_product_standard import CpvProductStandard

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class BoundCpvProduct:
    """绑定了某个标准的 CPV 品种。"""

    cpv_product_id: uuid.UUID
    name: str


async def list_bound_products(
    db: AsyncSession,
    standard_ids: Sequence[uuid.UUID],
) -> list[BoundCpvProduct]:
    """返回仍在用这些标准的 CPV 品种（去重，跳过已删品种）。"""
    if not standard_ids:
        return []
    rows = (
        await db.execute(
            select(CpvProduct.id, CpvProduct.name)
            .join(CpvProductStandard, CpvProductStandard.cpv_product_id == CpvProduct.id)
            .where(
                CpvProductStandard.qc_standard_id.in_(list(standard_ids)),
                CpvProductStandard.is_deleted == False,  # noqa: E712
                CpvProduct.is_deleted == False,  # noqa: E712
            )
            .distinct()
        )
    ).all()
    return [BoundCpvProduct(cpv_product_id=row[0], name=row[1]) for row in rows]


async def detach_standards(
    db: AsyncSession,
    standard_ids: Sequence[uuid.UUID],
    user_id: uuid.UUID | None = None,
) -> int:
    """解除这些标准在所有 CPV 品种上的绑定，返回解除条数。

    与「删除标注」同义：只把绑定行软删，CPV 品种本身保留，
    用户在 CQA 页重新选择品种即可。
    """
    if not standard_ids:
        return 0
    now = datetime.now(UTC)
    result = await db.execute(
        update(CpvProductStandard)
        .where(
            CpvProductStandard.qc_standard_id.in_(list(standard_ids)),
            CpvProductStandard.is_deleted == False,  # noqa: E712
        )
        .values(is_deleted=True, updated_at=now, updated_by=user_id)
    )
    detached = int(getattr(result, "rowcount", 0) or 0)
    if detached:
        logger.info(
            "cpv standard bindings detached",
            extra={
                "biz_module": "quality",
                "standards": len(standard_ids),
                "detached": detached,
            },
        )
    return detached


async def count_bound_products(db: AsyncSession, standard_ids: Sequence[uuid.UUID]) -> int:
    """在用这些标准的 CPV 品种数量（供影响面展示）。"""
    if not standard_ids:
        return 0
    return int(
        (
            await db.execute(
                select(func.count())
                .select_from(CpvProductStandard)
                .join(CpvProduct, CpvProduct.id == CpvProductStandard.cpv_product_id)
                .where(
                    CpvProductStandard.qc_standard_id.in_(list(standard_ids)),
                    CpvProductStandard.is_deleted == False,  # noqa: E712
                    CpvProduct.is_deleted == False,  # noqa: E712
                )
            )
        ).scalar_one()
    )


async def reset_qc_product_binding(
    db: AsyncSession,
    qc_product_id: uuid.UUID,
    user_id: uuid.UUID | None = None,
) -> int:
    """质检品种被删时调用：解绑它的 CPV 品种的全部标准，并把指针置空。

    返回受影响的 CPV 品种数。置 NULL 不会与部分唯一索引
    `uq_cpv_products_qc_product`（条件 `qc_product_id IS NOT NULL`）冲突。
    """
    cpv_ids = list(
        (
            await db.execute(
                select(CpvProduct.id).where(
                    CpvProduct.qc_product_id == qc_product_id,
                    CpvProduct.is_deleted == False,  # noqa: E712
                )
            )
        )
        .scalars()
        .all()
    )
    if not cpv_ids:
        return 0

    now = datetime.now(UTC)
    await db.execute(
        update(CpvProductStandard)
        .where(
            CpvProductStandard.cpv_product_id.in_(cpv_ids),
            CpvProductStandard.is_deleted == False,  # noqa: E712
        )
        .values(is_deleted=True, updated_at=now, updated_by=user_id)
    )
    await db.execute(
        update(CpvProduct)
        .where(CpvProduct.id.in_(cpv_ids))
        .values(qc_product_id=None, updated_at=now, updated_by=user_id)
    )
    logger.info(
        "cpv products detached from deleted qc product",
        extra={
            "biz_module": "quality",
            "qc_product_id": str(qc_product_id),
            "detached_cpv_products": len(cpv_ids),
        },
    )
    return len(cpv_ids)


__all__ = [
    "BoundCpvProduct",
    "count_bound_products",
    "detach_standards",
    "list_bound_products",
    "reset_qc_product_binding",
]


async def list_bound_product_names(db: AsyncSession, standard_id: uuid.UUID) -> list[str]:
    """仍在使用该标准的 CPV 品种名称（跳过已删品种，去重）。"""
    names = (
        (
            await db.execute(
                select(CpvProduct.name)
                .join(CpvProductStandard, CpvProductStandard.cpv_product_id == CpvProduct.id)
                .where(
                    CpvProductStandard.qc_standard_id == standard_id,
                    CpvProductStandard.is_deleted == False,  # noqa: E712
                    CpvProduct.is_deleted == False,  # noqa: E712
                )
                .distinct()
            )
        )
        .scalars()
        .all()
    )
    return list(names)


async def count_bound_bindings(db: AsyncSession, standard_id: uuid.UUID) -> int:
    """该标准下仍在生效的 CPV 绑定行数（跳过已删品种）。"""
    return int(
        (
            await db.execute(
                select(func.count())
                .select_from(CpvProductStandard)
                .join(CpvProduct, CpvProduct.id == CpvProductStandard.cpv_product_id)
                .where(
                    CpvProductStandard.qc_standard_id == standard_id,
                    CpvProductStandard.is_deleted == False,  # noqa: E712
                    CpvProduct.is_deleted == False,  # noqa: E712
                )
            )
        ).scalar_one()
    )


async def count_bindings_by_standards(db: AsyncSession, standard_ids: Sequence[uuid.UUID]) -> int:
    """这些标准下仍生效的绑定行数（含已删 CPV 品种，供数据修复脚本统计）。"""
    if not standard_ids:
        return 0
    return int(
        (
            await db.execute(
                select(func.count())
                .select_from(CpvProductStandard)
                .where(
                    CpvProductStandard.qc_standard_id.in_(list(standard_ids)),
                    CpvProductStandard.is_deleted == False,  # noqa: E712
                )
            )
        ).scalar_one()
    )


async def list_products_basic(db: AsyncSession) -> list[tuple[uuid.UUID, str, uuid.UUID | None]]:
    """列出未删 CPV 品种的 (id, name, qc_product_id)，供数据修复脚本比对。"""
    rows = (
        await db.execute(
            select(CpvProduct.id, CpvProduct.name, CpvProduct.qc_product_id).where(
                CpvProduct.is_deleted == False  # noqa: E712
            )
        )
    ).all()
    return [(row[0], row[1], row[2]) for row in rows]


async def repoint_qc_product(
    db: AsyncSession,
    cpv_product_id: uuid.UUID,
    qc_product_id: uuid.UUID,
) -> None:
    """把 CPV 品种的绑定改指向另一个 QC 品种（数据修复用）。"""
    await db.execute(
        update(CpvProduct)
        .where(CpvProduct.id == cpv_product_id)
        .values(qc_product_id=qc_product_id, updated_at=datetime.now(UTC))
    )
