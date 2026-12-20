"""CPV · CQA 分析相关模型。

CQA 清单来自质量检验品种档案（qc_items 的 is_cqa/cqa_name/cqa_order/cluster），
同名多子项归为一簇；这里只承载分析结果，不维护固定清单。
"""

from __future__ import annotations

import uuid
from datetime import date, datetime

from pydantic import BaseModel, Field

from app.shared.schemas import DataResponse


class CpvCqaItem(BaseModel):
    """一个检验项目（子项）。"""

    id: uuid.UUID
    name: str
    unit: str | None = None
    value_type: str
    is_quant: bool
    usl: float | None = None
    lsl: float | None = None
    internal_upper: float | None = None
    internal_lower: float | None = None
    stage: str | None = Field(default=None, description="检验阶段：初检 / 复检")
    sub_label: str | None = Field(default=None, description="合并表头下的子列名，如 毛 / 点 / 备注")
    sort_order: int = 0


class CpvCqaChip(BaseModel):
    """CQA 考察项胶囊；items 为同名子项集合。"""

    name: str
    order: int
    item_count: int
    items: list[CpvCqaItem]


class CpvCqaPoint(BaseModel):
    """趋势图上的一个批次点。"""

    batch_no: str
    production_date: date | None = None
    value: float | None = None
    actual_value: str | None = None
    judge: str


class CpvCqaStats(BaseModel):
    """定量项统计与过程能力。"""

    sample_count: int
    minimum: float | None = None
    maximum: float | None = None
    median: float | None = None
    mean: float | None = None
    std_dev: float | None = None
    usl: float | None = None
    lsl: float | None = None
    internal_upper: float | None = None
    internal_lower: float | None = None
    cp: float | None = None
    cpk: float | None = None
    grade: str | None = None
    grade_reason: str | None = None
    over_internal_count: int = 0
    over_legal_count: int = 0
    trend_direction: str = "平稳"
    missing_date_count: int = 0


class CpvCqaQualRow(BaseModel):
    """定性项的批次汇总行。"""

    batch_no: str
    production_date: date | None = None
    values: dict[str, str | None] = Field(default_factory=dict)


class CpvCqaAnalysis(BaseModel):
    """一次 CQA 分析的完整结果。"""

    cqa_name: str
    standard_code: str
    standard_id: uuid.UUID | None = None
    item: CpvCqaItem
    items: list[CpvCqaItem]
    stats: CpvCqaStats | None = None
    series: list[CpvCqaPoint] = Field(default_factory=list)
    qual_items: list[CpvCqaItem] = Field(default_factory=list, description="该标准下全部定性项目（汇总表列）")
    qual_rows: list[CpvCqaQualRow] = Field(default_factory=list)
    batch_count: int = 0
    truncated: bool = False
    missing_date_count: int = 0


class CpvCqaChipsData(BaseModel):
    standard_code: str
    standard_id: uuid.UUID | None = None
    standards: list[CpvQcStandardOption] = Field(default_factory=list)
    chips: list[CpvCqaChip]


class CpvQcStandardOption(BaseModel):
    """可选的质量标准（新建时勾选用）。"""

    id: uuid.UUID
    code: str


class CpvQcProductCandidate(BaseModel):
    """新建品种时可绑定的质量检验品种。"""

    id: uuid.UUID
    name: str
    abbr: str
    category: str
    std_codes: list[str] = Field(default_factory=list)
    standards: list[CpvQcStandardOption] = Field(default_factory=list)
    batch_count: int = 0


class CpvQcProductCandidateApiResponse(DataResponse[list[CpvQcProductCandidate]]):
    pass


class CpvCqaChipsApiResponse(DataResponse[CpvCqaChipsData]):
    pass


class CpvCqaAnalysisApiResponse(DataResponse[CpvCqaAnalysis]):
    pass


class CpvCqaAiAnalysis(BaseModel):
    """AI 趋势分析结果。

    source=llm 表示大模型生成；source=rule 表示规则文本（degraded=True 说明是大模型失败后回退）。
    """

    cqa_name: str
    item_name: str
    generated_at: datetime
    source: str
    degraded: bool = False
    reason: str | None = None
    paragraphs: list[str] = Field(default_factory=list)


class CpvCqaAiAnalysisApiResponse(DataResponse[CpvCqaAiAnalysis]):
    pass


class CpvCqaAiJobAccepted(BaseModel):
    """AI 分析任务提交回执。"""

    job_id: uuid.UUID


class CpvCqaAiJobAcceptedApiResponse(DataResponse[CpvCqaAiJobAccepted]):
    pass


class CpvCqaAiJobState(BaseModel):
    """AI 分析任务状态（供前端轮询）。"""

    status: str  # running / done / failed
    result: CpvCqaAiAnalysis | None = None
    error: str | None = None


class CpvCqaAiJobStateApiResponse(DataResponse[CpvCqaAiJobState]):
    pass


__all__ = [
    "CpvCqaItem",
    "CpvCqaChip",
    "CpvCqaPoint",
    "CpvCqaStats",
    "CpvCqaQualRow",
    "CpvCqaAnalysis",
    "CpvCqaChipsData",
    "CpvCqaChipsApiResponse",
    "CpvCqaAnalysisApiResponse",
    "CpvCqaAiAnalysis",
    "CpvCqaAiAnalysisApiResponse",
    "CpvCqaAiJobStateApiResponse",
    "CpvCqaAiJobState",
    "CpvCqaAiJobAcceptedApiResponse",
    "CpvCqaAiJobAccepted",
    "CpvQcStandardOption",
    "CpvQcProductCandidate",
    "CpvQcProductCandidateApiResponse",
]
