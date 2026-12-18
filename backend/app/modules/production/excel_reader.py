"""Excel 导入读取辅助：统一 .xls / .xlsx / .xlsm 的读取入口。

openpyxl 只支持 OOXML（.xlsx / .xlsm）；旧版 .xls 先用 xlrd 解析，并在内存中
转换为 .xlsx（保留单元格值、日期与合并单元格），再交给现有 openpyxl 解析逻辑。
"""

from __future__ import annotations

import io
from datetime import datetime
from typing import Any

from openpyxl import Workbook, load_workbook

from app.core.exceptions import BadRequestException

SUPPORTED_EXCEL_EXTENSIONS = {"xlsx", "xlsm", "xls"}
UNSUPPORTED_EXCEL_MESSAGE = "仅支持导入 .xlsx / .xlsm / .xls 格式的 Excel 文件"


def excel_extension(filename: str) -> str:
    return filename.lower().rsplit(".", 1)[-1] if "." in filename else ""


def validate_excel_filename(filename: str) -> str:
    ext = excel_extension(filename)
    if ext not in SUPPORTED_EXCEL_EXTENSIONS:
        raise BadRequestException(UNSUPPORTED_EXCEL_MESSAGE)
    return ext


def load_excel_workbook(content: bytes, filename: str, *, read_only: bool = False) -> Any:
    """按扩展名加载 Excel 工作簿；.xls 会在内存中转换为 xlsx 后再用 openpyxl 读取。"""
    ext = validate_excel_filename(filename)
    data = xls_to_xlsx_bytes(content) if ext == "xls" else content
    try:
        return load_workbook(io.BytesIO(data), read_only=read_only, data_only=True)
    except Exception as exc:  # noqa: BLE001 - 读取失败统一转业务异常
        raise BadRequestException(f"无法读取 Excel 文件：{exc}") from exc


def xls_to_xlsx_bytes(content: bytes) -> bytes:
    """用 xlrd 读取 .xls 并在内存中重建为 .xlsx。"""
    import xlrd

    try:
        source = xlrd.open_workbook(file_contents=content, formatting_info=True)
    except Exception as exc:  # noqa: BLE001 - 读取失败统一转业务异常
        raise BadRequestException(f"无法读取 Excel 文件：{exc}") from exc

    target = Workbook()
    target.remove(target.active)
    for sheet_index in range(source.nsheets):
        sheet = source.sheet_by_index(sheet_index)
        title = (sheet.name or f"Sheet{sheet_index + 1}")[:31]
        worksheet = target.create_sheet(title=title)
        for row_index in range(sheet.nrows):
            for col_index in range(sheet.ncols):
                cell = sheet.cell(row_index, col_index)
                value = _convert_cell_value(cell, source.datemode)
                if value is not None:
                    worksheet.cell(row=row_index + 1, column=col_index + 1, value=value)
        for row_low, row_high, col_low, col_high in sheet.merged_cells:
            worksheet.merge_cells(
                start_row=row_low + 1,
                start_column=col_low + 1,
                end_row=row_high,
                end_column=col_high,
            )

    buffer = io.BytesIO()
    target.save(buffer)
    return buffer.getvalue()


def _convert_cell_value(cell: Any, datemode: int) -> Any:
    import xlrd

    ctype = cell.ctype
    value = cell.value
    if ctype in (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK):
        return None
    if ctype == xlrd.XL_CELL_TEXT:
        return value or None
    if ctype == xlrd.XL_CELL_NUMBER:
        number = float(value)
        return int(number) if number.is_integer() else number
    if ctype == xlrd.XL_CELL_DATE:
        try:
            converted = xlrd.xldate_as_datetime(value, datemode)
        except (ValueError, OverflowError):
            return value
        if isinstance(converted, datetime) and converted.time().isoformat() != "00:00:00":
            return converted
        return converted.date()
    if ctype == xlrd.XL_CELL_BOOLEAN:
        return bool(value)
    return None
