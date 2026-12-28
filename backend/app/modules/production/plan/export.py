"""生产计划签批单导出（M1，openpyxl）。

对齐《2026年11月生产计划（实际）.xlsx》模板：
- 单工作表「各车间每日计划签批表 」，按头孢 / 非头孢两个车间区块上下排布；
- 每个区块由标题行 + 上/下半月两个横向日期块组成：
  表头「车间 / 生产步骤 / 批量」+ 逐日列（D..），第二块末列为「合计产量（Kg)」；
- 日期格填产量 KG（批数 × 批量，绿色）；占产事件填事件名（橙色，跨天合并）；
  备注填备注文本（黄色，连续同文本合并）；未排产日期格灰底；
- 表尾为制表人 / 签批人 / 日期，页面横向、按宽缩放打印。
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from io import BytesIO

from openpyxl import Workbook
from openpyxl.cell.cell import Cell
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.page import PageMargins
from openpyxl.worksheet.properties import PageSetupProperties
from openpyxl.worksheet.worksheet import Worksheet

from app.modules.production.plan.schemas import PlanMatrixLine, PlanMatrixResponse

_EVENT_LABELS = {
    "cleaning": "清场换批",
    "validation": "验证与确认",
    "maintenance": "检修与设备更换",
    "external": "外部占用",
}

_SHEET_TITLE = "各车间每日计划签批表 "
_BODY_FONT = Font(name="宋体", size=9)
_HEADER_FONT = Font(name="宋体", size=9, bold=True)
_TITLE_FONT = Font(name="隶书", size=20, bold=True)
_CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)
_CENTER_NO_WRAP = Alignment(horizontal="center", vertical="center")

_THIN = Side(style="thin", color="000000")
_BORDER = Border(left=_THIN, right=_THIN, top=_THIN, bottom=_THIN)

_GRAY_FILL = PatternFill("solid", fgColor="C0C0C0")
_GREEN_FILL = PatternFill("solid", fgColor="92D050")
_EVENT_FILL = PatternFill("solid", fgColor="FFC000")
_NOTE_FILL = PatternFill("solid", fgColor="FFFF00")

_FIRST_CHUNK_COLS = 16


def _qty_text(value: Decimal) -> str:
    text = format(value, "f").rstrip("0").rstrip(".")
    return text or "0"


def _workshop_value(code: str) -> object:
    stripped = (code or "").strip()
    if stripped.isdigit():
        return int(stripped)
    return stripped


def _qty_number(value: Decimal) -> float:
    return float(value.quantize(Decimal("0.01")))


def _event_text(event_type: str) -> str:
    return _EVENT_LABELS.get(event_type, event_type)


def _build_days(matrix: PlanMatrixResponse) -> list[date]:
    days: list[date] = []
    current = matrix.period.start
    while current <= matrix.period.end:
        days.append(current)
        current += timedelta(days=1)
    return days


def _split_chunks(days: list[date]) -> list[list[date]]:
    if not days:
        return []
    if len(days) <= _FIRST_CHUNK_COLS:
        return [days]
    first = (len(days) + 1) // 2
    return [days[:first], days[first:]]


def _style(
    cell: Cell,
    *,
    font: Font = _BODY_FONT,
    alignment: Alignment = _CENTER,
    fill: PatternFill | None = None,
    border: Border | None = _BORDER,
) -> None:
    cell.font = font
    cell.alignment = alignment
    if fill is not None:
        cell.fill = fill
    if border is not None:
        cell.border = border


def _style_merged_range(
    ws: Worksheet,
    row: int,
    start_col: int,
    end_col: int,
    *,
    fill: PatternFill | None,
    value: object | None = None,
) -> None:
    for col in range(start_col, end_col + 1):
        _style(ws.cell(row=row, column=col), fill=fill)
    if value is not None:
        ws.cell(row=row, column=start_col).value = value
    if end_col > start_col:
        ws.merge_cells(start_row=row, start_column=start_col, end_row=row, end_column=end_col)


def _cell_descriptor(
    line: PlanMatrixLine,
    plan_date: date,
) -> tuple[str, object, PatternFill | None, str]:
    """返回 (kind, value, fill, merge_key)。"""
    for index, event in enumerate(line.events):
        if event.start_date <= plan_date <= event.end_date:
            return ("event", _event_text(event.event_type), _EVENT_FILL, f"event-{index}")
    for cell in line.cells:
        if cell.plan_date != plan_date:
            continue
        if cell.batch_count is not None and cell.batch_count > 0:
            output = Decimal(cell.batch_count) * line.batch_size_kg
            return ("batch", _qty_number(output), _GREEN_FILL, "")
        if cell.note:
            return ("note", cell.note, _NOTE_FILL, f"note-{cell.note}")
    return ("empty", None, _GRAY_FILL, "")


def _write_header_row(ws: Worksheet, row: int, chunk: list[date], *, with_total: bool) -> None:
    for col, value in enumerate(("车间", "生产步骤", "批量"), start=1):
        cell = ws.cell(row=row, column=col, value=value)
        _style(cell, font=_HEADER_FONT, alignment=_CENTER)
    for offset, plan_date in enumerate(chunk):
        cell = ws.cell(row=row, column=4 + offset, value=plan_date)
        cell.number_format = 'm"月"d"日"'
        _style(cell, font=_HEADER_FONT, alignment=_CENTER)
    if with_total:
        cell = ws.cell(row=row, column=4 + len(chunk), value="合计产量（Kg)")
        _style(cell, font=_HEADER_FONT, alignment=_CENTER)


def _write_line_row(
    ws: Worksheet,
    row: int,
    line: PlanMatrixLine,
    chunk: list[date],
    *,
    with_total: bool,
) -> None:
    _style(ws.cell(row=row, column=1, value=_workshop_value(line.workshop_code)))
    _style(ws.cell(row=row, column=2, value=line.step_name))
    _style(ws.cell(row=row, column=3, value=f"{_qty_text(line.batch_size_kg)}Kg/批"))

    descriptors = [_cell_descriptor(line, plan_date) for plan_date in chunk]
    offset = 0
    while offset < len(chunk):
        kind, value, fill, merge_key = descriptors[offset]
        col = 4 + offset
        if kind in {"event", "note"}:
            end_offset = offset
            while (
                end_offset + 1 < len(chunk)
                and descriptors[end_offset + 1][0] == kind
                and descriptors[end_offset + 1][3] == merge_key
            ):
                end_offset += 1
            end_col = 4 + end_offset
            _style_merged_range(ws, row, col, end_col, fill=fill, value=value)
            offset = end_offset + 1
            continue
        if kind == "batch":
            cell = ws.cell(row=row, column=col, value=value)
            _style(cell, fill=fill, alignment=_CENTER_NO_WRAP)
        else:
            cell = ws.cell(row=row, column=col)
            _style(cell, fill=fill)
        offset += 1

    if with_total:
        total_col = 4 + len(chunk)
        cell = ws.cell(row=row, column=total_col, value=_qty_number(line.total_output_kg))
        _style(cell, alignment=_CENTER_NO_WRAP, fill=None)


def _write_section(
    ws: Worksheet,
    start_row: int,
    *,
    title: str,
    lines: list[PlanMatrixLine],
    chunks: list[list[date]],
    max_cols: int,
    prepared_by_name: str | None,
    approved_by_name: str | None,
    footer_date: date,
    data_height: float,
) -> int:
    row = start_row
    ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=max_cols)
    title_cell = ws.cell(row=row, column=1, value=title)
    title_cell.font = _TITLE_FONT
    title_cell.alignment = _CENTER_NO_WRAP
    ws.row_dimensions[row].height = 25.5
    row += 1

    for chunk_index, chunk in enumerate(chunks):
        if chunk_index > 0:
            ws.row_dimensions[row].height = 18.0
            row += 1
        with_total = chunk_index == len(chunks) - 1
        _write_header_row(ws, row, chunk, with_total=with_total)
        ws.row_dimensions[row].height = data_height
        row += 1
        for line in lines:
            _write_line_row(ws, row, line, chunk, with_total=with_total)
            ws.row_dimensions[row].height = data_height
            row += 1

    sign_col = 16 if max_cols >= 16 else max_cols
    ws.cell(row=row, column=1, value=f"制表人：{prepared_by_name or ''}").font = _BODY_FONT
    ws.cell(row=row, column=sign_col, value=f"签批人：{approved_by_name or ''}").font = _BODY_FONT
    for col in (1, sign_col):
        ws.cell(row=row, column=col).alignment = Alignment(vertical="center")
    ws.row_dimensions[row].height = 13.5
    row += 1
    ws.cell(row=row, column=1, value=f"日期：{footer_date.isoformat()}").font = _BODY_FONT
    ws.cell(row=row, column=sign_col, value="日期：").font = _BODY_FONT
    for col in (1, sign_col):
        ws.cell(row=row, column=col).alignment = Alignment(vertical="center")
    ws.row_dimensions[row].height = 14.25
    row += 1
    return row


def build_plan_workbook(matrix: PlanMatrixResponse) -> BytesIO:
    wb = Workbook()
    ws = wb.active
    ws.title = _SHEET_TITLE

    days = _build_days(matrix)
    chunks = _split_chunks(days)
    if chunks:
        if len(chunks) == 1:
            max_cols = 4 + len(chunks[0])
        else:
            max_cols = max(3 + len(chunks[0]), 4 + len(chunks[-1]))
    else:
        max_cols = 19

    month_source = matrix.plan_month or matrix.period.end.strftime("%Y-%m")
    try:
        month = int(month_source.split("-")[1])
    except (IndexError, ValueError):
        month = matrix.period.end.month

    grouped: dict[str, list[PlanMatrixLine]] = {}
    for line in matrix.lines:
        key = line.workshop_block or "non_cephalosporin"
        grouped.setdefault(key, []).append(line)
    sections: list[tuple[str, list[PlanMatrixLine]]] = []
    if grouped.get("cephalosporin"):
        sections.append(("cephalosporin", grouped["cephalosporin"]))
    if grouped.get("non_cephalosporin"):
        sections.append(("non_cephalosporin", grouped["non_cephalosporin"]))
    for key, lines in grouped.items():
        if key not in {"cephalosporin", "non_cephalosporin"}:
            sections.append((key, lines))

    footer_date = matrix.prepared_at.date() if matrix.prepared_at else date.today()
    row = 1
    for index, (block, lines) in enumerate(sections):
        if index > 0:
            ws.row_dimensions[row].height = 14.25
            row += 1
        block_label = "头孢" if block == "cephalosporin" else "非头孢"
        title = f"{month}月{block_label}车间生产计划"
        row = _write_section(
            ws,
            row,
            title=title,
            lines=lines,
            chunks=chunks,
            max_cols=max_cols,
            prepared_by_name=matrix.prepared_by_name,
            approved_by_name=matrix.approved_by_name,
            footer_date=footer_date,
            data_height=24.0 if index == 0 else 22.5,
        )

    ws.column_dimensions["A"].width = 9.0
    ws.column_dimensions["B"].width = 7.25
    ws.column_dimensions["C"].width = 5.125
    for col in range(4, max_cols + 1):
        ws.column_dimensions[get_column_letter(col)].width = 7.625

    ws.page_setup.orientation = "landscape"
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.page_margins = PageMargins(left=0.35, right=0.35, top=0.39, bottom=0.39)

    output = BytesIO()
    wb.save(output)
    output.seek(0)
    return output
