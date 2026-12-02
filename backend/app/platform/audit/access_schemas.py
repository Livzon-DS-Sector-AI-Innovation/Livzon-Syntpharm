"""访问记录请求 / 响应 schema。"""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

# 前端只能上报这两类；download / denied 由后端钩子写入
ReportableEventType = Literal["page_view", "external_link"]

_MAX_DURATION_MS = 86_400_000  # 24 小时，防止异常值污染统计


class AccessEventCreate(BaseModel):
    """前端上报体（只允许页面访问与外部跳转）。"""

    event_type: ReportableEventType
    client_route: str = Field(..., min_length=1, max_length=255)
    page_label: str | None = Field(None, max_length=255)
    module_path: str | None = Field(None, max_length=64)
    referrer_route: str | None = Field(None, max_length=255)
    target: str | None = Field(None, max_length=512)
    duration_ms: int | None = Field(None, ge=0, le=_MAX_DURATION_MS)


class AccessEventCreateData(BaseModel):
    recorded: bool


class AccessEventCreateResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: AccessEventCreateData


class AccessEventItem(BaseModel):
    """单条访问记录（含操作者姓名 / 账号 / 头像）。"""

    id: uuid.UUID
    event_type: str
    user_id: uuid.UUID | None = None
    user_name: str | None = None
    username: str | None = None
    avatar_url: str | None = None
    client_route: str | None = None
    page_label: str | None = None
    module_path: str | None = None
    referrer_route: str | None = None
    target: str | None = None
    method: str | None = None
    api_path: str | None = None
    status_code: int | None = None
    duration_ms: int | None = None
    ip_address: str | None = None
    created_at: datetime


class AccessEventListData(BaseModel):
    items: list[AccessEventItem]
    total: int
    page: int
    page_size: int


class AccessEventListResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: AccessEventListData
