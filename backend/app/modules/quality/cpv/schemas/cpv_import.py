"""CPV Import schemas."""

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

ImportMode = Literal["create", "update", "overwrite"]
ImportStatus = Literal["pending", "processing", "completed", "failed"]


class CpvImportPreviewRequest(BaseModel):
    """导入预览请求"""

    product_id: uuid.UUID = Field(..., description="产品ID")
    data_type: Literal["CPP", "CQA"] = Field(..., description="数据类型")
    import_mode: ImportMode = Field(default="create", description="导入模式")


class CpvImportErrorRow(BaseModel):
    """导入预览中的错误行"""

    row_number: int
    error_message: str
    row_data: dict[str, Any] = Field(default_factory=dict)


class CpvImportColumn(BaseModel):
    """列映射：预览时由后端识别，确认时前端可改名/改单位/取消勾选后回传。"""

    column_index: int
    raw_header: str
    kind: str = Field(..., description="measure/control_lower/control_upper/batch/date/ignore")
    param_name: str | None = None
    unit: str | None = None
    lower_limit: float | None = None
    upper_limit: float | None = None
    action: str = Field(default="measure", description="create/reuse/limit/batch/date/measure")
    sample_values: list[str] = Field(default_factory=list)
    enabled: bool = True


class CpvImportPreviewResponse(BaseModel):
    """导入预览响应"""

    total_rows: int
    valid_rows: int
    error_rows: list[CpvImportErrorRow]
    matched_parameters: list[str]  # 匹配到的参数名称
    unmatched_columns: list[str]  # 未匹配的列名
    columns: list[CpvImportColumn] = Field(default_factory=list)
    batch_column: int | None = None
    date_column: int | None = None
    will_create_count: int = 0
    will_reuse_count: int = 0


class CpvImportConfirmRequest(BaseModel):
    """导入确认请求"""

    product_id: uuid.UUID = Field(..., description="产品ID")
    data_type: Literal["CPP", "CQA"] = Field(..., description="数据类型")
    import_mode: ImportMode = Field(default="create", description="导入模式")
    file_name: str = Field(..., description="文件名")
    skip_errors: bool = Field(default=False, description="跳过错误行")
    columns: list[CpvImportColumn] | None = Field(default=None, description="列映射，缺省时按表头自动解析")


class CpvImportTaskResponse(BaseModel):
    """导入任务响应"""

    id: uuid.UUID
    file_name: str
    product_id: uuid.UUID
    data_type: str
    import_mode: str
    status: str
    total_rows: int
    success_rows: int
    failed_rows: int
    error_details: list[dict[str, Any]] | None
    created_at: datetime
    created_by: uuid.UUID | None

    model_config = {"from_attributes": True}
