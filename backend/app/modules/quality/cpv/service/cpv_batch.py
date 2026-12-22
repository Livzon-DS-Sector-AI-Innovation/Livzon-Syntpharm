"""CPV Batch service layer."""

import uuid
from datetime import date
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.cpv import repository as repo
from app.modules.quality.cpv.models.cpv_batch import CpvBatch
from app.modules.quality.cpv.schemas import CpvBatchWideResponse


async def get_batches(
    db: AsyncSession,
    product_id: uuid.UUID,
    data_type: str | None = None,
    batch_no: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[CpvBatch], int]:
    """获取批次列表"""
    return await repo.get_batches(db, product_id, data_type, batch_no, start_date, end_date, page, page_size)


def _judge_level(
    actual: str | None,
    lower: float | None,
    upper: float | None,
    control_lower: float | None,
    control_upper: float | None,
) -> str:
    """单值判级：与 cpv_overview 口径一致（超控制限 / 超内控 / 正常）。

    判定放在后端，前端不再各算一套，避免两边口径漂移。
    """
    if actual is None or actual == "":
        return "正常"
    try:
        num = float(str(actual).replace(",", ""))
    except (TypeError, ValueError):
        return "正常"
    if (upper is not None and num > upper) or (lower is not None and num < lower):
        return "超控制限"
    if (control_upper is not None and num > control_upper) or (control_lower is not None and num < control_lower):
        return "超内控"
    return "正常"


async def get_batches_wide(
    db: AsyncSession,
    product_id: uuid.UUID,
    data_type: str,
    batch_no: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[CpvBatchWideResponse], int]:
    """获取批次宽表数据（参数值展开）"""
    batches, total = await get_batches(db, product_id, data_type, batch_no, start_date, end_date, page, page_size)

    if not batches:
        return [], total

    # 获取参数定义
    parameters = await repo.get_parameters(db, product_id, data_type)
    param_map = {p.id: p for p in parameters}

    # 获取所有批次的参数值
    batch_ids = [b.id for b in batches]
    values = await repo.get_values_by_batch_ids(db, batch_ids)

    # 按批次组织数据
    values_by_batch: dict[uuid.UUID, list[Any]] = {}
    for v in values:
        if v.batch_id not in values_by_batch:
            values_by_batch[v.batch_id] = []  # type: ignore[index]
        values_by_batch[v.batch_id].append(v)  # type: ignore[index]

    # 构建宽表响应
    result = []
    for batch in batches:
        batch_values = values_by_batch.get(batch.id, [])
        params_dict = {}
        has_abnormal = False

        for v in batch_values:
            param = param_map.get(v.parameter_id)
            if param:
                params_dict[param.name] = {
                    "value": v.actual_value,
                    "is_abnormal": v.is_abnormal,
                    "lower_limit": param.lower_limit,
                    "upper_limit": param.upper_limit,
                    "judge": _judge_level(
                        v.actual_value,
                        param.lower_limit,
                        param.upper_limit,
                        param.control_lower,
                        param.control_upper,
                    ),
                }
                if v.is_abnormal:
                    has_abnormal = True

        result.append(
            CpvBatchWideResponse(
                id=batch.id,
                batch_no=batch.batch_no,
                production_date=batch.production_date,
                data_type=batch.data_type,
                source=batch.source,
                parameters=params_dict,
                has_abnormal=has_abnormal,
            )
        )

    return result, total
