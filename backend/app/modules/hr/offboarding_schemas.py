"""Request/response schemas for 离职流程接入平台（需求文档-人事-002）。

响应模型描述完整的 `{code, data, message, meta}` 信封（AGENTS.md 要求：
禁止 `response_model=dict` / 泛型 `ApiResponse`）。
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.modules.hr.departure_domain import LeaveCategory
from app.modules.hr.onboarding_domain import (
    EducationLevel,
    Gender,
    GroupClassification,
    PersonnelIdentity,
    PositionLevel,
)

ShortText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)]
RemarkText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=512)]
MonthText = Annotated[str, StringConstraints(pattern=r"^\d{4}-\d{2}$")]
IdCardText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=15, max_length=18)]


class OffboardingFlowSummary(BaseModel):
    """列表行：状态链一眼可读，前端据此算停留时长。"""

    id: UUID
    flow_no: str
    name: str
    department_level1: str
    department_level2: str
    position: str
    leave_category: str
    status: str
    status_label: str
    current_node_name: str | None = None
    current_node_entered_at: datetime | None = None
    current_node_deadline_at: datetime | None = None
    elapsed_hours: float | None = None
    next_owner_names: list[str] | None = None
    leave_date: date | None = None
    missing_fields: list[str] | None = None
    is_stuck: bool = False
    is_overdue: bool = False
    sync_error: str | None = None
    last_synced_at: datetime | None = None
    closed_at: datetime | None = None
    created_at: datetime | None = None


class OffboardingNodeResponse(BaseModel):
    seq: int
    node_code: str
    node_name: str
    node_type: str
    round: int
    status: str
    owner_name: str | None = None
    entered_at: datetime | None = None
    finished_at: datetime | None = None
    elapsed_hours: float | None = None
    deadline_at: datetime | None = None
    is_overdue: bool = False
    comment: str | None = None


class OffboardingClearanceResponse(BaseModel):
    id: UUID
    seq: int
    node_code: str
    node_name: str
    assignee_name: str | None = None
    status: str
    signed: bool
    signed_at: datetime | None = None
    signer_name: str | None = None
    sign_method: str | None = None
    account_disabled: bool = False
    account_disabled_at: datetime | None = None
    related_systems: list[str] | None = None
    remark: str | None = None
    can_operate: bool = False


class OffboardingCertificateResponse(BaseModel):
    id: UUID
    version: int
    is_current: bool
    reason: str | None = None
    file_name: str
    generated_at: datetime | None = None
    voided_at: datetime | None = None
    void_reason: str | None = None


class OffboardingAfterActionResponse(BaseModel):
    id: UUID
    action_type: str
    action_label: str
    status: str
    due_date: date | None = None
    owner_name: str | None = None
    completed_at: datetime | None = None
    remark: str | None = None


class OffboardingFlowDetail(BaseModel):
    id: UUID
    flow_no: str
    flow_type: str
    source: str
    feishu_instance_code: str | None = None
    employee_profile_id: UUID | None = None
    departure_record_id: UUID | None = None
    name: str
    gender: str
    position: str
    department_level1: str
    department_level2: str
    hire_date: date
    position_level: str | None = None
    personnel_identity: str | None = None
    group_classification: str | None = None
    education: str | None = None
    age: int | None = None
    id_card_no_masked: str | None = None
    leave_category: str
    leave_reason: str
    expect_leave_date: date | None = None
    leave_date: date | None = None
    social_insurance_end_month: str | None = None
    housing_fund_end_month: str | None = None
    status: str
    status_label: str
    raw_status: str | None = None
    current_node_name: str | None = None
    current_node_entered_at: datetime | None = None
    current_node_deadline_at: datetime | None = None
    elapsed_hours: float | None = None
    next_owner_names: list[str] | None = None
    next_owner_open_ids: list[str] | None = None
    org_snapshot: dict[str, Any] | None = None
    missing_fields: list[str] | None = None
    sync_error: str | None = None
    last_synced_at: datetime | None = None
    closed_at: datetime | None = None
    archived_at: datetime | None = None
    nodes: list[OffboardingNodeResponse] = Field(default_factory=list)
    clearance_items: list[OffboardingClearanceResponse] = Field(default_factory=list)
    certificates: list[OffboardingCertificateResponse] = Field(default_factory=list)
    after_actions: list[OffboardingAfterActionResponse] = Field(default_factory=list)


class OffboardingBoardDepartment(BaseModel):
    department_level1: str
    total: int
    stuck: int


class OffboardingBoard(BaseModel):
    stuck_total: int
    departments: list[OffboardingBoardDepartment]
    items: list[OffboardingFlowSummary]


class OffboardingReconciliationItem(BaseModel):
    instance_code: str
    approval_name: str | None = None
    raw_status: str | None = None
    started_at: datetime | None = None
    employee_name: str | None = None
    matched_flow_id: UUID | None = None


class OffboardingTodoGroup(BaseModel):
    key: str
    label: str
    total: int
    items: list[OffboardingFlowSummary]


class OffboardingSyncResult(BaseModel):
    flow_id: UUID
    status: str
    nodes: int
    clearance_items: int
    message: str


class OffboardingPersonInfoUpdate(BaseModel):
    """HR 补录：台账必填项与办结前置字段。"""

    model_config = ConfigDict(extra="forbid")

    position_level: PositionLevel | None = None
    personnel_identity: PersonnelIdentity | None = None
    group_classification: GroupClassification | None = None
    education: EducationLevel | None = None
    age: int | None = Field(None, ge=16, le=100)
    id_card_no: IdCardText | None = Field(None, description="身份证号；加密存储，出参仅脱敏")
    leave_date: date | None = Field(None, description="最后工作日")
    social_insurance_end_month: MonthText | None = None
    housing_fund_end_month: MonthText | None = None


class OffboardingClearanceUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: str = Field(..., pattern="^(sign|return|disable_account|enable_account)$")
    signer_name: str | None = Field(None, max_length=64)
    sign_method: str | None = Field(None, pattern="^(online|paper)$")
    account_disabled_at: datetime | None = None
    related_systems: list[str] | None = None
    remark: RemarkText | None = None


class OffboardingCertificateCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: ShortText | None = Field(None, description="重开原因；首版为空")


class OffboardingCertificateVoid(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: ShortText


class OffboardingAfterActionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: str | None = Field(None, pattern="^(pending|processing|done|cancelled)$")
    owner_name: str | None = Field(None, max_length=64)
    owner_open_id: str | None = Field(None, max_length=64)
    evidence_file_token: str | None = Field(None, max_length=128)
    remark: RemarkText | None = None


class OffboardingBackfillCreate(BaseModel):
    """飞书已通过但平台无记录时的一键补建。"""

    model_config = ConfigDict(extra="forbid")

    instance_code: str = Field(..., min_length=8, max_length=64)
    name: str | None = Field(None, max_length=64)
    gender: Gender | None = None
    position: str | None = Field(None, max_length=64)
    department_level1: str | None = Field(None, max_length=64)
    department_level2: str | None = Field(None, max_length=64)
    hire_date: date | None = None
    leave_category: LeaveCategory | None = None
    leave_reason: str | None = Field(None, max_length=255)


class OffboardingRemindCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    flow_id: UUID
    node_scope: str = Field(..., pattern="^(approval|clearance)$")
    node_seq: int = Field(..., ge=1, le=20)
    force: bool = False


# ── 信封响应 ────────────────────────────────────────────────────────


class OffboardingFlowListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[OffboardingFlowSummary]
    meta: dict[str, Any] | None = None


class OffboardingFlowDetailApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OffboardingFlowDetail
    meta: dict[str, Any] | None = None


class OffboardingSyncApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OffboardingSyncResult
    meta: dict[str, Any] | None = None


class OffboardingBoardApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OffboardingBoard
    meta: dict[str, Any] | None = None


class OffboardingReconciliationApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[OffboardingReconciliationItem]
    meta: dict[str, Any] | None = None


class OffboardingTodoApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[OffboardingTodoGroup]
    meta: dict[str, Any] | None = None


class OffboardingCertificateListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[OffboardingCertificateResponse]
    meta: dict[str, Any] | None = None


class OffboardingMessageApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: dict[str, Any] | None = None
    meta: dict[str, Any] | None = None
