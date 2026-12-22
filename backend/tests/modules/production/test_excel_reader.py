# mypy: ignore-errors
"""Excel 读取辅助测试：.xls 在内存中转换为 .xlsx，保留值、日期与合并单元格。"""

from __future__ import annotations

from datetime import date
from pathlib import Path

import pytest

from app.core.exceptions import BadRequestException
from app.modules.production.excel_reader import (
    UNSUPPORTED_EXCEL_MESSAGE,
    load_excel_workbook,
    validate_excel_filename,
    xls_to_xlsx_bytes,
)

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "production"


def test_validate_excel_filename_accepts_xls_variants() -> None:
    assert validate_excel_filename("plan.xlsx") == "xlsx"
    assert validate_excel_filename("plan.xlsm") == "xlsm"
    assert validate_excel_filename("PLAN.XLS") == "xls"
    with pytest.raises(BadRequestException, match="仅支持导入"):
        validate_excel_filename("plan.csv")
    assert UNSUPPORTED_EXCEL_MESSAGE == "仅支持导入 .xlsx / .xlsm / .xls 格式的 Excel 文件"


def test_xls_load_preserves_merged_cells_and_dates() -> None:
    content = (FIXTURES / "production_plan_sample.xls").read_bytes()
    workbook = load_excel_workbook(content, "production_plan_sample.xls")
    sheet = workbook.worksheets[0]

    assert sheet.title == "11月计划"
    assert {str(rng) for rng in sheet.merged_cells.ranges} == {"A1:E1"}
    rows = list(sheet.iter_rows(values_only=True))
    assert rows[0][0] == "2026年11月头孢车间生产计划"
    assert rows[1][3].date() == date(2026, 10, 28)
    assert rows[1][4].date() == date(2026, 11, 27)
    assert rows[2][3] == 365
    assert rows[2][4] == 730


def test_xls_shipment_date_cell_parses_to_date() -> None:
    from app.modules.production.sales_plan.imports import SHIPMENT_HEADERS, _read_rows

    content = (FIXTURES / "sales_shipments_sample.xls").read_bytes()
    rows = _read_rows(content, "sales_shipments_sample.xls", SHIPMENT_HEADERS)
    assert len(rows) == 1
    row = rows[0][1]
    shipped_date = row["发货日期"]
    assert hasattr(shipped_date, "date")
    assert shipped_date.date() == date(2026, 11, 10)
    assert row["数量"] == 1.5
    assert row["单位"] == "T"


def test_corrupted_xls_raises_bad_request() -> None:
    with pytest.raises(BadRequestException, match="无法读取 Excel 文件"):
        xls_to_xlsx_bytes(b"not an xls file")
