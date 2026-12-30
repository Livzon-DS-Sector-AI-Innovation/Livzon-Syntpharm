"""反应安全评估的请求/响应模型（Pydantic v2）。"""

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

MaterialRole = Literal["reactant", "product", "reagent", "solvent", "catalyst", "impurity"]
RiskGrade = Literal["low", "medium", "high", "unknown"]
WasteType = Literal["gas", "liquid", "solid"]
FindingCategory = Literal["thermal", "hazard", "feeding", "waste", "regulatory"]

_ORM = ConfigDict(from_attributes=True)


# ------------------------------------------------------------------ 物料
class MaterialCreate(BaseModel):
    role: MaterialRole
    name: str = Field(max_length=200)
    alias: str | None = Field(default=None, max_length=300, description="别名（代号等，多个用 / 分隔）")
    cas_number: str | None = Field(default=None, max_length=50)
    molecular_formula: str | None = Field(default=None, max_length=200)
    molecular_weight: float | None = None
    equivalents: float | None = None
    mass: float | None = None
    is_limiting: bool = False
    sort_order: int = 0
    notes: str | None = None
    smiles: str | None = Field(default=None, max_length=1000, description="SMILES，用于结构式渲染")


class MaterialUpdate(BaseModel):
    role: MaterialRole | None = None
    name: str | None = Field(default=None, max_length=200)
    alias: str | None = Field(default=None, max_length=300, description="别名（代号等，多个用 / 分隔）")
    cas_number: str | None = Field(default=None, max_length=50)
    molecular_formula: str | None = Field(default=None, max_length=200)
    molecular_weight: float | None = None
    equivalents: float | None = None
    mass: float | None = None
    is_limiting: bool | None = None
    sort_order: int | None = None
    notes: str | None = None
    smiles: str | None = Field(default=None, max_length=1000, description="SMILES，用于结构式渲染")


class MaterialRead(BaseModel):
    model_config = _ORM

    id: uuid.UUID
    reaction_id: uuid.UUID
    role: MaterialRole
    name: str
    alias: str | None = Field(default=None, description="别名（代号等，多个用 / 分隔）")
    cas_number: str | None
    molecular_formula: str | None
    molecular_weight: float | None
    equivalents: float | None
    mass: float | None
    is_limiting: bool
    sort_order: int
    notes: str | None
    smiles: str | None = Field(default=None, description="SMILES，结构式渲染来源")
    iupac_name: str | None = Field(default=None, description="IUPAC 名称")
    structure: str | None = Field(default=None, description="结构式缩略图（PNG data URI）")
    regulatory_lists: list[str] = Field(default_factory=list, description="命中的法规清单名称")
    has_sds: bool = Field(default=False, description="该 CAS 是否已有 SDS 文件")


# ------------------------------------------------------------------ 反应
class ReactionCreate(BaseModel):
    project_id: uuid.UUID
    step_no: int = Field(ge=1)
    step_name: str = Field(max_length=200)
    process_description: str | None = None
    notes: str | None = None


class ReactionUpdate(BaseModel):
    step_no: int | None = Field(default=None, ge=1)
    step_name: str | None = Field(default=None, max_length=200)
    equation_text: str | None = None
    process_description: str | None = None
    notes: str | None = None


class ReactionRead(BaseModel):
    model_config = _ORM
    #: 免于量热测试（低热风险步骤可不做量热，但要在报告里说明）
    thermal_waived: bool = False
    thermal_waive_reason: str | None = None

    id: uuid.UUID
    project_id: uuid.UUID
    step_no: int
    step_name: str
    equation_text: str | None
    equation_format: str | None
    equation_object_key: str | None = Field(default=None, description="结构文件对象键，供下载代理使用")
    equation_structure: str | None = Field(default=None, description="方程式结构图（PNG data URI），无 SMILES 时为空")
    is_balanced: bool | None
    balance_message: str | None
    process_description: str | None
    process_object_key: str | None = Field(default=None, description="工艺描述原文件对象键，供下载代理使用")
    process_file_name: str | None = Field(default=None, description="工艺描述原文件名")
    status: str
    latest_grade: str | None
    latest_run_id: uuid.UUID | None
    assessed_at: datetime | None
    notes: str | None
    created_at: datetime
    updated_at: datetime


class FeedingRiskRead(BaseModel):
    """投料环节风险条目（评估时生成）。"""

    model_config = _ORM

    id: uuid.UUID
    run_id: uuid.UUID
    reaction_id: uuid.UUID
    step_desc: str | None = None
    risk_level: str | None = None
    reason: str | None = None
    suggestion: str | None = None
    source: str | None = None
    sort_order: int = 0


class WasteStreamRead(BaseModel):
    """三废条目（评估时生成）。"""

    model_config = _ORM

    id: uuid.UUID
    run_id: uuid.UUID
    waste_type: str | None = None
    component: str | None = None
    amount: str | None = None
    handling: str | None = None
    sort_order: int = 0


# ------------------------------------------------------------------ HAZOP
class HazopStageAssessment(BaseModel):
    """一个阶段的判断结果（得分与档位由矩阵现算）。"""

    likelihood: int | None = None
    severity: str | None = None
    score: int | None = None
    band: str | None = None


class HazopDeviationRead(BaseModel):
    """HAZOP 偏差单元格。"""

    id: uuid.UUID
    node_id: uuid.UUID
    parameter: str
    guide_word: str
    deviation_text: str
    applicable: bool
    causes: str | None = None
    consequences: str | None = None
    existing_safeguards: str | None = None
    recommendation: str | None = None
    original: HazopStageAssessment = Field(default_factory=HazopStageAssessment)
    reduced: HazopStageAssessment = Field(default_factory=HazopStageAssessment)
    suggested: HazopStageAssessment = Field(default_factory=HazopStageAssessment)
    edited: bool = False


class HazopNodeRead(BaseModel):
    """HAZOP 节点及其偏差。"""

    id: uuid.UUID
    step_index: int
    operation: str | None = None
    design_intent: str | None = None
    source_passage: str | None = None
    deviations: list[HazopDeviationRead] = Field(default_factory=list)


class HazopBandStats(BaseModel):
    """按档位统计（只看适用偏差的当前判断）。"""

    very_high: int = 0
    high: int = 0
    medium: int = 0
    low: int = 0
    unknown: int = 0


class HazopGridRead(BaseModel):
    """整张 HAZOP 网格。"""

    nodes: list[HazopNodeRead] = Field(default_factory=list)
    node_count: int = 0
    deviation_count: int = 0
    applicable_count: int = 0
    stats: HazopBandStats = Field(default_factory=HazopBandStats)


class HazopDeviationUpdate(BaseModel):
    """人工修订：文字内容或某一阶段的判断。"""

    causes: str | None = Field(default=None, max_length=2000)
    consequences: str | None = Field(default=None, max_length=2000)
    existing_safeguards: str | None = Field(default=None, max_length=2000)
    recommendation: str | None = Field(default=None, max_length=2000)
    original_likelihood: int | None = Field(default=None, ge=1, le=5)
    original_severity: str | None = Field(default=None, max_length=1)
    reduced_likelihood: int | None = Field(default=None, ge=1, le=5)
    reduced_severity: str | None = Field(default=None, max_length=1)
    suggested_likelihood: int | None = Field(default=None, ge=1, le=5)
    suggested_severity: str | None = Field(default=None, max_length=1)


class HazopJobRead(BaseModel):
    """内容生成任务状态。"""

    model_config = _ORM

    id: uuid.UUID
    run_id: uuid.UUID
    status: str
    total: int = 0
    done: int = 0
    error: str | None = None


class HazopGridApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: HazopGridRead


class HazopGenerateResult(BaseModel):
    """生成网格的即时结果（确定性、秒级完成，无需异步）。"""

    run_id: uuid.UUID
    node_count: int
    deviation_count: int
    applicable_count: int
    message: str = "网格已生成"


class HazopGenerateApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: HazopGenerateResult


class HazopContentResult(BaseModel):
    """内容生成任务提交结果。"""

    reaction_id: uuid.UUID
    job_id: uuid.UUID | None = None
    status: str = "running"
    message: str = "已提交内容生成，请稍后刷新"


class HazopContentApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: HazopContentResult


class HazopDeviationApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: HazopDeviationRead


# ------------------------------------------------------------------ 综合评价
class OverallRatingRead(BaseModel):
    """反应级综合评价：热释放（风险矩阵）与 HAZOP 取更差。"""

    reaction_id: uuid.UUID
    overall_grade: str = Field(default="unknown", description="low/medium/high/unknown")
    heat_grade: str | None = Field(default=None, description="热释放矩阵等级映射")
    hazop_grade: str | None = Field(default=None, description="HAZOP 折叠后的等级")
    hazard_level: str | None = Field(default=None, description="工艺危险度 1~5 级（单独展示，不并入综合）")
    hazop_top_band: str | None = Field(default=None, description="HAZOP 最高档位")
    hazop_counts: dict[str, int] = Field(default_factory=dict, description="当前档位分布")
    has_thermal: bool = False
    has_hazop: bool = False
    hazop_deviations: int = 0
    #: 免于量热测试（低热风险步骤不做量热，概览显示「免评估」）
    thermal_waived: bool = False
    note: str = "综合等级 = 热释放(风险矩阵) 与 HAZOP 评级中更差的一个；工艺危险度单独展示，不并入综合等级"


class OverallRatingApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OverallRatingRead


class ReactionDetail(ReactionRead):
    materials: list[MaterialRead] = Field(default_factory=list)
    thermal: "ThermalStudyRead | None" = None
    #: 最近一次**成功**运行生成的投料风险与三废（未评估时为空）
    feeding_risks: list[FeedingRiskRead] = Field(default_factory=list)
    waste_streams: list[WasteStreamRead] = Field(default_factory=list)
    #: 最近一次运行的状态（succeeded/failed/running），失败时前端提示重新评估
    latest_run_status: str | None = None
    #: 最近一次失败的原因，供提示文案使用
    latest_run_error: str | None = None


# ------------------------------------------------------------------ 放热
class ThermalParams(BaseModel):
    tp: float | None = None
    mtt: float | None = None
    mtsr: float | None = None
    tmrad: float | None = None
    td24: float | None = None
    delta_tad: float | None = None
    delta_h: float | None = None
    decomposition_heat: float | None = None


class ThermalStudyRead(BaseModel):
    model_config = _ORM

    id: uuid.UUID
    reaction_id: uuid.UUID
    file_name: str | None
    object_key: str | None
    file_size: int | None
    params: dict[str, Any] | None
    source: str
    study_ref: str | None
    report_page: str | None = None
    notes: str | None
    created_at: datetime


class ThermalStudyUpsert(BaseModel):
    params: ThermalParams
    study_ref: str | None = Field(default=None, max_length=200)
    report_page: str | None = Field(default=None, max_length=100, description="报告页码，如「第23、25页」")
    notes: str | None = None


# ------------------------------------------------------------------ 评级
class IndicatorGrade(BaseModel):
    key: str
    label: str
    value: float | None
    grade: RiskGrade
    threshold_hint: str | None = None


class ThermalGrading(BaseModel):
    grade: RiskGrade
    grade_label: str
    indicators: list[IndicatorGrade]
    missing: list[str] = Field(default_factory=list, description="缺少的参数键")
    mtsr_over_mtt: bool = Field(default=False, description="MTSR > MTT，需警惕二次反应")


# ------------------------------------------------------------ GB/T 42300 五项评级
class GbtRatingItem(BaseModel):
    """单项评级结果（物质分解热 / 失控严重度 / 失控可能性 / 风险矩阵 / 工艺危险度）。"""

    key: str
    label: str
    level: str | None = Field(default=None, description="等级文案，如「1级」「I」；参数不足时为 None")
    level_index: int | None = Field(default=None, description="等级数值（I 记为 1），供排序与配色使用")
    value: float | None = Field(default=None, description="参与判定的参数值")
    unit: str | None = Field(default=None, description="参数单位，如 J/g、K、h")
    hint: str | None = Field(default=None, description="判级口径说明")
    basis: str | None = Field(default=None, description="依据参数的实测值说明")
    missing_params: list[str] = Field(default_factory=list, description="该项评级缺少的参数键")


class GbtThermalResult(BaseModel):
    """热释放维度的国标五项评级结果。"""

    has_params: bool = Field(default=False, description="该反应是否已录入放热参数")
    params: dict[str, Any] | None = Field(default=None, description="已录入的放热参数原值")
    ratings: list[GbtRatingItem] = Field(default_factory=list)
    risk_grade: str | None = Field(default=None, description="由风险矩阵映射的风险色 low/medium/high")
    mtsr_over_mtt: bool = Field(default=False, description="MTSR > MTT，存在冲料（二次反应）风险")
    missing: list[str] = Field(default_factory=list, description="全部缺失的参数键")
    note: str = Field(
        default="热释放评级（不含投料风险与 HAZOP），不等同于综合风险等级",
        description="口径说明，避免被误当成最终结论",
    )


# ------------------------------------------------------------------ 总览
class ReactionSummary(BaseModel):
    model_config = _ORM

    id: uuid.UUID
    step_no: int
    step_name: str
    status: str
    latest_grade: str | None
    assessed_at: datetime | None
    #: 免于量热测试：最新等级为空时，总览据此显示「免评估」而不是「未评估」
    thermal_waived: bool = False


class ProjectOverviewItem(BaseModel):
    project_id: uuid.UUID
    project_name: str
    cas_number: str | None = None
    reaction_count: int = 0
    assessed_count: int = 0
    max_grade: RiskGrade = "unknown"
    last_assessed_at: datetime | None = None
    reactions: list[ReactionSummary] = Field(default_factory=list)


class OverviewStats(BaseModel):
    project_total: int
    reaction_total: int
    high_risk_total: int
    pending_total: int


class OverviewResponse(BaseModel):
    stats: OverviewStats
    items: list[ProjectOverviewItem]


# ------------------------------------------------------------------ 评估任务
class AssessmentSubmitResponse(BaseModel):
    run_id: uuid.UUID
    job_id: uuid.UUID | None
    reused: bool = Field(description="是否复用了正在运行的任务")


class AssessmentJobStatus(BaseModel):
    run_id: uuid.UUID
    reaction_id: uuid.UUID
    status: str
    stage: str | None
    stage_index: int
    stage_total: int
    grade: RiskGrade | None = None
    error: str | None = None
    finished: bool = False


class FindingRead(BaseModel):
    model_config = _ORM

    id: uuid.UUID
    category: FindingCategory
    severity: str
    title: str
    detail: str | None
    sort_order: int


class AssessmentRunRead(BaseModel):
    model_config = _ORM

    id: uuid.UUID
    reaction_id: uuid.UUID
    status: str
    stage: str | None
    grade: str | None
    error: str | None
    started_at: datetime | None
    finished_at: datetime | None
    created_at: datetime


class AssessmentRunDetail(AssessmentRunRead):
    thermal: ThermalGrading | None = None
    findings: list[FindingRead] = Field(default_factory=list)
    feeding_risks: list[FeedingRiskRead] = Field(default_factory=list)
    wastes: list[WasteStreamRead] = Field(default_factory=list)


# ------------------------------------------------------------------ 法规清单
class RegulatoryListCreate(BaseModel):
    code: str = Field(max_length=50)
    name: str = Field(max_length=200)
    authority: str | None = Field(default=None, max_length=100)
    version: str | None = Field(default=None, max_length=50)
    description: str | None = None
    is_active: bool = True
    sort_order: int = 0


class RegulatoryListUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=200)
    authority: str | None = Field(default=None, max_length=100)
    version: str | None = Field(default=None, max_length=50)
    description: str | None = None
    is_active: bool | None = None
    sort_order: int | None = None


class RegulatoryListRead(BaseModel):
    model_config = _ORM

    id: uuid.UUID
    code: str
    name: str
    authority: str | None
    version: str | None
    description: str | None
    is_active: bool
    sort_order: int
    #: seed=内置名录 / upload=企业上传
    source: str = "seed"
    #: 条目数（列表页直接展示，避免前端逐条请求）
    entry_count: int = 0


class RegulatoryHitRead(BaseModel):
    model_config = _ORM

    id: uuid.UUID
    list_id: uuid.UUID
    cas_number: str
    material_name: str
    matched_item: str
    category: str | None
    limit_value: str | None
    source: str


class RegulatoryHitItemCreate(BaseModel):
    cas_number: str = Field(max_length=50)
    material_name: str = Field(max_length=200)
    matched_item: str = Field(max_length=500)
    category: str | None = Field(default=None, max_length=100)
    limit_value: str | None = Field(default=None, max_length=200)


# ------------------------------------------------------------------ 报告与模板
class ReportExportResponse(BaseModel):
    object_key: str
    file_name: str
    file_size: int | None = None


class TemplateFileInfo(BaseModel):
    model_config = _ORM

    id: uuid.UUID
    name: str
    deliverable_type: str
    file_name: str | None = None
    file_size: int | None = None
    #: 对象键：前端据此走附件代理下载母本
    file_object_key: str | None = None
    #: 上传/替换时间（母本是覆盖式更新，取 updated_at）
    updated_at: datetime | None = None


ReactionDetail.model_rebuild()


# ------------------------------------------------------------------ 通用结果与统一信封
class SaIdResult(BaseModel):
    id: uuid.UUID


class SaUploadResult(BaseModel):
    object_key: str
    file_name: str
    file_size: int
    content_type: str | None = None
    #: SDS 上传会自动排队解析，这里回传任务 ID（其他类型上传为 None）
    job_id: uuid.UUID | None = None


class SaProcessDescriptionResult(SaUploadResult):
    text: str = Field(description="从 docx 抽取的正文")


class SaProcessDescriptionApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: SaProcessDescriptionResult


class SaOverviewApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OverviewResponse


class SaReactionListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[ReactionRead]


class SaReactionApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: ReactionDetail


class SaReactionBriefApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: ReactionRead


class SaMaterialListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[MaterialRead]


class SaMaterialApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: MaterialRead


class SaThermalStudyApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: ThermalStudyRead


class SaThermalGradingApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: GbtThermalResult


class ProcessExtractResult(BaseModel):
    """工艺描述提取的即时返回：任务已入队。"""

    reaction_id: uuid.UUID
    status: str = Field(default="extracting", description="extracting/done/failed")
    job_id: uuid.UUID | None = None
    message: str = "已提交提取，请稍后查看物料清单"


class HeatParseResult(BaseModel):
    """放热报告识别的即时返回：任务已入队。"""

    reaction_id: uuid.UUID
    status: str = Field(default="parsing", description="parsing/done/failed")
    job_id: uuid.UUID | None = None
    file_name: str | None = None
    message: str = "已提交识别，请稍后刷新查看参数"


class SaHeatParseApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: HeatParseResult


class EquationReparseResult(BaseModel):
    """重新解析结构文件的结果。"""

    reaction_id: uuid.UUID
    equation_text: str | None = None
    is_balanced: bool | None = None
    substances: int = 0
    materials_backfilled: int = 0


class SaEquationReparseApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: EquationReparseResult


class ProjectReportResult(BaseModel):
    """项目报告导出结果。"""

    object_key: str
    file_name: str
    file_size: int | None = None


class SaProjectReportApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: ProjectReportResult


class ProseDraftResult(BaseModel):
    """报告正文起草结果。"""

    intro: str | None = None
    conclusion: str | None = None


class SaProseDraftApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: ProseDraftResult


class SaProcessExtractApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: ProcessExtractResult


class CasLookupResult(BaseModel):
    """CAS 补全的即时返回：任务已入队。"""

    reaction_id: uuid.UUID
    status: str = Field(default="looking", description="looking/done/failed")
    job_id: uuid.UUID | None = None
    message: str = "已提交 CAS 查询，请稍后查看物料清单"


class SaCasLookupApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: CasLookupResult


class SaIdApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: SaIdResult


class SaUploadApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: SaUploadResult


class SdsFileRead(BaseModel):
    """SDS 文件及其解析状态（前端列表用）。"""

    id: uuid.UUID
    cas_number: str | None = None
    file_name: str
    file_size: int | None = None
    object_key: str
    status: str = Field(default="pending", description="pending/parsing/done/failed")
    product_name: str | None = None
    signal_word: str | None = None
    ghs_codes: list[str] = Field(default_factory=list)
    hazard_statements: list[str] = Field(default_factory=list)
    physical_state: str | None = None
    is_flammable: bool | None = None
    is_toxic: bool | None = None
    is_corrosive: bool | None = None
    is_explosive: bool | None = None
    flash_point: str | None = None
    boiling_point: str | None = None
    lel: str | None = Field(default=None, description="爆炸下限（SDS 原文，单位 %）")
    uel: str | None = Field(default=None, description="爆炸上限（SDS 原文，单位 %）")
    error: str | None = None
    created_at: datetime


class SaSdsListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[SdsFileRead]


class SdsParseResult(BaseModel):
    """触发解析的即时返回：任务已入队。"""

    file_id: uuid.UUID
    status: str
    job_id: uuid.UUID | None = None
    message: str = "已提交解析，请稍后刷新查看结果"


class SaSdsParseApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: SdsParseResult


class SdsParsePendingItem(BaseModel):
    """批量解析中单个已提交的文件。"""

    file_id: uuid.UUID
    job_id: uuid.UUID
    file_name: str


class SdsParsePendingResult(BaseModel):
    """批量解析提交结果。"""

    submitted: list[SdsParsePendingItem] = Field(default_factory=list)
    skipped: int = 0


class SaSdsParsePendingApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: SdsParsePendingResult


class SaAssessmentSubmitApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: AssessmentSubmitResponse


class SaAssessmentJobApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: AssessmentJobStatus


class SaAssessmentRunListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[AssessmentRunRead]


class SaAssessmentRunApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: AssessmentRunDetail


class SaRegulatoryListListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[RegulatoryListRead]


class SaRegulatoryListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: RegulatoryListRead


class RegulatoryHitPage(BaseModel):
    """清单条目分页结果。"""

    items: list[RegulatoryHitRead] = Field(default_factory=list)
    total: int = 0
    page: int = 1
    page_size: int = 20


class RegulatoryHitPageApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: RegulatoryHitPage


class SaRegulatoryHitListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[RegulatoryHitRead]


class SaReportExportApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: ReportExportResponse


class SaTemplateFileApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: TemplateFileInfo


class SaTemplateFileListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[TemplateFileInfo]


# ------------------------------------------------------------------ 法规清单管理
class RegulatoryImportSkippedItem(BaseModel):
    """导入时被跳过的行及原因。"""

    row: int
    reason: str


class RegulatoryImportReportRead(BaseModel):
    """导入结果：成功/跳过条数与逐行原因。"""

    list_id: uuid.UUID | None = None
    list_name: str = ""
    mode: str = "overwrite"
    inserted: int = 0
    replaced: int = 0
    skipped_total: int = 0
    skipped: list[RegulatoryImportSkippedItem] = Field(default_factory=list)


class SaRegulatoryImportApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: RegulatoryImportReportRead


class RegulatoryBatchListRef(BaseModel):
    id: uuid.UUID
    name: str


class RegulatoryBatchDetail(BaseModel):
    """一条「物质 × 清单」命中明细。"""

    materials: list[str] = Field(default_factory=list)
    cas: str
    list_id: str
    list_name: str
    item: str
    category: str | None = None
    limit: str | None = None


class RegulatoryBatchRow(BaseModel):
    """一个反应在各清单上的命中情况。"""

    reaction_id: uuid.UUID
    step_no: int
    step_name: str
    counts: dict[str, int] = Field(default_factory=dict, description="list_id → 命中物质数（按 CAS 去重）")
    #: 命中组合数（物质 × 清单），同一物质命中两份清单算两条
    total: int = 0
    #: 涉及的物质种类数（按 CAS 去重），与 total 的区别要在界面上讲清楚
    cas_count: int = 0
    details: list[RegulatoryBatchDetail] = Field(default_factory=list)


class RegulatoryBatchCheckRead(BaseModel):
    lists: list[RegulatoryBatchListRef] = Field(default_factory=list)
    rows: list[RegulatoryBatchRow] = Field(default_factory=list)
    totals: dict[str, int] = Field(default_factory=dict, description="list_id → 全库命中合计")


class SaRegulatoryBatchApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: RegulatoryBatchCheckRead


class RegulatoryBatchCheckRequest(BaseModel):
    """批量检查范围：不传 project_id 表示全库。"""

    project_id: uuid.UUID | None = None


# ------------------------------------------------------------------ 报告导出记录
class ReportExportItem(BaseModel):
    """一次报告导出的记录。"""

    model_config = _ORM

    id: uuid.UUID
    scope: str = "reaction"
    project_id: uuid.UUID
    reaction_id: uuid.UUID | None = None
    step_name: str | None = None
    file_name: str
    object_key: str
    file_size: int | None = None
    template_name: str | None = None
    created_at: datetime


class ReportExportPage(BaseModel):
    items: list[ReportExportItem] = Field(default_factory=list)
    total: int = 0
    page: int = 1
    page_size: int = 20


class SaReportExportPageApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: ReportExportPage


class ReportExportDeleteResult(BaseModel):
    deleted: bool = True


class SaReportExportDeleteApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: ReportExportDeleteResult


# ---------------------------------------------------- 从工艺描述提取投料量/当量
class QuantityProposalRead(BaseModel):
    material_id: uuid.UUID
    name: str
    role: str
    current_mass: float | None = None
    current_equivalents: float | None = None
    mass: float | None = None
    equivalents: float | None = None
    volume: str | None = None
    snippet: str = ""
    fillable: bool = True


class SaQuantityPreviewApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[QuantityProposalRead]


class QuantityApplyItem(BaseModel):
    material_id: uuid.UUID
    mass: float | None = None
    equivalents: float | None = None


class QuantityApplyResult(BaseModel):
    updated: int = 0


class SaQuantityApplyApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QuantityApplyResult


# ------------------------------------------------------------ 物料重复提示
class DuplicateMemberRead(BaseModel):
    id: uuid.UUID
    name: str
    cas_number: str | None = None
    role: str
    role_label: str = ""
    mass: float | None = None
    equivalents: float | None = None


class DuplicateGroupRead(BaseModel):
    key: str
    cas_number: str | None = None
    name: str
    same_role: bool = True
    members: list[DuplicateMemberRead] = Field(default_factory=list)


class SaDuplicateListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[DuplicateGroupRead]


# ------------------------------------------------------------ 批量评估
class BatchAssessItem(BaseModel):
    reaction_id: str
    step_no: int
    step_name: str
    run_id: str | None = None
    job_id: str | None = None
    reused: bool = False
    error: str | None = None


class SaBatchAssessApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[BatchAssessItem]


class ReportExportCleanupRequest(BaseModel):
    """批量清理导出记录的请求。"""

    project_id: uuid.UUID | None = None
    reaction_id: uuid.UUID | None = None
    #: 只保留最近 N 条（与 before_days 二选一，前者优先）
    keep_latest: int = Field(default=20, ge=0, le=500)
    #: 删除 N 天前的记录；给定时忽略 keep_latest
    before_days: int | None = Field(default=None, ge=1, le=3650)
    #: 同时删除对象存储里的文件（默认只软删记录）
    remove_files: bool = False


class ReportExportCleanupResult(BaseModel):
    deleted: int = 0
    kept: int = 0
    files_removed: int = 0


class SaReportExportCleanupApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: ReportExportCleanupResult


class ThermalWaiverUpdate(BaseModel):
    """免于量热测试的标记。"""

    waived: bool = True
    reason: str | None = Field(default=None, max_length=300, description="免量热理由，waived=True 时必填")
