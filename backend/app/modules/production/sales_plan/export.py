"""销售计划导出（M2，openpyxl）。

一个工作簿两张表：明细 + 汇总（含产品小计，第三级）。
全表统一 KG、两位小数，任何位置不得出现「吨」。
"""

from __future__ import annotations

from decimal import Decimal
from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.worksheet import Worksheet

from app.modules.production.sales_plan.schemas import SalesLineResponse, SalesSummaryResponse, SalesSummaryRow

_STANDARD_LABELS = {
    "internal_normal": "内销·普通",
    "internal_consistency": "内销·一致性",
    "export": "出口",
    "self_use": "自用",
    "internal_supply": "内供",
}

_DELIVERY_STATUS_LABELS = {
    "pending_schedule": "待排产",
    "scheduled": "已排产",
}

_BLANK_STATUS_LABELS = {
    "no_demand": "无需求",
    "pending": "待定",
    "stopped": "停产",
    "not_applicable": "不适用",
}

_PLAN_STATUS_LABELS = {
    "draft": "草稿",
    "submitted": "已提交",
    "approved": "已批准",
    "superseded": "已替代",
}

_HEADER_FILL = PatternFill("solid", fgColor="D9E1F2")
_SUBTOTAL_FILL = PatternFill("solid", fgColor="F2F2F2")
_THIN = Side(style="thin", color="BFBFBF")
_BORDER = Border(left=_THIN, right=_THIN, top=_THIN, bottom=_THIN)
_QTY_FORMAT = "0.00"


def _write_header(ws: Worksheet, headers: list[str]) -> None:
    for col, title in enumerate(headers, start=1):
        cell = ws.cell(row=1, column=col, value=title)
        cell.font = Font(bold=True)
        cell.fill = _HEADER_FILL
        cell.border = _BORDER
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)


def _write_qty(ws: Worksheet, row: int, col: int, value: Decimal | None) -> None:
    cell = ws.cell(row=row, column=col, value=None if value is None else value)
    cell.number_format = _QTY_FORMAT
    cell.border = _BORDER


def _fill_details_sheet(ws: Worksheet, lines: list[SalesLineResponse]) -> None:
    headers = [
        "品名",
        "标准",
        "客户",
        "计划数量(KG)",
        "业务员",
        "交期",
        "交期状态",
        "已发数量(KG)",
        "批次号",
        "备注",
    ]
    _write_header(ws, headers)
    for index, line in enumerate(lines, start=2):
        ws.cell(row=index, column=1, value=line.product_name).border = _BORDER
        ws.cell(row=index, column=2, value=_STANDARD_LABELS.get(line.standard, line.standard)).border = _BORDER
        ws.cell(row=index, column=3, value=line.customer_name).border = _BORDER
        _write_qty(ws, index, 4, line.planned_qty_kg)
        ws.cell(row=index, column=5, value=line.salesperson_name).border = _BORDER
        ws.cell(row=index, column=6, value=line.delivery_date).border = _BORDER
        ws.cell(
            row=index,
            column=7,
            value=_DELIVERY_STATUS_LABELS.get(line.delivery_status, line.delivery_status),
        ).border = _BORDER
        _write_qty(ws, index, 8, line.delivered_qty_kg)
        ws.cell(row=index, column=9, value=line.batch_ref).border = _BORDER
        ws.cell(row=index, column=10, value=line.remark).border = _BORDER

    widths = [24, 16, 24, 16, 14, 14, 12, 16, 18, 24]
    for offset, width in enumerate(widths, start=1):
        ws.column_dimensions[ws.cell(row=1, column=offset).column_letter].width = width


def _summary_subtotal_row(row: int, product_name: str, rows: list[SalesSummaryRow]) -> list[object]:
    def _sum(field: str) -> Decimal | None:
        values = [getattr(item, field) for item in rows]
        filled = [value for value in values if value is not None]
        if not filled:
            return None
        return sum(filled, Decimal("0.00"))

    return [
        f"小计（{product_name}）",
        "",
        _sum("detail_qty_kg"),
        _sum("sales_qty_kg"),
        _sum("internal_related_qty_kg"),
        _sum("external_qty_kg"),
        _sum("confirmed_qty_kg"),
        _sum("pending_qty_kg"),
        _sum("closing_stock_kg"),
        _sum("capacity_qty_kg"),
        _sum("available_qty_kg"),
        _sum("gap_qty_kg"),
        _sum("last_month_inbound_kg"),
        _sum("delivered_qty_kg"),
        _sum("invoiced_qty_kg"),
        _sum("shipped_not_invoiced_kg"),
        None,
        None,
        None,
    ]


def _fill_summary_sheet(ws: Worksheet, summary: SalesSummaryResponse) -> None:
    headers = [
        "产品名称",
        "标准",
        "明细合计(KG)",
        "销量(KG)",
        "内供关联方(KG)",
        "对外销量(KG)",
        "已定(KG)",
        "待定(KG)",
        "结账库存(KG)",
        "本月产能(KG)",
        "可供销售(KG)",
        "缺口(KG)",
        "上月入库(KG)",
        "已发(KG)",
        "已开票(KG)",
        "已发货未开票(KG)",
        "差异说明",
        "空白状态",
        "备注",
    ]
    _write_header(ws, headers)

    row = 2
    qty_columns = {3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16}
    for group in summary.groups:
        for item in group.rows:
            values: list[object] = [
                item.product_name,
                _STANDARD_LABELS.get(item.standard, item.standard),
                item.detail_qty_kg,
                item.sales_qty_kg,
                item.internal_related_qty_kg,
                item.external_qty_kg,
                item.confirmed_qty_kg,
                item.pending_qty_kg,
                item.closing_stock_kg,
                item.capacity_qty_kg,
                item.available_qty_kg,
                item.gap_qty_kg,
                item.last_month_inbound_kg,
                item.delivered_qty_kg,
                item.invoiced_qty_kg,
                item.shipped_not_invoiced_kg,
                item.diff_note,
                _BLANK_STATUS_LABELS.get(item.blank_status, item.blank_status) if item.blank_status else None,
                item.row_remark,
            ]
            for col, value in enumerate(values, start=1):
                if col in qty_columns:
                    _write_qty(ws, row, col, value if value is None or isinstance(value, Decimal) else Decimal("0.00"))
                else:
                    ws.cell(row=row, column=col, value=value).border = _BORDER
            row += 1

        if len(group.rows) > 1:
            subtotal = _summary_subtotal_row(row, group.product_name, list(group.rows))
            for col, value in enumerate(subtotal, start=1):
                if col in qty_columns:
                    _write_qty(ws, row, col, value if isinstance(value, Decimal) else None)
                else:
                    cell = ws.cell(row=row, column=col, value=value)
                    cell.font = Font(bold=True)
                    cell.fill = _SUBTOTAL_FILL
                    cell.border = _BORDER
            row += 1

    widths = [24, 16, 14, 14, 16, 14, 12, 12, 14, 14, 14, 12, 14, 12, 12, 16, 24, 12, 24]
    for offset, width in enumerate(widths, start=1):
        ws.column_dimensions[ws.cell(row=1, column=offset).column_letter].width = width


def build_sales_workbook(
    *,
    plan_no: str,
    plan_month: str,
    status: str,
    lines: list[SalesLineResponse],
    summary: SalesSummaryResponse,
) -> BytesIO:
    wb = Workbook()
    detail_ws = wb.active
    detail_ws.title = "明细"
    _fill_details_sheet(detail_ws, lines)

    summary_ws = wb.create_sheet("汇总")
    _fill_summary_sheet(summary_ws, summary)

    detail_ws.insert_rows(1, amount=2)
    detail_ws.cell(row=1, column=1, value=f"销售计划 {plan_no}（{plan_month}）").font = Font(bold=True, size=14)
    detail_ws.cell(row=2, column=1, value=f"状态：{_PLAN_STATUS_LABELS.get(status, status)}　单位：KG")

    output = BytesIO()
    wb.save(output)
    output.seek(0)
    return output
