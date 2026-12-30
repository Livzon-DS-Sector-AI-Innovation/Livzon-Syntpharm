"""QC 设备台账 Pydantic v2 请求与具体响应信封模型."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.quality.qc_equipment.models import QcEquipmentStatus
from app.shared.schemas import PaginationMeta

CalibrationType = Literal["external", "internal"]
CalibrationDueState = Literal["overdue", "due_soon", "normal", "not_required", "unset"]
PlannedState = Literal["none", "scheduled", "plan_overdue"]
RecipientScopeType = Literal["team", "global_engineering"]
RecipientCalType = Literal["all", "external", "internal"]
RecipientRoleTag = Literal["qc_owner", "engineering_calibrator"]
ExportMode = Literal["ledger", "due_external", "due_internal"]

# 所有可供用户自定义的显示列 key（与前端 columnDefs.ts 一一对应）
ALL_LEDGER_COLUMNS: tuple[str, ...] = (
    "equipment_code",
    "name",
    "status",
    "team_name",
    "location_name",
    "owner_name",
    "manufacturer",
    "model_spec",
    "serial_no",
    "asset_no",
    "commissioning_date",
    "need_ext_calibration",
    "is_ext_physical_send",
    "ext_cal_cycle_months",
    "last_ext_cal_date",
    "next_ext_cal_date",
    "ext_due_state",
    "ext_cal_agency",
    "ext_cal_basis",
    "ext_cal_params",
    "ext_planned_cal_date",
    "need_int_calibration",
    "int_cal_cycle_months",
    "last_int_cal_date",
    "next_int_cal_date",
    "int_due_state",
    "int_cal_basis",
    "int_cal_params",
    "int_planned_cal_date",
    "remarks",
)


def _strip_optional(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


# ── 设备主数据请求与展示模型 ──────────────────────────────────────────


class QcEquipmentBaseInput(BaseModel):
    equipment_code: str = Field(..., min_length=1, max_length=100, description="设备编号")
    name: str = Field(..., min_length=1, max_length=200, description="设备名称")
    manufacturer: str | None = Field(default=None, max_length=200)
    model_spec: str | None = Field(default=None, max_length=255)
    serial_no: str | None = Field(default=None, max_length=128)
    asset_no: str | None = Field(default=None, max_length=100)
    commissioning_date: date | None = None

    team_dept_id: uuid.UUID | None = None
    team_name: str | None = Field(default=None, max_length=200)
    location_id: uuid.UUID | None = None
    location_name: str | None = Field(default=None, max_length=255)
    owner_user_id: uuid.UUID | None = None
    owner_name: str | None = Field(default=None, max_length=100)

    status: QcEquipmentStatus = QcEquipmentStatus.NORMAL
    remarks: str | None = None

    need_ext_calibration: bool = True
    is_ext_physical_send: bool = False
    ext_cal_cycle_months: int | None = Field(default=None, ge=1, le=240)
    last_ext_cal_date: date | None = None
    next_ext_cal_date: date | None = None
    ext_cal_agency: str | None = Field(default=None, max_length=255)
    ext_cal_basis: str | None = None
    ext_cal_params: str | None = None

    need_int_calibration: bool = False
    int_cal_cycle_months: int | None = Field(default=None, ge=1, le=240)
    last_int_cal_date: date | None = None
    next_int_cal_date: date | None = None
    int_cal_basis: str | None = None
    int_cal_params: str | None = None

    @field_validator("equipment_code", "name", mode="before")
    @classmethod
    def _strip_required(cls, v: str) -> str:
        if isinstance(v, str):
            return v.strip()
        return v

    @field_validator(
        "manufacturer",
        "model_spec",
        "serial_no",
        "asset_no",
        "team_name",
        "location_name",
        "owner_name",
        "remarks",
        "ext_cal_agency",
        "ext_cal_basis",
        "ext_cal_params",
        "int_cal_basis",
        "int_cal_params",
        mode="before",
    )
    @classmethod
    def _strip_opt(cls, v: str | None) -> str | None:
        return _strip_optional(v)


class QcEquipmentCreate(QcEquipmentBaseInput):
    pass


class QcEquipmentUpdate(BaseModel):
    equipment_code: str | None = Field(default=None, min_length=1, max_length=100)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    manufacturer: str | None = Field(default=None, max_length=200)
    model_spec: str | None = Field(default=None, max_length=255)
    serial_no: str | None = Field(default=None, max_length=128)
    asset_no: str | None = Field(default=None, max_length=100)
    commissioning_date: date | None = None

    team_dept_id: uuid.UUID | None = None
    team_name: str | None = Field(default=None, max_length=200)
    location_id: uuid.UUID | None = None
    location_name: str | None = Field(default=None, max_length=255)
    owner_user_id: uuid.UUID | None = None
    owner_name: str | None = Field(default=None, max_length=100)

    status: QcEquipmentStatus | None = None
    remarks: str | None = None

    need_ext_calibration: bool | None = None
    is_ext_physical_send: bool | None = None
    ext_cal_cycle_months: int | None = Field(default=None, ge=1, le=240)
    last_ext_cal_date: date | None = None
    next_ext_cal_date: date | None = None
    ext_cal_agency: str | None = Field(default=None, max_length=255)
    ext_cal_basis: str | None = None
    ext_cal_params: str | None = None

    need_int_calibration: bool | None = None
    int_cal_cycle_months: int | None = Field(default=None, ge=1, le=240)
    last_int_cal_date: date | None = None
    next_int_cal_date: date | None = None
    int_cal_basis: str | None = None
    int_cal_params: str | None = None

    @field_validator("equipment_code", "name", mode="before")
    @classmethod
    def _strip_non_empty(cls, v: str | None) -> str | None:
        return _strip_optional(v)

    @field_validator(
        "manufacturer",
        "model_spec",
        "serial_no",
        "asset_no",
        "team_name",
        "location_name",
        "owner_name",
        "remarks",
        "ext_cal_agency",
        "ext_cal_basis",
        "ext_cal_params",
        "int_cal_basis",
        "int_cal_params",
        mode="before",
    )
    @classmethod
    def _strip_opt(cls, v: str | None) -> str | None:
        return _strip_optional(v)


class QcEquipmentReactivateRequest(BaseModel):
    target_status: Literal["normal", "running", "maintenance", "other"] = "normal"
    reason: str | None = Field(default=None, max_length=500)


class QcEquipmentScheduleRequest(BaseModel):
    cal_type: CalibrationType
    planned_date: date
    note: str | None = Field(default=None, max_length=500)


class QcEquipmentCalibrationRecordRequest(BaseModel):
    """受限校准结果回填（仅允许更新对应 cal_type 方向白名单校准字段，禁止触碰主数据）."""

    cal_type: CalibrationType
    last_cal_date: date | None = None
    next_cal_date: date | None = None
    cal_agency: str | None = Field(default=None, max_length=200)
    cal_basis: str | None = Field(default=None, max_length=500)
    cal_params: str | None = Field(default=None, max_length=500)


class QcEquipmentItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    equipment_code: str
    name: str
    manufacturer: str | None = None
    model_spec: str | None = None
    serial_no: str | None = None
    asset_no: str | None = None
    commissioning_date: date | None = None

    team_dept_id: uuid.UUID | None = None
    team_name: str | None = None
    location_id: uuid.UUID | None = None
    location_name: str | None = None
    owner_user_id: uuid.UUID | None = None
    owner_name: str | None = None

    status: str
    remarks: str | None = None

    need_ext_calibration: bool
    is_ext_physical_send: bool
    ext_cal_cycle_months: int | None = None
    last_ext_cal_date: date | None = None
    next_ext_cal_date: date | None = None
    ext_cal_agency: str | None = None
    ext_cal_basis: str | None = None
    ext_cal_params: str | None = None
    ext_planned_cal_date: date | None = None
    ext_planned_by_id: uuid.UUID | None = None
    ext_planned_by_name: str | None = None
    ext_planned_at: datetime | None = None
    ext_planned_note: str | None = None
    ext_last_reminded_at: datetime | None = None

    need_int_calibration: bool
    int_cal_cycle_months: int | None = None
    last_int_cal_date: date | None = None
    next_int_cal_date: date | None = None
    int_cal_basis: str | None = None
    int_cal_params: str | None = None
    int_planned_cal_date: date | None = None
    int_planned_by_id: uuid.UUID | None = None
    int_planned_by_name: str | None = None
    int_planned_at: datetime | None = None
    int_planned_note: str | None = None
    int_last_reminded_at: datetime | None = None

    # 实时计算展示字段
    ext_days_remaining: int | None = None
    ext_due_state: CalibrationDueState = "unset"
    ext_lead_days: int = 30
    ext_planned_state: PlannedState = "none"

    int_days_remaining: int | None = None
    int_due_state: CalibrationDueState = "unset"
    int_lead_days: int = 30
    int_planned_state: PlannedState = "none"

    can_edit: bool = False
    warnings: list[str] = Field(default_factory=list)

    created_at: datetime
    updated_at: datetime


class QcEquipmentStatusSummary(BaseModel):
    total_active: int = 0
    normal: int = 0
    running: int = 0
    maintenance: int = 0
    other: int = 0
    retired: int = 0


class QcEquipmentListPayload(BaseModel):
    items: list[QcEquipmentItem]
    status_summary: QcEquipmentStatusSummary


class QcEquipmentListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcEquipmentListPayload
    meta: PaginationMeta


class QcEquipmentDetailResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcEquipmentItem


class QcEquipmentActionPayload(BaseModel):
    success: bool = True
    message: str = "操作成功"


class QcEquipmentActionResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcEquipmentActionPayload


class QcEquipmentBatchDeleteRequest(BaseModel):
    equipment_ids: list[uuid.UUID] = Field(
        ...,
        min_length=1,
        max_length=200,
        description="待软删除的设备 ID 列表（单次最多 200 条）",
    )


class QcEquipmentBatchDeletePayload(BaseModel):
    deleted_count: int
    deleted_codes: list[str]
    message: str


class QcEquipmentBatchDeleteResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcEquipmentBatchDeletePayload


# ── 校准到期看板模型 ──────────────────────────────────────────────────


class QcCalibrationSideStats(BaseModel):
    overdue: int = 0
    due_soon: int = 0
    normal: int = 0
    unset: int = 0
    planned: int = 0
    plan_overdue: int = 0


class QcCalibrationDashboardItem(BaseModel):
    equipment_id: uuid.UUID
    equipment_code: str
    name: str
    status: str
    team_dept_id: uuid.UUID | None = None
    team_name: str | None = None
    location_name: str | None = None
    owner_user_id: uuid.UUID | None = None
    owner_name: str | None = None
    cal_type: CalibrationType
    is_ext_physical_send: bool = False
    cal_cycle_months: int | None = None
    last_cal_date: date | None = None
    next_cal_date: date | None = None
    days_remaining: int | None = None
    due_state: CalibrationDueState
    lead_days: int
    cal_agency: str | None = None
    cal_basis: str | None = None
    cal_params: str | None = None
    planned_cal_date: date | None = None
    planned_by_name: str | None = None
    planned_note: str | None = None
    planned_state: PlannedState = "none"
    last_reminded_at: datetime | None = None
    can_edit: bool = False
    can_schedule: bool = False


class QcCalibrationDashboardConfigSnapshot(BaseModel):
    ext_remind_days: int
    ext_physical_remind_days: int
    int_remind_days: int
    reminder_enabled: bool
    daily_remind_time: str
    overdue_repeat_freq: str


class QcCalibrationDashboardPayload(BaseModel):
    today: date
    external_stats: QcCalibrationSideStats
    internal_stats: QcCalibrationSideStats
    config: QcCalibrationDashboardConfigSnapshot
    cal_type: CalibrationType
    items: list[QcCalibrationDashboardItem]


class QcCalibrationDashboardResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcCalibrationDashboardPayload
    meta: PaginationMeta


# ── 两阶段批量导入模型 ────────────────────────────────────────────────


class QcImportBatchStatus(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    file_name: str
    parse_job_id: uuid.UUID | None = None
    commit_job_id: uuid.UUID | None = None
    status: str
    total_rows: int = 0
    valid_rows: int = 0
    warning_rows: int = 0
    error_rows: int = 0
    imported_rows: int = 0
    error_message: str | None = None
    created_by_name: str = ""
    confirmed_at: datetime | None = None
    created_at: datetime


class QcImportBatchCreateResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcImportBatchStatus


class QcImportBatchStatusResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcImportBatchStatus


class QcImportConfirmRequest(BaseModel):
    include_warnings: bool = True


class QcImportRowItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    row_no: int
    status: str
    equipment_code: str | None = None
    equipment_name: str | None = None
    errors: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    normalized_data: dict[str, object] | None = None


class QcImportRowListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[QcImportRowItem]
    meta: PaginationMeta


# ── 异步导出模型 ──────────────────────────────────────────────────────


class QcExportCreateRequest(BaseModel):
    mode: ExportMode = "ledger"
    columns: list[str] = Field(default_factory=list)
    use_user_view: bool = True
    # 筛选条件快照（与 GET /equipments 与 GET /dashboard 1:1 对齐）
    keyword: str | None = None
    include_retired: bool = False
    statuses: list[str] = Field(default_factory=list)
    equipment_code: str | None = None
    name: str | None = None
    manufacturer: str | None = None
    model_spec: str | None = None
    serial_no: str | None = None
    asset_no: str | None = None
    ext_cal_agency: str | None = None
    ext_cal_basis: str | None = None
    ext_cal_params: str | None = None
    int_cal_basis: str | None = None
    int_cal_params: str | None = None
    remarks: str | None = None
    team_dept_id: uuid.UUID | None = None
    location_id: uuid.UUID | None = None
    owner_user_id: uuid.UUID | None = None
    need_ext_calibration: bool | None = None
    is_ext_physical_send: bool | None = None
    need_int_calibration: bool | None = None
    ext_due_state: str | None = None
    ext_due_states: list[str] = Field(default_factory=list)
    int_due_state: str | None = None
    int_due_states: list[str] = Field(default_factory=list)
    due_state: str | None = None
    planned_state: str | None = None
    ext_cal_cycle_months: int | None = None
    int_cal_cycle_months: int | None = None
    commissioning_from: date | None = None
    commissioning_to: date | None = None
    last_ext_from: date | None = None
    last_ext_to: date | None = None
    ext_next_from: date | None = None
    ext_next_to: date | None = None
    ext_planned_from: date | None = None
    ext_planned_to: date | None = None
    last_int_from: date | None = None
    last_int_to: date | None = None
    int_next_from: date | None = None
    int_next_to: date | None = None
    int_planned_from: date | None = None
    int_planned_to: date | None = None
    selected_ids: list[uuid.UUID] = Field(default_factory=list)
    sort_by: str | None = None
    sort_order: Literal["asc", "desc"] = "asc"


class QcExportTaskStatus(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    job_id: uuid.UUID | None = None
    mode: str
    status: str
    row_count: int = 0
    file_name: str | None = None
    error_message: str | None = None
    created_by_name: str = ""
    created_at: datetime


class QcExportTaskCreateResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcExportTaskStatus


class QcExportTaskStatusResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcExportTaskStatus


# ── 提醒接收人、手动推送与留痕模型 ────────────────────────────────────


class QcReminderRecipientUserRef(BaseModel):
    user_id: uuid.UUID
    user_name: str = Field(..., min_length=1, max_length=100)


class QcReminderRecipientBatchCreate(BaseModel):
    scope_type: RecipientScopeType = "team"
    team_dept_id: uuid.UUID | None = None
    team_name: str | None = Field(default=None, max_length=200)
    cal_type: RecipientCalType = "all"
    role_tag: RecipientRoleTag = "qc_owner"
    users: list[QcReminderRecipientUserRef] = Field(..., min_length=1, max_length=50)
    is_active: bool = True


class QcReminderRecipientCreate(BaseModel):
    scope_type: RecipientScopeType = "team"
    team_dept_id: uuid.UUID | None = None
    team_name: str | None = Field(default=None, max_length=200)
    cal_type: RecipientCalType = "all"
    role_tag: RecipientRoleTag = "qc_owner"
    user_id: uuid.UUID
    user_name: str = Field(..., min_length=1, max_length=100)
    is_active: bool = True


class QcReminderRecipientUpdate(BaseModel):
    scope_type: RecipientScopeType | None = None
    team_dept_id: uuid.UUID | None = None
    team_name: str | None = Field(default=None, max_length=200)
    cal_type: RecipientCalType | None = None
    role_tag: RecipientRoleTag | None = None
    user_id: uuid.UUID | None = None
    user_name: str | None = Field(default=None, min_length=1, max_length=100)
    is_active: bool | None = None


class QcReminderRecipientItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    scope_type: str
    team_dept_id: uuid.UUID | None = None
    team_name: str | None = None
    cal_type: str
    role_tag: str
    user_id: uuid.UUID
    user_name: str
    is_active: bool
    created_at: datetime


class QcReminderRecipientListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[QcReminderRecipientItem]


class QcReminderRecipientResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcReminderRecipientItem


class QcReminderPushTarget(BaseModel):
    equipment_id: uuid.UUID
    cal_type: CalibrationType


class QcReminderPushRequest(BaseModel):
    targets: list[QcReminderPushTarget] = Field(..., min_length=1, max_length=500)


class QcReminderPushResult(BaseModel):
    mode: Literal["sync", "async"] = "sync"
    job_id: uuid.UUID | None = None
    total_targets: int = 0
    sent_count: int = 0
    failed_count: int = 0
    skipped_count: int = 0
    message: str = ""


class QcReminderPushResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcReminderPushResult


class QcReminderLogItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    reminder_round_id: uuid.UUID
    equipment_id: uuid.UUID
    equipment_code: str
    equipment_name: str
    cal_type: str
    trigger_type: str
    due_date_snapshot: date | None = None
    days_remaining: int | None = None
    recipient_user_id: uuid.UUID | None = None
    recipient_name: str
    feishu_message_id: str | None = None
    status: str
    error_message: str | None = None
    triggered_by_name: str
    created_at: datetime


class QcReminderLogListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[QcReminderLogItem]
    meta: PaginationMeta


# ── ALCOA+ 永久审计日志模型 ───────────────────────────────────────────


class QcAuditFieldChange(BaseModel):
    field: str
    label: str
    old: str | None = None
    new: str | None = None


class QcAuditLogItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    equipment_id: uuid.UUID | None = None
    equipment_code: str | None = None
    equipment_name: str | None = None
    action: str
    operator_id: uuid.UUID | None = None
    operator_name: str
    source: str
    changed_fields: list[QcAuditFieldChange] | None = None
    summary: str | None = None
    batch_id: uuid.UUID | None = None
    created_at: datetime


class QcAuditLogListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[QcAuditLogItem]
    meta: PaginationMeta


# ── 个人自定义列视图与位置树模型 ──────────────────────────────────────


class QcUserViewUpdate(BaseModel):
    visible_columns: list[str] = Field(..., min_length=1)
    column_widths: dict[str, int] | None = None


class QcUserViewItem(BaseModel):
    visible_columns: list[str]
    column_widths: dict[str, int] | None = None
    is_default: bool = True


class QcUserViewResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcUserViewItem


class QcLocationNode(BaseModel):
    id: str
    name: str
    code: str
    parent_id: str | None = None
    description: str | None = None
    children: list[QcLocationNode] = Field(default_factory=list)


class QcLocationTreeResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[QcLocationNode]


# ── QC 提醒规则配置（严格枚举校验） ───────────────────────────────────


class QcEquipmentSettingsPayload(BaseModel):
    ext_remind_days: Literal[7, 15, 30, 60, 90] = 30
    ext_physical_remind_days: Literal[7, 15, 30, 60, 90] = 60
    int_remind_days: Literal[7, 15, 30, 60, 90] = 30
    reminder_enabled: bool = True
    daily_remind_time: str = Field(default="09:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    overdue_repeat_freq: Literal["daily", "every_3_days", "weekly_mon"] = "weekly_mon"
    cycle_deviation_warn_days: int = Field(default=15, ge=1, le=90)


class QcEquipmentSettingsUpdate(BaseModel):
    ext_remind_days: Literal[7, 15, 30, 60, 90]
    ext_physical_remind_days: Literal[7, 15, 30, 60, 90]
    int_remind_days: Literal[7, 15, 30, 60, 90]
    reminder_enabled: bool
    daily_remind_time: str = Field(..., pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    overdue_repeat_freq: Literal["daily", "every_3_days", "weekly_mon"]
    cycle_deviation_warn_days: int = Field(..., ge=1, le=90)


class QcEquipmentSettingsResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcEquipmentSettingsPayload
