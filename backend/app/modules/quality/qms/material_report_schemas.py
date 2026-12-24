"""原料报告单 Pydantic Schemas"""

from datetime import date, datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict

# ============ ReportTemplate Schemas ============


class TemplateColumnConfig(BaseModel):
    """表格列配置"""

    key: str
    label: str
    type: str = "text"  # text, number, date, select
    width: int | None = None
    required: bool = False
    options: list[Any] | None = None  # 下拉选项


class TableFieldsConfig(BaseModel):
    """动态表格字段配置"""

    columns: list[TemplateColumnConfig] = []


class TemplateCreate(BaseModel):
    """模板创建"""

    template_name: str
    template_description: str | None = None
    field_mapping: dict[str, Any] | None = {}
    table_fields: dict[str, Any] | None = {}


class TemplateUpdate(BaseModel):
    """模板更新"""

    template_name: str | None = None
    template_description: str | None = None
    field_mapping: dict[str, Any] | None = None
    table_fields: dict[str, Any] | None = None
    is_active: bool | None = None


class TemplateResponse(BaseModel):
    """模板响应"""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    template_name: str
    template_file_url: str
    template_description: str | None = None
    field_mapping: dict[str, Any] = {}
    table_fields: dict[str, Any] = {}
    is_active: bool = True
    created_at: datetime
    updated_at: datetime | None = None


class TemplateListItem(BaseModel):
    """模板列表项"""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    template_name: str
    template_description: str | None = None
    is_active: bool = True
    created_at: datetime


# ============ MaterialReport Schemas ============


class ReportCreate(BaseModel):
    """报告单创建"""

    template_id: UUID | None = None
    report_title: str
    report_date: date
    static_data: dict[str, Any] | None = None


class ReportUpdate(BaseModel):
    """报告单更新"""

    template_id: UUID | None = None
    report_title: str | None = None
    report_date: date | None = None
    static_data: dict[str, Any] | None = None
    status: str | None = None


class ReportItemData(BaseModel):
    """报告单明细数据"""

    row_index: int
    field_key: str
    field_value: str | None = None


class ReportItemsBatchSave(BaseModel):
    """批量保存明细数据"""

    items: list[ReportItemData]


class ReportResponse(BaseModel):
    """报告单响应"""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    report_no: str
    template_id: UUID | None = None
    report_title: str
    report_date: date
    static_data: dict[str, Any] | None = None
    status: str
    generated_file_url: str | None = None
    created_at: datetime
    updated_at: datetime | None = None


class ReportListItem(BaseModel):
    """报告单列表项"""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    report_no: str
    template_id: UUID | None = None
    template_name: str | None = None
    report_title: str
    report_date: date
    status: str
    created_at: datetime


class ReportDetailResponse(BaseModel):
    """报告单详情响应"""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    report_no: str
    template_id: UUID | None = None
    template: TemplateResponse | None = None
    report_title: str
    report_date: date
    static_data: dict[str, Any] | None = None
    status: str
    generated_file_url: str | None = None
    items: list[Any] = []
    created_at: datetime
    updated_at: datetime | None = None


class ReportFilter(BaseModel):
    """报告单筛选条件"""

    template_id: UUID | None = None
    status: str | None = None
    start_date: str | None = None
    end_date: str | None = None
    keyword: str | None = None


# ============ Statistics Schemas ============


class ReportStatistics(BaseModel):
    """报告单统计"""

    total_count: int = 0
    draft_count: int = 0
    completed_count: int = 0
    approved_count: int = 0
    by_template: dict[str, Any] = {}


class ReportListData(BaseModel):
    """报告单分页列表"""

    items: list[ReportListItem]
    total: int
    page: int
    page_size: int


class TemplateListData(BaseModel):
    """模板分页列表"""

    items: list[TemplateListItem]
    total: int
    page: int
    page_size: int


class ReportCreateData(BaseModel):
    """创建报告单返回数据"""

    id: str
    report_no: str


class ReportItemSaveResult(BaseModel):
    """报告单明细保存项"""

    row_index: int
    field_key: str
    field_value: str | None = None


class ReportItemsSaveData(BaseModel):
    """批量保存报告单明细返回数据"""

    items: list[ReportItemSaveResult]


class TemplatePreviewData(BaseModel):
    """模板解析预览数据"""

    template_id: str
    template_name: str
    field_mapping: dict[str, Any] = {}
    table_fields: Any = None


class ReportImageUploadData(BaseModel):
    """报告单图片上传与识别返回数据"""

    id: UUID
    image_url: str
    ai_result: Any = None
    field_key: str | None = None
    row_index: int | None = None


class ReportImageRecord(BaseModel):
    """报告单图片记录"""

    id: UUID
    report_id: str
    row_index: int | None = None
    field_key: str | None = None
    image_url: str
    ai_result: Any = None
    created_at: str | None = None
