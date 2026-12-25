"""Pydantic v2 request and strongly-typed response schemas for HR offboarding workflow."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.shared.schemas import PaginationMeta


class OrgSnapshot(BaseModel):
    department_level1: str = ""
    department_level2: str = ""
    department_path: list[dict[str, Any]] = Field(default_factory=list)
    leader_open_ids: list[str] = Field(default_factory=list)
    leader_names: list[str] = Field(default_factory=list)
    captured_at: str | None = None


class AccountDisableRecordItem(BaseModel):
    system: str
    disabled: bool = False
    disabled_at: datetime | None = None
    operator_name: str | None = None
    auto_disabled: bool = False
    remark: str | None = None


class OffboardingFlowNodeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    flow_id: UUID
    seq: int
    node_code: str
    node_name: str
    node_type: str
    feishu_node_id: str | None = None
    feishu_task_id: str | None = None
    round: int
    status: str
    owner_open_id: str | None = None
    owner_name: str | None = None
    entered_at: datetime | None = None
    finished_at: datetime | None = None
    elapsed_hours: float | None = None
    deadline_at: datetime | None = None
    is_overdue: bool = False
    sla_paused_reason: str | None = None
    comment: str | None = None


class OffboardingClearanceItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    flow_id: UUID
    seq: int
    node_code: str
    node_name: str
    assignee_user_id: UUID | None = None
    assignee_open_id: str | None = None
    assignee_name: str | None = None
    status: str
    entered_at: datetime | None = None
    deadline_at: datetime | None = None
    signed: bool = False
    signed_at: datetime | None = None
    signer_user_id: UUID | None = None
    signer_name: str | None = None
    sign_method: str | None = None
    attachment_object_key: str | None = None
    supports_account_disable: bool = False
    account_disable_records: list[AccountDisableRecordItem] = Field(default_factory=list)
    account_disabled: bool = False
    account_disabled_at: datetime | None = None
    remark: str | None = None


class OffboardingAlertResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    flow_id: UUID
    node_scope: str
    node_seq: int
    round: int
    alert_type: str
    level: int
    target_open_id: str
    target_name: str | None = None
    channel: str
    status: str
    error_message: str | None = None
    sent_at: datetime


class OffboardingCertificateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    flow_id: UUID
    version: int
    certificate_no: str
    is_current: bool
    reason: str | None = None
    storage_backend: str
    object_key: str
    file_name: str
    generated_at: datetime
    generated_by: UUID | None = None
    voided_at: datetime | None = None
    voided_by: UUID | None = None
    void_reason: str | None = None


class OffboardingAfterActionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    flow_id: UUID
    action_type: str
    action_label: str = ""
    status: str
    due_date: date | None = None
    owner_user_id: UUID | None = None
    owner_open_id: str | None = None
    owner_name: str | None = None
    completed_at: datetime | None = None
    evidence_object_key: str | None = None
    remark: str | None = None


class PreviousRejectedRoundResponse(BaseModel):
    flow_id: UUID
    flow_no: str
    status: str
    submitted_at: datetime | None = None
    nodes: list[OffboardingFlowNodeResponse] = Field(default_factory=list)


class OffboardingFlowSummaryResponse(BaseModel):
    id: UUID
    flow_no: str
    flow_type: str
    source: str
    feishu_instance_code: str | None = None
    feishu_serial_number: str | None = None
    parent_flow_id: UUID | None = None
    departure_record_id: UUID | None = None
    applicant_open_id: str
    name: str
    gender: str | None = None
    position: str | None = None
    department_level1: str | None = None
    department_level2: str | None = None
    hire_date: date | None = None
    leave_category: str | None = None
    expect_leave_date: date | None = None
    leave_date: date | None = None
    status: str
    raw_status: str | None = None
    current_round: int = 1
    current_node_scope: str | None = None
    current_node_code: str | None = None
    current_node_name: str | None = None
    current_node_entered_at: datetime | None = None
    current_node_deadline_at: datetime | None = None
    sla_paused_reason: str | None = None
    next_owner_open_ids: list[str] = Field(default_factory=list)
    next_owner_names: list[str] = Field(default_factory=list)
    missing_fields: list[str] = Field(default_factory=list)
    is_stuck: bool = False
    stuck_workdays: int = 0
    submitted_at: datetime | None = None
    last_synced_at: datetime | None = None
    sync_error: str | None = None
    closed_at: datetime | None = None
    archived_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class OffboardingFlowDetailResponse(OffboardingFlowSummaryResponse):
    feishu_approval_code: str | None = None
    employee_profile_id: UUID | None = None
    onboarding_record_id: UUID | None = None
    position_level: str | None = None
    personnel_identity: str | None = None
    group_classification: str | None = None
    education: str | None = None
    age: int | None = None
    has_id_card: bool = False
    id_card_masked: str | None = None
    org_snapshot: OrgSnapshot | None = None
    department_changed_since_submit: bool = False
    leave_reason: str | None = None
    resignation_file_key: str | None = None
    social_insurance_end_month: str | None = None
    housing_fund_end_month: str | None = None
    notice_days_hint: int = 30
    feishu_apply_url: str = ""
    nodes: list[OffboardingFlowNodeResponse] = Field(default_factory=list)
    clearance_items: list[OffboardingClearanceItemResponse] = Field(default_factory=list)
    certificates: list[OffboardingCertificateResponse] = Field(default_factory=list)
    after_actions: list[OffboardingAfterActionResponse] = Field(default_factory=list)
    alerts: list[OffboardingAlertResponse] = Field(default_factory=list)
    previous_rejected_rounds: list[PreviousRejectedRoundResponse] = Field(default_factory=list)


class OffboardingReconciliationItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    feishu_instance_code: str
    feishu_approval_code: str | None = None
    anomaly_type: str
    applicant_name: str | None = None
    applicant_open_id: str | None = None
    department_name: str | None = None
    leave_category: str | None = None
    feishu_status: str | None = None
    feishu_approved_at: datetime | None = None
    detail_summary: str | None = None
    status: str
    flow_id: UUID | None = None
    departure_record_id: UUID | None = None
    detected_at: datetime
    resolved_at: datetime | None = None
    resolved_by: UUID | None = None
    resolution_note: str | None = None


class OffboardingReconciliationActionData(BaseModel):
    item: OffboardingReconciliationItemResponse
    flow_id: UUID | None = None
    departure_record_id: UUID | None = None


class OffboardingDepartmentStuckItem(BaseModel):
    department_level1: str
    in_progress_count: int
    stuck_count: int


class OffboardingBoardStats(BaseModel):
    in_progress_count: int
    stuck_count: int
    approving_count: int
    clearance_count: int
    closing_count: int
    threshold_workdays: int


class OffboardingBoardData(BaseModel):
    stats: OffboardingBoardStats
    by_department: list[OffboardingDepartmentStuckItem] = Field(default_factory=list)
    stuck_flows: list[OffboardingFlowSummaryResponse] = Field(default_factory=list)


class OffboardingTodoItem(BaseModel):
    kind: Literal["approval", "clearance", "after_action"]
    flow_id: UUID
    flow_no: str
    employee_name: str
    department_level1: str | None = None
    node_code: str
    node_name: str
    due_at: str | None = None
    is_overdue: bool = False
    target_id: UUID


class OffboardingTodoGroupData(BaseModel):
    approval: list[OffboardingTodoItem] = Field(default_factory=list)
    clearance: list[OffboardingTodoItem] = Field(default_factory=list)
    after_action: list[OffboardingTodoItem] = Field(default_factory=list)
    total: int = 0


class OffboardingRemindResultData(BaseModel):
    sent_count: int
    failed_count: int
    alerts: list[OffboardingAlertResponse] = Field(default_factory=list)


class OffboardingApplyLinkData(BaseModel):
    feishu_apply_url: str = ""


class OffboardingFeishuHealthData(BaseModel):
    enabled: bool
    ok: bool
    credential_source: str = ""
    approval_code: str = ""
    approval_name: str | None = None
    feishu_apply_url: str = ""
    error: str | None = None


# ── Requests ──


class OffboardingPersonInfoUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(None, max_length=64)
    gender: str | None = Field(None, max_length=8)
    position: str | None = Field(None, max_length=64)
    department_level1: str | None = Field(None, max_length=64)
    department_level2: str | None = Field(None, max_length=64)
    hire_date: date | None = None
    leave_date: date | None = None
    expect_leave_date: date | None = None
    leave_category: str | None = Field(None, max_length=32)
    leave_reason: str | None = Field(None, max_length=255)
    position_level: str | None = Field(None, max_length=16)
    personnel_identity: str | None = Field(None, max_length=16)
    group_classification: str | None = Field(None, max_length=32)
    education: str | None = Field(None, max_length=16)
    age: int | None = Field(None, ge=16, le=100)
    id_card_no: str | None = Field(None, max_length=32)
    social_insurance_end_month: str | None = Field(None, max_length=16)
    housing_fund_end_month: str | None = Field(None, max_length=16)
    sla_paused_reason: str | None = Field(None, max_length=255)
    sync_to_onboarding: bool = False


class OffboardingClearancePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["sign", "reject_back", "assign", "update_accounts"]
    remark: str | None = Field(None, max_length=500)
    assignee_user_id: UUID | None = None
    assignee_open_id: str | None = Field(None, max_length=128)
    assignee_name: str | None = Field(None, max_length=64)
    sign_method: str | None = Field(None, max_length=32)
    attachment_object_key: str | None = Field(None, max_length=512)
    account_disable_records: list[AccountDisableRecordItem] | None = None


class OffboardingCloseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    leave_date: date | None = None
    remark: str | None = Field(None, max_length=500)


class OffboardingCertificateGenerateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str | None = Field(None, max_length=255)


class OffboardingCertificateVoidRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(..., min_length=1, max_length=255)


class OffboardingAfterActionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["pending", "in_progress", "done"] | None = None
    owner_user_id: UUID | None = None
    owner_open_id: str | None = Field(None, max_length=128)
    owner_name: str | None = Field(None, max_length=64)
    due_date: date | None = None
    evidence_object_key: str | None = Field(None, max_length=512)
    remark: str | None = Field(None, max_length=500)


class OffboardingReconciliationBackfillRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(None, max_length=64)
    gender: str | None = Field(None, max_length=8)
    department_level1: str | None = Field(None, max_length=64)
    department_level2: str | None = Field(None, max_length=64)
    position: str | None = Field(None, max_length=64)
    position_level: str | None = Field(None, max_length=16)
    personnel_identity: str | None = Field(None, max_length=16)
    group_classification: str | None = Field(None, max_length=32)
    education: str | None = Field(None, max_length=16)
    age: int | None = Field(None, ge=16, le=100)
    hire_date: date | None = None
    leave_date: date | None = None
    leave_category: str | None = Field(None, max_length=32)
    leave_reason: str | None = Field(None, max_length=255)
    id_card_no: str | None = Field(None, max_length=32)
    resolution_note: str | None = Field(None, max_length=500)


class OffboardingReconciliationIgnoreRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    resolution_note: str = Field(..., min_length=1, max_length=500)


class OffboardingRemindRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    flow_id: UUID
    message: str | None = Field(None, max_length=500)
    include_leader: bool = False


# ── API Response Envelopes ──


class OffboardingFlowListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[OffboardingFlowSummaryResponse]
    meta: PaginationMeta | None = None


class OffboardingFlowDetailApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OffboardingFlowDetailResponse
    meta: dict[str, Any] | None = None


class OffboardingCertificateApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OffboardingCertificateResponse
    meta: dict[str, Any] | None = None


class OffboardingCertificateListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[OffboardingCertificateResponse]
    meta: dict[str, Any] | None = None


class OffboardingAfterActionApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OffboardingAfterActionResponse
    meta: dict[str, Any] | None = None


class OffboardingBoardApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OffboardingBoardData
    meta: dict[str, Any] | None = None


class OffboardingReconciliationListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[OffboardingReconciliationItemResponse]
    meta: PaginationMeta | None = None


class OffboardingReconciliationActionApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OffboardingReconciliationActionData
    meta: dict[str, Any] | None = None


class OffboardingTodoListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OffboardingTodoGroupData
    meta: dict[str, Any] | None = None


class OffboardingRemindApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OffboardingRemindResultData
    meta: dict[str, Any] | None = None


class OffboardingFeishuHealthApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OffboardingFeishuHealthData
    meta: dict[str, Any] | None = None


class OffboardingApplyLinkApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OffboardingApplyLinkData
    meta: dict[str, Any] | None = None
