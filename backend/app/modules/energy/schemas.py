"""Energy request and response schemas live here."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field

StrUUID = Annotated[str, BeforeValidator(str)]
EnergyType = Literal["electricity", "water", "steam", "natural_gas"]
MonitorLevel = Literal["normal", "important", "urgent"]
CollectStatus = Literal["success", "partial", "failed"]
WorkshopCategory = Literal["workshop", "position", "support", "utility"]


# ── 车间管理 ──


class EnergyWorkshopCreate(BaseModel):
    code: str = Field(..., min_length=1, max_length=50, description="车间编码")
    name: str = Field(..., min_length=1, max_length=100, description="车间名称")
    category: WorkshopCategory = Field(..., description="分类")
    parent_id: StrUUID | None = Field(default=None, description="父级车间ID")
    sort_order: int = Field(default=0, description="排序")
    is_active: bool = Field(default=True, description="是否启用")
    excluded_energy_types: list[EnergyType] = Field(
        default_factory=list, description="不计入全厂汇总的能源类型（合计行）"
    )


class EnergyWorkshopUpdate(BaseModel):
    code: str | None = Field(default=None, min_length=1, max_length=50)
    name: str | None = Field(default=None, min_length=1, max_length=100)
    category: WorkshopCategory | None = Field(default=None)
    parent_id: StrUUID | None = Field(default=None)
    sort_order: int | None = Field(default=None)
    is_active: bool | None = Field(default=None)
    excluded_energy_types: list[EnergyType] | None = Field(default=None, description="不计入全厂汇总的能源类型")


class EnergyWorkshopResponse(BaseModel):
    id: StrUUID
    code: str
    name: str
    category: str
    parent_id: StrUUID | None
    sort_order: int
    is_active: bool
    excluded_energy_types: list[EnergyType]
    created_at: datetime
    updated_at: datetime


# ── 月度记录 ──


class EnergyMonthlyRecordCreate(BaseModel):
    workshop_id: StrUUID = Field(..., description="车间ID")
    energy_type: EnergyType = Field(..., description="能源类型")
    record_date: date = Field(..., description="记录日期")
    date_range_end: date | None = Field(default=None, description="日期范围结束")
    value: float = Field(..., ge=0, description="能耗值")
    unit: str = Field(..., min_length=1, max_length=20, description="计量单位")
    source: str = Field(default="feishu", max_length=50, description="数据来源")
    remark: str | None = Field(default=None, max_length=500, description="备注")


class EnergyMonthlyRecordResponse(BaseModel):
    id: StrUUID
    workshop_id: StrUUID
    workshop_name: str | None = None
    energy_type: str
    record_date: date
    date_range_end: date | None
    value: float
    unit: str
    source: str
    remark: str | None
    created_at: datetime
    updated_at: datetime


class EnergyMonthlyRecordBatchCreate(BaseModel):
    """批量创建月度记录"""

    records: list[EnergyMonthlyRecordCreate] = Field(..., description="记录列表")


# ── 设备配置 ──


class EnergyDeviceConfigCreate(BaseModel):
    platform_code: str = Field(..., min_length=1, max_length=50, description="平台标识")
    platform_device_code: str = Field(..., min_length=1, max_length=100, description="三方平台设备编码")
    device_name: str = Field(..., min_length=1, max_length=200, description="设备名称")
    energy_type: EnergyType = Field(..., description="能源类型")
    api_endpoint: str = Field(default="", max_length=500, description="API 路径")
    workshop: str = Field(..., min_length=1, max_length=100, description="所属车间")
    production_line: str | None = Field(default=None, max_length=100, description="所属产线")
    monitor_level: MonitorLevel = Field(default="normal", description="监控等级")
    unit: str = Field(..., min_length=1, max_length=20, description="计量单位")
    collection_interval: int = Field(default=60, ge=1, description="采集间隔(分钟)")
    is_enabled: bool = Field(default=True, description="是否启用采集")
    remark: str | None = Field(default=None, max_length=500, description="备注")


class EnergyDeviceConfigUpdate(BaseModel):
    platform_code: str | None = Field(default=None, min_length=1, max_length=50)
    platform_device_code: str | None = Field(default=None, min_length=1, max_length=100)
    device_name: str | None = Field(default=None, min_length=1, max_length=200)
    energy_type: EnergyType | None = Field(default=None)
    api_endpoint: str = Field(default="", max_length=500)
    workshop: str | None = Field(default=None, min_length=1, max_length=100)
    production_line: str | None = Field(default=None, max_length=100)
    monitor_level: MonitorLevel | None = Field(default=None)
    unit: str | None = Field(default=None, min_length=1, max_length=20)
    collection_interval: int | None = Field(default=None, ge=1)
    is_enabled: bool | None = Field(default=None)
    remark: str | None = Field(default=None, max_length=500)


class EnergyDeviceConfigResponse(BaseModel):
    id: StrUUID
    platform_code: str
    platform_device_code: str
    device_name: str
    energy_type: str
    api_endpoint: str
    workshop: str
    production_line: str | None
    monitor_level: str
    unit: str
    collection_interval: int
    is_enabled: bool
    remark: str | None
    created_at: datetime
    updated_at: datetime


class EnergyDataResponse(BaseModel):
    id: StrUUID
    device_config_id: StrUUID
    timestamp: datetime
    value: float
    unit: str
    collected_at: datetime


class EnergyStatisticsResponse(BaseModel):
    group_key: str = Field(description="分组键(车间/产线/设备名)")
    total_value: float = Field(description="能耗合计")
    unit: str = Field(description="计量单位")
    data_count: int = Field(description="数据条数")


class CollectLogResponse(BaseModel):
    id: StrUUID
    platform_code: str
    collect_time: datetime
    status: str
    device_count: int
    success_count: int
    error_message: str | None
    created_at: datetime


class CollectLogDeviceDetail(BaseModel):
    """采集日志中单个设备的数据详情"""

    device_name: str = Field(description="设备名称")
    platform_device_code: str = Field(description="平台设备编码")
    energy_type: str = Field(description="能源类型")
    value: float = Field(description="采集值")
    unit: str = Field(description="计量单位")
    data_timestamp: datetime = Field(description="数据时间点")


class CollectLogDetailResponse(BaseModel):
    """采集日志详情响应"""

    id: StrUUID
    platform_code: str
    collect_time: datetime
    status: str
    device_count: int
    success_count: int
    error_message: str | None
    created_at: datetime
    devices: list[CollectLogDeviceDetail] = Field(default_factory=list, description="设备数据详情列表")
    time_range_start: datetime | None = Field(default=None, description="数据覆盖起始时间")
    time_range_end: datetime | None = Field(default=None, description="数据覆盖结束时间")


class CollectTriggerRequest(BaseModel):
    platform_code: str | None = Field(
        default=None,
        description="指定平台，为空则采集所有平台",
    )


# ── 预警系统 ──

AlertLevel = Literal["info", "warning", "critical", "emergency"]
MonitorMetric = Literal["instant", "daily_total", "monthly_total"]
ThresholdType = Literal["greater_than", "less_than", "equal"]
NotifyFrequency = Literal["first", "every", "daily_summary"]
EffectiveTime = Literal["all_day", "custom"]
AlertRecordStatus = Literal["pending", "processed", "ignored"]


class EnergyAlertRuleCreate(BaseModel):
    rule_name: str = Field(..., min_length=1, max_length=200, description="规则名称")
    rule_description: str | None = Field(default=None, max_length=500, description="规则描述")
    energy_type: EnergyType = Field(..., description="能源类型")
    monitor_metric: MonitorMetric = Field(..., description="监控指标")
    threshold_type: ThresholdType = Field(..., description="阈值类型")
    threshold_value: float = Field(..., gt=0, description="阈值")
    unit: str = Field(..., min_length=1, max_length=20, description="计量单位")
    alert_level: AlertLevel = Field(..., description="预警等级")
    notify_method: list[str] = Field(..., min_length=1, description="通知方式")
    notify_users: list[str] = Field(default_factory=list, description="通知用户列表；当前无投递实现，允许留空")
    notify_frequency: NotifyFrequency = Field(default="first", description="通知频率")
    effective_time: EffectiveTime = Field(default="all_day", description="生效时段类型")
    custom_time_start: str | None = Field(default=None, description="自定义开始时间")
    custom_time_end: str | None = Field(default=None, description="自定义结束时间")
    is_enabled: bool = Field(default=True, description="是否启用")


class EnergyAlertRuleUpdate(BaseModel):
    rule_name: str | None = Field(default=None, min_length=1, max_length=200)
    rule_description: str | None = Field(default=None, max_length=500)
    energy_type: EnergyType | None = Field(default=None)
    monitor_metric: MonitorMetric | None = Field(default=None)
    threshold_type: ThresholdType | None = Field(default=None)
    threshold_value: float | None = Field(default=None, gt=0)
    unit: str | None = Field(default=None, min_length=1, max_length=20)
    alert_level: AlertLevel | None = Field(default=None)
    notify_method: list[str] | None = Field(default=None, min_length=1)
    notify_users: list[str] | None = Field(default=None)
    notify_frequency: NotifyFrequency | None = Field(default=None)
    effective_time: EffectiveTime | None = Field(default=None)
    custom_time_start: str | None = Field(default=None)
    custom_time_end: str | None = Field(default=None)
    is_enabled: bool | None = Field(default=None)


class EnergyAlertRuleResponse(BaseModel):
    id: StrUUID
    rule_name: str
    rule_description: str | None
    energy_type: str
    monitor_metric: str
    threshold_type: str
    threshold_value: float
    unit: str
    alert_level: str
    notify_method: list[str]
    notify_users: list[str]
    notify_frequency: str
    effective_time: str
    custom_time_start: str | None
    custom_time_end: str | None
    is_enabled: bool
    created_at: datetime
    updated_at: datetime


class EnergyAlertRecordResponse(BaseModel):
    id: StrUUID
    rule_id: StrUUID
    device_config_id: StrUUID | None
    energy_type: str
    alert_level: str
    trigger_value: float
    threshold_value: float
    unit: str
    alert_time: datetime
    status: str
    processed_by: str | None
    processed_at: datetime | None
    process_note: str | None
    created_at: datetime


class AlertRecordProcessRequest(BaseModel):
    status: Literal["processed", "ignored"] = Field(..., description="处理结果")
    process_note: str | None = Field(default=None, max_length=500, description="处理备注")


# ── 飞书导入 ──


class BitableCrossImportRequest(BaseModel):
    """飞书多维表格交叉表导入请求"""

    year: int | None = Field(default=None, ge=2020, le=2030, description="年份，如 2026")
    month: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}$", description="月份，如 2026-06")


class FeishuEnergyImportRequest(BaseModel):
    """飞书表格导入请求"""

    spreadsheet_token: str = Field(..., description="飞书电子表格 token")
    sheet_id: str | None = Field(default=None, description="工作表 ID，为空则取第一个")
    source: str = Field(default="feishu", max_length=50, description="数据来源标识")
    dry_run: bool = Field(default=False, description="试运行，只解析不写入")


class FeishuEnergyImportResponse(BaseModel):
    """飞书表格导入结果"""

    workshops_created: int = 0
    workshops_existing: int = 0
    records_created: int = 0
    records_updated: int = Field(default=0, description="值真发生变化的已有记录数（与 records_skipped 区分）")
    records_skipped: int = Field(default=0, description="因找不到车间而未写入的记录数")
    errors: list[str] = Field(default_factory=list)


# ── 单耗目标管理 ──


class UnitConsumptionTargetCreate(BaseModel):
    """创建单耗目标请求"""

    workshop_id: str = Field(..., description="车间ID (UUID)")
    target_month: str = Field(..., pattern=r"^\d{4}-\d{2}$", description="目标月份，格式 YYYY-MM")
    target_unit_consumption: float = Field(..., gt=0, le=100, description="目标单耗（kWh/kg）")


class UnitConsumptionTargetUpdate(BaseModel):
    """更新单耗目标请求"""

    target_unit_consumption: float = Field(..., gt=0, le=100, description="目标单耗（kWh/kg）")


class UnitConsumptionTargetResponse(BaseModel):
    """单耗目标响应"""

    id: str
    workshop_id: str
    workshop_name: str | None = None
    target_month: str
    target_unit_consumption: float
    created_at: datetime


class AISuggestion(BaseModel):
    """AI 建议对象"""

    status: str = Field(..., description="状态：normal/warning/critical/info/unknown")
    summary: str = Field(..., description="一句话总结")
    detailed_analysis: str = Field(..., description="详细分析")
    recommendations: list[str] = Field(..., description="建议列表")
    confidence_level: Literal["high", "medium", "low"] = Field(..., description="置信度")


class AIAnalysisRequest(BaseModel):
    """AI 能耗分析请求（V2 - 支持单耗分析）"""

    workshop_id: str = Field(..., description="车间ID (UUID)")
    analysis_month: str = Field(..., pattern=r"^\d{4}-\d{2}$", description="分析月份，格式 YYYY-MM")
    production_items: list[dict[str, object]] = Field(
        ..., min_length=1, description="产品产量列表，每项包含 product_name 和 quantity"
    )
    include_ai_suggestion: bool = Field(default=True, description="是否包含 AI 建议")


class ProductionItemDetail(BaseModel):
    """产品产量明细"""

    product_name: str
    quantity: float
    unit: str = "kg"
    conversion_factor: float
    converted_quantity: float


class AIAnalysisResponse(BaseModel):
    """AI 能耗分析响应（支持多产品）"""

    workshop_id: str
    workshop_name: str
    analysis_month: str
    total_energy_kwh: float
    production_items: list[ProductionItemDetail]
    converted_production: float
    actual_unit_consumption: float
    target_unit_consumption: float | None = None
    deviation_rate: float | None = None
    deviation_status: Literal["normal", "warning", "critical", "unknown"]
    ai_suggestion: AISuggestion | None = None

    model_config = {"from_attributes": False}


class EnergyAiJobState(BaseModel):
    """AI 能耗分析后台任务状态"""

    status: Literal["running", "done", "failed"]
    result: AIAnalysisResponse | None = None
    error: str | None = None


class EnergyAiJobStateApiResponse(BaseModel):
    """AI 能耗分析后台任务状态响应包装"""

    code: int = 200
    message: str = "success"
    data: EnergyAiJobState


# ── 平台信息 ──


class EnergyPlatformResponse(BaseModel):
    code: str
    name: str


class EnergyPlatformListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[EnergyPlatformResponse]


# ── 月度汇总 ──


class MonthlySummaryItem(BaseModel):
    total_value: float
    unit: str


class MonthlySummaryApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: dict[str, MonthlySummaryItem]


# ─ API Response Wrappers ──


class EnergyWorkshopApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: EnergyWorkshopResponse


class EnergyWorkshopListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[EnergyWorkshopResponse]
    meta: dict[str, Any] | None = None


class EnergyDeviceConfigApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: EnergyDeviceConfigResponse


class EnergyDeviceConfigListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[EnergyDeviceConfigResponse]
    meta: dict[str, Any] | None = None


class EnergyAlertRuleApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: EnergyAlertRuleResponse


class EnergyAlertRuleListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[EnergyAlertRuleResponse]
    meta: dict[str, Any] | None = None


class EnergyAlertRecordApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: EnergyAlertRecordResponse


class EnergyAlertRecordListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[EnergyAlertRecordResponse]
    meta: dict[str, Any] | None = None


class EnergyMonthlyRecordApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: EnergyMonthlyRecordResponse


class EnergyMonthlyRecordListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[EnergyMonthlyRecordResponse]
    meta: dict[str, Any] | None = None


class EnergyMonthlyBatchCreateApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: dict[str, Any]


class EnergyDataListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[EnergyDataResponse]
    meta: dict[str, Any] | None = None


class EnergyStatisticsApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[EnergyStatisticsResponse]


class CollectLogListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[CollectLogResponse]
    meta: dict[str, Any] | None = None


class CollectLogDetailApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: CollectLogDetailResponse


class CollectTriggerApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: dict[str, Any]


class EnergyOverviewSummary(BaseModel):
    """总览汇总：各能源类型合计"""

    total_electricity: float = 0
    total_water: float = 0
    total_steam: float = 0
    total_natural_gas: float = 0


class EnergyOverviewTrendPoint(BaseModel):
    """总览趋势数据点"""

    time: str
    value: float
    type: str


class EnergyOverviewDistributionPoint(BaseModel):
    """总览分布数据点（按车间 + 能源类型分组）"""

    group_key: str
    total_value: float
    unit: str
    energy_type: str = Field(description="能源类型，前端据此把电/水/汽/气分开画饼图")
    data_count: int


class EnergyOverviewResponse(BaseModel):
    """能源总览数据"""

    summary: EnergyOverviewSummary
    trend: list[EnergyOverviewTrendPoint]
    distribution: list[EnergyOverviewDistributionPoint]


class EnergyOverviewApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: EnergyOverviewResponse


class FeishuImportApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: FeishuEnergyImportResponse


class FeishuImportJobState(BaseModel):
    """飞书表格月度能耗导入后台任务状态。"""

    job_id: str
    status: Literal["running", "done", "failed"]
    result: FeishuEnergyImportResponse | None = None
    error: str | None = None


class FeishuImportJobStateApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: FeishuImportJobState


class SyncJobResultDetail(BaseModel):
    """按年导入时 `details` 的单月条目。"""

    model_config = ConfigDict(extra="ignore")

    table: str | None = None
    status: str | None = None
    message: str | None = None
    total_created: int | None = None
    total_updated: int | None = None
    total_parsed: int | None = None
    total_errors: int | None = None
    errors: list[str] | None = None
    rollup_warnings: list[str] | None = None


class SyncJobSection(BaseModel):
    """`/sync/bitable` 的分项结果（车间、月度记录各自计数）。"""

    model_config = ConfigDict(extra="ignore")

    status: str | None = None
    message: str | None = None
    created: int | None = None
    updated: int | None = None
    total: int | None = None


class SyncJobResult(BaseModel):
    """6 个 `/sync*` 任务结果的并集。

    字段为 None 表示该任务类型不产出它。这里刻意保留两套命名
    （`bitable_sync` 用 `created`/`updated`/`total`，两个 bitable 导入器用
    `total_created`/`total_updated`），因为统一命名要改导入器返回值和它们的
    既有断言；`D-49` 正是这两套命名混用造成的。
    `extra="ignore"` 是必需的：导入器会加 `rollup_warnings` 等键，且 `details`
    条目键集随月份变化。
    """

    model_config = ConfigDict(extra="ignore")

    status: str | None = None
    message: str | None = None
    table: str | None = None
    year: int | None = None
    months_imported: int | None = None
    tables_imported: int | None = None
    total_created: int | None = None
    total_updated: int | None = None
    total_parsed: int | None = None
    total_errors: int | None = None
    auto_check_alerts: int | None = None
    errors: list[str] | None = None
    rollup_warnings: list[str] | None = None
    details: list[SyncJobResultDetail] | None = None
    created: int | None = None
    updated: int | None = None
    total: int | None = None
    workshops: SyncJobSection | None = None
    monthly_records: SyncJobSection | None = None


class SyncJobStatus(BaseModel):
    """异步导入任务的状态句柄。

    提交端点只回 `status="running"` + `job_id`，计数必须轮询
    `GET /api/v1/energy/jobs/{job_id}` 才能拿到（`D-48`）。
    """

    job_id: str
    status: Literal["running", "done", "failed"]
    result: SyncJobResult | None = None
    error: str | None = None


class SyncJobApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: SyncJobStatus


class UnitConsumptionTargetApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: UnitConsumptionTargetResponse


class EnergyDeleteResponse(BaseModel):
    """通用删除响应"""

    code: int = 200
    message: str = "删除成功"
    data: None = None


class AIAnalysisApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: AIAnalysisResponse
