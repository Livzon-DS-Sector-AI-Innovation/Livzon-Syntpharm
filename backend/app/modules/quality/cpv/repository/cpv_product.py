"""CPV Product database queries."""

import uuid
from typing import Any

from sqlalchemy import Numeric, distinct, func, literal, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.cpv.models.cpv_batch import CpvBatch
from app.modules.quality.cpv.models.cpv_parameter import CpvParameter
from app.modules.quality.cpv.models.cpv_product import CpvProduct
from app.modules.quality.cpv.models.cpv_value import CpvValue

# 只参与数值统计的实测值（「未检出」「符合规定」等文本忽略），用绑定参数传入避免注入
_NUMERIC_PATTERN = r"^-?[0-9]+(\.[0-9]+)?$"


async def create_product(db: AsyncSession, data: dict[str, Any]) -> CpvProduct:
    """创建产品"""
    product = CpvProduct(**data)
    db.add(product)
    await db.flush()
    return product


async def get_product_by_id(db: AsyncSession, product_id: uuid.UUID) -> CpvProduct | None:
    """根据ID获取产品"""
    result = await db.execute(
        select(CpvProduct).where(
            CpvProduct.id == product_id,
            CpvProduct.is_deleted == False,  # noqa: E712
        )
    )
    return result.scalar_one_or_none()


async def get_products(
    db: AsyncSession,
    keyword: str | None = None,
    status: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[CpvProduct], int]:
    """获取产品列表"""
    query = select(CpvProduct).where(CpvProduct.is_deleted == False)  # noqa: E712

    if keyword:
        query = query.where(CpvProduct.name.ilike(f"%{keyword}%"))
    if status:
        query = query.where(CpvProduct.status == status)

    # Count total
    from sqlalchemy import func

    count_query = select(func.count()).select_from(query.subquery())
    total_result = await db.execute(count_query)
    total = total_result.scalar_one()

    # Paginate
    query = query.order_by(CpvProduct.created_at.desc())
    query = query.offset((page - 1) * page_size).limit(page_size)

    result = await db.execute(query)
    products = list(result.scalars().all())

    return products, total


async def update_product(
    db: AsyncSession,
    product_id: uuid.UUID,
    data: dict[str, Any],
) -> CpvProduct | None:
    """更新产品"""
    product = await get_product_by_id(db, product_id)
    if not product:
        return None

    for key, value in data.items():
        setattr(product, key, value)

    await db.flush()
    return product


async def delete_product(db: AsyncSession, product_id: uuid.UUID) -> bool:
    """删除产品（软删除）"""
    product = await get_product_by_id(db, product_id)
    if not product:
        return False

    product.is_deleted = True
    await db.flush()
    return True


def _calc_cpk(
    mean_value: Any,
    std_dev: Any,
    lower_limit: Any,
    upper_limit: Any,
) -> float | None:
    """按参数计算 CPK；规格限缺失或标准差为 0 时返回 None。"""
    if mean_value is None or std_dev is None:
        return None

    std = float(std_dev)
    if std <= 0:
        return None

    mean = float(mean_value)
    candidates: list[float] = []
    if upper_limit is not None:
        candidates.append((float(upper_limit) - mean) / (3 * std))
    if lower_limit is not None:
        candidates.append((mean - float(lower_limit)) / (3 * std))
    if not candidates:
        return None

    return max(0.0, min(candidates))


async def get_product_stats(
    db: AsyncSession,
    product_ids: list[uuid.UUID],
) -> dict[uuid.UUID, dict[str, Any]]:
    """批量聚合当页产品的参数数、批次数、均值、异常批次数与最小 CPK。

    固定 4 组查询，避免按产品逐个 count 造成的 N+1。
    """
    if not product_ids:
        return {}

    stats: dict[uuid.UUID, dict[str, Any]] = {
        product_id: {
            "cpp_parameter_count": 0,
            "cqa_parameter_count": 0,
            "cpp_batch_count": 0,
            "cqa_batch_count": 0,
            "avg_value": None,
            "cpk_value": None,
            "abnormal_batch_count": 0,
        }
        for product_id in product_ids
    }

    param_rows = await db.execute(
        select(CpvParameter.product_id, CpvParameter.parameter_type, func.count(CpvParameter.id))
        .where(
            CpvParameter.product_id.in_(product_ids),
            CpvParameter.is_deleted == False,  # noqa: E712
        )
        .group_by(CpvParameter.product_id, CpvParameter.parameter_type)
    )
    for product_id, parameter_type, count in param_rows.all():
        key = "cpp_parameter_count" if parameter_type == "CPP" else "cqa_parameter_count"
        stats[product_id][key] = int(count)

    batch_rows = await db.execute(
        select(CpvBatch.product_id, CpvBatch.data_type, func.count(CpvBatch.id))
        .where(
            CpvBatch.product_id.in_(product_ids),
            CpvBatch.is_deleted == False,  # noqa: E712
        )
        .group_by(CpvBatch.product_id, CpvBatch.data_type)
    )
    for product_id, data_type, count in batch_rows.all():
        key = "cpp_batch_count" if data_type == "CPP" else "cqa_batch_count"
        stats[product_id][key] = int(count)

    numeric_value = func.cast(CpvValue.actual_value, Numeric)
    numeric_filter = CpvValue.actual_value.op("~")(literal(_NUMERIC_PATTERN))

    value_rows = await db.execute(
        select(
            CpvBatch.product_id,
            func.avg(numeric_value),
            func.count(distinct(CpvBatch.id)).filter(CpvValue.is_abnormal.is_(True)),
        )
        .join(CpvBatch, CpvValue.batch_id == CpvBatch.id)
        .where(
            CpvBatch.product_id.in_(product_ids),
            CpvBatch.is_deleted == False,  # noqa: E712
            CpvValue.is_deleted == False,  # noqa: E712
            numeric_filter,
        )
        .group_by(CpvBatch.product_id)
    )
    for product_id, avg_value, abnormal_batches in value_rows.all():
        stats[product_id]["avg_value"] = float(avg_value) if avg_value is not None else None
        stats[product_id]["abnormal_batch_count"] = int(abnormal_batches or 0)

    cpk_rows = await db.execute(
        select(
            CpvBatch.product_id,
            func.avg(numeric_value),
            func.stddev_samp(numeric_value),
            CpvParameter.lower_limit,
            CpvParameter.upper_limit,
        )
        .join(CpvBatch, CpvValue.batch_id == CpvBatch.id)
        .join(CpvParameter, CpvValue.parameter_id == CpvParameter.id)
        .where(
            CpvBatch.product_id.in_(product_ids),
            CpvBatch.is_deleted == False,  # noqa: E712
            CpvValue.is_deleted == False,  # noqa: E712
            CpvParameter.is_deleted == False,  # noqa: E712
            numeric_filter,
        )
        .group_by(
            CpvBatch.product_id,
            CpvParameter.id,
            CpvParameter.lower_limit,
            CpvParameter.upper_limit,
        )
    )
    for product_id, mean_value, std_dev, lower_limit, upper_limit in cpk_rows.all():
        cpk = _calc_cpk(mean_value, std_dev, lower_limit, upper_limit)
        if cpk is None:
            continue
        current = stats[product_id]["cpk_value"]
        stats[product_id]["cpk_value"] = cpk if current is None else min(float(current), cpk)

    return stats
