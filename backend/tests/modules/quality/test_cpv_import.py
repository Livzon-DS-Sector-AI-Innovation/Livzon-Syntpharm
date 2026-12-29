"""CPV Excel 预览、列映射与导入模式测试。

CPP 表现在按表头自动解析建参：`收率（%）` 会拆成参数名「收率」+ 单位「%」，
含「控制下限/控制上限」的列并入同基名参数。测试按新口径断言。
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime
from io import BytesIO
from typing import Any

import pytest
from openpyxl import Workbook
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException
from app.modules.quality.cpv import repository as repo
from app.modules.quality.cpv import service
from app.modules.quality.cpv.models.cpv_product import CpvProduct
from app.modules.quality.cpv.schemas import (
    CpvImportConfirmRequest,
    CpvParameterCreate,
    CpvProductCreate,
)

HEADERS = ["批号", "生产日期", "收率（%）", "收率（%）控制下限", "收率（%）控制上限"]
PARAM_NAME = "收率"


def _build_excel(rows: Sequence[Sequence[Any]], headers: list[str] | None = None) -> bytes:
    workbook = Workbook()
    worksheet = workbook.active
    worksheet.append(headers or HEADERS)
    for row in rows:
        worksheet.append(row)

    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def _request(product_id, import_mode: str = "create", skip_errors: bool = False) -> CpvImportConfirmRequest:
    return CpvImportConfirmRequest(
        product_id=product_id,
        data_type="CPP",
        import_mode=import_mode,
        file_name="cpv-demo.xlsx",
        skip_errors=skip_errors,
    )


async def _prepare_product(db_session: AsyncSession) -> CpvProduct:
    product = await service.create_product(
        db_session,
        CpvProductCreate(
            name=f"CPV导入产品-{uuid.uuid4().hex[:8]}",
            specification="1.0g",
            process_version="V1.0",
        ),
    )
    await service.create_parameter(
        db_session,
        product.id,
        CpvParameterCreate(
            parameter_type="CPP",
            name=PARAM_NAME,
            unit="%",
            lower_limit=85,
            upper_limit=100,
            sort_order=1,
        ),
    )
    return product


async def test_preview_accepts_excel_date_cell(db_session):
    product = await _prepare_product(db_session)
    content = _build_excel(
        [
            ["B001", datetime(2026, 1, 2, 8, 30), 90, 85, 100],
            ["B002", "2026-01-03", 95, 85, 100],
        ]
    )

    preview = await service.preview_import(db_session, content, product.id, "CPP", "create")

    assert preview.total_rows == 2
    assert preview.valid_rows == 2
    assert preview.error_rows == []
    assert PARAM_NAME in preview.matched_parameters
    measure = next(column for column in preview.columns if column.kind == "measure")
    assert measure.param_name == PARAM_NAME
    assert measure.unit == "%"
    assert (measure.lower_limit, measure.upper_limit) == (85.0, 100.0)


async def test_preview_reports_invalid_rows(db_session):
    product = await _prepare_product(db_session)
    content = _build_excel(
        [
            ["", "2026-01-02", 90, 85, 100],
            ["B002", "不是日期", 95, 85, 100],
        ]
    )

    preview = await service.preview_import(db_session, content, product.id, "CPP", "create")

    assert preview.valid_rows == 0
    assert len(preview.error_rows) == 2
    assert preview.error_rows[0].row_number == 2


async def test_confirm_import_create(db_session):
    product = await _prepare_product(db_session)
    content = _build_excel(
        [
            ["B101", datetime(2026, 1, 2), 90, 85, 100],
            ["B102", datetime(2026, 1, 3), 105, 85, 100],
        ]
    )

    task = await service.confirm_import(db_session, content, _request(product.id))

    assert task.status == "completed"
    assert task.total_rows == 2
    assert task.success_rows == 2
    assert task.failed_rows == 0

    rows, total = await service.get_batches_wide(db_session, product.id, "CPP")
    assert total == 2
    assert sum(1 for row in rows if row.has_abnormal) == 1


async def test_confirm_import_create_skips_duplicate_batch(db_session):
    product = await _prepare_product(db_session)
    content = _build_excel(
        [
            ["B201", datetime(2026, 1, 2), 90, 85, 100],
            ["B201", datetime(2026, 1, 3), 95, 85, 100],
        ]
    )

    task = await service.confirm_import(db_session, content, _request(product.id))

    assert task.success_rows == 1
    assert task.failed_rows == 1
    assert task.error_details is not None
    assert "批号已存在" in task.error_details[0]["error"]


async def test_confirm_import_rejects_errors_without_skip(db_session):
    product = await _prepare_product(db_session)
    content = _build_excel([["", "2026-01-02", 90, 85, 100]])

    with pytest.raises(BadRequestException):
        await service.confirm_import(db_session, content, _request(product.id))


async def test_confirm_import_skips_errors_when_enabled(db_session):
    product = await _prepare_product(db_session)
    content = _build_excel(
        [
            ["", "2026-01-02", 90, 85, 100],
            ["B301", datetime(2026, 1, 3), 95, 85, 100],
        ]
    )

    task = await service.confirm_import(db_session, content, _request(product.id, skip_errors=True))

    assert task.success_rows == 1
    assert task.failed_rows == 1


async def test_confirm_import_update_overwrites_existing_value(db_session):
    product = await _prepare_product(db_session)
    first = _build_excel([["B401", datetime(2026, 1, 2), 90, 85, 100]])
    await service.confirm_import(db_session, first, _request(product.id))

    second = _build_excel([["B401", datetime(2026, 1, 2), 80, 85, 100]])
    task = await service.confirm_import(db_session, second, _request(product.id, import_mode="update"))

    assert task.success_rows == 1
    rows, total = await service.get_batches_wide(db_session, product.id, "CPP")
    assert total == 1
    assert rows[0].parameters[PARAM_NAME]["value"] == "80"
    assert rows[0].has_abnormal is True


async def test_confirm_import_overwrite_reimport_same_batch(db_session):
    product = await _prepare_product(db_session)
    first = _build_excel([["B501", datetime(2026, 1, 2), 90, 85, 100]])
    await service.confirm_import(db_session, first, _request(product.id))

    second = _build_excel([["B501", datetime(2026, 1, 5), 95, 85, 100]])
    task = await service.confirm_import(db_session, second, _request(product.id, import_mode="overwrite"))

    assert task.success_rows == 1
    rows, total = await service.get_batches_wide(db_session, product.id, "CPP")
    assert total == 1
    assert rows[0].parameters[PARAM_NAME]["value"] == "95"
    assert rows[0].production_date.isoformat() == "2026-01-05"


async def test_confirm_import_auto_creates_parameters(db_session):
    """没有预置参数时也能导入：表头自动建参，限值取自控制上下限列。"""
    product = await service.create_product(
        db_session,
        CpvProductCreate(
            name=f"CPV空参数产品-{uuid.uuid4().hex[:8]}",
            specification="1.0g",
            process_version="V1.0",
        ),
    )
    content = _build_excel([["B601", datetime(2026, 1, 2), 90, 85, 100]])

    task = await service.confirm_import(db_session, content, _request(product.id))

    assert task.success_rows == 1
    parameters = await repo.get_parameters(db_session, product.id, "CPP")
    assert [parameter.name for parameter in parameters] == [PARAM_NAME]
    assert parameters[0].lower_limit == 85
    assert parameters[0].upper_limit == 100

    rows, total = await service.get_batches_wide(db_session, product.id, "CPP")
    assert total == 1
    assert rows[0].parameters[PARAM_NAME]["value"] == "90"
