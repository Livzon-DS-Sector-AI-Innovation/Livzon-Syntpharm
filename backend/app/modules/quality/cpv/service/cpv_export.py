"""CPV 批次宽表导出 Excel。

只导出真实入库的数据：行=批次，列=参数（表头带单位），
超限单元格标红底、超内控标橙底，便于车间与 QA 直接使用。
"""

from __future__ import annotations

import asyncio
import io
import logging
import uuid
from datetime import date
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException
from app.modules.quality.cpv import repository as repo
from app.modules.quality.cpv.service.cpv_batch import get_batches_wide

logger = logging.getLogger(__name__)

MAX_EXPORT_ROWS = 20000

_HEADER_FILL = PatternFill("solid", fgColor="F0EFFC")
_OVER_LIMIT_FILL = PatternFill("solid", fgColor="FDECEA")
_OVER_CONTROL_FILL = PatternFill("solid", fgColor="FDF3E7")
_CENTER = Alignment(horizontal="center", vertical="center")


async def export_wide_xlsx(
    db: AsyncSession,
    product_id: uuid.UUID,
    data_type: str,
    start_date: date | None = None,
    end_date: date | None = None,
    batch_from: str | None = None,
    batch_to: str | None = None,
) -> tuple[bytes, str]:
    """生成宽表 xlsx，返回 (文件内容, 文件名)。

    batch_from / batch_to 与页面筛选口径一致：导出的是筛选后的批次。
    """
    if data_type not in ("CPP", "CQA"):
        raise BadRequestException("数据类型只能是 CPP 或 CQA")

    product = await repo.get_product_by_id(db, product_id)
    if product is None:
        raise BadRequestException("CPV 品种不存在")

    parameters = await repo.get_parameters(db, product_id, data_type)
    if not parameters:
        raise BadRequestException("该品种还没有参数，无法导出")

    rows, total = await get_batches_wide(
        db,
        product_id,
        data_type,
        None,
        start_date,
        end_date,
        1,
        MAX_EXPORT_ROWS,
    )
    if batch_from:
        rows = [row for row in rows if row.batch_no >= batch_from]
    if batch_to:
        rows = [row for row in rows if row.batch_no <= batch_to]

    if total > MAX_EXPORT_ROWS:
        raise BadRequestException(f"数据超过 {MAX_EXPORT_ROWS} 批，请缩小日期范围后再导出")

    content = await asyncio.to_thread(_build_wide_workbook, rows, parameters, data_type)

    file_name = f"{product.name}_{data_type}_批次数据.xlsx"
    logger.info(
        "cpv wide exported",
        extra={"biz_module": "quality", "product_id": str(product_id), "rows": len(rows), "columns": len(parameters)},
    )
    return content, file_name


def _build_wide_workbook(
    rows: list[Any],
    parameters: list[Any],
    data_type: str,
) -> bytes:
    """纯 CPU 的宽表构建：写表头、逐行填值、按限值标底色，返回 xlsx 字节。"""
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = f"{data_type}批次数据"

    headers = ["批号", "生产日期"] + [
        f"{parameter.name}（{parameter.unit}）" if parameter.unit else parameter.name for parameter in parameters
    ]
    sheet.append(headers)
    for cell in sheet[1]:
        cell.font = Font(bold=True)
        cell.fill = _HEADER_FILL
        cell.alignment = _CENTER

    for row in rows:
        line: list[object] = [row.batch_no, row.production_date.isoformat() if row.production_date else ""]
        for parameter in parameters:
            cell_data = row.parameters.get(parameter.name) or {}
            line.append(cell_data.get("value") or "")
        sheet.append(line)

        current_row = sheet.max_row
        for index, parameter in enumerate(parameters, start=3):
            cell = sheet.cell(row=current_row, column=index)
            cell.alignment = _CENTER
            raw = cell.value
            if raw in (None, ""):
                continue
            try:
                numeric = float(str(raw).replace(",", ""))
            except (TypeError, ValueError):
                continue
            if (parameter.lower_limit is not None and numeric < parameter.lower_limit) or (
                parameter.upper_limit is not None and numeric > parameter.upper_limit
            ):
                cell.fill = _OVER_LIMIT_FILL
            elif (parameter.control_lower is not None and numeric < parameter.control_lower) or (
                parameter.control_upper is not None and numeric > parameter.control_upper
            ):
                cell.fill = _OVER_CONTROL_FILL

    for column_index, width in enumerate([16, 14] + [14] * len(parameters), start=1):
        sheet.column_dimensions[sheet.cell(row=1, column=column_index).column_letter].width = width
    sheet.freeze_panes = "C2"

    buffer = io.BytesIO()
    workbook.save(buffer)
    workbook.close()
    return buffer.getvalue()


__all__ = ["export_wide_xlsx", "MAX_EXPORT_ROWS"]
