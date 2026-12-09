"""CPV Product schemas."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.shared.schemas import PaginationMeta

ProductStatus = Literal["active", "inactive"]


class CpvProductCreate(BaseModel):
    """创建品种请求：绑定质量检验品种，勾选启用的标准。"""

    qc_product_id: uuid.UUID | None = Field(default=None, description="绑定的质量检验品种（新流程必填）")
    standard_ids: list[uuid.UUID] = Field(default_factory=list, description="启用的质量标准")
    name: str | None = Field(default=None, max_length=200, description="产品名称，缺省取 QC 品种名")
    specification: str | None = Field(default=None, max_length=200, description="规格（保留字段，不再展示）")
    process_version: str | None = Field(default=None, max_length=50, description="工艺版本（保留字段）")
    status: ProductStatus = Field(default="active", description="状态")
    description: str | None = Field(default=None, description="备注描述")
    cqa_item_ids: list[uuid.UUID] | None = Field(
        default=None,
        description="纳入 CQA 的检验项目；不传表示不改动既有标记",
    )


class CpvProductUpdate(BaseModel):
    """更新产品请求"""

    name: str | None = Field(default=None, min_length=1, max_length=200, description="产品名称")
    specification: str | None = Field(default=None, max_length=200, description="规格")
    process_version: str | None = Field(default=None, max_length=50, description="工艺版本")
    status: ProductStatus | None = Field(default=None, description="状态")
    description: str | None = Field(default=None, description="备注描述")


class CpvProductResponse(BaseModel):
    """产品响应"""

    id: uuid.UUID
    name: str
    qc_product_id: uuid.UUID | None = None
    specification: str | None
    process_version: str | None
    status: str
    description: str | None
    created_at: datetime
    updated_at: datetime
    created_by: uuid.UUID | None
    updated_by: uuid.UUID | None

    model_config = {"from_attributes": True}


class CpvProductListResponse(CpvProductResponse):
    """品种列表响应：卡片所需的实时统计。"""

    abbr: str | None = None
    std_codes: list[str] = Field(default_factory=list)
    batch_count: int = 0
    cqa_item_count: int = 0
    cpp_parameter_count: int = 0
    cqa_parameter_count: int = 0
    cpp_batch_count: int = 0
    cqa_batch_count: int = 0
    last_batch_no: str | None = None
    avg_value: float | None = None
    cpk_value: float | None = None
    abnormal_batch_count: int = 0


class CpvProductListApiResponse(BaseModel):
    """CPV产品列表API响应（完整envelope）"""

    code: int = 200
    message: str = "success"
    data: list[CpvProductListResponse]
    meta: PaginationMeta | None = None

    model_config = {"from_attributes": True}
