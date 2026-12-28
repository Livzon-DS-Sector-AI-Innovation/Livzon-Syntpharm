"""Equipment request and response schemas live here."""

import uuid
from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

EquipmentStatus = Literal["在用", "备用", "维修中", "停用", "报废"]
EquipmentImportance = Literal["高", "中", "低"]
EquipmentClass = Literal["A", "B", "C"]

# 排序白名单（spec D2）：与前端可点列严格一一对应，未列出的列不渲染排序入口
EquipmentSortBy = Literal[
    "asset_no",
    "name",
    "commissioning_date",
    "current_cost",
    "book_value",
    "department_name",
    "status",
    "created_at",
]
EquipmentSortOrder = Literal["asc", "desc"]


# ==================== 设备分类 ====================
class EquipmentCategoryCreate(BaseModel):
    """创建设备分类请求"""

    name: str = Field(..., min_length=1, max_length=100, description="分类名称")
    code: str = Field(..., min_length=1, max_length=50, description="分类代码")
    parent_id: uuid.UUID | None = Field(default=None, description="父分类ID")
    description: str | None = Field(default=None, description="分类描述")


class EquipmentCategoryUpdate(BaseModel):
    """更新设备分类请求"""

    name: str | None = Field(default=None, min_length=1, max_length=100, description="分类名称")
    code: str | None = Field(default=None, min_length=1, max_length=50, description="分类代码")
    parent_id: uuid.UUID | None = Field(default=None, description="父分类ID")
    description: str | None = Field(default=None, description="分类描述")


class EquipmentCategoryResponse(BaseModel):
    """设备分类响应"""

    id: uuid.UUID
    name: str
    code: str
    parent_id: uuid.UUID | None
    description: str | None
    created_at: datetime
    updated_at: datetime
    created_by: uuid.UUID | None
    updated_by: uuid.UUID | None

    model_config = {"from_attributes": True}


class EquipmentCategoryTree(EquipmentCategoryResponse):
    """设备分类树形结构"""

    children: list["EquipmentCategoryTree"] = []


# ==================== 位置管理 ====================
class LocationCreate(BaseModel):
    """创建位置请求"""

    name: str = Field(..., min_length=1, max_length=100, description="位置名称")
    code: str = Field(..., min_length=1, max_length=50, description="位置代码")
    parent_id: uuid.UUID | None = Field(default=None, description="父位置ID")
    description: str | None = Field(default=None, description="位置描述")


class LocationUpdate(BaseModel):
    """更新位置请求"""

    name: str | None = Field(default=None, min_length=1, max_length=100, description="位置名称")
    code: str | None = Field(default=None, min_length=1, max_length=50, description="位置代码")
    parent_id: uuid.UUID | None = Field(default=None, description="父位置ID")
    description: str | None = Field(default=None, description="位置描述")


class LocationResponse(BaseModel):
    """位置响应"""

    id: uuid.UUID
    name: str
    code: str
    parent_id: uuid.UUID | None
    description: str | None
    created_at: datetime
    updated_at: datetime
    created_by: uuid.UUID | None
    updated_by: uuid.UUID | None

    model_config = {"from_attributes": True}


class LocationTree(LocationResponse):
    """位置树形结构"""

    children: list["LocationTree"] = []


# ==================== 设备管理 ====================
class EquipmentCreate(BaseModel):
    """创建设备请求"""

    name: str = Field(..., min_length=1, max_length=200, description="设备名称")
    asset_no: str = Field(..., min_length=1, max_length=50, description="资产编号（手动输入，需唯一）")
    equipment_tag: str | None = Field(default=None, max_length=100, description="设备位号")
    equipment_class: EquipmentClass = Field(default="C", description="设备分类：A/B/C")
    category_description: str | None = Field(default=None, max_length=200, description="资产类别说明")
    category_ids: list[uuid.UUID] | None = Field(default=None, description="设备分类ID列表（支持多分类，可选）")
    location_id: uuid.UUID | None = Field(default=None, description="设备位置ID（可选）")
    location_text: str | None = Field(default=None, max_length=200, description="设备位置（文本描述）")
    status: EquipmentStatus = Field(default="在用", description="设备状态：在用/备用/维修中/停用/报废")
    model: str | None = Field(default=None, max_length=100, description="设备型号")
    specification: str | None = Field(default=None, max_length=200, description="设备规格")
    manufacturer: str | None = Field(default=None, max_length=200, description="制造商")
    supplier: str | None = Field(default=None, max_length=200, description="供应商")
    production_date: date | None = Field(default=None, description="出厂日期")
    commissioning_date: date | None = Field(default=None, description="投用日期")
    description: str | None = Field(default=None, description="设备描述")
    importance: EquipmentImportance = Field(default="低", description="设备重要性：高/中/低")
    warranty_expire_date: date | None = Field(default=None, description="保修到期日")
    current_cost: float | None = Field(default=None, ge=0, description="当前成本（元）")
    book_value: float | None = Field(default=None, ge=0, description="账面净值（元）")
    depreciation_years: int | None = Field(default=None, ge=1, description="折旧年限")
    technical_params: dict[str, Any] | None = Field(default=None, description="技术参数")
    department_id: uuid.UUID | None = Field(default=None, description="归属部门ID，逻辑引用 identity.departments.id")
    responsible_person_id: uuid.UUID | None = Field(
        default=None, description="负责人ID，逻辑引用 identity.users.id；未设置时由部门负责人推导"
    )
    responsible_person_name: str | None = Field(default=None, max_length=100, description="负责人姓名")
    label_no: str | None = Field(default=None, max_length=100, description="标签号")
    scrap_status: str | None = Field(default=None, max_length=20, description="报废状态")
    scrap_time: date | None = Field(default=None, description="报废时间")


class EquipmentUpdate(BaseModel):
    """更新设备请求"""

    name: str | None = Field(default=None, min_length=1, max_length=200, description="设备名称")
    asset_no: str | None = Field(default=None, min_length=1, max_length=50, description="资产编号")
    equipment_tag: str | None = Field(default=None, max_length=100, description="设备位号")
    equipment_class: EquipmentClass | None = Field(default=None, description="设备分类：A/B/C")
    category_description: str | None = Field(default=None, max_length=200, description="资产类别说明")
    category_ids: list[uuid.UUID] | None = Field(default=None, description="设备分类ID列表（支持多分类）")
    location_id: uuid.UUID | None = Field(default=None, description="设备位置ID")
    location_text: str | None = Field(default=None, max_length=200, description="设备位置（文本描述）")
    status: EquipmentStatus | None = Field(default=None, description="设备状态：在用/备用/维修中/停用/报废")
    model: str | None = Field(default=None, max_length=100, description="设备型号")
    specification: str | None = Field(default=None, max_length=200, description="设备规格")
    manufacturer: str | None = Field(default=None, max_length=200, description="制造商")
    supplier: str | None = Field(default=None, max_length=200, description="供应商")
    production_date: date | None = Field(default=None, description="出厂日期")
    commissioning_date: date | None = Field(default=None, description="投用日期")
    description: str | None = Field(default=None, description="设备描述")
    importance: EquipmentImportance | None = Field(default=None, description="设备重要性：高/中/低")
    warranty_expire_date: date | None = Field(default=None, description="保修到期日")
    current_cost: float | None = Field(default=None, ge=0, description="当前成本（元）")
    book_value: float | None = Field(default=None, ge=0, description="账面净值（元）")
    depreciation_years: int | None = Field(default=None, ge=1, description="折旧年限")
    technical_params: dict[str, Any] | None = Field(default=None, description="技术参数")
    department_id: uuid.UUID | None = Field(default=None, description="归属部门ID，逻辑引用 identity.departments.id")
    responsible_person_id: uuid.UUID | None = Field(
        default=None, description="负责人ID，逻辑引用 identity.users.id；未设置时由部门负责人推导"
    )
    responsible_person_name: str | None = Field(default=None, max_length=100, description="负责人姓名")
    label_no: str | None = Field(default=None, max_length=100, description="标签号")
    scrap_status: str | None = Field(default=None, max_length=20, description="报废状态")
    scrap_time: date | None = Field(default=None, description="报废时间")


class EquipmentResponse(BaseModel):
    """设备响应"""

    id: uuid.UUID
    asset_no: str
    equipment_tag: str | None = None
    equipment_class: str = "C"
    category_description: str | None = None
    name: str
    category_ids: list[uuid.UUID] = Field(default_factory=list)
    category_names: str | None = None
    location_id: uuid.UUID | None = None
    location_name: str | None = None
    location_text: str | None = None
    status: EquipmentStatus
    model: str | None
    specification: str | None
    manufacturer: str | None
    supplier: str | None
    production_date: date | None
    commissioning_date: date | None
    description: str | None
    importance: str
    warranty_expire_date: date | None
    current_cost: float | None
    book_value: float | None
    depreciation_years: int | None
    technical_params: dict[str, Any] | None
    department_id: uuid.UUID | None = None
    department_name: str | None = None
    responsible_person_id: uuid.UUID | None = None
    responsible_person_name: str | None = None
    label_no: str | None = None
    scrap_status: str | None = None
    scrap_time: date | None = None
    created_at: datetime
    updated_at: datetime
    created_by: uuid.UUID | None
    updated_by: uuid.UUID | None

    model_config = {"from_attributes": True}


class EquipmentStatistics(BaseModel):
    """设备统计"""

    total: int
    by_status: dict[str, int]
    by_category: dict[str, int]
    by_location: dict[str, int]


class EquipmentDepartmentOption(BaseModel):
    """设备模块可选部门项（供下拉选择）"""

    id: uuid.UUID
    name: str
    leader_name: str | None = None
    leader_user_id: uuid.UUID | None = None
    leader_id: uuid.UUID | None = None


class BatchDeleteRequest(BaseModel):
    """批量删除请求"""

    ids: list[uuid.UUID] = Field(..., min_length=1, description="设备ID列表")


# ==================== 设备导入 ====================
class EquipmentImportRow(BaseModel):
    """设备导入行数据"""

    model_config = ConfigDict(extra="allow")

    资产编号: str | int | None = Field(default=None, description="资产编号")
    资产说明: str | None = Field(default=None, description="资产说明")
    设备名称: str | None = Field(default=None, description="设备名称（别名）")
    实物所在部门: str | None = Field(default=None, description="实物所在部门")
    资产类别说明: str | None = Field(default=None, description="资产类别说明")
    当前成本: str | float | None = Field(default=None, description="当前成本")
    报废状态: str | None = Field(default=None, description="报废状态")
    数量: int | float | None = Field(default=None, description="数量")

    @field_validator("资产编号", mode="before")
    @classmethod
    def convert_asset_no_to_str(cls, v: Any) -> str | None:
        """将资产编号转换为字符串"""
        if v is None:
            return None
        return str(v)

    @model_validator(mode="after")
    def merge_equipment_name(self) -> "EquipmentImportRow":
        """合并设备名称到资产说明"""
        if self.资产说明 is None and self.设备名称 is not None:
            self.资产说明 = self.设备名称
        return self


class EquipmentSyncResult(BaseModel):
    warnings: list[str] = Field(default_factory=list, description="同步过程中的警告信息")
    """设备同步结果统计"""
    updated: int = Field(0, description="更新的设备数量")
    inserted: int = Field(0, description="新增的设备数量")
    migrated: int = Field(0, description="迁移位置的设备数量")
    deleted: int = Field(0, description="停用的设备数量")


class EquipmentSyncResponse(BaseModel):
    code: int = Field(200, description="响应状态码")
    message: str = Field("success", description="响应消息")
    data: EquipmentSyncResult
    meta: dict[str, Any] | None = None
