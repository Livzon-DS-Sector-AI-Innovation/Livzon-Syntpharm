"""Environment module Pydantic request/response schemas."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.shared.schemas import PaginationMeta

ReportType = Literal["gas", "water", "ldar"]
RecordStatus = Literal["pending_review", "confirmed", "voided"]
ValueType = Literal["measured", "converted", "rate"]
DictType = Literal["outlet", "test_item", "waste_name", "workshop"]
WasteStatus = Literal["pending", "confirmed", "voided"]
WasteSource = Literal["auto", "manual"]
CarbonStatus = Literal["not_due", "reminded_30d", "reminded_15d", "replaced", "overdue", "voided"]
MonitoringType = Literal["gas", "water"]


class VoidRequest(BaseModel):
    void_reason: str = Field(..., min_length=1, max_length=500, description="作废原因（必填）")


class ActionMessageData(BaseModel):
    message: str
    affected: int = 0


class ActionMessageResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: ActionMessageData


# ── 概览 ──────────────────────────────────────────────────────────────────────


class EnvironmentOverviewData(BaseModel):
    gas_pending_review: int = 0
    gas_confirmed_total: int = 0
    water_pending_review: int = 0
    water_confirmed_total: int = 0
    ldar_pending_review: int = 0
    waste_pending_count: int = 0
    waste_duplicate_count: int = 0
    carbon_due_30d_count: int = 0
    carbon_overdue_count: int = 0
    plan_year: int
    plan_total_items: int = 0
    plan_completed_items: int = 0
    plan_completion_rate: float = 0.0
    can_view_reports: bool = False
    can_view_waste: bool = False
    can_view_carbon: bool = False
    can_view_plan: bool = False


class EnvironmentOverviewResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: EnvironmentOverviewData


# ── 报告上传批次与原件 ──────────────────────────────────────────────────────────


class ReportDocumentItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    batch_id: UUID
    report_type: str
    file_name: str
    file_size: int
    file_sha256: str
    mime_type: str
    parse_status: str
    parse_error: str | None = None
    parse_channel: str | None = None
    is_duplicate_file: bool = False
    extracted_count: int = 0
    created_at: datetime


class ReportBatchItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    report_type: str
    total_files: int
    processed_files: int
    failed_files: int
    status: str
    job_id: UUID | None = None
    error_message: str | None = None
    created_at: datetime
    updated_at: datetime
    documents: list[ReportDocumentItem] = Field(default_factory=list)


class ReportBatchResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: ReportBatchItem


class ReportBatchListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[ReportBatchItem]
    meta: PaginationMeta | None = None


# ── 废气 / 废水检测记录 ────────────────────────────────────────────────────────


class MonitoringRecordItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    document_id: UUID | None = None
    document_file_name: str | None = None
    outlet_name: str
    standard_outlet_name: str
    test_date: date | None = None
    report_year: int | None = None
    report_month: int | None = None
    report_no: str | None = None
    item_name: str
    standard_item_name: str
    raw_value: str | None = None
    numeric_value: Decimal | None = None
    is_below_detection: bool = False
    detection_limit: Decimal | None = None
    value_type: str = "measured"
    unit: str | None = None
    remark: str | None = None
    status: str
    missing_fields: list[str] = Field(default_factory=list)
    void_reason: str | None = None
    voided_by: UUID | None = None
    voided_by_name: str | None = None
    voided_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class MonitoringRecordUpdate(BaseModel):
    outlet_name: str | None = Field(default=None, max_length=200)
    test_date: date | None = None
    report_no: str | None = Field(default=None, max_length=128)
    item_name: str | None = Field(default=None, max_length=200)
    raw_value: str | None = Field(default=None, max_length=128)
    numeric_value: Decimal | None = None
    is_below_detection: bool | None = None
    detection_limit: Decimal | None = None
    value_type: ValueType | None = None
    unit: str | None = Field(default=None, max_length=64)
    remark: str | None = None


class MonitoringRecordResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: MonitoringRecordItem


class MonitoringRecordListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[MonitoringRecordItem]
    meta: PaginationMeta


class BatchConfirmRequest(BaseModel):
    ids: list[UUID] = Field(..., min_length=1, max_length=200)


class BatchConfirmData(BaseModel):
    confirmed_ids: list[UUID] = Field(default_factory=list)
    skipped_items: list[dict[str, str]] = Field(default_factory=list)


class BatchConfirmResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: BatchConfirmData


# ── 非甲烷总烃汇总 ─────────────────────────────────────────────────────────────


class NmhcDetailPoint(BaseModel):
    record_id: UUID
    test_date: date
    raw_value: str | None = None
    numeric_value: Decimal | None = None
    is_below_detection: bool = False
    detection_limit: Decimal | None = None
    unit: str | None = None
    report_no: str | None = None


class NmhcMonthPoint(BaseModel):
    month: int
    value: float | None = None
    has_below_detection: bool = False
    record_count: int = 0
    details: list[NmhcDetailPoint] = Field(default_factory=list)


class NmhcSummaryData(BaseModel):
    year: int
    outlet_name: str | None = None
    available_outlets: list[str] = Field(default_factory=list)
    available_years: list[int] = Field(default_factory=list)
    unit: str = "mg/m³"
    months: list[NmhcMonthPoint] = Field(default_factory=list)
    details: list[MonitoringRecordItem] = Field(default_factory=list)


class NmhcSummaryResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: NmhcSummaryData


# ── LDAR 季度台账 ─────────────────────────────────────────────────────────────


class LdarRecordItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    document_id: UUID | None = None
    document_file_name: str | None = None
    year: int
    quarter: int
    report_no: str | None = None
    component_counts: dict[str, int] = Field(default_factory=dict)
    total_components: int = 0
    leak_rate: Decimal | None = None
    pre_repair_emission_kg: Decimal | None = None
    post_repair_emission_kg: Decimal | None = None
    voc_generation_kg: Decimal | None = None
    calculation_status: str
    remark: str | None = None
    status: str
    missing_fields: list[str] = Field(default_factory=list)
    void_reason: str | None = None
    voided_by: UUID | None = None
    voided_by_name: str | None = None
    voided_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class LdarRecordUpdate(BaseModel):
    year: int | None = Field(default=None, ge=2000, le=2100)
    quarter: int | None = Field(default=None, ge=1, le=4)
    report_no: str | None = Field(default=None, max_length=128)
    component_counts: dict[str, int] | None = None
    leak_rate: Decimal | None = Field(default=None, ge=0)
    pre_repair_emission_kg: Decimal | None = Field(default=None, ge=0)
    post_repair_emission_kg: Decimal | None = Field(default=None, ge=0)
    remark: str | None = None


class LdarRecordResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: LdarRecordItem


class LdarRecordListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[LdarRecordItem]
    meta: PaginationMeta


# ── 统一别名标准字典 ───────────────────────────────────────────────────────────


class DictionaryAliasItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    dict_type: str
    alias_name: str
    standard_name: str
    standard_code: str | None = None
    is_active: bool = True
    remark: str | None = None
    created_at: datetime
    updated_at: datetime


class DictionaryAliasCreate(BaseModel):
    dict_type: DictType
    alias_name: str = Field(..., min_length=1, max_length=200)
    standard_name: str = Field(..., min_length=1, max_length=200)
    standard_code: str | None = Field(default=None, max_length=64)
    is_active: bool = True
    remark: str | None = None


class DictionaryAliasUpdate(BaseModel):
    alias_name: str | None = Field(default=None, min_length=1, max_length=200)
    standard_name: str | None = Field(default=None, min_length=1, max_length=200)
    standard_code: str | None = Field(default=None, max_length=64)
    is_active: bool | None = None
    remark: str | None = None


class DictionaryAliasResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: DictionaryAliasItem


class DictionaryAliasListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[DictionaryAliasItem]
    meta: PaginationMeta


# ── 危废入库台账 ───────────────────────────────────────────────────────────────


class HazardousWasteItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    inbound_date: date
    workshop_code: str | None = None
    workshop_name: str | None = None
    standard_waste_name: str | None = None
    raw_waste_name: str | None = None
    raw_message: str | None = None
    weight_kg: Decimal | None = None
    unit: str = "kg"
    source: str
    status: str
    is_possible_duplicate: bool = False
    feishu_message_id: str | None = None
    feishu_record_id: str | None = None
    sync_status: str
    sync_error: str | None = None
    last_synced_at: datetime | None = None
    remark: str | None = None
    void_reason: str | None = None
    voided_by: UUID | None = None
    voided_by_name: str | None = None
    voided_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class HazardousWasteCreate(BaseModel):
    inbound_date: date
    workshop_code: str | None = Field(default=None, max_length=64)
    workshop_name: str | None = Field(default=None, max_length=128)
    standard_waste_name: str = Field(..., min_length=1, max_length=200)
    weight_kg: Decimal = Field(..., gt=0)
    unit: str = Field(default="kg", max_length=32)
    remark: str | None = None


class HazardousWasteUpdate(BaseModel):
    inbound_date: date | None = None
    workshop_code: str | None = Field(default=None, max_length=64)
    workshop_name: str | None = Field(default=None, max_length=128)
    standard_waste_name: str | None = Field(default=None, max_length=200)
    raw_waste_name: str | None = Field(default=None, max_length=200)
    weight_kg: Decimal | None = Field(default=None, gt=0)
    unit: str | None = Field(default=None, max_length=32)
    remark: str | None = None


class HazardousWasteResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: HazardousWasteItem


class HazardousWasteListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[HazardousWasteItem]
    meta: PaginationMeta


class WasteSyncStatusData(BaseModel):
    feishu_configured: bool = False
    ws_enabled: bool = False
    ws_connected: bool = False
    chat_configured: bool = False
    bitable_configured: bool = False
    last_synced_at: datetime | None = None
    pending_push_count: int = 0
    failed_sync_count: int = 0
    deleted_review_count: int = 0


class WasteSyncStatusResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: WasteSyncStatusData


class WasteSyncTriggerResultData(BaseModel):
    messages_scanned: int = 0
    messages_created: int = 0
    bitable_pulled: int = 0
    bitable_pushed: int = 0
    errors: list[str] = Field(default_factory=list)


class WasteSyncTriggerResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: WasteSyncTriggerResultData


# ── 活性炭换炭台账 ─────────────────────────────────────────────────────────────


class ActivatedCarbonItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    workshop_code: str
    workshop_name: str
    facility_name: str
    last_replaced_date: date
    cycle_days: int
    next_due_date: date
    days_remaining: int | None = None
    owner_user_id: UUID | None = None
    owner_name: str | None = None
    owner_avatar_thumb: str | None = None
    owner_avatar_url: str | None = None
    status: str
    remark: str | None = None
    void_reason: str | None = None
    voided_by: UUID | None = None
    voided_by_name: str | None = None
    voided_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class ActivatedCarbonCreate(BaseModel):
    workshop_code: str = Field(..., min_length=1, max_length=64)
    workshop_name: str = Field(..., min_length=1, max_length=128)
    facility_name: str = Field(..., min_length=1, max_length=200)
    last_replaced_date: date
    cycle_days: int = Field(default=90, ge=1, le=3650)
    next_due_date: date | None = None
    owner_user_id: UUID | None = None
    owner_name: str | None = Field(default=None, max_length=64)
    remark: str | None = None


class ActivatedCarbonUpdate(BaseModel):
    workshop_code: str | None = Field(default=None, min_length=1, max_length=64)
    workshop_name: str | None = Field(default=None, min_length=1, max_length=128)
    facility_name: str | None = Field(default=None, min_length=1, max_length=200)
    last_replaced_date: date | None = None
    cycle_days: int | None = Field(default=None, ge=1, le=3650)
    next_due_date: date | None = None
    owner_user_id: UUID | None = None
    owner_name: str | None = Field(default=None, max_length=64)
    remark: str | None = None


class ActivatedCarbonReplaceRequest(BaseModel):
    replaced_date: date
    cycle_days: int | None = Field(default=None, ge=1, le=3650)
    next_due_date: date | None = None
    remark: str | None = None


class ActivatedCarbonHistoryItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    record_id: UUID
    replaced_date: date
    previous_due_date: date | None = None
    new_due_date: date
    cycle_days: int
    operator_id: UUID | None = None
    operator_name: str | None = None
    remark: str | None = None
    created_at: datetime


class ActivatedCarbonReminderLogItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    record_id: UUID
    next_due_date: date
    reminder_stage: str
    recipient_user_id: UUID | None = None
    send_status: str
    error_message: str | None = None
    sent_at: datetime


class ActivatedCarbonResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: ActivatedCarbonItem


class ActivatedCarbonListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[ActivatedCarbonItem]
    meta: PaginationMeta


class ActivatedCarbonHistoryListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[ActivatedCarbonHistoryItem]


class CarbonReminderRunData(BaseModel):
    scanned: int = 0
    reminded_30d: int = 0
    reminded_15d: int = 0
    marked_overdue: int = 0
    skipped: int = 0
    failed: int = 0


class CarbonReminderRunResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: CarbonReminderRunData


# ── 自行监测计划与完成情况 ─────────────────────────────────────────────────────


class MonitoringPlanMeta(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    year: int
    version: int
    is_active: bool
    file_name: str | None = None
    uploaded_by: UUID | None = None
    uploaded_by_name: str | None = None
    created_at: datetime
    item_count: int = 0


class MonitoringPlanItemStatus(BaseModel):
    item_id: UUID
    monitoring_type: str
    outlet_name: str
    standard_outlet_name: str
    item_name: str
    standard_item_name: str
    planned_month: int
    completed: bool
    matched_test_date: date | None = None
    matched_raw_value: str | None = None
    matched_unit: str | None = None
    matched_record_id: UUID | None = None


class MonitoringPlanMatrixData(BaseModel):
    year: int
    plan: MonitoringPlanMeta | None = None
    available_years: list[int] = Field(default_factory=list)
    available_outlets: list[str] = Field(default_factory=list)
    total_items: int = 0
    completed_items: int = 0
    pending_items: int = 0
    completion_rate: float = 0.0
    items: list[MonitoringPlanItemStatus] = Field(default_factory=list)


class MonitoringPlanMatrixResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: MonitoringPlanMatrixData


class MonitoringPlanUploadResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: MonitoringPlanMeta


class MonitoringPlanMetaListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[MonitoringPlanMeta]


class EnvironmentFilterMeta(BaseModel):
    outlets: list[str] = Field(default_factory=list)
    items: list[str] = Field(default_factory=list)
    years: list[int] = Field(default_factory=list)


class EnvironmentFilterMetaResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: EnvironmentFilterMeta


class RawJsonPayload(BaseModel):
    """辅助占位，保留扩展。"""

    payload: dict[str, Any] = Field(default_factory=dict)
