"""生产计划主数据（M0）入参 / 出参模型。

单位固定 ``KG``，不入参，由 service 写入；数量列一律 ``Decimal``，
与 ``AGENTS.md``「金额/数量一律 Numeric」一致。
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.production.master_data.models import (
    BatchSizeStatus,
    CustomerType,
    PlanBlock,
    PlanStepType,
    ProductStandard,
    ProductType,
)


def _strip_required(value: Any, label: str) -> str:
    cleaned = str(value).strip() if value is not None else ""
    if not cleaned:
        raise ValueError(f"{label}不能为空")
    return cleaned


def _strip_optional(value: Any) -> str | None:
    if value is None:
        return None
    cleaned = str(value).strip()
    return cleaned or None


class _Timestamps(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    created_at: datetime | None = None
    updated_at: datetime | None = None


# ── 车间 ────────────────────────────────────────────────────────────────


class PlanWorkshopUpsert(BaseModel):
    code: str = Field(..., max_length=16, description="车间编码")
    name: str = Field(..., max_length=255, description="车间名称")
    block: PlanBlock
    clean_grade: str | None = Field(default=None, max_length=32, description="洁净级别")
    sort_order: int = 0
    is_active: bool = True
    remark: str | None = None

    @field_validator("code", mode="before")
    @classmethod
    def _code(cls, value: Any) -> str:
        return _strip_required(value, "车间编码")

    @field_validator("name", mode="before")
    @classmethod
    def _name(cls, value: Any) -> str:
        return _strip_required(value, "车间名称")

    @field_validator("clean_grade", "remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class PlanWorkshopResponse(_Timestamps):
    id: UUID
    code: str
    name: str
    block: str
    clean_grade: str | None = None
    sort_order: int
    is_active: bool
    remark: str | None = None


# ── 工序 ────────────────────────────────────────────────────────────────


class PlanStepUpsert(BaseModel):
    code: str = Field(..., max_length=64, description="工序编码")
    name: str = Field(..., max_length=255, description="工序名称")
    product_id: UUID = Field(..., description="产出物产品档案")
    step_type: PlanStepType
    yield_rate: Decimal | None = Field(default=None, ge=0, le=1, description="收率（0-1）")
    is_active: bool = True
    remark: str | None = None

    @field_validator("code", mode="before")
    @classmethod
    def _code(cls, value: Any) -> str:
        return _strip_required(value, "工序编码")

    @field_validator("name", mode="before")
    @classmethod
    def _name(cls, value: Any) -> str:
        return _strip_required(value, "工序名称")

    @field_validator("remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class PlanStepResponse(_Timestamps):
    id: UUID
    code: str
    name: str
    product_id: UUID
    step_type: str
    unit: str
    yield_rate: Decimal | None = None
    is_active: bool
    remark: str | None = None


# ── 车间可用工序 ────────────────────────────────────────────────────────


class PlanWorkshopStepUpsert(BaseModel):
    workshop_id: UUID
    step_id: UUID


class PlanWorkshopStepResponse(_Timestamps):
    id: UUID
    workshop_id: UUID
    step_id: UUID


# ── 工序链 ──────────────────────────────────────────────────────────────


class PlanStepLinkUpsert(BaseModel):
    upstream_step_id: UUID
    downstream_step_id: UUID
    consumption_kg_per_batch: Decimal = Field(..., gt=0, description="下游每批耗用上游 KG")
    remark: str | None = None

    @field_validator("remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class PlanStepLinkResponse(_Timestamps):
    id: UUID
    upstream_step_id: UUID
    downstream_step_id: UUID
    consumption_kg_per_batch: Decimal
    remark: str | None = None


# ── 产品档案 ────────────────────────────────────────────────────────────


class ProductCatalogUpsert(BaseModel):
    code: str = Field(..., max_length=64, description="产品编码")
    name: str = Field(..., max_length=255, description="品名")
    standard: ProductStandard
    spec: str | None = Field(default=None, max_length=255, description="规格")
    product_type: ProductType
    block: PlanBlock
    is_active: bool = True
    remark: str | None = None

    @field_validator("code", mode="before")
    @classmethod
    def _code(cls, value: Any) -> str:
        return _strip_required(value, "产品编码")

    @field_validator("name", mode="before")
    @classmethod
    def _name(cls, value: Any) -> str:
        return _strip_required(value, "品名")

    @field_validator("spec", "remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class ProductCatalogResponse(_Timestamps):
    id: UUID
    code: str
    name: str
    standard: str
    spec: str | None = None
    unit: str
    product_type: str
    block: str
    is_active: bool
    remark: str | None = None


# ── 客户 ────────────────────────────────────────────────────────────────


class CustomerCatalogUpsert(BaseModel):
    code: str = Field(..., max_length=64, description="客户编码")
    name: str = Field(..., max_length=255, description="客户名称")
    customer_type: CustomerType
    is_active: bool = True
    remark: str | None = None

    @field_validator("code", mode="before")
    @classmethod
    def _code(cls, value: Any) -> str:
        return _strip_required(value, "客户编码")

    @field_validator("name", mode="before")
    @classmethod
    def _name(cls, value: Any) -> str:
        return _strip_required(value, "客户名称")

    @field_validator("remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class CustomerCatalogResponse(_Timestamps):
    id: UUID
    code: str
    name: str
    customer_type: str
    is_active: bool
    remark: str | None = None


# ── 业务员 ──────────────────────────────────────────────────────────────


class SalespersonUpsert(BaseModel):
    name: str = Field(..., max_length=64, description="业务员姓名")
    identity_user_id: UUID | None = Field(default=None, description="关联系统账号（外部人员留空）")
    is_external: bool = True
    is_active: bool = True
    remark: str | None = None

    @field_validator("name", mode="before")
    @classmethod
    def _name(cls, value: Any) -> str:
        return _strip_required(value, "业务员姓名")

    @field_validator("remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class SalespersonResponse(_Timestamps):
    id: UUID
    name: str
    identity_user_id: UUID | None = None
    is_external: bool
    is_active: bool
    remark: str | None = None


# ── 批量与日批上限 ──────────────────────────────────────────────────────


class StepBatchSizeUpsert(BaseModel):
    workshop_id: UUID
    step_id: UUID
    equipment_code: str | None = Field(default=None, max_length=64, description="设备编码")
    equipment_name: str | None = Field(default=None, max_length=128, description="设备名称")
    batch_size_kg: Decimal = Field(..., gt=0, description="批量 KG")
    daily_batch_limit: int = Field(..., ge=1, description="日批上限（仅后台配置可见）")
    status: BatchSizeStatus = BatchSizeStatus.DRAFT
    effective_from: date
    remark: str | None = None

    @field_validator("equipment_code", "equipment_name", "remark", mode="before")
    @classmethod
    def _optional(cls, value: Any) -> str | None:
        return _strip_optional(value)


class StepBatchSizeResponse(_Timestamps):
    id: UUID
    workshop_id: UUID
    step_id: UUID
    equipment_code: str | None = None
    equipment_name: str | None = None
    batch_size_kg: Decimal
    daily_batch_limit: int
    status: str
    effective_from: date
    approved_by: UUID | None = None
    approved_by_name: str | None = None
    approved_at: datetime | None = None
    remark: str | None = None
