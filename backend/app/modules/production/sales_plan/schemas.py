"""销售计划（M2）入参 / 出参模型。

全表统一 KG、两位小数；数量列一律 ``Decimal``。
明细不接收 ``standard``（由服务端从 ``product_catalog`` 取快照），
汇总的 ``internal_related_qty_kg`` / ``external_qty_kg`` / ``available_qty_kg`` / ``gap_qty_kg``
不接受入参（服务端公式生成）。
"""

from __future__ import annotations

import re
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.production.sales_plan.models import BlankStatus, GapStatus, SalesPlanStatus

_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _strip_optional(value: Any) -> str | None:
    if value is None:
        return None
    cleaned = str(value).strip()
    return cleaned or None


def _strip_required(value: Any, label: str) -> str:
    cleaned = str(value).strip() if value is not None else ""
    if not cleaned:
        raise ValueError(f"{label}不能为空")
    return cleaned


class _Timestamps(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    created_at: datetime | None = None
    updated_at: datetime | None = None


# ── 计划头 ──────────────────────────────────────────────────────────────


class SalesPlanHeadCreate(BaseModel):
    plan_no: str = Field(..., max_length=64, description="计划编号")
    plan_month: str = Field(..., max_length=7, description="计划月份 YYYY-MM")
    remark: str | None = Field(default=None, description="备注")

    @field_validator("plan_no", mode="before")
    @classmethod
    def _plan_no(cls, value: Any) -> str:
        return _strip_required(value, "计划编号")

    @field_validator("plan_month", mode="before")
    @classmethod
    def _plan_month(cls, value: Any) -> str:
        cleaned = _strip_required(value, "计划月份")
        if not _MONTH_RE.match(cleaned):
            raise ValueError("计划月份格式须为 YYYY-MM")
        return cleaned

    @field_validator("remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class SalesPlanHeadUpdate(BaseModel):
    plan_month: str | None = Field(default=None, max_length=7, description="计划月份 YYYY-MM")
    remark: str | None = Field(default=None, description="备注")

    @field_validator("plan_month", mode="before")
    @classmethod
    def _plan_month(cls, value: Any) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        if not _MONTH_RE.match(cleaned):
            raise ValueError("计划月份格式须为 YYYY-MM")
        return cleaned

    @field_validator("remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class NextSalesPlanNoResponse(BaseModel):
    plan_no: str = Field(..., description="下一个销售计划编号")


class SalesPlanHeadResponse(_Timestamps):
    id: uuid.UUID
    plan_no: str
    plan_month: str
    status: SalesPlanStatus
    version: int
    parent_version_id: uuid.UUID | None = None
    prepared_by: uuid.UUID | None = None
    prepared_by_name: str | None = None
    prepared_at: datetime | None = None
    approved_by: uuid.UUID | None = None
    approved_by_name: str | None = None
    approved_at: datetime | None = None
    remark: str | None = None


# ── 客户明细 ────────────────────────────────────────────────────────────


class SalesLineCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: uuid.UUID = Field(..., description="产品档案（standard 由服务端取快照）")
    customer_id: uuid.UUID = Field(..., description="客户（只能来自客户档案）")
    salesperson_id: uuid.UUID = Field(..., description="业务员（来自业务员档案）")
    planned_qty_kg: Decimal = Field(..., gt=0, description="计划数量 KG")
    batch_ref: str | None = Field(default=None, max_length=64, description="批次号（行上文本）")
    delivered_qty_kg: Decimal = Field(default=Decimal("0.00"), ge=0, description="已发数量 KG")
    remark: str | None = Field(default=None, description="备注")

    @field_validator("batch_ref", "remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)

    @model_validator(mode="after")
    def _check_delivered(self) -> SalesLineCreate:
        if self.delivered_qty_kg > self.planned_qty_kg:
            raise ValueError("已发数量不能超过计划数量，须先变更计划")
        return self


class SalesLineUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: uuid.UUID | None = Field(default=None, description="产品档案")
    customer_id: uuid.UUID | None = Field(default=None, description="客户")
    salesperson_id: uuid.UUID | None = Field(default=None, description="业务员")
    planned_qty_kg: Decimal | None = Field(default=None, gt=0, description="计划数量 KG")
    batch_ref: str | None = Field(default=None, max_length=64, description="批次号（行上文本）")
    delivered_qty_kg: Decimal | None = Field(default=None, ge=0, description="已发数量 KG")
    remark: str | None = Field(default=None, description="备注")

    @field_validator("batch_ref", "remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class SalesLineResponse(_Timestamps):
    id: uuid.UUID
    plan_id: uuid.UUID
    product_id: uuid.UUID
    product_code: str
    product_name: str
    standard: str
    customer_id: uuid.UUID
    customer_code: str
    customer_name: str
    customer_type: str
    planned_qty_kg: Decimal
    salesperson_id: uuid.UUID
    salesperson_name: str
    delivery_date: date | None = None
    delivery_status: str
    batch_ref: str | None = None
    delivered_qty_kg: Decimal
    remark: str | None = None


# ── 汇总行 ──────────────────────────────────────────────────────────────


class SalesSummaryCreate(BaseModel):
    """手工新增空白汇总行（无销售明细的产品/标准）。"""

    model_config = ConfigDict(extra="forbid")

    product_id: uuid.UUID = Field(..., description="产品档案（standard 取产品档案标准）")
    blank_status: BlankStatus = Field(..., description="空白行状态（必填）")
    last_month_inbound_kg: Decimal | None = Field(default=None, ge=0, description="上月实际入库产能 KG")
    row_remark: str | None = Field(default=None, description="行备注")

    @field_validator("row_remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class SalesSummaryUpdate(BaseModel):
    """手工列可改；自动列（内供关联方 / 对外 / 可供 / 缺口 / 结账库存 / 产能）禁止入参。"""

    model_config = ConfigDict(extra="forbid")

    sales_qty_kg: Decimal | None = Field(default=None, ge=0, description="销量 KG（覆盖明细合计）")
    confirmed_qty_kg: Decimal | None = Field(default=None, ge=0, description="已定 KG")
    pending_qty_kg: Decimal | None = Field(default=None, ge=0, description="待定 KG")
    last_month_inbound_kg: Decimal | None = Field(default=None, ge=0, description="上月实际入库产能 KG")
    diff_note: str | None = Field(default=None, description="差异说明")
    blank_status: BlankStatus | None = Field(default=None, description="空白行状态")
    row_remark: str | None = Field(default=None, description="行备注")

    @field_validator("diff_note", "row_remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class SalesSummaryRow(_Timestamps):
    id: uuid.UUID
    plan_id: uuid.UUID
    product_id: uuid.UUID
    product_code: str
    product_name: str
    standard: str
    sales_qty_kg: Decimal
    internal_related_qty_kg: Decimal
    external_qty_kg: Decimal
    confirmed_qty_kg: Decimal
    pending_qty_kg: Decimal
    closing_stock_kg: Decimal | None = None
    capacity_qty_kg: Decimal | None = None
    available_qty_kg: Decimal
    gap_qty_kg: Decimal
    last_month_inbound_kg: Decimal | None = None
    diff_note: str | None = None
    blank_status: str | None = None
    row_remark: str | None = None
    detail_qty_kg: Decimal = Field(default=Decimal("0.00"), description="明细合计 KG")
    confirmed_pending_diff_kg: Decimal = Field(default=Decimal("0.00"), description="已定+待定-销量 KG")
    requires_diff_note: bool = Field(default=False, description="存在差异但未填差异说明")
    diff_red: bool = Field(default=False, description="差异率>5% 或绝对量>1000KG")
    backfill_suspected: bool = Field(default=False, description="销量疑似按可供量倒填")
    delivered_qty_kg: Decimal = Field(default=Decimal("0.00"), description="本月已发数量 KG（发货导入汇总）")
    invoiced_qty_kg: Decimal = Field(default=Decimal("0.00"), description="本月已开票数量 KG（开票导入汇总）")
    shipped_not_invoiced_kg: Decimal = Field(default=Decimal("0.00"), description="已发货未开票 KG（已发-已开票）")


class SalesProductSummary(BaseModel):
    """第三级：产品汇总（按品名聚合，其下挂品名+标准小计）。"""

    product_name: str
    sales_qty_kg: Decimal
    internal_related_qty_kg: Decimal
    external_qty_kg: Decimal
    confirmed_qty_kg: Decimal
    pending_qty_kg: Decimal
    closing_stock_kg: Decimal | None = None
    capacity_qty_kg: Decimal | None = None
    available_qty_kg: Decimal
    gap_qty_kg: Decimal
    last_month_inbound_kg: Decimal | None = None
    rows: list[SalesSummaryRow]


class SalesSummaryResponse(BaseModel):
    plan_id: uuid.UUID
    groups: list[SalesProductSummary]
    rows: list[SalesSummaryRow]


# ── 交期 ────────────────────────────────────────────────────────────────


class SalesDeliveryCreate(BaseModel):
    """首排交期（old_date 为空）。"""

    model_config = ConfigDict(extra="forbid")

    delivery_date: date = Field(..., description="工厂排产交货期")
    reason: str | None = Field(default=None, description="说明（首排可空）")
    batch_ref: str | None = Field(default=None, max_length=64, description="批次号")

    @field_validator("reason", "batch_ref", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class SalesDeliveryUpdate(BaseModel):
    """交期变更（必须有变化并填原因）。"""

    model_config = ConfigDict(extra="forbid")

    delivery_date: date = Field(..., description="新交期")
    reason: str = Field(..., description="变更原因（变更必填）")
    batch_ref: str | None = Field(default=None, max_length=64, description="批次号")

    @field_validator("reason", mode="before")
    @classmethod
    def _reason(cls, value: Any) -> str:
        return _strip_required(value, "变更原因")

    @field_validator("batch_ref", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class SalesDeliveryCancel(BaseModel):
    """取消排期：交期置回待排产（必须填原因）。"""

    model_config = ConfigDict(extra="forbid")

    reason: str = Field(..., description="取消原因（必填）")
    batch_ref: str | None = Field(default=None, max_length=64, description="批次号")

    @field_validator("reason", mode="before")
    @classmethod
    def _reason(cls, value: Any) -> str:
        return _strip_required(value, "取消原因")

    @field_validator("batch_ref", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class SalesDeliveryChangeResponse(_Timestamps):
    id: uuid.UUID
    line_id: uuid.UUID
    old_date: date | None = None
    new_date: date | None = None
    reason: str | None = None
    batch_ref: str | None = None
    changed_by: uuid.UUID | None = None
    changed_by_name: str | None = None
    changed_at: datetime


class PendingDeliveryItem(BaseModel):
    line_id: uuid.UUID
    plan_id: uuid.UUID
    plan_no: str
    plan_month: str
    product_id: uuid.UUID
    product_code: str
    product_name: str
    standard: str
    customer_id: uuid.UUID
    customer_name: str
    salesperson_id: uuid.UUID
    salesperson_name: str
    planned_qty_kg: Decimal
    deadline: date = Field(..., description="排定截止日（plan_month 的 26 日）")
    past_deadline: bool = Field(default=False, description="是否已过 26 日截止日（仍不判逾期）")


class OverdueDeliveryItem(BaseModel):
    line_id: uuid.UUID
    plan_id: uuid.UUID
    plan_no: str
    plan_month: str
    product_id: uuid.UUID
    product_code: str
    product_name: str
    standard: str
    customer_id: uuid.UUID
    customer_name: str
    salesperson_id: uuid.UUID
    salesperson_name: str
    planned_qty_kg: Decimal
    delivered_qty_kg: Decimal
    remaining_qty_kg: Decimal
    delivery_date: date
    overdue_days: int


# ── 校验面板 ────────────────────────────────────────────────────────────


class SalesValidationIssue(BaseModel):
    code: str = Field(..., description="规则码")
    level: str = Field(..., description="warn / red / block")
    message: str
    summary_id: uuid.UUID | None = None
    product_id: uuid.UUID | None = None
    standard: str | None = None
    line_id: uuid.UUID | None = None
    requires_note: bool = Field(default=False, description="是否缺差异说明")


class SalesValidationResponse(BaseModel):
    plan_id: uuid.UUID
    blocked: bool
    issues: list[SalesValidationIssue]


# ── 结账库存快照（M3） ──────────────────────────────────────────────────


def _validate_month(value: Any) -> str:
    cleaned = _strip_required(value, "计划月份")
    if not _MONTH_RE.match(cleaned):
        raise ValueError("计划月份格式须为 YYYY-MM")
    return cleaned


class StockSnapshotCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plan_month: str = Field(..., max_length=7, description="计划月份 YYYY-MM")
    product_id: uuid.UUID = Field(..., description="产品档案")
    standard: str | None = Field(default=None, max_length=32, description="标准（缺省取产品档案标准）")
    closing_stock_kg: Decimal = Field(..., ge=0, description="上月末结账库存 KG")
    remark: str | None = Field(default=None, description="备注")

    @field_validator("plan_month", mode="before")
    @classmethod
    def _month(cls, value: Any) -> str:
        return _validate_month(value)

    @field_validator("standard", "remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class StockSnapshotUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    closing_stock_kg: Decimal | None = Field(default=None, ge=0, description="上月末结账库存 KG")
    remark: str | None = Field(default=None, description="备注")

    @field_validator("remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class StockSnapshotResponse(_Timestamps):
    id: uuid.UUID
    plan_month: str
    product_id: uuid.UUID
    product_code: str
    product_name: str
    standard: str
    closing_stock_kg: Decimal
    source: str
    import_batch_id: str | None = None
    remark: str | None = None


# ── 导入（M3） ──────────────────────────────────────────────────────────


class ImportErrorRow(BaseModel):
    row_num: int
    message: str
    raw_fields: dict[str, Any] | None = None


class ShipmentImportRow(BaseModel):
    row_num: int
    shipment_no: str
    customer_name: str
    product_name: str
    standard: str
    quantity: Decimal
    unit: str
    shipped_qty_kg: Decimal
    shipped_date: date
    batch_no: str | None = None


class InvoiceImportRow(BaseModel):
    row_num: int
    invoice_no: str
    customer_name: str
    product_name: str
    standard: str
    quantity: Decimal
    unit: str
    invoiced_qty_kg: Decimal
    invoice_date: date


class StockSnapshotImportRow(BaseModel):
    row_num: int
    plan_month: str
    product_name: str
    standard: str
    quantity: Decimal
    unit: str
    closing_stock_kg: Decimal
    remark: str | None = None


class SalesLineImportRow(BaseModel):
    row_num: int
    product_name: str
    standard: str
    customer_name: str
    salesperson_name: str
    quantity: Decimal
    unit: str
    planned_qty_kg: Decimal
    remark: str | None = None


class SalesLineImportPreviewResponse(BaseModel):
    import_type: str = Field(default="sales-lines")
    total_count: int
    valid_count: int
    error_count: int
    records: list[SalesLineImportRow]
    errors: list[ImportErrorRow]


class ShipmentImportPreviewResponse(BaseModel):
    import_type: str = Field(default="shipments")
    total_count: int
    valid_count: int
    error_count: int
    records: list[ShipmentImportRow]
    errors: list[ImportErrorRow]


class InvoiceImportPreviewResponse(BaseModel):
    import_type: str = Field(default="invoices")
    total_count: int
    valid_count: int
    error_count: int
    records: list[InvoiceImportRow]
    errors: list[ImportErrorRow]


class StockSnapshotImportPreviewResponse(BaseModel):
    import_type: str = Field(default="stock-snapshots")
    total_count: int
    valid_count: int
    error_count: int
    records: list[StockSnapshotImportRow]
    errors: list[ImportErrorRow]


class SalesPlanImportIssue(BaseModel):
    row_num: int | None = None
    message: str


class SalesPlanImportInspectResponse(BaseModel):
    file_name: str | None = None
    plan_no: str
    plan_month: str
    remark: str | None = None
    valid_line_count: int = 0
    summary_row_count: int = 0
    skipped_rows: int = 0
    new_customers: list[str] = Field(default_factory=list)
    new_salespeople: list[str] = Field(default_factory=list)
    new_products: list[str] = Field(default_factory=list)
    issues: list[SalesPlanImportIssue] = Field(default_factory=list)


class SalesPlanImportResultResponse(BaseModel):
    file_name: str | None = None
    imported_lines: int = 0
    imported_summaries: int = 0
    created_customers: int = 0
    created_salespeople: int = 0
    created_products: int = 0
    created_snapshots: int = 0
    issues: list[SalesPlanImportIssue] = Field(default_factory=list)


class SalesImportResultResponse(BaseModel):
    import_type: str
    import_batch_id: str
    imported: int
    total_count: int


class SalesImportUndoResponse(BaseModel):
    batch_id: str
    deleted: int
    shipment_deleted: int
    invoice_deleted: int
    snapshot_deleted: int
    line_deleted: int = 0


# ── 缺口清单（M3） ──────────────────────────────────────────────────────


class GapAffectedCustomer(BaseModel):
    customer_id: uuid.UUID
    customer_name: str
    planned_qty_kg: Decimal
    external_qty_kg: Decimal


class SalesGapItemResponse(_Timestamps):
    id: uuid.UUID
    sales_plan_id: uuid.UUID
    plan_no: str
    plan_month: str
    product_id: uuid.UUID
    product_code: str
    product_name: str
    standard: str
    gap_qty_kg: Decimal
    affected_customers: list[GapAffectedCustomer] = Field(default_factory=list)
    status: GapStatus
    pushed_at: datetime | None = None
    resolved_at: datetime | None = None


# ── 分析（M3） ──────────────────────────────────────────────────────────


class PlanAccuracyRow(BaseModel):
    product_id: uuid.UUID
    product_code: str
    product_name: str
    standard: str
    planned_qty_kg: Decimal
    actual_qty_kg: Decimal
    achievement_rate: Decimal | None = None


class PlanAccuracyResponse(BaseModel):
    plan_month: str | None = None
    rows: list[PlanAccuracyRow]


class CustomerTypeStructureRow(BaseModel):
    customer_type: str
    qty_kg: Decimal
    ratio: Decimal | None = None


class CustomerStructureRow(BaseModel):
    customer_id: uuid.UUID
    customer_name: str
    qty_kg: Decimal
    ratio: Decimal | None = None


class SalespersonStructureRow(BaseModel):
    salesperson_id: uuid.UUID
    salesperson_name: str
    qty_kg: Decimal
    ratio: Decimal | None = None


class CustomerStructureResponse(BaseModel):
    plan_month: str | None = None
    total_qty_kg: Decimal
    by_customer_type: list[CustomerTypeStructureRow]
    by_customer: list[CustomerStructureRow]
    by_salesperson: list[SalespersonStructureRow]


class CapacityUtilizationRow(BaseModel):
    product_id: uuid.UUID
    product_code: str
    product_name: str
    closing_stock_kg: Decimal
    capacity_qty_kg: Decimal
    sales_qty_kg: Decimal
    gap_qty_kg: Decimal
    utilization_rate: Decimal | None = None


class CapacityUtilizationResponse(BaseModel):
    plan_month: str | None = None
    rows: list[CapacityUtilizationRow]


class DeliveryAchievementRow(BaseModel):
    plan_id: uuid.UUID
    plan_no: str
    plan_month: str
    scheduled_lines: int = 0
    fulfilled_lines: int = 0
    overdue_lines: int = 0
    pending_schedule_lines: int = 0
    achievement_rate: Decimal | None = None


class DeliveryChangeReasonRow(BaseModel):
    reason: str
    count: int


class DeliveryAchievementResponse(BaseModel):
    """交期达成率：只统计已排定交期的明细行，待排产行单列不进分母。"""

    plan_month: str | None = None
    scheduled_lines: int = 0
    fulfilled_lines: int = 0
    overdue_lines: int = 0
    pending_schedule_lines: int = 0
    achievement_rate: Decimal | None = None
    change_count: int = 0
    change_reasons: list[DeliveryChangeReasonRow]
    rows: list[DeliveryAchievementRow]
