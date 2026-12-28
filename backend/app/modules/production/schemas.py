"""Production request and response schemas live here."""

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class BatchStatus(StrEnum):
    """批次状态枚举"""

    DRAFT = "draft"  # 草稿
    RELEASED = "released"  # 已下达
    IN_PROGRESS = "in_progress"  # 执行中
    COMPLETED = "completed"  # 已完成
    CANCELLED = "cancelled"  # 已取消


class PlanStatus(StrEnum):
    """计划状态枚举"""

    DRAFT = "draft"  # 草稿
    APPROVED = "approved"  # 已批准
    EXECUTING = "executing"  # 执行中
    COMPLETED = "completed"  # 已完成


class TaskStatus(StrEnum):
    """任务状态枚举"""

    PENDING = "pending"  # 待执行
    ASSIGNED = "assigned"  # 已分配
    IN_PROGRESS = "in_progress"  # 执行中
    COMPLETED = "completed"  # 已完成


# ============ Batch Schemas ============


class BatchBase(BaseModel):
    """批次基础模式"""

    batch_no: str = Field(..., max_length=64, description="批次号")
    product_code: str = Field(..., max_length=64, description="产品编码")
    product_name: str | None = Field(None, max_length=255, description="产品名称")
    specification: str | None = Field(None, max_length=100, description="规格")
    unit: str | None = Field(None, max_length=20, description="单位")
    planned_qty: float | None = Field(None, ge=0, description="计划数量")
    production_line: str | None = Field(None, max_length=100, description="生产线")
    notes: str | None = Field(None, description="备注")


class BatchCreate(BatchBase):
    """创建批次"""

    pass


class BatchUpdate(BaseModel):
    """更新批次"""

    batch_no: str | None = Field(None, max_length=64, description="批次号")
    product_code: str | None = Field(None, max_length=64, description="产品编码")
    product_name: str | None = Field(None, max_length=255, description="产品名称")
    specification: str | None = Field(None, max_length=100, description="规格")
    unit: str | None = Field(None, max_length=20, description="单位")
    planned_qty: float | None = Field(None, ge=0, description="计划数量")
    production_line: str | None = Field(None, max_length=100, description="生产线")
    start_time: datetime | None = Field(None, description="开始时间")
    end_time: datetime | None = Field(None, description="结束时间")
    status: BatchStatus | None = Field(None, description="状态")
    notes: str | None = Field(None, description="备注")


class BatchStatusUpdate(BaseModel):
    """更新批次状态"""

    status: BatchStatus = Field(..., description="新状态")


class BatchResponse(BatchBase):
    """批次响应"""

    id: uuid.UUID
    status: BatchStatus
    actual_qty: float | None = None
    input_qty: float | None = None
    start_time: datetime | None = None
    end_time: datetime | None = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class BatchMaterialBase(BaseModel):
    """批次物料基础模式"""

    material_code: str = Field(..., max_length=64, description="物料编码")
    material_name: str | None = Field(None, max_length=255, description="物料名称")
    material_type: str | None = Field(None, max_length=50, description="物料类型")
    unit: str | None = Field(None, max_length=20, description="单位")
    planned_qty: float | None = Field(None, ge=0, description="计划用量")
    lot_no: str | None = Field(None, max_length=64, description="批号/批次")
    stage: str | None = Field(None, max_length=50, description="工序阶段")
    notes: str | None = Field(None, description="备注")


class BatchMaterialCreate(BatchMaterialBase):
    """创建批次物料"""

    batch_id: uuid.UUID


class BatchMaterialUpdate(BaseModel):
    """更新批次物料"""

    material_code: str | None = Field(None, max_length=64, description="物料编码")
    material_name: str | None = Field(None, max_length=255, description="物料名称")
    material_type: str | None = Field(None, max_length=50, description="物料类型")
    unit: str | None = Field(None, max_length=20, description="单位")
    planned_qty: float | None = Field(None, ge=0, description="计划用量")
    actual_qty: float | None = Field(None, ge=0, description="实际用量")
    lot_no: str | None = Field(None, max_length=64, description="批号/批次")
    stage: str | None = Field(None, max_length=50, description="工序阶段")
    notes: str | None = Field(None, description="备注")


class BatchMaterialResponse(BatchMaterialBase):
    """批次物料响应"""

    id: uuid.UUID
    batch_id: uuid.UUID
    actual_qty: float | None = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


# ============ ProductionPlan Schemas ============


class ProductionPlanBase(BaseModel):
    """生产计划基础模式"""

    plan_no: str = Field(..., max_length=64, description="计划编号")
    plan_name: str | None = Field(None, max_length=255, description="计划名称")
    plan_type: str | None = Field(None, max_length=50, description="计划类型")
    plan_month: str | None = Field(None, max_length=7, description="计划月份")
    notes: str | None = Field(None, description="备注")


class ProductionPlanCreate(ProductionPlanBase):
    """创建生产计划"""

    pass


class ProductionPlanUpdate(BaseModel):
    """更新生产计划"""

    plan_no: str | None = Field(None, max_length=64, description="计划编号")
    plan_name: str | None = Field(None, max_length=255, description="计划名称")
    plan_type: str | None = Field(None, max_length=50, description="计划类型")
    plan_month: str | None = Field(None, max_length=7, description="计划月份")
    status: PlanStatus | None = Field(None, description="状态")
    notes: str | None = Field(None, description="备注")


class ProductionPlanResponse(ProductionPlanBase):
    """生产计划响应"""

    id: uuid.UUID
    status: PlanStatus
    total_batches: int | None = None
    completed_batches: int | None = None
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


# ============ PlanTask Schemas ============


class PlanTaskBase(BaseModel):
    """计划任务基础模式"""

    product_code: str = Field(..., max_length=64, description="产品编码")
    product_name: str | None = Field(None, max_length=255, description="产品名称")
    batch_qty: int | None = Field(None, ge=0, description="批次数量")
    assigned_to: uuid.UUID | None = Field(None, description="负责人")
    due_date: datetime | None = Field(None, description="计划完成日期")
    notes: str | None = Field(None, description="备注")


class PlanTaskCreate(PlanTaskBase):
    """创建计划任务"""

    plan_id: uuid.UUID


class PlanTaskUpdate(BaseModel):
    """更新计划任务"""

    product_code: str | None = Field(None, max_length=64, description="产品编码")
    product_name: str | None = Field(None, max_length=255, description="产品名称")
    batch_qty: int | None = Field(None, ge=0, description="批次数量")
    assigned_to: uuid.UUID | None = Field(None, description="负责人")
    assigned_to_name: str | None = Field(None, max_length=100, description="负责人姓名")
    due_date: datetime | None = Field(None, description="计划完成日期")
    status: TaskStatus | None = Field(None, description="状态")
    notes: str | None = Field(None, description="备注")


class PlanTaskResponse(PlanTaskBase):
    """计划任务响应"""

    id: uuid.UUID
    plan_id: uuid.UUID
    assigned_to_name: str | None = None
    status: TaskStatus
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


# ============ API Response Wrappers ============


class BatchListApiResponse(BaseModel):
    """批次列表响应包装"""

    code: int = 200
    message: str = "success"
    data: list[BatchResponse]
    meta: dict[str, Any] | None = None


class BatchApiResponse(BaseModel):
    """批次响应包装"""

    code: int = 200
    message: str = "success"
    data: BatchResponse | None = None


class BatchMaterialListApiResponse(BaseModel):
    """批次物料列表响应包装"""

    code: int = 200
    message: str = "success"
    data: list[BatchMaterialResponse]


class BatchMaterialApiResponse(BaseModel):
    """批次物料响应包装"""

    code: int = 200
    message: str = "success"
    data: BatchMaterialResponse | None = None


class ProductionPlanListApiResponse(BaseModel):
    """生产计划列表响应包装"""

    code: int = 200
    message: str = "success"
    data: list[ProductionPlanResponse]
    meta: dict[str, Any] | None = None


class ProductionPlanApiResponse(BaseModel):
    """生产计划响应包装"""

    code: int = 200
    message: str = "success"
    data: ProductionPlanResponse | None = None


class PlanTaskListApiResponse(BaseModel):
    """计划任务列表响应包装"""

    code: int = 200
    message: str = "success"
    data: list[PlanTaskResponse]


class PlanTaskApiResponse(BaseModel):
    """计划任务响应包装"""

    code: int = 200
    message: str = "success"
    data: PlanTaskResponse | None = None


class MessageApiResponse(BaseModel):
    """消息响应包装（用于删除等操作）"""

    code: int = 200
    message: str = "success"
    data: None = None
