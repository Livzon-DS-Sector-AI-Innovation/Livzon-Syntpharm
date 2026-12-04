# mypy: ignore-errors
"""CPV 产品、参数、批次宽表与统计聚合的服务层测试。"""

from __future__ import annotations

import uuid
from datetime import date

from app.modules.quality.cpv import repository as repo
from app.modules.quality.cpv import service
from app.modules.quality.cpv.schemas import CpvParameterCreate, CpvProductCreate

CPP_NAME = "收率(%)"


async def _create_product(db_session, name: str | None = None):
    return await service.create_product(
        db_session,
        CpvProductCreate(
            name=name or f"CPV测试产品-{uuid.uuid4().hex[:8]}",
            specification="1.0g",
            process_version="V1.0",
        ),
    )


async def _create_parameter(
    db_session,
    product_id,
    name: str = CPP_NAME,
    *,
    parameter_type: str = "CPP",
    lower_limit: float | None = 85,
    upper_limit: float | None = 100,
):
    return await service.create_parameter(
        db_session,
        product_id,
        CpvParameterCreate(
            parameter_type=parameter_type,
            name=name,
            unit="%",
            lower_limit=lower_limit,
            upper_limit=upper_limit,
            sort_order=1,
        ),
    )


async def _create_batch_with_value(
    db_session,
    product_id,
    parameter_id,
    batch_no: str,
    actual_value: str,
    is_abnormal: bool,
    production_date: date | None = None,
):
    batch = await repo.create_batch(
        db_session,
        {
            "product_id": product_id,
            "batch_no": batch_no,
            "production_date": production_date or date(2026, 1, 1),
            "data_type": "CPP",
            "source": "manual",
        },
    )
    await repo.create_values_bulk(
        db_session,
        [
            {
                "batch_id": batch.id,
                "parameter_id": parameter_id,
                "actual_value": actual_value,
                "is_abnormal": is_abnormal,
            }
        ],
    )
    return batch


async def test_get_batches_wide_keeps_has_abnormal(db_session):
    product = await _create_product(db_session)
    parameter = await _create_parameter(db_session, product.id)
    await _create_batch_with_value(db_session, product.id, parameter.id, "B001", "80", True)
    await _create_batch_with_value(db_session, product.id, parameter.id, "B002", "95", False)

    rows, total = await service.get_batches_wide(db_session, product.id, "CPP")

    assert total == 2
    assert len(rows) == 2
    assert sum(1 for row in rows if row.has_abnormal) == 1
    assert all(CPP_NAME in row.parameters for row in rows)


async def test_get_products_with_stats(db_session):
    product = await _create_product(db_session)
    parameter = await _create_parameter(db_session, product.id)
    await _create_batch_with_value(db_session, product.id, parameter.id, "C001", "90", False)
    await _create_batch_with_value(db_session, product.id, parameter.id, "C002", "95", False)
    await _create_batch_with_value(db_session, product.id, parameter.id, "C003", "80", True)

    result, total = await service.get_products_with_stats(db_session, keyword=product.name)

    assert total == 1
    stats = result[0]
    assert stats.id == product.id
    assert stats.cpp_parameter_count == 1
    assert stats.cqa_parameter_count == 0
    assert stats.cpp_batch_count == 3
    assert stats.abnormal_batch_count == 1
    assert stats.avg_value is not None
    assert abs(stats.avg_value - (90 + 95 + 80) / 3) < 0.01
    assert stats.cpk_value is not None


async def test_get_products_with_stats_ignores_text_values(db_session):
    product = await _create_product(db_session)
    parameter = await _create_parameter(db_session, product.id, lower_limit=None, upper_limit=None)
    await _create_batch_with_value(db_session, product.id, parameter.id, "D001", "未检出", False)

    result, _ = await service.get_products_with_stats(db_session, keyword=product.name)

    stats = result[0]
    assert stats.cpp_batch_count == 1
    assert stats.avg_value is None
    assert stats.cpk_value is None
