"""生产计划矩阵（M1）入参 / 出参模型。

单元格只收整数批数，产量由 service 按 ``batch_count × batch_size_kg`` 计算，
入参与出参都不得出现前端自算的产量。数量列一律 ``Decimal``。
"""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.production.models import PlanStatus
from app.modules.production.plan.models import (
    OutsourceStatus,
    PlanNature,
    PlanPeriodType,
    ShortageReason,
    ZeroStatus,
)


def _strip_optional(value: Any) -> str | None:
    if value is None:
        return None
    cleaned = str(value).strip()
    return cleaned or None


class _Timestamps(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    created_at: datetime | None = None
    updated_at: datetime | None = None


# ── 计划头 ──────────────────────────────────────────────────────────────


class PlanHeadCreate(BaseModel):
    plan_no: str = Field(..., max_length=64, description="计划编号")
    plan_name: str | None = Field(default=None, max_length=255, description="计划名称")
    plan_type: str | None = Field(default=None, max_length=50, description="计划类型")
    plan_month: str | None = Field(
        default=None, pattern=r"^\d{4}-\d{2}$", description="计划月份 YYYY-MM（缺省按周期解析）"
    )
    period_start: date = Field(..., description="周期开始")
    period_end: date = Field(..., description="周期结束")
    period_type: PlanPeriodType = Field(default=PlanPeriodType.NATURAL_MONTH, description="周期口径")
    notes: str | None = Field(default=None, description="备注")
    copy_from_previous: bool = Field(default=False, description="参考上月锁定计划复制行结构（批数/备注/事件不带入）")

    @field_validator("plan_no", mode="before")
    @classmethod
    def _plan_no(cls, value: Any) -> str:
        cleaned = str(value).strip() if value is not None else ""
        if not cleaned:
            raise ValueError("计划编号不能为空")
        return cleaned

    @field_validator("plan_name", "plan_type", "notes", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)

    @field_validator("plan_month", mode="before")
    @classmethod
    def _empty_month(cls, value: Any) -> str | None:
        return _strip_optional(value)

    @model_validator(mode="after")
    def _check_period(self) -> PlanHeadCreate:
        if self.period_end < self.period_start:
            raise ValueError("周期结束不能早于周期开始")
        return self


class PlanHeadUpdate(BaseModel):
    plan_name: str | None = Field(default=None, max_length=255, description="计划名称")
    plan_type: str | None = Field(default=None, max_length=50, description="计划类型")
    plan_month: str | None = Field(
        default=None, pattern=r"^\d{4}-\d{2}$", description="计划月份 YYYY-MM（显式传入优先）"
    )
    period_start: date | None = Field(default=None, description="周期开始")
    period_end: date | None = Field(default=None, description="周期结束")
    period_type: PlanPeriodType | None = Field(default=None, description="周期口径")
    notes: str | None = Field(default=None, description="备注")

    @field_validator("plan_name", "plan_type", "notes", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)

    @field_validator("plan_month", mode="before")
    @classmethod
    def _empty_month(cls, value: Any) -> str | None:
        return _strip_optional(value)


class PlanHeadResponse(_Timestamps):
    id: uuid.UUID
    plan_no: str
    plan_name: str | None = None
    plan_type: str | None = None
    plan_month: str | None = None
    status: PlanStatus
    period_start: date
    period_end: date
    period_type: str
    version: int
    parent_version_id: uuid.UUID | None = None
    prepared_by: uuid.UUID | None = None
    prepared_by_name: str | None = None
    prepared_at: datetime | None = None
    reviewed_by: uuid.UUID | None = None
    reviewed_by_name: str | None = None
    reviewed_at: datetime | None = None
    approved_by: uuid.UUID | None = None
    approved_by_name: str | None = None
    approved_at: datetime | None = None
    is_locked: bool
    notes: str | None = None


# ── 计划行 ──────────────────────────────────────────────────────────────


class PlanLineCreate(BaseModel):
    workshop_id: uuid.UUID = Field(..., description="车间")
    step_id: uuid.UUID = Field(..., description="工序")
    batch_size_id: uuid.UUID = Field(..., description="批量配置（批量取快照）")
    plan_nature: PlanNature = Field(..., description="计划性质")
    zero_status: ZeroStatus | None = Field(default=None, description="零计划状态（全月 0 批必填）")
    row_note: str | None = Field(default=None, description="行备注")
    sort_order: int = Field(default=0, description="排序")

    @field_validator("row_note", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class PlanLineUpdate(BaseModel):
    plan_nature: PlanNature | None = Field(default=None, description="计划性质")
    zero_status: ZeroStatus | None = Field(default=None, description="零计划状态")
    row_note: str | None = Field(default=None, description="行备注")
    sort_order: int | None = Field(default=None, description="排序")

    @field_validator("row_note", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class PlanLineResponse(_Timestamps):
    id: uuid.UUID
    plan_id: uuid.UUID
    workshop_id: uuid.UUID
    step_id: uuid.UUID
    product_id: uuid.UUID
    batch_size_id: uuid.UUID
    batch_size_kg: Decimal
    unit: str
    plan_nature: str
    zero_status: str | None = None
    row_note: str | None = None
    sort_order: int


# ── 日单元格 ────────────────────────────────────────────────────────────


class PlanCellUpsertItem(BaseModel):
    plan_date: date = Field(..., description="日期")
    batch_count: int | None = Field(default=None, ge=0, description="计划批数（整数）")
    note: str | None = Field(default=None, description="备注")
    shortage_reason: ShortageReason | None = Field(default=None, description="欠产原因")

    @field_validator("note", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class PlanCellsUpsert(BaseModel):
    cells: list[PlanCellUpsertItem] = Field(default_factory=list, description="按日期批量覆盖")


class PlanCellResponse(_Timestamps):
    id: uuid.UUID
    line_id: uuid.UUID
    plan_date: date
    batch_count: int | None = None
    actual_batch_count: int | None = None
    shortage_reason: str | None = None
    note: str | None = None


class PlanActualItem(BaseModel):
    plan_date: date = Field(..., description="日期")
    actual_batch_count: int | None = Field(default=None, ge=0, description="实际批数")
    shortage_reason: ShortageReason | None = Field(default=None, description="欠产原因")


class PlanActualsUpsert(BaseModel):
    actuals: list[PlanActualItem] = Field(default_factory=list, description="实际批数回写")


# ── 占产事件 ────────────────────────────────────────────────────────────


class PlanEventCreate(BaseModel):
    event_type: str = Field(..., min_length=1, max_length=32, description="占产事件（文本）")
    start_date: date = Field(..., description="开始日期")
    end_date: date = Field(..., description="结束日期（可跨月）")
    note: str | None = Field(default=None, description="备注")

    @field_validator("event_type", mode="before")
    @classmethod
    def _strip_event_type(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value

    @field_validator("note", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)

    @model_validator(mode="after")
    def _check_range(self) -> PlanEventCreate:
        if self.end_date < self.start_date:
            raise ValueError("结束日期不能早于开始日期")
        return self


class PlanEventUpdate(BaseModel):
    event_type: str | None = Field(default=None, min_length=1, max_length=32, description="占产事件（文本）")
    start_date: date | None = Field(default=None, description="开始日期")
    end_date: date | None = Field(default=None, description="结束日期")
    note: str | None = Field(default=None, description="备注")

    @field_validator("event_type", mode="before")
    @classmethod
    def _strip_event_type(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value

    @field_validator("note", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class PlanEventResponse(_Timestamps):
    id: uuid.UUID
    line_id: uuid.UUID
    event_type: str
    start_date: date
    end_date: date
    note: str | None = None


# ── 委外 ────────────────────────────────────────────────────────────────


class PlanOutsourceCreate(BaseModel):
    sent_batches: int = Field(..., ge=0, description="发出批数")
    sent_qty_kg: Decimal = Field(..., ge=0, description="发出数量 KG")


class PlanOutsourceUpdate(BaseModel):
    returned_batches: int | None = Field(default=None, ge=0, description="回货批数")
    returned_qty_kg: Decimal | None = Field(default=None, ge=0, description="回货数量 KG")
    returned_date: date | None = Field(default=None, description="回货日期")
    diff_note: str | None = Field(default=None, description="差异说明（回货与发出不一致必填）")
    status: OutsourceStatus | None = Field(default=None, description="委外状态")

    @field_validator("diff_note", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class PlanOutsourceResponse(_Timestamps):
    id: uuid.UUID
    line_id: uuid.UUID
    sent_batches: int
    sent_qty_kg: Decimal
    returned_batches: int | None = None
    returned_qty_kg: Decimal | None = None
    returned_date: date | None = None
    diff_note: str | None = None
    status: str


# ── 变更留痕 ────────────────────────────────────────────────────────────


class PlanChangeCreate(BaseModel):
    plan_id: uuid.UUID = Field(..., description="计划头")
    line_id: uuid.UUID | None = Field(default=None, description="计划行（可空）")
    field: str = Field(..., max_length=64, description="变更字段")
    old_value: str | None = Field(default=None, description="变更前")
    new_value: str | None = Field(default=None, description="变更后")
    reason: str = Field(..., description="变更原因")
    affected_batches: str = Field(..., description="影响批次")

    @field_validator("field", mode="before")
    @classmethod
    def _field(cls, value: Any) -> str:
        cleaned = str(value).strip() if value is not None else ""
        if not cleaned:
            raise ValueError("变更字段不能为空")
        return cleaned

    @field_validator("reason", mode="before")
    @classmethod
    def _reason(cls, value: Any) -> str:
        cleaned = str(value).strip() if value is not None else ""
        if not cleaned:
            raise ValueError("变更原因不能为空")
        return cleaned

    @field_validator("affected_batches", mode="before")
    @classmethod
    def _affected(cls, value: Any) -> str:
        cleaned = str(value).strip() if value is not None else ""
        if not cleaned:
            raise ValueError("影响批次不能为空")
        return cleaned

    @field_validator("old_value", "new_value", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class PlanChangeResponse(_Timestamps):
    id: uuid.UUID
    plan_id: uuid.UUID
    line_id: uuid.UUID | None = None
    field: str
    old_value: str | None = None
    new_value: str | None = None
    reason: str
    affected_batches: str
    created_by: uuid.UUID | None = None
    created_by_name: str | None = None


# ── 矩阵视图 ────────────────────────────────────────────────────────────


class PlanMatrixPeriod(BaseModel):
    view: str = Field(..., description="natural_month / rolling_window")
    start: date
    end: date
    days: int


class PlanMatrixCell(BaseModel):
    plan_date: date
    batch_count: int | None = None
    output_kg: Decimal
    actual_batch_count: int | None = None
    actual_output_kg: Decimal
    shortage_reason: str | None = None
    note: str | None = None
    in_event: bool = Field(default=False, description="该日期是否落在占产事件区间内")


class PlanMatrixLine(BaseModel):
    line_id: uuid.UUID
    workshop_id: uuid.UUID
    workshop_code: str
    workshop_name: str
    workshop_block: str = Field(default="", description="车间区块：cephalosporin / non_cephalosporin")
    step_id: uuid.UUID
    step_code: str
    step_name: str
    product_id: uuid.UUID
    product_code: str
    product_name: str
    batch_size_kg: Decimal
    unit: str
    plan_nature: str
    zero_status: str | None = None
    row_note: str | None = None
    sort_order: int
    cells: list[PlanMatrixCell]
    events: list[PlanEventResponse]
    total_batches: int
    total_output_kg: Decimal
    actual_batches: int
    actual_output_kg: Decimal


class PlanMatrixResponse(BaseModel):
    plan_id: uuid.UUID
    plan_no: str
    plan_name: str | None = None
    plan_month: str | None = None
    status: str
    is_locked: bool
    period: PlanMatrixPeriod
    prepared_by_name: str | None = None
    prepared_at: datetime | None = None
    approved_by_name: str | None = None
    lines: list[PlanMatrixLine]
    total_batches: int
    total_output_kg: Decimal
    actual_batches: int
    actual_output_kg: Decimal


class StepSummaryWorkshop(BaseModel):
    workshop_id: uuid.UUID
    workshop_code: str
    workshop_name: str
    batches: int
    output_kg: Decimal


class StepSummaryItem(BaseModel):
    step_id: uuid.UUID
    step_code: str
    step_name: str
    product_code: str
    product_name: str
    total_batches: int
    total_output_kg: Decimal
    load_rate: Decimal | None = Field(default=None, description="计划批数 / （日批上限 × 天数），日批上限本身不对外")
    workshops: list[StepSummaryWorkshop]


class StepSummaryResponse(BaseModel):
    plan_id: uuid.UUID
    period: PlanMatrixPeriod
    items: list[StepSummaryItem]


# ── 校验面板 ────────────────────────────────────────────────────────────


class PlanValidationIssue(BaseModel):
    code: str = Field(..., description="规则码")
    level: str = Field(..., description="block / warn")
    message: str
    line_id: uuid.UUID | None = None
    plan_date: date | None = None
    requires_note: bool = Field(default=False, description="是否必须先填差异说明")
    product_id: uuid.UUID | None = Field(default=None, description="相关产品（销售下限校验）")
    sales_demand_kg: Decimal | None = Field(default=None, description="销售需求 KG")
    planned_qty_kg: Decimal | None = Field(default=None, description="成品计划量 KG")
    gap_qty_kg: Decimal | None = Field(default=None, description="缺口 KG")
    approval_level: str | None = Field(default=None, description="审批档位 workshop_director / dept_head / joint_sign")
    required_approver: str | None = Field(default=None, description="所需审批角色")


class PlanValidationResponse(BaseModel):
    plan_id: uuid.UUID
    blocked: bool
    issues: list[PlanValidationIssue]


# ── 达成率（双口径，偏差归到车间 + 工序） ──────────────────────────────


class PlanAchievementRow(BaseModel):
    workshop_id: uuid.UUID
    workshop_code: str
    workshop_name: str
    step_id: uuid.UUID
    step_code: str
    step_name: str
    plan_batches: int
    actual_batches: int
    plan_output_kg: Decimal
    actual_output_kg: Decimal
    batch_rate: Decimal | None = Field(default=None, description="实际批数 / 计划批数")
    output_rate: Decimal | None = Field(default=None, description="实际产量 / 计划产量")


class PlanAchievementResponse(BaseModel):
    plan_id: uuid.UUID
    period: PlanMatrixPeriod
    plan_batches: int
    actual_batches: int
    plan_output_kg: Decimal
    actual_output_kg: Decimal
    batch_rate: Decimal | None = None
    output_rate: Decimal | None = None
    mass_batches: int = Field(default=0, description="仅量产（mass_production）批数，试制/送样不计入")
    mass_output_kg: Decimal = Field(default=Decimal("0.00"), description="仅量产计划产量")
    rows: list[PlanAchievementRow]


# ── Excel 导入（预览 / 确认保存）────────────────────────────────────────


class PlanImportCell(BaseModel):
    plan_date: date
    batch_count: int | None = None
    note: str | None = None


class PlanImportEvent(BaseModel):
    event_type: str
    start_date: date
    end_date: date
    note: str | None = None


class PlanImportLine(BaseModel):
    row_num: int
    workshop_id: uuid.UUID | None = None
    workshop_code: str | None = None
    workshop_name: str | None = None
    workshop_block: str | None = None
    step_id: uuid.UUID | None = None
    step_code: str | None = None
    step_name: str
    batch_size_id: uuid.UUID | None = None
    batch_size_kg: Decimal | None = None
    batch_size_text: str | None = None
    daily_batch_limit: int | None = None
    auto_create_workshop: bool = False
    auto_create_step: bool = False
    auto_create_batch_size: bool = False
    line_id: uuid.UUID | None = None
    action: str = Field(..., description="existing / create")
    plan_nature: str | None = None
    cells: list[PlanImportCell] = Field(default_factory=list)
    events: list[PlanImportEvent] = Field(default_factory=list)


class PlanImportIssue(BaseModel):
    row_num: int | None = None
    level: str = Field(default="warn", description="warn / block")
    message: str


class PlanImportPreviewResponse(BaseModel):
    file_name: str | None = None
    period_start: date
    period_end: date
    has_existing_data: bool = False
    total_rows: int = 0
    matched_rows: int = 0
    new_rows: int = 0
    skipped_rows: int = 0
    cell_count: int = 0
    event_count: int = 0
    note_count: int = 0
    new_workshops: list[str] = Field(default_factory=list)
    new_steps: list[str] = Field(default_factory=list)
    new_batch_sizes: list[str] = Field(default_factory=list)
    lines: list[PlanImportLine] = Field(default_factory=list)
    issues: list[PlanImportIssue] = Field(default_factory=list)


class PlanImportResultResponse(BaseModel):
    file_name: str | None = None
    replace: bool = False
    created_products: int = 0
    created_workshops: int = 0
    created_steps: int = 0
    created_batch_sizes: int = 0
    created_lines: int = 0
    written_cells: int = 0
    written_notes: int = 0
    written_events: int = 0
    skipped_cells: int = 0
    skipped_events: int = 0
    issues: list[PlanImportIssue] = Field(default_factory=list)


class PlanImportInspectResponse(BaseModel):
    file_name: str | None = None
    plan_no: str
    plan_name: str
    plan_month: str
    period_start: date
    period_end: date
    period_type: str
    total_rows: int = 0
    matched_rows: int = 0
    new_rows: int = 0
    skipped_rows: int = 0
    cell_count: int = 0
    event_count: int = 0
    note_count: int = 0
    new_workshops: list[str] = Field(default_factory=list)
    new_steps: list[str] = Field(default_factory=list)
    new_batch_sizes: list[str] = Field(default_factory=list)
    issues: list[PlanImportIssue] = Field(default_factory=list)


class NextPlanNoResponse(BaseModel):
    plan_no: str
    plan_name: str


class PlanReferenceResponse(BaseModel):
    plan_id: uuid.UUID
    plan_no: str
    plan_name: str | None = None
    plan_month: str | None = None
    status: str
    period_start: date
    period_end: date
    line_count: int = 0
