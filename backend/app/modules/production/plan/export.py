"""生产计划签批单导出（M1，openpyxl）。

按车间区块输出，每个区块按上半月 / 下半月拆两张表：
行 = 车间 + 生产步骤，列 = 逐日；日期格填批数（整数），
落在占产事件区间内的格子填事件名称，只有备注的格子填备注文本；
最右列合计由服务端算（Σ 批数 × 批量，不含事件与备注）。
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.worksheet import Worksheet

from app.modules.production.plan.schemas import PlanMatrixLine, PlanMatrixResponse

_EVENT_LABELS = {
    "cleaning": "清场换批",
    "validation": "验证与确认",
    "maintenance": "检修与设备更换",
    "external": "外部占用",
}

_HEADER_FILL = PatternFill("solid", fgColor="D9E1F2")
_BLOCK_FILL = PatternFill("solid", fgColor="F2F2F2")
_THIN = Side(style="thin", color="BFBFBF")
_BORDER = Border(left=_THIN, right=_THIN, top=_THIN, bottom=_THIN)

_CHUNK_DAYS = 15


def _cell_text(line: PlanMatrixLine, plan_date: date) -> object:
    for event in line.events:
        if event.start_date <= plan_date <= event.end_date:
            return _EVENT_LABELS.get(event.event_type, event.event_type)
    for cell in line.cells:
        if cell.plan_date != plan_date:
            continue
        if cell.batch_count is not None:
            return cell.batch_count
        if cell.note:
            return cell.note
    return None


def _style_header(ws: Worksheet, row: int, columns: int) -> None:
    for col in range(1, columns + 1):
        cell = ws.cell(row=row, column=col)
        cell.font = Font(bold=True)
        cell.fill = _HEADER_FILL
        cell.border = _BORDER
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)


def _write_block(
    ws: Worksheet,
    start_row: int,
    title: str,
    lines: list[PlanMatrixLine],
    dates: list[date],
    chunk_index: int,
) -> int:
    row = start_row
    ws.cell(row=row, column=1, value=f"{title}（{'上半月' if chunk_index == 0 else '下半月'}）").font = Font(bold=True)
    ws.cell(row=row, column=1).fill = _BLOCK_FILL
    row += 1

    headers: list[object] = ["生产步骤", "批量(KG)"]
    headers.extend([plan_date.day for plan_date in dates])
    headers.extend(["合计批数", "合计产量(KG)", "行备注"])
    for col, value in enumerate(headers, start=1):
        ws.cell(row=row, column=col, value=value)
    _style_header(ws, row, len(headers))
    row += 1

    for line in lines:
        chunk_cells = [cell for cell in line.cells if cell.plan_date in dates]
        batch_total = sum(cell.batch_count or 0 for cell in chunk_cells)
        output_total = sum((cell.output_kg for cell in chunk_cells), start=Decimal("0.00"))
        ws.cell(row=row, column=1, value=line.step_name)
        ws.cell(row=row, column=2, value=float(line.batch_size_kg))
        for offset, plan_date in enumerate(dates):
            ws.cell(row=row, column=3 + offset, value=_cell_text(line, plan_date))
        ws.cell(row=row, column=3 + len(dates), value=batch_total)
        ws.cell(row=row, column=4 + len(dates), value=float(output_total))
        ws.cell(row=row, column=5 + len(dates), value=line.row_note)
        for col in range(1, 6 + len(dates)):
            ws.cell(row=row, column=col).border = _BORDER
        row += 1

    return row + 1


def build_plan_workbook(matrix: PlanMatrixResponse) -> BytesIO:
    wb = Workbook()
    ws = wb.active
    ws.title = "生产计划签批单"

    ws.cell(row=1, column=1, value=f"生产计划签批单 {matrix.plan_no}").font = Font(bold=True, size=14)
    ws.cell(row=2, column=1, value=f"周期：{matrix.period.start} ~ {matrix.period.end}")
    ws.cell(row=2, column=6, value=f"状态：{matrix.status}")
    ws.cell(row=3, column=1, value=f"计划合计批数：{matrix.total_batches}")
    ws.cell(row=3, column=6, value=f"计划合计产量(KG)：{float(matrix.total_output_kg)}")

    groups: dict[tuple[str, str], list[PlanMatrixLine]] = {}
    for line in matrix.lines:
        groups.setdefault((line.workshop_code, line.workshop_name), []).append(line)

    row = 5
    for (workshop_code, workshop_name), lines in sorted(groups.items()):
        dates = [cell.plan_date for cell in lines[0].cells] if lines else []
        chunks = [dates[i : i + _CHUNK_DAYS] for i in range(0, len(dates), _CHUNK_DAYS)]
        for index, chunk in enumerate(chunks):
            row = _write_block(ws, row, f"{workshop_name}（{workshop_code}）", lines, chunk, index)

    ws.column_dimensions["A"].width = 24
    ws.column_dimensions["B"].width = 10
    for col in range(3, 3 + _CHUNK_DAYS):
        ws.column_dimensions[ws.cell(row=1, column=col).column_letter].width = 8

    output = BytesIO()
    wb.save(output)
    output.seek(0)
    return output
