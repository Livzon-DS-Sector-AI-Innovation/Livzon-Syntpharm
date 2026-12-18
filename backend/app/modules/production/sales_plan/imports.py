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
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any

from openpyxl import Workbook, load_workbook
from openpyxl.utils import get_column_letter
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, NotFoundException
from app.modules.production.master_data.models import CustomerCatalog, ProductCatalog
from app.modules.production.sales_plan.models import (
    DeliveryStatus,
    InvoiceRecord,
    SalesPlanLine,
    SalesPlanStatus,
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
    "出口": "export",
    "自用": "self_use",
    "药厂内供": "internal_supply",
    "内供": "internal_supply",
}
_STANDARD_SEPARATORS = re.compile(r"[\s·•\-_/()（）]+")


def _normalize_standard(value: Any) -> str:
    """把中文标准名 / 英文编码统一为标准编码。"""
    raw = _text(value).lower()
    if not raw:
        return ""
    compact = _STANDARD_SEPARATORS.sub("", raw)
    return _STANDARD_ALIASES.get(compact, raw)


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
