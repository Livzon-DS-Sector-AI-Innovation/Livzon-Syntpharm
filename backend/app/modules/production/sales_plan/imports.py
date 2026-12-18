"""销售导入（M3）：发货单 / 开票记录 / 结账库存快照。

统一口径：
- 模板含单位列（T/KG），T × 1000 换算为 KG 存储（1 吨 = 1000KG），两位小数；
- preview 不落库，返回解析结果 + 错误行 + 条数；import 条数须与模板一致（有错误行即拒绝）；
- ``raw_fields`` JSONB 原样保存原始字段；
- undo 按 ``import_batch_id`` 软删除，发货撤销会重算明细已发数量。
"""

from __future__ import annotations

import csv
import io
import re
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any

from openpyxl import Workbook, load_workbook
from openpyxl.utils import get_column_letter
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, NotFoundException
from app.modules.production.master_data.models import CustomerCatalog, ProductCatalog, Salesperson
from app.modules.production.sales_plan.models import (
    DeliveryStatus,
    InvoiceRecord,
    SalesPlan,
    SalesPlanLine,
    SalesPlanStatus,
    SalesPlanSummary,
    SalesStockSnapshot,
    ShipmentRecord,
    StockSnapshotSource,
)
from app.modules.production.sales_plan.repository import SalesPlanRepository
from app.modules.production.sales_plan.schemas import (
    ImportErrorRow,
    InvoiceImportPreviewResponse,
    InvoiceImportRow,
    SalesImportResultResponse,
    SalesImportUndoResponse,
    SalesLineImportPreviewResponse,
    SalesLineImportRow,
    SalesPlanImportInspectResponse,
    SalesPlanImportIssue,
    SalesPlanImportResultResponse,
    ShipmentImportPreviewResponse,
    ShipmentImportRow,
    StockSnapshotImportPreviewResponse,
    StockSnapshotImportRow,
)
from app.modules.production.sales_plan.service import SalesPlanService

SHIPMENT_HEADERS = ["发货单号", "客户", "品名", "标准", "数量", "单位", "发货日期", "批号"]
INVOICE_HEADERS = ["发票号", "客户", "品名", "标准", "数量", "单位", "开票日期"]
STOCK_HEADERS = ["计划月份", "品名", "标准", "结账库存", "单位", "备注"]
SALES_LINE_HEADERS = ["品名", "标准", "客户", "计划数量", "单位", "业务员", "备注"]

TEMPLATES: dict[str, tuple[list[str], str]] = {
    "shipments": (SHIPMENT_HEADERS, "sales_shipments_template.xlsx"),
    "invoices": (INVOICE_HEADERS, "sales_invoices_template.xlsx"),
    "stock-snapshots": (STOCK_HEADERS, "sales_stock_snapshots_template.xlsx"),
    "sales-lines": (SALES_LINE_HEADERS, "sales_plan_lines_template.xlsx"),
}

_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
_QUANT = Decimal("0.01")
_ZERO = Decimal("0.00")
_TON_TO_KG = Decimal("1000")

# 标准列兼容：英文编码与常见中文写法（去除空白 / 间隔符后比对）
_STANDARD_ALIASES: dict[str, str] = {
    "internalnormal": "internal_normal",
    "internalconsistency": "internal_consistency",
    "export": "export",
    "selfuse": "self_use",
    "internalsupply": "internal_supply",
    "内销普通": "internal_normal",
    "内销一致性": "internal_consistency",
    "内销": "internal_normal",
    "出口": "export",
    "自用": "self_use",
    "药厂内供": "internal_supply",
    "内供": "internal_supply",
}
_STANDARD_SEPARATORS = re.compile(r"[\s·•\-_/()（）]+")
_STANDARD_KEYWORDS = ("内销", "出口", "自用", "内供", "药厂内供")
_VALID_STANDARDS = {
    "internal_normal",
    "internal_consistency",
    "export",
    "self_use",
    "internal_supply",
}
_ANALYZE_TOLERANCE = Decimal("0.01")


def _normalize_standard(value: Any) -> str:
    """把中文标准名 / 英文编码统一为标准编码。"""
    raw = _text(value).lower()
    if not raw:
        return ""
    compact = _STANDARD_SEPARATORS.sub("", raw)
    return _STANDARD_ALIASES.get(compact, raw)


def _extract_standard(value: Any) -> str:
    """明细表标准写法如「曲松（内销 普通）」：括号内含标准关键字时取括号内文本再归一。"""
    text = _text(value)
    matched = re.search(r"[（(]([^（）()]+)[）)]", text)
    if matched and any(keyword in matched.group(1) for keyword in _STANDARD_KEYWORDS):
        text = matched.group(1)
    return _normalize_standard(text)


def _qty(value: Decimal) -> Decimal:
    return value.quantize(_QUANT, rounding=ROUND_HALF_UP)


def _text(value: Any) -> str:
    if value is None:
        return ""
    return str(value).strip()


def _json_safe(value: Any) -> Any:
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, Decimal):
        return str(value)
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    return str(value)


def _parse_decimal(value: Any) -> Decimal | None:
    text = _text(value).replace(",", "")
    if not text:
        return None
    try:
        return Decimal(text)
    except InvalidOperation:
        return None


def _parse_date(value: Any) -> date | None:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = _text(value)
    if not text:
        return None
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%Y.%m.%d"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def _to_kg(quantity: Decimal, unit_raw: Any) -> tuple[Decimal | None, str]:
    """单位换算：T（吨）→ ×1000；KG 原值；其他单位返回 None。"""
    unit = _text(unit_raw).upper()
    if unit in {"KG", "K", "千克", "公斤"}:
        return _qty(quantity), "KG"
    if unit in {"T", "吨"}:
        return _qty(quantity * _TON_TO_KG), "T"
    return None, unit


def _read_rows(content: bytes, filename: str, required_headers: list[str]) -> list[tuple[int, dict[str, Any]]]:
    ext = filename.lower().rsplit(".", 1)[-1] if "." in filename else ""
    rows: list[tuple[int, dict[str, Any]]] = []
    if ext in {"xlsx", "xlsm"}:
        wb = load_workbook(filename=io.BytesIO(content), read_only=True, data_only=True)
        ws = wb.active
        header_row = next(ws.iter_rows(min_row=1, max_row=1, values_only=True), None)
        headers = [_text(value) for value in (header_row or [])]
        missing = [name for name in required_headers if name not in headers]
        if missing:
            raise BadRequestException(f"模板表头不完整，缺少列：{'、'.join(missing)}")
        for index, values in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
            if not any(_text(value) for value in values):
                continue
            row = {
                headers[idx]: values[idx] if idx < len(values) else None for idx in range(len(headers)) if headers[idx]
            }
            rows.append((index, row))
    else:
        text = content.decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(text))
        fieldnames = [_text(name) for name in (reader.fieldnames or [])]
        missing = [name for name in required_headers if name not in fieldnames]
        if missing:
            raise BadRequestException(f"模板表头不完整，缺少列：{'、'.join(missing)}")
        for index, row in enumerate(reader, start=2):
            if not any(_text(value) for value in row.values()):
                continue
            rows.append((index, {_text(key): value for key, value in row.items() if key}))
    if not rows:
        raise BadRequestException("导入文件无有效数据")
    return rows


def build_template(template_kind: str) -> tuple[io.BytesIO, str]:
    if template_kind not in TEMPLATES:
        raise BadRequestException(f"不支持的模板类型：{template_kind}")
    headers, filename = TEMPLATES[template_kind]
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "导入模板"
    sheet.append(headers)
    for idx in range(1, len(headers) + 1):
        sheet.column_dimensions[get_column_letter(idx)].width = 16
    buffer = io.BytesIO()
    workbook.save(buffer)
    buffer.seek(0)
    return buffer, filename


# ── 销售计划整表导入（明细 + 汇总，参照生产计划导入） ──────────────────────

_YEAR_MONTH_RE = re.compile(r"(20\d{2})\s*年\s*(\d{1,2})\s*月")
_FILENAME_YEAR_MONTH_RE = re.compile(r"(20\d{2})\s*年\D{0,6}?(\d{1,2})\s*月")
_FILENAME_SHORT_MONTH_RE = re.compile(r"(20\d{2})[-_.](\d{1,2})")
_SUMMARY_TOTAL_PREFIXES = ("小计", "合计", "总计")
_DEFAULT_BLOCK = "cephalosporin"


@dataclass
class _DetailRow:
    row_num: int
    product_name: str
    standard: str
    customer_name: str
    salesperson_name: str
    qty_kg: Decimal
    delivered_qty_kg: Decimal
    remark: str | None = None


@dataclass
class _SummaryRow:
    row_num: int
    product_name: str
    standard: str
    sales_qty_kg: Decimal | None
    confirmed_qty_kg: Decimal
    pending_qty_kg: Decimal
    closing_stock_kg: Decimal | None
    capacity_qty_kg: Decimal | None
    last_month_inbound_kg: Decimal | None
    row_remark: str | None = None


@dataclass
class _PlanWorkbookAnalysis:
    plan_month: str
    remark: str | None
    detail_rows: list[_DetailRow] = field(default_factory=list)
    summary_rows: list[_SummaryRow] = field(default_factory=list)
    new_customers: list[str] = field(default_factory=list)
    new_salespeople: list[str] = field(default_factory=list)
    new_products: list[tuple[str, str]] = field(default_factory=list)
    issues: list[SalesPlanImportIssue] = field(default_factory=list)
    skipped_rows: int = 0


def _header_text(value: Any) -> str:
    return _text(value).replace("\u3000", "").replace(" ", "").replace("\t", "")


def _row_cell(row: list[Any], index: int | None) -> Any:
    if index is None or index < 0 or index >= len(row):
        return None
    return row[index]


def _detail_header_map(row: list[Any]) -> dict[str, int] | None:
    """识别明细表头（品名/标准/客户/计划数量/业务员）；兼容重复表头与「产品名称」写法。"""
    mapping: dict[str, int] = {}
    for index, raw in enumerate(row):
        header = _header_text(raw)
        if not header:
            continue
        if header in {"品名", "产品名称"}:
            mapping.setdefault("product", index)
        elif header == "标准":
            mapping.setdefault("standard", index)
        elif header == "客户":
            mapping.setdefault("customer", index)
        elif header.startswith("计划数量"):
            mapping.setdefault("qty", index)
        elif header == "合同状态":
            mapping.setdefault("contract", index)
        elif header == "预计开票月份":
            mapping.setdefault("invoice_month", index)
        elif header == "业务员":
            mapping.setdefault("salesperson", index)
        elif "交货期" in header:
            mapping.setdefault("delivery", index)
        elif header.startswith("已发数量"):
            mapping.setdefault("delivered", index)
    required = ("product", "standard", "customer", "qty", "salesperson")
    if all(key in mapping for key in required):
        return mapping
    return None


def _summary_header_map(row: list[Any]) -> dict[str, int] | None:
    """识别汇总表头（产品名称/标准/销量/结账后库存/产能等）。"""
    mapping: dict[str, int] = {}
    for index, raw in enumerate(row):
        header = _header_text(raw)
        if not header:
            continue
        if header in {"产品名称", "品名"}:
            mapping.setdefault("product", index)
        elif header == "标准":
            mapping.setdefault("standard", index)
        elif header == "单位":
            mapping.setdefault("unit", index)
        elif header == "销量":
            mapping.setdefault("sales", index)
        elif header == "备注":
            mapping.setdefault("remark", index)
        elif "结账后库存" in header or "结账库存" in header:
            mapping.setdefault("stock", index)
        elif "产能" in header and "实际入库" in header:
            mapping.setdefault("last_inbound", index)
        elif "产能" in header:
            mapping.setdefault("capacity", index)
        elif "可供销售" in header:
            mapping.setdefault("available", index)
        elif "已发货未开票" in header:
            mapping.setdefault("shipped_not_invoiced", index)
    if "product" in mapping and "sales" in mapping:
        return mapping
    return None


def _detect_plan_month(workbook: Any, filename: str) -> tuple[str, str | None]:
    """从标题/文件名识别计划月份（YYYY-MM），并取标题作为建议备注。"""
    detected: tuple[int, int] | None = None
    title: str | None = None
    for worksheet in workbook.worksheets:
        for row in worksheet.iter_rows(min_row=1, max_row=8, values_only=True):
            for cell in row:
                text = _text(cell)
                if not text:
                    continue
                matched = _YEAR_MONTH_RE.search(text)
                if not matched or not (1 <= int(matched.group(2)) <= 12):
                    continue
                if detected is None:
                    detected = (int(matched.group(1)), int(matched.group(2)))
                if "计划" in text and (title is None or ("销售计划" in text and "销售计划" not in title)):
                    title = text[:200]

    if detected is None:
        matched = _FILENAME_YEAR_MONTH_RE.search(filename) or _FILENAME_SHORT_MONTH_RE.search(filename)
        if matched and 1 <= int(matched.group(2)) <= 12:
            detected = (int(matched.group(1)), int(matched.group(2)))
    if detected is None:
        today = date.today()
        detected = (today.year, today.month)
    return f"{detected[0]:04d}-{detected[1]:02d}", title


def _parse_confirmed_pending(remark: str | None) -> tuple[Decimal, Decimal]:
    if not remark:
        return _ZERO, _ZERO

    def pick(label: str) -> Decimal:
        matched = re.search(rf"{label}\s*(\d+(?:\.\d+)?)?", remark)
        if not matched or not matched.group(1):
            return _ZERO
        try:
            return Decimal(matched.group(1))
        except InvalidOperation:
            return _ZERO

    return pick("已定"), pick("待定")


def _scale_qty(value: Decimal | None, factor: Decimal) -> Decimal | None:
    if value is None:
        return None
    return _qty(value * factor)


def _resolve_summary_product_name(raw_name: str, finished_names: list[str], all_names: list[str]) -> str:
    """汇总表短名（曲松钠/粗品/呋辛钠）优先匹配成品档案全名（头孢曲松钠等）。"""
    name = raw_name.strip()
    if not name:
        return ""
    if name in finished_names:
        return name
    suffix_matches = sorted({item for item in finished_names if item.endswith(name) and len(item) > len(name)}, key=len)
    if suffix_matches:
        return suffix_matches[0]
    if name in all_names:
        return name
    return name


def _unique_code(base: str, used: set[str], max_len: int) -> str:
    cleaned = base.strip() or "AUTO"
    candidate = cleaned[:max_len]
    suffix = 2
    while candidate in used:
        tail = f"-{suffix}"
        candidate = f"{cleaned[: max_len - len(tail)]}{tail}"
        suffix += 1
    used.add(candidate)
    return candidate


def _guess_customer_type(name: str) -> str:
    if name.startswith("丽珠"):
        return "internal_supply"
    return "external"


class SalesImportService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repository = SalesPlanRepository(session)
        self.sales_service = SalesPlanService(session)

    async def _lookups(self) -> tuple[list[ProductCatalog], list[CustomerCatalog]]:
        products = await self.repository.list_products()
        customers = await self.repository.list_customers()
        return products, customers

    # ── 发货单 ──────────────────────────────────────────────────────────

    async def _parse_shipments(
        self, content: bytes, filename: str
    ) -> tuple[list[dict[str, Any]], list[ImportErrorRow], int]:
        raw_rows = _read_rows(content, filename, SHIPMENT_HEADERS)
        products, customers = await self._lookups()
        product_map = {(row.name, row.standard): row for row in products}
        customer_map = {row.name: row for row in customers}
        entries: list[dict[str, Any]] = []
        errors: list[ImportErrorRow] = []
        for row_num, raw in raw_rows:
            raw_fields = {key: _json_safe(value) for key, value in raw.items()}
            shipment_no = _text(raw.get("发货单号"))
            customer_name = _text(raw.get("客户"))
            product_name = _text(raw.get("品名"))
            standard = _normalize_standard(raw.get("标准"))
            unit_raw = _text(raw.get("单位"))
            batch_no = _text(raw.get("批号")) or None
            quantity = _parse_decimal(raw.get("数量"))
            shipped_date = _parse_date(raw.get("发货日期"))

            problems: list[str] = []
            if not shipment_no:
                problems.append("缺少发货单号")
            customer = customer_map.get(customer_name) if customer_name else None
            if not customer_name:
                problems.append("缺少客户")
            elif customer is None:
                problems.append(f"客户不存在：{customer_name}")
            product = product_map.get((product_name, standard)) if product_name and standard else None
            if not product_name:
                problems.append("缺少品名")
            if not standard:
                problems.append("缺少标准")
            if product_name and standard and product is None:
                problems.append(f"产品档案不存在：{product_name} / {standard}")
            if quantity is None or quantity <= 0:
                problems.append("数量无效")
            kg: Decimal | None = None
            unit = ""
            if quantity is not None and quantity > 0:
                kg, unit = _to_kg(quantity, unit_raw)
                if kg is None:
                    problems.append(f"单位无效：{unit_raw or '空'}（仅支持 T/KG）")
            if shipped_date is None:
                problems.append("发货日期无效")
            if problems:
                errors.append(ImportErrorRow(row_num=row_num, message="；".join(problems), raw_fields=raw_fields))
                continue
            assert customer is not None and product is not None and quantity is not None and kg is not None
            assert shipped_date is not None
            entries.append(
                {
                    "row_num": row_num,
                    "shipment_no": shipment_no,
                    "customer_id": customer.id,
                    "customer_name": customer.name,
                    "product_id": product.id,
                    "product_name": product.name,
                    "standard": product.standard,
                    "quantity": quantity,
                    "unit": unit,
                    "shipped_qty_kg": kg,
                    "shipped_date": shipped_date,
                    "batch_no": batch_no,
                    "raw_fields": raw_fields,
                }
            )
        return entries, errors, len(raw_rows)

    async def preview_shipments(self, content: bytes, filename: str) -> ShipmentImportPreviewResponse:
        entries, errors, total = await self._parse_shipments(content, filename)
        return ShipmentImportPreviewResponse(
            total_count=total,
            valid_count=len(entries),
            error_count=len(errors),
            records=[
                ShipmentImportRow(
                    row_num=entry["row_num"],
                    shipment_no=entry["shipment_no"],
                    customer_name=entry["customer_name"],
                    product_name=entry["product_name"],
                    standard=entry["standard"],
                    quantity=entry["quantity"],
                    unit=entry["unit"],
                    shipped_qty_kg=entry["shipped_qty_kg"],
                    shipped_date=entry["shipped_date"],
                    batch_no=entry["batch_no"],
                )
                for entry in entries
            ],
            errors=errors,
        )

    async def import_shipments(self, content: bytes, filename: str) -> SalesImportResultResponse:
        entries, errors, total = await self._parse_shipments(content, filename)
        if errors:
            raise BadRequestException(
                f"导入文件存在 {len(errors)} 行错误，第 {errors[0].row_num} 行：{errors[0].message}"
            )
        batch_id = uuid.uuid4().hex
        for entry in entries:
            self.session.add(
                ShipmentRecord(
                    shipment_no=entry["shipment_no"],
                    customer_id=entry["customer_id"],
                    product_id=entry["product_id"],
                    standard=entry["standard"],
                    shipped_qty_kg=entry["shipped_qty_kg"],
                    shipped_date=entry["shipped_date"],
                    batch_no=entry["batch_no"],
                    import_batch_id=batch_id,
                    raw_fields=entry["raw_fields"],
                )
            )
        await self.session.flush()
        months = sorted({entry["shipped_date"].strftime("%Y-%m") for entry in entries})
        scopes = {(entry["customer_id"], entry["product_id"], entry["standard"]) for entry in entries}
        for month in months:
            await self.sales_service.sync_delivered_for_month(month, scopes)
        return SalesImportResultResponse(
            import_type="shipments",
            import_batch_id=batch_id,
            imported=len(entries),
            total_count=total,
        )

    # ── 开票记录 ────────────────────────────────────────────────────────

    async def _parse_invoices(
        self, content: bytes, filename: str
    ) -> tuple[list[dict[str, Any]], list[ImportErrorRow], int]:
        raw_rows = _read_rows(content, filename, INVOICE_HEADERS)
        products, customers = await self._lookups()
        product_map = {(row.name, row.standard): row for row in products}
        customer_map = {row.name: row for row in customers}
        entries: list[dict[str, Any]] = []
        errors: list[ImportErrorRow] = []
        for row_num, raw in raw_rows:
            raw_fields = {key: _json_safe(value) for key, value in raw.items()}
            invoice_no = _text(raw.get("发票号"))
            customer_name = _text(raw.get("客户"))
            product_name = _text(raw.get("品名"))
            standard = _normalize_standard(raw.get("标准"))
            unit_raw = _text(raw.get("单位"))
            quantity = _parse_decimal(raw.get("数量"))
            invoice_date = _parse_date(raw.get("开票日期"))

            problems: list[str] = []
            if not invoice_no:
                problems.append("缺少发票号")
            customer = customer_map.get(customer_name) if customer_name else None
            if not customer_name:
                problems.append("缺少客户")
            elif customer is None:
                problems.append(f"客户不存在：{customer_name}")
            product = product_map.get((product_name, standard)) if product_name and standard else None
            if not product_name:
                problems.append("缺少品名")
            if not standard:
                problems.append("缺少标准")
            if product_name and standard and product is None:
                problems.append(f"产品档案不存在：{product_name} / {standard}")
            if quantity is None or quantity <= 0:
                problems.append("数量无效")
            kg: Decimal | None = None
            unit = ""
            if quantity is not None and quantity > 0:
                kg, unit = _to_kg(quantity, unit_raw)
                if kg is None:
                    problems.append(f"单位无效：{unit_raw or '空'}（仅支持 T/KG）")
            if invoice_date is None:
                problems.append("开票日期无效")
            if problems:
                errors.append(ImportErrorRow(row_num=row_num, message="；".join(problems), raw_fields=raw_fields))
                continue
            assert customer is not None and product is not None and quantity is not None and kg is not None
            assert invoice_date is not None
            entries.append(
                {
                    "row_num": row_num,
                    "invoice_no": invoice_no,
                    "customer_id": customer.id,
                    "customer_name": customer.name,
                    "product_id": product.id,
                    "product_name": product.name,
                    "standard": product.standard,
                    "quantity": quantity,
                    "unit": unit,
                    "invoiced_qty_kg": kg,
                    "invoice_date": invoice_date,
                    "raw_fields": raw_fields,
                }
            )
        return entries, errors, len(raw_rows)

    async def preview_invoices(self, content: bytes, filename: str) -> InvoiceImportPreviewResponse:
        entries, errors, total = await self._parse_invoices(content, filename)
        return InvoiceImportPreviewResponse(
            total_count=total,
            valid_count=len(entries),
            error_count=len(errors),
            records=[
                InvoiceImportRow(
                    row_num=entry["row_num"],
                    invoice_no=entry["invoice_no"],
                    customer_name=entry["customer_name"],
                    product_name=entry["product_name"],
                    standard=entry["standard"],
                    quantity=entry["quantity"],
                    unit=entry["unit"],
                    invoiced_qty_kg=entry["invoiced_qty_kg"],
                    invoice_date=entry["invoice_date"],
                )
                for entry in entries
            ],
            errors=errors,
        )

    async def import_invoices(self, content: bytes, filename: str) -> SalesImportResultResponse:
        entries, errors, total = await self._parse_invoices(content, filename)
        if errors:
            raise BadRequestException(
                f"导入文件存在 {len(errors)} 行错误，第 {errors[0].row_num} 行：{errors[0].message}"
            )
        batch_id = uuid.uuid4().hex
        for entry in entries:
            self.session.add(
                InvoiceRecord(
                    invoice_no=entry["invoice_no"],
                    customer_id=entry["customer_id"],
                    product_id=entry["product_id"],
                    standard=entry["standard"],
                    invoiced_qty_kg=entry["invoiced_qty_kg"],
                    invoice_date=entry["invoice_date"],
                    import_batch_id=batch_id,
                    raw_fields=entry["raw_fields"],
                )
            )
        await self.session.flush()
        return SalesImportResultResponse(
            import_type="invoices",
            import_batch_id=batch_id,
            imported=len(entries),
            total_count=total,
        )

    # ── 结账库存快照 ────────────────────────────────────────────────────

    async def _parse_stock_snapshots(
        self, content: bytes, filename: str
    ) -> tuple[list[dict[str, Any]], list[ImportErrorRow], int]:
        raw_rows = _read_rows(content, filename, STOCK_HEADERS)
        products, _customers = await self._lookups()
        product_map = {(row.name, row.standard): row for row in products}
        entries: list[dict[str, Any]] = []
        errors: list[ImportErrorRow] = []
        for row_num, raw in raw_rows:
            raw_fields = {key: _json_safe(value) for key, value in raw.items()}
            plan_month = _text(raw.get("计划月份"))
            product_name = _text(raw.get("品名"))
            standard = _normalize_standard(raw.get("标准"))
            unit_raw = _text(raw.get("单位"))
            remark = _text(raw.get("备注")) or None
            quantity = _parse_decimal(raw.get("结账库存"))

            problems: list[str] = []
            if not _MONTH_RE.match(plan_month):
                problems.append("计划月份格式须为 YYYY-MM")
            product = product_map.get((product_name, standard)) if product_name and standard else None
            if not product_name:
                problems.append("缺少品名")
            if not standard:
                problems.append("缺少标准")
            if product_name and standard and product is None:
                problems.append(f"产品档案不存在：{product_name} / {standard}")
            if quantity is None or quantity < 0:
                problems.append("结账库存无效")
            kg: Decimal | None = None
            unit = ""
            if quantity is not None and quantity >= 0:
                kg, unit = _to_kg(quantity, unit_raw)
                if kg is None:
                    problems.append(f"单位无效：{unit_raw or '空'}（仅支持 T/KG）")
            if problems:
                errors.append(ImportErrorRow(row_num=row_num, message="；".join(problems), raw_fields=raw_fields))
                continue
            assert product is not None and quantity is not None and kg is not None
            entries.append(
                {
                    "row_num": row_num,
                    "plan_month": plan_month,
                    "product_id": product.id,
                    "product_name": product.name,
                    "standard": product.standard,
                    "quantity": quantity,
                    "unit": unit,
                    "closing_stock_kg": kg,
                    "remark": remark,
                    "raw_fields": raw_fields,
                }
            )
        return entries, errors, len(raw_rows)

    async def preview_stock_snapshots(self, content: bytes, filename: str) -> StockSnapshotImportPreviewResponse:
        entries, errors, total = await self._parse_stock_snapshots(content, filename)
        return StockSnapshotImportPreviewResponse(
            total_count=total,
            valid_count=len(entries),
            error_count=len(errors),
            records=[
                StockSnapshotImportRow(
                    row_num=entry["row_num"],
                    plan_month=entry["plan_month"],
                    product_name=entry["product_name"],
                    standard=entry["standard"],
                    quantity=entry["quantity"],
                    unit=entry["unit"],
                    closing_stock_kg=entry["closing_stock_kg"],
                    remark=entry["remark"],
                )
                for entry in entries
            ],
            errors=errors,
        )

    async def import_stock_snapshots(self, content: bytes, filename: str) -> SalesImportResultResponse:
        entries, errors, total = await self._parse_stock_snapshots(content, filename)
        if errors:
            raise BadRequestException(
                f"导入文件存在 {len(errors)} 行错误，第 {errors[0].row_num} 行：{errors[0].message}"
            )
        batch_id = uuid.uuid4().hex
        seen: set[tuple[str, uuid.UUID, str]] = set()
        for entry in entries:
            key = (entry["plan_month"], entry["product_id"], entry["standard"])
            if key in seen:
                raise BadRequestException(f"导入文件内存在重复的结账库存行：{key[0]} / {entry['product_name']}")
            seen.add(key)
            existing = await self.repository.find_snapshot(*key)
            if existing is not None:
                existing.closing_stock_kg = entry["closing_stock_kg"]
                existing.source = str(StockSnapshotSource.IMPORT)
                existing.import_batch_id = batch_id
                existing.remark = entry["remark"]
            else:
                self.session.add(
                    SalesStockSnapshot(
                        plan_month=entry["plan_month"],
                        product_id=entry["product_id"],
                        standard=entry["standard"],
                        closing_stock_kg=entry["closing_stock_kg"],
                        source=str(StockSnapshotSource.IMPORT),
                        import_batch_id=batch_id,
                        remark=entry["remark"],
                    )
                )
        await self.session.flush()
        for month in sorted({entry["plan_month"] for entry in entries}):
            await self.sales_service.sync_gaps_for_month(month)
        return SalesImportResultResponse(
            import_type="stock-snapshots",
            import_batch_id=batch_id,
            imported=len(entries),
            total_count=total,
        )

    # ── 销售计划明细（历史表导入，吨→KG 换算） ──────────────────────────

    async def _parse_sales_lines(
        self, content: bytes, filename: str
    ) -> tuple[list[dict[str, Any]], list[ImportErrorRow], int]:
        raw_rows = _read_rows(content, filename, SALES_LINE_HEADERS)
        products, customers = await self._lookups()
        salespeople = await self.repository.list_salespeople()
        product_map = {(row.name, row.standard): row for row in products}
        customer_map = {row.name: row for row in customers}
        salesperson_map = {row.name: row for row in salespeople}
        entries: list[dict[str, Any]] = []
        errors: list[ImportErrorRow] = []
        for row_num, raw in raw_rows:
            raw_fields = {key: _json_safe(value) for key, value in raw.items()}
            product_name = _text(raw.get("品名"))
            standard = _normalize_standard(raw.get("标准"))
            customer_name = _text(raw.get("客户"))
            salesperson_name = _text(raw.get("业务员"))
            unit_raw = _text(raw.get("单位"))
            quantity = _parse_decimal(raw.get("计划数量"))
            remark = _text(raw.get("备注")) or None

            problems: list[str] = []
            product = None
            if not product_name:
                problems.append("缺少品名")
            if not standard:
                problems.append("缺少标准")
            if product_name and standard:
                product = product_map.get((product_name, standard))
                if product is None:
                    problems.append(f"产品档案不存在：{product_name} / {standard}")
            customer = None
            if not customer_name:
                problems.append("缺少客户")
            else:
                customer = customer_map.get(customer_name)
                if customer is None:
                    problems.append(f"客户不存在：{customer_name}")
            salesperson = None
            if not salesperson_name:
                problems.append("缺少业务员")
            else:
                salesperson = salesperson_map.get(salesperson_name)
                if salesperson is None:
                    problems.append(f"业务员不存在：{salesperson_name}")
            if quantity is None or quantity <= 0:
                problems.append("计划数量无效")
            kg: Decimal | None = None
            unit = ""
            if quantity is not None and quantity > 0:
                kg, unit = _to_kg(quantity, unit_raw or "KG")
                if kg is None:
                    problems.append(f"单位无效：{unit_raw or '空'}（仅支持 T/KG）")
            if problems:
                errors.append(ImportErrorRow(row_num=row_num, message="；".join(problems), raw_fields=raw_fields))
                continue
            assert product is not None and customer is not None and salesperson is not None
            assert quantity is not None and kg is not None
            entries.append(
                {
                    "row_num": row_num,
                    "product_id": product.id,
                    "product_name": product.name,
                    "standard": product.standard,
                    "customer_id": customer.id,
                    "customer_name": customer.name,
                    "salesperson_id": salesperson.id,
                    "salesperson_name": salesperson.name,
                    "quantity": quantity,
                    "unit": unit,
                    "planned_qty_kg": kg,
                    "remark": remark,
                    "raw_fields": raw_fields,
                }
            )
        return entries, errors, len(raw_rows)

    async def preview_sales_lines(self, content: bytes, filename: str) -> SalesLineImportPreviewResponse:
        entries, errors, total = await self._parse_sales_lines(content, filename)
        return SalesLineImportPreviewResponse(
            total_count=total,
            valid_count=len(entries),
            error_count=len(errors),
            records=[
                SalesLineImportRow(
                    row_num=entry["row_num"],
                    product_name=entry["product_name"],
                    standard=entry["standard"],
                    customer_name=entry["customer_name"],
                    salesperson_name=entry["salesperson_name"],
                    quantity=entry["quantity"],
                    unit=entry["unit"],
                    planned_qty_kg=entry["planned_qty_kg"],
                    remark=entry["remark"],
                )
                for entry in entries
            ],
            errors=errors,
        )

    async def import_sales_lines(self, plan_id: uuid.UUID, content: bytes, filename: str) -> SalesImportResultResponse:
        plan = await self.sales_service.get_plan_or_404(plan_id)
        if plan.status not in {SalesPlanStatus.DRAFT, SalesPlanStatus.SUBMITTED}:
            raise BadRequestException(f"销售计划当前状态为 {plan.status}，不允许导入明细")
        entries, errors, total = await self._parse_sales_lines(content, filename)
        if errors:
            raise BadRequestException(
                f"导入文件存在 {len(errors)} 行错误，第 {errors[0].row_num} 行：{errors[0].message}"
            )
        batch_id = uuid.uuid4().hex
        for entry in entries:
            self.session.add(
                SalesPlanLine(
                    plan_id=plan.id,
                    product_id=entry["product_id"],
                    standard=entry["standard"],
                    customer_id=entry["customer_id"],
                    planned_qty_kg=entry["planned_qty_kg"],
                    salesperson_id=entry["salesperson_id"],
                    delivery_date=None,
                    delivery_status=str(DeliveryStatus.PENDING_SCHEDULE),
                    delivered_qty_kg=_ZERO,
                    import_batch_id=batch_id,
                    remark=entry["remark"],
                )
            )
        await self.session.flush()
        scopes = {(entry["product_id"], entry["standard"]) for entry in entries}
        await self.sales_service.refresh_scopes(plan.id, scopes, reset_sales_qty=True)
        return SalesImportResultResponse(
            import_type="sales-lines",
            import_batch_id=batch_id,
            imported=len(entries),
            total_count=total,
        )

    # ── 销售计划整表导入（列表「导入计划」：明细 + 汇总 + 库存快照） ─────

    async def _analyze_plan_workbook(self, content: bytes, filename: str) -> _PlanWorkbookAnalysis:
        ext = filename.lower().rsplit(".", 1)[-1] if "." in filename else ""
        if ext not in {"xlsx", "xlsm"}:
            raise BadRequestException("仅支持导入 .xlsx / .xlsm 格式的 Excel 文件")
        try:
            workbook = load_workbook(io.BytesIO(content), data_only=True)
        except Exception as exc:  # noqa: BLE001 - 读取失败统一转业务异常
            raise BadRequestException(f"无法读取 Excel 文件：{exc}") from exc

        plan_month, remark = _detect_plan_month(workbook, filename)
        products = await self.repository.list_products()
        customers = await self.repository.list_customers()
        salespeople = await self.repository.list_salespeople()
        product_keys = {(row.name, row.standard) for row in products}
        customer_names = {row.name for row in customers}
        salesperson_names = {row.name for row in salespeople}
        finished_names = sorted({row.name for row in products if row.product_type == "finished"})
        all_names = sorted({row.name for row in products})

        issues: list[SalesPlanImportIssue] = []
        detail_rows: list[_DetailRow] = []
        summary_rows: list[_SummaryRow] = []
        new_customers: list[str] = []
        new_salespeople: list[str] = []
        new_product_keys: set[tuple[str, str]] = set()
        skipped_rows = 0
        found_detail_header = False

        def add_issue(row_num: int | None, message: str) -> None:
            issues.append(SalesPlanImportIssue(row_num=row_num, message=message))

        for worksheet in workbook.worksheets:
            header_map: dict[str, int] | None = None
            for row_index, values in enumerate(worksheet.iter_rows(values_only=True), start=1):
                row = list(values)
                header = _detail_header_map(row)
                if header is not None:
                    header_map = header
                    found_detail_header = True
                    continue
                if header_map is None:
                    continue
                if not any(_text(cell) for cell in row):
                    continue
                product_name = _text(_row_cell(row, header_map.get("product")))
                standard_raw = _text(_row_cell(row, header_map.get("standard")))
                customer_name = _text(_row_cell(row, header_map.get("customer")))
                salesperson_name = _text(_row_cell(row, header_map.get("salesperson")))
                if product_name.startswith(_SUMMARY_TOTAL_PREFIXES):
                    continue
                if not product_name and not customer_name and not standard_raw:
                    continue
                quantity = _parse_decimal(_row_cell(row, header_map.get("qty")))
                if quantity is None:
                    skipped_rows += 1
                    continue
                if quantity <= 0:
                    add_issue(row_index, "计划数量无效，已跳过")
                    skipped_rows += 1
                    continue
                if not product_name or not customer_name or not salesperson_name:
                    add_issue(row_index, "缺少品名/客户/业务员，已跳过")
                    skipped_rows += 1
                    continue
                standard = _extract_standard(standard_raw)
                if standard not in _VALID_STANDARDS:
                    add_issue(row_index, f"标准无法识别：{standard_raw or '空'}，已跳过")
                    skipped_rows += 1
                    continue
                if (
                    (product_name, standard) not in product_keys
                    and standard == "internal_consistency"
                    and (product_name, "internal_normal") in product_keys
                ):
                    standard = "internal_normal"
                    add_issue(row_index, f"标准「{standard_raw}」档案无内销一致性，按内销普通归集")
                if (product_name, standard) not in product_keys:
                    new_product_keys.add((product_name, standard))
                if customer_name not in customer_names and customer_name not in new_customers:
                    new_customers.append(customer_name)
                if salesperson_name not in salesperson_names and salesperson_name not in new_salespeople:
                    new_salespeople.append(salesperson_name)
                delivered = _parse_decimal(_row_cell(row, header_map.get("delivered")))
                delivered_kg = _ZERO
                if delivered is not None and delivered > 0:
                    if delivered <= quantity:
                        delivered_kg = _qty(delivered)
                    else:
                        add_issue(row_index, "已发数量大于计划数量，按 0 处理")
                detail_rows.append(
                    _DetailRow(
                        row_num=row_index,
                        product_name=product_name,
                        standard=standard,
                        customer_name=customer_name,
                        salesperson_name=salesperson_name,
                        qty_kg=_qty(quantity),
                        delivered_qty_kg=delivered_kg,
                    )
                )

        for worksheet in workbook.worksheets:
            header_map = None
            last_product_name = ""
            for row_index, values in enumerate(worksheet.iter_rows(values_only=True), start=1):
                row = list(values)
                header = _summary_header_map(row)
                if header is not None:
                    header_map = header
                    last_product_name = ""
                    continue
                if header_map is None:
                    continue
                if not any(_text(cell) for cell in row):
                    continue
                raw_product = _text(_row_cell(row, header_map.get("product")))
                if raw_product.startswith(_SUMMARY_TOTAL_PREFIXES):
                    continue
                if raw_product:
                    last_product_name = raw_product
                product_raw = raw_product or last_product_name
                standard_raw = _text(_row_cell(row, header_map.get("standard")))
                if not product_raw or not standard_raw:
                    continue
                sales = _parse_decimal(_row_cell(row, header_map.get("sales")))
                stock = _parse_decimal(_row_cell(row, header_map.get("stock")))
                capacity = _parse_decimal(_row_cell(row, header_map.get("capacity")))
                last_inbound = _parse_decimal(_row_cell(row, header_map.get("last_inbound")))
                remark_text = _text(_row_cell(row, header_map.get("remark"))) or None
                confirmed_raw, pending_raw = _parse_confirmed_pending(remark_text)
                has_data = (
                    any(value is not None for value in (sales, stock, capacity, last_inbound))
                    or confirmed_raw > 0
                    or pending_raw > 0
                )
                if not has_data:
                    continue
                unit = _text(_row_cell(row, header_map.get("unit"))).upper()
                if unit in {"KG", "K", "千克", "公斤"}:
                    factor = Decimal("1")
                elif unit in {"", "T", "吨"}:
                    factor = _TON_TO_KG
                else:
                    add_issue(row_index, f"单位无效：{unit}（仅支持 T/KG），已跳过该行")
                    skipped_rows += 1
                    continue
                standard = _normalize_standard(standard_raw)
                if standard not in _VALID_STANDARDS:
                    add_issue(row_index, f"汇总行标准无法识别：{standard_raw}，已跳过该行")
                    skipped_rows += 1
                    continue
                canonical_name = _resolve_summary_product_name(product_raw, finished_names, all_names)
                summary_key = (canonical_name, standard)
                if summary_key not in product_keys and summary_key not in new_product_keys:
                    new_product_keys.add(summary_key)
                summary_rows.append(
                    _SummaryRow(
                        row_num=row_index,
                        product_name=canonical_name,
                        standard=standard,
                        sales_qty_kg=_scale_qty(sales, factor),
                        confirmed_qty_kg=_qty(confirmed_raw * factor),
                        pending_qty_kg=_qty(pending_raw * factor),
                        closing_stock_kg=_scale_qty(stock, factor),
                        capacity_qty_kg=_scale_qty(capacity, factor),
                        last_month_inbound_kg=_scale_qty(last_inbound, factor),
                        row_remark=remark_text,
                    )
                )

        if not found_detail_header:
            raise BadRequestException("未识别到销售计划明细表头（需包含品名/标准/客户/计划数量/业务员）")
        return _PlanWorkbookAnalysis(
            plan_month=plan_month,
            remark=remark,
            detail_rows=detail_rows,
            summary_rows=summary_rows,
            new_customers=new_customers,
            new_salespeople=new_salespeople,
            new_products=sorted(new_product_keys),
            issues=issues,
            skipped_rows=skipped_rows,
        )

    async def inspect_plan_import(self, content: bytes, filename: str) -> SalesPlanImportInspectResponse:
        analysis = await self._analyze_plan_workbook(content, filename)
        plan_no = await self.sales_service.next_plan_no(analysis.plan_month)
        return SalesPlanImportInspectResponse(
            file_name=filename or None,
            plan_no=plan_no,
            plan_month=analysis.plan_month,
            remark=analysis.remark,
            valid_line_count=len(analysis.detail_rows),
            summary_row_count=len(analysis.summary_rows),
            skipped_rows=analysis.skipped_rows,
            new_customers=analysis.new_customers,
            new_salespeople=analysis.new_salespeople,
            new_products=[f"{name} / {standard}" for name, standard in analysis.new_products],
            issues=analysis.issues,
        )

    @staticmethod
    def _auto_diff_note(sales: Decimal, detail_sum: Decimal, confirmed: Decimal, pending: Decimal) -> str | None:
        parts: list[str] = []
        qty_diff = _qty(sales - detail_sum)
        if abs(qty_diff) > _ANALYZE_TOLERANCE:
            parts.append(f"按汇总表导入：销量 {sales} KG 与明细合计 {detail_sum} KG 不一致（差异 {qty_diff} KG）")
        confirmed_diff = _qty(confirmed + pending - sales)
        if abs(confirmed_diff) > _ANALYZE_TOLERANCE:
            parts.append(f"已定 {confirmed} + 待定 {pending} 与销量 {sales} KG 不一致（差异 {confirmed_diff} KG）")
        return "；".join(parts) if parts else None

    async def import_plan(self, plan_id: uuid.UUID, content: bytes, filename: str) -> SalesPlanImportResultResponse:
        plan: SalesPlan = await self.sales_service.get_plan_or_404(plan_id)
        if plan.status not in {SalesPlanStatus.DRAFT, SalesPlanStatus.SUBMITTED}:
            raise BadRequestException(f"销售计划当前状态为 {plan.status}，不允许导入")
        existing_lines = await self.repository.list_lines(plan_id)
        existing_summaries = await self.repository.list_summaries(plan_id)
        if existing_lines or existing_summaries:
            raise BadRequestException("销售计划已有明细或汇总，仅支持在新建空白计划时导入整表")
        analysis = await self._analyze_plan_workbook(content, filename)
        if not analysis.detail_rows:
            raise BadRequestException("未识别到有效的销售计划明细数据")
        if analysis.plan_month != plan.plan_month:
            raise BadRequestException(f"计划月份 {plan.plan_month} 与导入表格识别月份 {analysis.plan_month} 不一致")

        batch_id = uuid.uuid4().hex
        created_customers = 0
        created_salespeople = 0
        created_products = 0

        customers = await self.repository.list_customers()
        customer_map = {row.name: row for row in customers}
        used_customer_codes = {row.code for row in customers}
        for name in analysis.new_customers:
            if name in customer_map:
                continue
            customer = CustomerCatalog(
                code=_unique_code(f"AUTO-C-{name}", used_customer_codes, 64),
                name=name,
                customer_type=_guess_customer_type(name),
                is_active=True,
                remark="导入自动创建",
            )
            self.session.add(customer)
            customer_map[name] = customer
            created_customers += 1

        salespeople = await self.repository.list_salespeople()
        salesperson_map = {row.name: row for row in salespeople}
        for name in analysis.new_salespeople:
            if name in salesperson_map:
                continue
            salesperson = Salesperson(
                name=name,
                is_external=name != "内供",
                is_active=True,
                remark="导入自动创建",
            )
            self.session.add(salesperson)
            salesperson_map[name] = salesperson
            created_salespeople += 1

        products = await self.repository.list_products()
        product_map = {(row.name, row.standard): row for row in products}
        used_product_codes = {row.code for row in products}
        for name, standard in analysis.new_products:
            if (name, standard) in product_map:
                continue
            product = ProductCatalog(
                code=_unique_code(f"AUTO-{name}-{standard}", used_product_codes, 64),
                name=name,
                standard=standard,
                unit="KG",
                product_type="finished",
                block=_DEFAULT_BLOCK if "头孢" in name else "non_cephalosporin",
                is_active=True,
                remark="导入自动创建",
            )
            self.session.add(product)
            product_map[(name, standard)] = product
            created_products += 1

        await self.session.flush()

        detail_sums: dict[tuple[str, str], Decimal] = {}
        for row in analysis.detail_rows:
            product = product_map[(row.product_name, row.standard)]
            customer = customer_map[row.customer_name]
            salesperson = salesperson_map[row.salesperson_name]
            self.session.add(
                SalesPlanLine(
                    plan_id=plan.id,
                    product_id=product.id,
                    standard=product.standard,
                    customer_id=customer.id,
                    planned_qty_kg=row.qty_kg,
                    salesperson_id=salesperson.id,
                    delivery_date=None,
                    delivery_status=str(DeliveryStatus.PENDING_SCHEDULE),
                    delivered_qty_kg=row.delivered_qty_kg,
                    import_batch_id=batch_id,
                    remark=row.remark,
                )
            )
            scope_key = (product.name, product.standard)
            detail_sums[scope_key] = _qty(detail_sums.get(scope_key, _ZERO) + row.qty_kg)
        await self.session.flush()

        created_snapshots = 0
        snapshot_seen: set[tuple[uuid.UUID, str]] = set()
        for entry in analysis.summary_rows:
            if entry.closing_stock_kg is None:
                continue
            snapshot_product = product_map.get((entry.product_name, entry.standard))
            if snapshot_product is None or (snapshot_product.id, snapshot_product.standard) in snapshot_seen:
                continue
            snapshot_seen.add((snapshot_product.id, snapshot_product.standard))
            existing_snapshot = await self.repository.find_snapshot(
                plan.plan_month, snapshot_product.id, snapshot_product.standard
            )
            if existing_snapshot is not None:
                existing_snapshot.closing_stock_kg = entry.closing_stock_kg
                existing_snapshot.source = str(StockSnapshotSource.IMPORT)
                existing_snapshot.import_batch_id = batch_id
            else:
                self.session.add(
                    SalesStockSnapshot(
                        plan_month=plan.plan_month,
                        product_id=snapshot_product.id,
                        standard=snapshot_product.standard,
                        closing_stock_kg=entry.closing_stock_kg,
                        source=str(StockSnapshotSource.IMPORT),
                        import_batch_id=batch_id,
                        remark="计划导入",
                    )
                )
            created_snapshots += 1
        await self.session.flush()

        detail_scopes: set[tuple[uuid.UUID, str]] = set()
        for row in analysis.detail_rows:
            product = product_map[(row.product_name, row.standard)]
            detail_scopes.add((product.id, product.standard))
        await self.sales_service.refresh_scopes(plan.id, detail_scopes, reset_sales_qty=True)

        imported_summaries = 0
        summary_scopes: set[tuple[uuid.UUID, str]] = set()
        for entry in analysis.summary_rows:
            summary_product = product_map.get((entry.product_name, entry.standard))
            if summary_product is None:
                analysis.issues.append(
                    SalesPlanImportIssue(row_num=entry.row_num, message="汇总行产品档案不存在，已跳过")
                )
                continue
            summary = await self.repository.find_summary(plan.id, summary_product.id, summary_product.standard)
            if summary is None:
                summary = SalesPlanSummary(
                    plan_id=plan.id, product_id=summary_product.id, standard=summary_product.standard
                )
                self.session.add(summary)
                await self.session.flush()
            if entry.sales_qty_kg is not None:
                summary.sales_qty_kg = entry.sales_qty_kg
            summary.confirmed_qty_kg = entry.confirmed_qty_kg
            summary.pending_qty_kg = entry.pending_qty_kg
            if entry.capacity_qty_kg is not None:
                summary.capacity_qty_kg = entry.capacity_qty_kg
            if entry.last_month_inbound_kg is not None:
                summary.last_month_inbound_kg = entry.last_month_inbound_kg
            if entry.row_remark is not None:
                summary.row_remark = entry.row_remark
            detail_sum = detail_sums.get((summary_product.name, summary_product.standard), _ZERO)
            summary.diff_note = self._auto_diff_note(
                summary.sales_qty_kg, detail_sum, summary.confirmed_qty_kg, summary.pending_qty_kg
            )
            summary_scopes.add((summary_product.id, summary_product.standard))
            imported_summaries += 1
        await self.session.flush()
        await self.sales_service.refresh_scopes(plan.id, summary_scopes, reset_sales_qty=False)
        await self.sales_service.sync_gaps_for_month(plan.plan_month)

        return SalesPlanImportResultResponse(
            file_name=filename or None,
            imported_lines=len(analysis.detail_rows),
            imported_summaries=imported_summaries,
            created_customers=created_customers,
            created_salespeople=created_salespeople,
            created_products=created_products,
            created_snapshots=created_snapshots,
            issues=analysis.issues,
        )

    # ── 撤销导入 ────────────────────────────────────────────────────────

    async def undo(self, batch_id: str) -> SalesImportUndoResponse:
        shipments = await self.repository.list_shipments_by_batch(batch_id)
        invoices = await self.repository.list_invoices_by_batch(batch_id)
        snapshots = await self.repository.list_snapshots_by_batch(batch_id)
        lines = await self.repository.list_lines_by_batch(batch_id)
        if not (shipments or invoices or snapshots or lines):
            raise NotFoundException("导入批次", batch_id)
        shipment_months = sorted({row.shipped_date.strftime("%Y-%m") for row in shipments})
        shipment_scopes = {(row.customer_id, row.product_id, row.standard) for row in shipments}
        snapshot_months = sorted({row.plan_month for row in snapshots})
        for shipment in shipments:
            shipment.is_deleted = True
        for invoice in invoices:
            invoice.is_deleted = True
        for snapshot in snapshots:
            snapshot.is_deleted = True
        await self.session.flush()
        for month in shipment_months:
            await self.sales_service.sync_delivered_for_month(month, shipment_scopes)
        for month in snapshot_months:
            await self.sales_service.sync_gaps_for_month(month)
        line_deleted = await self.sales_service.undo_lines_batch(batch_id)
        return SalesImportUndoResponse(
            batch_id=batch_id,
            deleted=len(shipments) + len(invoices) + len(snapshots) + line_deleted,
            shipment_deleted=len(shipments),
            invoice_deleted=len(invoices),
            snapshot_deleted=len(snapshots),
            line_deleted=line_deleted,
        )
