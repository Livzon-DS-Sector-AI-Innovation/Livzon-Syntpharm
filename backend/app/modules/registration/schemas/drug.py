"""Drug schemas."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field


class DrugNodeCreate(BaseModel):
    node_index: int = Field(ge=1, le=10)
    actual_date: date | None = None


class DrugNodeUpdate(BaseModel):
    node_index: int = Field(ge=1, le=10)
    actual_date: date | None = None
    skipped: bool | None = None
    resume_review_date: date | None = None


class DrugCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    type: Literal["仿制药", "创新药", "原料药"]
    acceptance_date: date
    acceptance_number: str | None = Field(None, max_length=128)
    registration_number: str = Field(min_length=1, max_length=128)


class DrugUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=255)
    type: Literal["仿制药", "创新药", "原料药"] | None = None
    acceptance_date: date | None = None
    acceptance_number: str | None = Field(None, max_length=128)
    registration_number: str | None = Field(None, min_length=1, max_length=128)
    nodes: list[DrugNodeUpdate] | None = None


class DrugNodeResponse(BaseModel):
    id: uuid.UUID
    drug_id: uuid.UUID
    node_index: int
    actual_date: date | None
    skipped: bool
    resume_review_date: date | None = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class DrugResponse(BaseModel):
    id: uuid.UUID
    name: str
    type: str
    acceptance_date: date
    acceptance_number: str | None = None
    registration_number: str | None = None
    current_node: int
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class DrugWithNodesResponse(DrugResponse):
    nodes: list[DrugNodeResponse]


class NodePrediction(BaseModel):
    """单个节点的预测信息"""

    node_index: int
    node_name: str
    status: Literal["completed", "in_progress", "pending", "skipped"]
    actual_date: date | None = None
    estimated_date: date | None = None
    estimated_range: tuple[date, date] | None = None
    delta_days: int | None = None


class DrugPredictionResponse(BaseModel):
    """药品审评进度预测"""

    drug_id: uuid.UUID
    total_nodes: int
    completed_nodes: int
    current_node_index: int | None = None
    days_in_current_node: int | None = None
    estimated_approval_date: date | None = None
    nodes: list[NodePrediction]


class NodeStageSummary(BaseModel):
    """药品当前阶段轻量摘要（列表接口用，不含历史统计区间）"""

    current_node_index: int | None = None
    current_node_name: str | None = None
    #: 当前进度状态：专业审评中 / 发补中 / 等待恢复审评 / 已获批
    progress_status: Literal["review", "bufa", "awaiting_resume", "approved"] = "review"
    completed_nodes: int = 0
    total_nodes: int = 0
    approved: bool = False
    #: 实际获批日期（节点10 实际完成日，未获批为 None）
    approved_date: date | None = None
    #: 是否仍显示在概览队列（已获批品种获批后保留 2 个工作日）
    show_in_queue: bool = True


class DrugWithStageResponse(DrugWithNodesResponse):
    """带当前阶段摘要的药品（列表接口返回）"""

    stage: NodeStageSummary
