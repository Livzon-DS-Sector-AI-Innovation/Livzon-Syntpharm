"""质量检验台账的请求/响应模型。

所有结构化响应的 envelope 都是具体模型（含 code / message / data），
禁止 `response_model=dict` 或 `ApiResponse`，否则前端拿不到可靠类型。
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

# 质量检验台账只管理成品：新建时不再接受 raw / intermediate，避免产生中间体数据
CategoryLiteral = Literal["finished"]
ValueTypeLiteral = Literal["quant", "qual", "grade"]


# ── 品种 ────────────────────────────────────────────────
class QcProductCreate(BaseModel):
    """仅建品种（不上传文件）。"""

    name: str = Field(..., min_length=1, max_length=200, description="品种名称")
    abbr: str = Field(..., min_length=2, max_length=16, description="品名缩写，批号前缀")
    category: CategoryLiteral = Field(default="finished", description="物料分类（固定成品）")
    quality_standard: str | None = Field(default=None, max_length=255, description="质量标准")
    status: str = Field(default="active", description="状态")


class QcProductUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    abbr: str | None = Field(default=None, min_length=2, max_length=16)
    category: CategoryLiteral | None = None
    quality_standard: str | None = Field(default=None, max_length=255)
    status: str | None = None


class QcProductResponse(BaseModel):
    id: uuid.UUID
    name: str
    abbr: str
    category: str
    quality_standard: str | None
    source_file_name: str | None
    status: str
    last_inspected_at: datetime | None
    created_at: datetime
    updated_at: datetime


class QcProductListItem(BaseModel):
    """品种列表行，含批次统计。"""

    id: uuid.UUID
    name: str
    abbr: str
    category: str
    quality_standard: str | None
    standard_count: int = Field(default=0, description="该品种下的质量标准数量")
    standard_codes: list[str] = Field(default_factory=list, description="在库标准代码，如 ChP / USP")
    status: str
    last_inspected_at: datetime | None
    batch_count: int = 0
    normal_count: int = 0
    oos_count: int = 0
    internal_count: int = 0
    trend_count: int = 0
    pending_count: int = 0
    pass_rate: float = 0.0
    top_level: str = "pending"


class QcProductListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[QcProductListItem]
    meta: dict[str, object] | None = None


class QcProductDeleteImpact(BaseModel):
    """删除品种前的影响面：删了会牵连什么。"""

    product_id: uuid.UUID
    name: str
    standard_codes: list[str] = Field(default_factory=list, description="该品种的检验标准代码")
    batch_count: int = Field(default=0, description="该品种的检验批次数")
    cqa_item_count: int = Field(default=0, description="已纳入 CQA 的考察项数")
    bound_cpv_names: list[str] = Field(default_factory=list, description="已建档并绑定该品种的 CPV 品种名")
    can_delete: bool = Field(default=True)
    warnings: list[str] = Field(default_factory=list, description="删除后的连带影响说明")


class QcProductDeleteImpactApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcProductDeleteImpact


class QcProductApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcProductResponse


class QcStandardSourceItem(BaseModel):
    """某一层的标准最终取自哪份文件，供导入完成页核对。"""

    column_letter: str
    item_name: str
    layer: str
    layer_label: str
    final_text: str | None = None
    source: str = Field(..., description="excel 结果表 / docx 标准表 / none 留空")
    from_choice: bool = Field(default=False, description="True=按人工裁决，False=默认取值")


class QcBatchImportResult(BaseModel):
    created_count: int = 0
    updated_count: int = 0
    skipped_count: int = 0
    skipped_batch_nos: list[str] = Field(default_factory=list)
    level_counts: dict[str, int] = Field(default_factory=dict)
    date_filled_count: int = 0


class QcBatchImportApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcBatchImportResult


class QcDeleteResponse(BaseModel):
    id: uuid.UUID
    deleted: bool = True


class QcDeleteApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcDeleteResponse


# ── 检验项目 ────────────────────────────────────────────
class QcItemResponse(BaseModel):
    """检验项目；is_applicable 表示在当前标准下是否适用，standard_id 为所属标准。"""

    id: uuid.UUID
    product_id: uuid.UUID
    standard_id: uuid.UUID | None = Field(default=None, description="所属标准；空表示品种级通用项目")
    is_applicable: bool = Field(default=True, description="在当前查看的标准下是否适用")
    item_no: int
    item_name: str
    standard_item_name: str | None = None
    standard_source: str | None = None
    column_group_start: int | None = None
    sub_label: str | None = None
    value_type: str
    unit: str | None
    legal_text: str | None
    internal_text: str | None
    sigma_text: str | None
    source_column: str | None
    is_record_only: bool
    sigma_basis_period: str | None
    sigma_updated_by: uuid.UUID | None
    sigma_updated_at: datetime | None
    sort_order: int
    is_enabled: bool
    cqa_group: str | None = None
    is_cqa: bool = Field(default=False, description="该标准下是否已纳入 CQA")


class QcItemUpdate(BaseModel):
    """修改标准原文（限值以文本保存，不拆上下限）。"""

    legal_text: str | None = None
    internal_text: str | None = None
    sigma_text: str | None = None
    sigma_basis_period: str | None = Field(default=None, max_length=32)
    is_enabled: bool | None = None


class QcItemListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[QcItemResponse]


class CqaGroupRuleBase(BaseModel):
    """CQA 大项映射规则公共字段。"""

    product_id: uuid.UUID | None = Field(default=None, description="生效品种；空表示全局规则")
    pattern: str = Field(min_length=1, max_length=64, description="项目名匹配关键字")
    group_name: str = Field(min_length=1, max_length=64, description="考察项（大项）名")
    priority: int = Field(default=50, description="判定优先级，越小越先匹配")
    sort_order: int = Field(default=0, description="大项展示顺序")
    is_enabled: bool = Field(default=True, description="是否启用")


class CqaGroupRuleCreate(CqaGroupRuleBase):
    pass


class CqaGroupRuleUpdate(BaseModel):
    product_id: uuid.UUID | None = None
    pattern: str | None = Field(default=None, min_length=1, max_length=64)
    group_name: str | None = Field(default=None, min_length=1, max_length=64)
    priority: int | None = None
    sort_order: int | None = None
    is_enabled: bool | None = None


class CqaGroupRuleResponse(CqaGroupRuleBase):
    id: uuid.UUID


class CqaGroupRuleApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: CqaGroupRuleResponse


class CqaGroupRuleListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[CqaGroupRuleResponse]


class QcItemApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcItemResponse


# ── 导入 ────────────────────────────────────────────────
class QcImportPreviewItem(BaseModel):
    """解析出的检验项目及其匹配情况。"""

    item_no: int
    item_name: str
    value_type: str
    unit: str | None
    legal_text: str | None
    internal_text: str | None
    sigma_text: str | None
    matched_column: str | None = Field(default=None, description="自动匹配到的标准表项目名；空表示没配上")
    match_kind: str = Field(default="pending", description="diff / same / pending / only_excel")
    match_source: str | None = Field(
        default=None,
        description="配对来源：saved=品种历史对应，exact=名称相等，contain=包含匹配，pending/only_excel=未配上",
    )
    candidates: list[str] = Field(default_factory=list, description="需要人工指认时的候选列")


class QcImportExtraColumn(BaseModel):
    """结果表有、标准表没有的列，将建成「仅记录」项目。"""

    column_index: int
    column_name: str


class QcUnmatchedCandidate(BaseModel):
    """待指定的候选列。用列字母区分同名列。"""

    letter: str
    name: str


class QcUnmatchedItem(BaseModel):
    """标准表里有、但没能自动对上结果表列的项目，可由人工点一次指定。"""

    item_name: str
    candidates: list[QcUnmatchedCandidate] = Field(default_factory=list)
    docx_legal_text: str | None = None
    docx_internal_text: str | None = None
    docx_sigma_text: str | None = None
    matched_column_letter: str | None = Field(default=None, description="当前已对应的列字母；未对应为 None")
    matched_column_name: str | None = Field(default=None, description="当前已对应的列名")


class QcStandardConflict(BaseModel):
    """两份文件对同一层标准的写法不一致，交由人工判断。"""

    column_index: int
    column_letter: str
    item_name: str
    layer: str = Field(..., description="legal / internal / sigma")
    layer_label: str
    excel_text: str | None = None
    docx_text: str | None = None
    note: str | None = None
    severity: str = Field(
        default="text",
        description="numeric 数值范围不同（必须确认）/ text 仅文字表述不同（默认采用结果表）",
    )


class QcImportSummary(BaseModel):
    total_columns: int
    same_count: int
    conflict_count: int
    only_excel_count: int
    skipped_standard_items: list[str] = Field(default_factory=list)


class QcImportPreviewResponse(BaseModel):
    docx_file_name: str
    xlsx_file_name: str
    sheet_title: str
    batch_count: int
    data_start_row: int
    column_count: int
    product_name_suggestion: str
    abbr_suggestion: str
    quality_standard_suggestion: str | None
    items: list[QcImportPreviewItem]
    extra_columns: list[QcImportExtraColumn]
    skipped_columns: list[QcImportExtraColumn] = Field(
        default_factory=list, description="默认忽略、不建项目的列（来源、收样日期等结果表信息列）"
    )
    batch_no_samples: list[str]
    sample_values: list[dict[str, str | None]]
    unrecognized_items: list[str] = Field(default_factory=list, description="三层标准都解析不出数值的项目，需人工补")
    conflicts: list[QcStandardConflict] = Field(
        default_factory=list, description="两份文件写法不一致、需人工逐条判断的标准"
    )
    unmatched_items: list[QcUnmatchedItem] = Field(
        default_factory=list, description="标准表有、但没能自动对上结果表列的项目"
    )
    summary: QcImportSummary | None = Field(default=None, description="交叉印证统计：一致 / 待确认 / 仅结果表有")


class QcImportPreviewApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcImportPreviewResponse


class QcImportCommitResponse(BaseModel):
    product_id: uuid.UUID
    product_name: str
    item_count: int
    record_only_count: int
    batch_count: int
    value_count: int
    unrecognized_items: list[str]
    skipped_standard_items: list[str] = Field(
        default_factory=list,
        description="标准表里有、但结果表找不到对应列的项目，未建档",
    )
    resolved_conflicts: int = Field(default=0, description="本次按人工选择落地的冲突层数")
    standard_sources: list[QcStandardSourceItem] = Field(
        default_factory=list,
        description="两份文件不一致的层，最终用了哪份的值、是否人工裁决",
    )


class QcImportCommitApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcImportCommitResponse


# ── 批次与实测值 ────────────────────────────────────────
class QcBatchRow(BaseModel):
    """一行批次，values/levels 以 item_id 为键，前端按项目顺序渲染列。"""

    id: uuid.UUID
    batch_no: str
    standard_id: uuid.UUID | None = None
    level: str
    note: str | None
    entered_by_name: str | None
    source: str
    created_at: datetime
    values: dict[str, str | None] = Field(default_factory=dict)
    levels: dict[str, str] = Field(default_factory=dict)


class QcBatchPageData(BaseModel):
    total: int
    page: int
    page_size: int
    items: list[QcBatchRow]


class QcBatchPageApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcBatchPageData


class QcBatchCreate(BaseModel):
    """手工新增一批。"""

    batch_no: str = Field(..., min_length=1, max_length=64)
    standard_id: uuid.UUID | None = Field(default=None, description="所属质量标准；不传取品种默认标准")
    note: str | None = None
    values: dict[str, str] = Field(default_factory=dict, description="item_id -> 实测值")


class QcBatchApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcBatchRow


# ── 统计 ────────────────────────────────────────────────
class QcStatsResponse(BaseModel):
    total: int = 0
    oos: int = 0
    internal: int = 0
    trend: int = 0
    normal: int = 0
    skip: int = 0
    pending: int = 0


class QcStatsApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcStatsResponse


class QcAttentionBatch(BaseModel):
    product_id: uuid.UUID
    product_name: str
    batch_id: uuid.UUID
    batch_no: str
    level: str
    reason: str | None = None


class QcAttentionBatchListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[QcAttentionBatch]


class QcRejudgeResponse(BaseModel):
    product_id: uuid.UUID
    batch_count: int
    value_count: int
    changed_batch_count: int = Field(description="有任一单元格判定变化的批次数")
    changed_value_count: int = Field(default=0, description="判定发生变化的检验值条数")


class QcRejudgeApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcRejudgeResponse


class QcStandardCreate(BaseModel):
    """新增品种下的一个质量标准；可从既有标准复制限值与 CQA 标记。"""

    code: str = Field(..., min_length=1, max_length=32, description="标准代码：ChP / USP / EP / 企业标准")
    name: str = Field(..., min_length=1, max_length=128, description="标准名称")
    version: str | None = Field(default=None, max_length=64, description="标准版本，如 2020")
    is_default: bool = Field(default=False, description="是否设为该品种默认标准")
    copy_from_standard_id: uuid.UUID | None = Field(default=None, description="从该标准复制项目限值与 CQA 标记")


class QcStandardUpdate(BaseModel):
    """标准基本信息；限值与 CQA 标记走项目接口维护。"""

    name: str | None = Field(default=None, min_length=1, max_length=128)
    version: str | None = Field(default=None, max_length=64)
    is_default: bool | None = None


class QcStandardResponse(BaseModel):
    id: uuid.UUID
    product_id: uuid.UUID
    code: str
    name: str
    version: str | None
    is_default: bool
    sort_order: int
    cqa_item_count: int = Field(default=0, description="该标准下纳入 CQA 的项目数")


class QcStandardImportResponse(QcStandardResponse):
    """上传标准表建标准的结果：带上命中情况，前端据此提示未匹配项目。"""

    matched_count: int = Field(default=0, description="按名称匹配上的项目数")
    unmatched_items: list[str] = Field(default_factory=list, description="标准表里有、台账里没有的项目名")


class QcStandardImportApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcStandardImportResponse


class QcManualLimit(BaseModel):
    """手填的三层考核标准。空或 / 表示该层没有标准。"""

    legal_text: str | None = None
    internal_text: str | None = None
    sigma_text: str | None = None


class QcStandardBundleMapping(BaseModel):
    """结果表的一列与标准表项目的对应关系，逐条展示给人确认。"""

    column_letter: str = Field(..., description="结果表列字母，同名重复列靠它区分")
    column_name: str = Field(..., description="结果表列名")
    column_index: int = Field(default=0, description="结果表列号，写入时作 sort_order")
    standard_item_name: str | None = Field(default=None, description="对应的标准表项目名；空表示该列没有项目")
    source: Literal["history", "exact", "contain", "manual", "manual_limit", "ignored", "unmatched"] = Field(
        default="unmatched",
        description=(
            "history=品种历史对应；exact/contain=名称匹配；manual=本次人工指定；"
            "manual_limit=手填标准；ignored=不导入；unmatched=未处理"
        ),
    )
    warning: str | None = Field(default=None, description="需要人核对时的提示")
    candidates: list[str] = Field(default_factory=list, description="可选的标准表项目")
    unit: str | None = Field(default=None, description="单位，用于提示限值填写口径")
    legal_text: str | None = None
    internal_text: str | None = None
    sigma_text: str | None = None


class QcStandardBundlePreview(BaseModel):
    """新增标准时的成套比对结果（标准表 + 结果表，先看不写）。"""

    code: str
    docx_item_count: int = Field(default=0, description="标准表解析出的项目数")
    xlsx_column_count: int = Field(default=0, description="结果表的数据列数")
    batch_count: int = Field(default=0, description="结果表的批次数")
    auto_count: int = Field(default=0, description="自动配上的列数")
    pending_count: int = Field(default=0, description="仍需人工处理的列数")
    history_hits: int = Field(default=0, description="命中品种历史对应的列数")
    ignored_count: int = Field(default=0, description="标记为不导入的列数")
    manual_limit_count: int = Field(default=0, description="手填考核标准的列数")
    mappings: list[QcStandardBundleMapping] = Field(default_factory=list)
    missing_items: list[str] = Field(default_factory=list, description="定稿后仍无列对应的标准表项目")
    conflicts: list[QcStandardConflict] = Field(default_factory=list)
    can_import: bool = Field(default=True)
    blocked_reasons: list[str] = Field(default_factory=list)


class QcStandardBundlePreviewApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcStandardBundlePreview


class QcStandardPreviewItem(BaseModel):
    """预览里的一项对应关系。"""

    standard_item: str = Field(..., description="标准表里的项目名")
    ledger_item: str | None = Field(default=None, description="自动匹配到的台账项目名；空表示没匹配上")
    ledger_item_id: uuid.UUID | None = None


class QcItemAliasResponse(BaseModel):
    """标准表项目名 → 台账项目名的对应关系（本品种）。"""

    id: uuid.UUID
    alias_name: str
    target_name: str
    is_enabled: bool = True


class QcItemAliasCreate(BaseModel):
    alias_name: str = Field(..., min_length=1, max_length=200, description="标准表里的写法")
    target_name: str = Field(..., min_length=1, max_length=200, description="台账里的项目名")


class QcItemAliasListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[QcItemAliasResponse]


class QcItemAliasApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcItemAliasResponse


class QcStandardPreviewResponse(BaseModel):
    """标准表预检结果：确认前先看清楚会写入多少、缺哪些。"""

    total_items: int = Field(default=0, description="标准表解析出的项目数")
    matched_count: int = Field(default=0, description="能在台账匹配上的项目数")
    unmatched_items: list[str] = Field(default_factory=list, description="台账里没有的项目名")
    existing_standard_id: uuid.UUID | None = Field(default=None, description="同缩写的已存在标准")
    existing_standard_code: str | None = None
    pairs: list[QcStandardPreviewItem] = Field(default_factory=list, description="逐项匹配结果")
    ledger_items: list[str] = Field(default_factory=list, description="台账可选项目名，供手动对应")


class QcStandardPreviewApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcStandardPreviewResponse


class QcStandardCqaItemsUpdate(BaseModel):
    """一次性提交该标准下纳入 CQA 的项目集合。"""

    item_ids: list[uuid.UUID] = Field(default_factory=list, description="纳入 CQA 的检验项目")


class QcStandardDeleteImpact(BaseModel):
    """删除标准前的影响面：删了会牵连什么，能不能删。"""

    standard_id: uuid.UUID
    code: str
    name: str
    batch_count: int = Field(default=0, description="该标准下未删批次数")
    limit_count: int = Field(default=0, description="该标准下的限值条数")
    cqa_item_count: int = Field(default=0, description="该标准下纳入 CQA 的项目数")
    bound_product_count: int = Field(default=0, description="正在使用该标准的 CPV 品种数")
    bound_product_names: list[str] = Field(default_factory=list, description="品种名称，最多 5 个")
    blocked_reasons: list[str] = Field(default_factory=list, description="不可删除的原因")
    can_delete: bool = Field(default=True, description="是否可以删除")


class QcStandardDeleteImpactApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcStandardDeleteImpact


class QcStandardApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: QcStandardResponse


class QcStandardListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: list[QcStandardResponse]


__all__ = [
    "QcProductCreate",
    "QcProductUpdate",
    "QcProductResponse",
    "QcProductListItem",
    "QcProductListApiResponse",
    "QcProductApiResponse",
    "QcProductDeleteImpact",
    "QcProductDeleteImpactApiResponse",
    "QcDeleteResponse",
    "QcDeleteApiResponse",
    "QcItemResponse",
    "QcItemUpdate",
    "QcItemListApiResponse",
    "QcItemApiResponse",
    "QcImportPreviewItem",
    "QcImportExtraColumn",
    "QcImportPreviewResponse",
    "QcImportPreviewApiResponse",
    "QcImportCommitResponse",
    "QcImportCommitApiResponse",
    "QcBatchRow",
    "QcBatchPageData",
    "QcBatchPageApiResponse",
    "QcBatchCreate",
    "QcBatchApiResponse",
    "QcStatsResponse",
    "QcStatsApiResponse",
    "QcAttentionBatch",
    "QcAttentionBatchListApiResponse",
    "QcRejudgeResponse",
    "QcRejudgeApiResponse",
    "QcStandardCreate",
    "QcStandardUpdate",
    "QcStandardResponse",
    "QcStandardApiResponse",
    "QcStandardDeleteImpact",
    "QcStandardDeleteImpactApiResponse",
    "QcStandardListApiResponse",
    "QcItemAliasResponse",
    "QcItemAliasCreate",
    "QcItemAliasListApiResponse",
    "QcItemAliasApiResponse",
    "QcStandardPreviewItem",
    "QcStandardBundleMapping",
    "QcManualLimit",
    "QcStandardBundlePreview",
    "QcStandardBundlePreviewApiResponse",
    "QcStandardPreviewResponse",
    "QcStandardPreviewApiResponse",
]
