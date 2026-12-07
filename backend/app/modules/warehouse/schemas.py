"""Warehouse request and response schemas live here."""

from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.platform.integrations.feishu.utils import (
    normalize_app_token,
)


def _clean_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


def _strip_text(value: str | None) -> str | None:
    if isinstance(value, str):
        return value.strip()
    return value


class RawMaterialResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    source_id: str | None = None
    code: str
    name: str
    spec: str | None = None
    unit: str | None = None
    available: float
    safety: float
    last_month: float
    two_months_ago: float
    today_balance: float
    front_stock: float
    this_month_use: float
    warning: str | None = None
    product_line: str | None = None
    erp_no: str | None = None
    delivery: str | None = None
    remark: str | None = None
    source: str | None = None
    import_key: str
    last_synced_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class PackagingMaterialResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    source_id: str | None = None
    code: str
    name: str
    spec: str | None = None
    batch: str | None = None
    available: float
    safety: float
    last_month: float
    two_months_ago: float
    today_balance: float
    front_stock: float
    this_month_use: float
    warning: str | None = None
    product_line: str | None = None
    erp_no: str | None = None
    delivery: str | None = None
    remark: str | None = None
    source: str | None = None
    import_key: str
    last_synced_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ProductInventoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    source_id: str | None = None
    name: str
    spec: str | None = None
    order_quantity: float
    pending_quantity: float
    qualified_quantity: float
    subtotal_quantity: float
    remaining_quantity: float
    unit: str | None = None
    remark: str | None = None
    source: str | None = None
    import_key: str
    last_synced_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class RawMaterialListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[RawMaterialResponse]
    meta: dict[str, int] | None = None


class PackagingMaterialListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[PackagingMaterialResponse]
    meta: dict[str, int] | None = None


class ProductInventoryListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[ProductInventoryResponse]
    meta: dict[str, int] | None = None


WarehouseFeishuBusinessDomain = Literal["finished_product", "materials_packaging", "hardware"]


WAREHOUSE_FEISHU_DOMAIN_LABELS: dict[str, str] = {
    "finished_product": "成品",
    "materials_packaging": "原辅料及包材",
    "hardware": "五金",
}


class WarehouseFeishuConfigBase(BaseModel):
    config_name: str = Field(default="仓储飞书配置", max_length=128)
    app_id: str = Field(..., max_length=128)
    finished_product_app_token: str | None = Field(default=None, max_length=128)
    materials_packaging_app_token: str | None = Field(default=None, max_length=128)
    hardware_app_token: str | None = Field(default=None, max_length=128)
    is_active: bool = True
    remark: str | None = None

    @field_validator("config_name", "app_id", mode="before")
    @classmethod
    def normalize_required_text(cls, value: str | None) -> str | None:
        return _strip_text(value)

    @field_validator(
        "finished_product_app_token",
        "materials_packaging_app_token",
        "hardware_app_token",
        mode="before",
    )
    @classmethod
    def normalize_bitable_app_token(cls, value: str | None) -> str | None:
        return normalize_app_token(value)


class WarehouseFeishuConfigUpsert(WarehouseFeishuConfigBase):
    app_secret: str | None = Field(default=None, max_length=500)

    @field_validator("app_secret", mode="before")
    @classmethod
    def normalize_app_secret(cls, value: str | None) -> str | None:
        return _clean_text(value)


class WarehouseFeishuConfigResponse(WarehouseFeishuConfigBase):
    model_config = ConfigDict(from_attributes=True)

    id: UUID | None = None
    app_secret_configured: bool = False
    app_secret_masked: str = ""
    bitable_app_token: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class WarehouseFeishuConfigApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: WarehouseFeishuConfigResponse
    meta: dict[str, int] | None = None


class WarehouseFeishuTableResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID | None = None
    business_domain: str
    app_token: str
    table_id: str
    name: str
    revision: int | None = None
    last_discovered_at: datetime | None = None
    last_event_at: datetime | None = None
    is_enabled: bool = False
    field_count: int = 0
    record_count: int = 0
    last_synced_at: datetime | None = None
    sync_status: str | None = None
    sync_error: str | None = None


class WarehouseFeishuTableListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[WarehouseFeishuTableResponse]
    meta: dict[str, int] | None = None


class WarehouseFeishuFieldResponse(BaseModel):
    field_id: str
    field_name: str
    type: int | None = None
    property: dict[str, Any] | None = None


class WarehouseFeishuRawRecordResponse(BaseModel):
    record_id: str
    fields: dict[str, Any]
    created_time: int | None = None
    last_modified_time: int | None = None


class WarehouseFeishuRawRecordData(BaseModel):
    table: WarehouseFeishuTableResponse | None = None
    fields: list[WarehouseFeishuFieldResponse]
    records: list[WarehouseFeishuRawRecordResponse]
    page: int = 1
    page_size: int = 50
    total: int | None = None


class WarehouseFeishuRawRecordApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: WarehouseFeishuRawRecordData
    meta: dict[str, int] | None = None


class WarehouseFeishuWsStatus(BaseModel):
    enabled: bool
    connected: bool
    app_id: str | None = None
    app_tokens: dict[str, str] = Field(default_factory=dict)
    last_started_at: datetime | None = None
    last_error: str | None = None


class WarehouseFeishuTableEnablePayload(BaseModel):
    is_enabled: bool


class WarehouseFeishuTableBatchEnablePayload(BaseModel):
    table_ids: list[UUID]
    is_enabled: bool


class WarehouseFeishuTableEnableApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: WarehouseFeishuTableResponse
    meta: dict[str, int] | None = None


class WarehouseFeishuTableBatchEnableApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[WarehouseFeishuTableResponse]
    meta: dict[str, int] | None = None


class WarehouseFeishuTableSyncResult(BaseModel):
    table: WarehouseFeishuTableResponse
    field_count: int
    record_count: int


class WarehouseFeishuTableSyncApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: WarehouseFeishuTableSyncResult
    meta: dict[str, int] | None = None


class WarehouseFeishuWsStatusApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: WarehouseFeishuWsStatus
    meta: dict[str, int] | None = None


class WarehouseFeishuConnectivityStep(BaseModel):
    name: str
    status: str
    message: str


class WarehouseFeishuConnectivityResult(BaseModel):
    ok: bool
    steps: list[WarehouseFeishuConnectivityStep]


class WarehouseFeishuConnectivityApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: WarehouseFeishuConnectivityResult
    meta: dict[str, int] | None = None


TankerMaterialMatchMode = Literal["exact", "contains"]


class TankerMaterialRuleUpsert(BaseModel):
    """槽车物料规则新增/修改入参。"""

    material_name: str = Field(..., max_length=255)
    match_mode: TankerMaterialMatchMode = "exact"
    aliases: list[str] = Field(default_factory=list)
    is_active: bool = True
    remark: str | None = None

    @field_validator("material_name", mode="before")
    @classmethod
    def normalize_material_name(cls, value: str | None) -> str | None:
        return _strip_text(value)

    @field_validator("aliases", mode="before")
    @classmethod
    def normalize_aliases(cls, value: list[str] | None) -> list[str]:
        if not value:
            return []
        cleaned: list[str] = []
        for item in value:
            text_value = _strip_text(item)
            if text_value:
                cleaned.append(text_value)
        return cleaned

    @field_validator("remark", mode="before")
    @classmethod
    def normalize_remark(cls, value: str | None) -> str | None:
        return _clean_text(value)


class TankerMaterialRuleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    material_name: str
    match_mode: str
    aliases: list[str] = Field(default_factory=list)
    is_active: bool = True
    remark: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None

    @field_validator("aliases", mode="before")
    @classmethod
    def coerce_aliases(cls, value: list[str] | None) -> list[str]:
        return value or []


class TankerMaterialRuleListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[TankerMaterialRuleResponse]
    meta: dict[str, int] | None = None


class TankerMaterialRuleApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: TankerMaterialRuleResponse
    meta: dict[str, int] | None = None


# ── 供应商报告单识别 ──────────────────────────────────────────────────


class SupplierReportExtractionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    file_name: str
    file_mime_type: str | None = None
    job_id: UUID | None = None
    status: str
    extracted_data: dict[str, Any] | None = None
    confirmed_data: dict[str, Any] | None = None
    excel_write_status: str | None = None
    excel_row_ref: str | None = None
    error_message: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class SupplierReportExtractionApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: SupplierReportExtractionResponse
    meta: dict[str, int] | None = None


class SupplierReportExtractionListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[SupplierReportExtractionResponse]
    meta: dict[str, int] | None = None


class SupplierReportConfirmPayload(BaseModel):
    """人工校对后的字段（与识别 Schema 同结构）。"""

    material_name: str | None = None
    material_code: str | None = None
    supplier_name: str | None = None
    supplier_batch_no: str | None = None
    spec: str | None = None
    quantity: float | None = None
    unit: str | None = None
    production_date: str | None = None
    expiry_date: str | None = None
    confidence: float = 0.0


# ── 入库台账 / 槽车台账 / 同步日志 ──────────────────────────────────


class InboundRecordResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    internal_batch_no: str
    material_code: str | None = None
    material_name: str
    spec: str | None = None
    supplier_name: str | None = None
    producer_name: str | None = None
    supplier_batch_no: str | None = None
    quantity: float | None = None
    batch_balance: float | None = None
    unit: str | None = None
    warehouse_location: str | None = None
    material_attribute: str | None = None
    belongs_to: str | None = None
    quality_status: str | None = None
    inbound_date: date | None = None
    production_date: date | None = None
    expiry_date: date | None = None
    retest_date: date | None = None
    operator_name: str | None = None
    workshop_code: str | None = None
    feishu_record_id: str | None = None
    source_table_id: str | None = None
    status: str
    remark: str | None = None
    last_synced_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class TankerInboundRecordResponse(InboundRecordResponse):
    vehicle_no: str | None = None
    tank_no: str | None = None
    gross_weight: float | None = None
    tare_weight: float | None = None
    net_weight: float | None = None
    matched_rule_name: str | None = None


class InboundRecordListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[InboundRecordResponse]
    meta: dict[str, int] | None = None


class TankerRecordListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[TankerInboundRecordResponse]
    meta: dict[str, int] | None = None


class InboundSyncLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    direction: str
    trigger_type: str
    status: str
    total_count: int
    inserted_count: int
    updated_count: int
    tanker_count: int
    skipped_count: int
    error_message: str | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None


class InboundSyncLogApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: InboundSyncLogResponse
    meta: dict[str, int] | None = None


class InboundSyncLogListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[InboundSyncLogResponse]
    meta: dict[str, int] | None = None


class ExcelWriteResultResponse(BaseModel):
    row_number: int
    updated_fields: list[str] = Field(default_factory=list)
    skipped_fields: list[str] = Field(default_factory=list)
    backup_path: str | None = None
    extraction: SupplierReportExtractionResponse


class ExcelWriteApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: ExcelWriteResultResponse
    meta: dict[str, int] | None = None


class ExcelWriteRequest(BaseModel):
    row_key: str | None = Field(default=None, max_length=128, description="按行唯一键定位已有行")


class InboundSyncTriggerResponse(BaseModel):
    job_id: UUID
    direction: str
    message: str = "同步任务已提交"


class InboundSyncTriggerApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: InboundSyncTriggerResponse
    meta: dict[str, int] | None = None


# ── 物料档案（物料主数据）─────────────────────────────────────────────

MaterialSource = Literal["manual", "ocr"]


class MaterialMasterUpsert(BaseModel):
    """物料档案新增/修改入参。"""

    material_code: str | None = Field(default=None, max_length=64)
    name: str = Field(..., max_length=255)
    spec: str | None = Field(default=None, max_length=255)
    unit: str | None = Field(default=None, max_length=32)
    supplier_name: str | None = Field(default=None, max_length=255)
    producer_name: str | None = Field(default=None, max_length=255)
    material_attribute: str | None = Field(default=None, max_length=128)
    belongs_to: str | None = Field(default=None, max_length=64)
    source: MaterialSource = "manual"
    is_active: bool = True
    remark: str | None = None

    @field_validator("name", mode="before")
    @classmethod
    def normalize_name(cls, value: str | None) -> str:
        cleaned = _strip_text(value)
        if not cleaned:
            raise ValueError("物料名称不能为空")
        return cleaned

    @field_validator(
        "material_code",
        "spec",
        "unit",
        "supplier_name",
        "producer_name",
        "material_attribute",
        "belongs_to",
        "remark",
        mode="before",
    )
    @classmethod
    def normalize_optional_text(cls, value: str | None) -> str | None:
        return _clean_text(value)


class MaterialMasterResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    material_code: str | None = None
    name: str
    spec: str | None = None
    unit: str | None = None
    supplier_name: str | None = None
    producer_name: str | None = None
    material_attribute: str | None = None
    belongs_to: str | None = None
    source: str
    is_active: bool
    remark: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class MaterialMasterListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[MaterialMasterResponse]
    meta: dict[str, int] | None = None


class MaterialMasterApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: MaterialMasterResponse
    meta: dict[str, int] | None = None


class MaterialOcrResultPayload(BaseModel):
    """物料档案 OCR 预填字段（只用于表单回填，不直接落库）。"""

    name: str | None = None
    material_code: str | None = None
    spec: str | None = None
    unit: str | None = None
    supplier_name: str | None = None
    producer_name: str | None = None
    material_attribute: str | None = None
    confidence: float = 0.0

    @field_validator(
        "name",
        "material_code",
        "spec",
        "unit",
        "supplier_name",
        "producer_name",
        "material_attribute",
        mode="before",
    )
    @classmethod
    def clean_text(cls, value: Any) -> str | None:
        return _clean_text(value)

    @field_validator("confidence", mode="before")
    @classmethod
    def clean_confidence(cls, value: Any) -> float:
        try:
            number = float(value)
        except (TypeError, ValueError):
            return 0.0
        if number > 1:
            number = number / 100 if number <= 100 else 1.0
        return round(max(0.0, min(1.0, number)), 4)


class MaterialOcrJobState(BaseModel):
    job_id: str
    status: Literal["running", "done", "failed"]
    result: MaterialOcrResultPayload | None = None
    error: str | None = None


class MaterialOcrJobStateApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: MaterialOcrJobState
    meta: dict[str, int] | None = None
