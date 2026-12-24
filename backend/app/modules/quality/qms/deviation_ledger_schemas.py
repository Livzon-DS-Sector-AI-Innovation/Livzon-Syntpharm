"""偏差台账 Pydantic 模型（请求 / 视图 / 信封响应）。"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, ValidationInfo, field_validator, model_validator

from .deviation_ledger_constants import (
    AI_ANALYSIS_TYPES,
    CROSS_DEPT_INVESTIGATION_PENDING,
    DEVIATION_LEVELS,
    DEVIATION_SOURCES,
    LEDGER_STATUSES,
)


class CrossDeptReviewerItem(BaseModel):
    """跨部门审核行：部门 + 行内调查人 + 行内部门负责人 + 逐行两节点（调查 → 审核）状态。"""

    department: str
    investigator_ids: list[UUID] = Field(default_factory=list)
    investigator_names: list[str] = Field(default_factory=list)
    dept_head_id: UUID | None = Field(
        None, description="该行部门负责人（表单显式指定；存量行缺省时运行时回退联系人配置）"
    )
    dept_head_name: str | None = Field(None, description="该行部门负责人姓名（展示用，读取时解析）")
    reviewer_names: list[str] = Field(
        default_factory=list, description="该行实际审核人（行内负责人优先，缺省回退部门联系人）"
    )
    investigate_state: str = Field(
        CROSS_DEPT_INVESTIGATION_PENDING, description="行调查状态：pending（待调查）/ submitted（调查已提交）"
    )
    investigate_submitted_name: str | None = Field(None, description="首个提交调查的行内调查人姓名")
    investigate_submitted_at: datetime | None = Field(None, description="行调查提交时间")
    review_state: str = Field("pending", description="行审核状态：pending / approved")
    approved_by: UUID | None = None
    approved_name: str | None = None
    approved_at: datetime | None = None
    opinion: str | None = Field(None, description="该行审核意见")
    can_approve: bool = Field(False, description="当前查看人可对该行执行通过操作")
    can_reject: bool = Field(False, description="当前查看人可对该行执行退回操作")
    can_investigate: bool = Field(False, description="当前查看人可向该行提交调查记录")
    can_add_sign: bool = Field(False, description="当前查看人可对该行发起加签")

    @field_validator("department")
    @classmethod
    def _strip_department(cls, value: str) -> str:
        return value.strip()


class CrossDeptStepSubItem(BaseModel):
    """步骤条跨部门环节的逐行子节点。"""

    department: str
    reviewer_names: list[str] = Field(default_factory=list)
    investigate_state: str = Field(
        CROSS_DEPT_INVESTIGATION_PENDING, description="pending / submitted（行内调查人是否已提交调查）"
    )
    state: str = Field("pending", description="pending / approved")
    approved_by_name: str | None = None
    approved_at: datetime | None = None
    opinion: str | None = None


class CrossDeptApproveRequest(BaseModel):
    """跨部门逐行审批请求体。"""

    department: str = Field(..., min_length=1, max_length=255, description="跨部门部门名（行标识）")
    opinion: str = Field("", max_length=2000, description="审核意见（可选）")
    override_reason: str | None = Field(
        None,
        max_length=200,
        description="管理员代审原因：超级管理员替代本行审核人操作时必填（不少于 4 个字），将记入审核意见与审计日志",
    )

    @field_validator("department")
    @classmethod
    def _strip_department(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("跨部门部门不能为空")
        return cleaned


class CrossDeptRejectRequest(BaseModel):
    """跨部门逐行退回请求体：只重置该部门行，流程仍停留在跨部门审核环节。"""

    department: str = Field(..., min_length=1, max_length=255, description="跨部门部门名（行标识）")
    opinion: str = Field(..., min_length=1, max_length=2000, description="退回理由（必填）")
    override_reason: str | None = Field(
        None,
        max_length=200,
        description="管理员代审原因：超级管理员替代本行审核人操作时必填（不少于 4 个字），将记入审核意见与审计日志",
    )

    @field_validator("department")
    @classmethod
    def _strip_department(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("跨部门部门不能为空")
        return cleaned

    @field_validator("opinion")
    @classmethod
    def _strip_opinion(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("退回时必须填写退回理由")
        return cleaned


def _validated_cross_dept_rows(
    needs: bool | None,
    rows: list[CrossDeptReviewerItem] | None,
) -> list[CrossDeptReviewerItem] | None:
    """跨部门行公共校验：部门非空、行间不重复、开启开关至少一行、每行显式指定部门负责人。"""
    if rows is None:
        return rows
    departments = [row.department.strip() for row in rows]
    if any(not department for department in departments):
        raise ValueError("跨部门部门不能为空")
    if len(set(departments)) != len(departments):
        raise ValueError("跨部门部门不能重复")
    if needs and not rows:
        raise ValueError("开启跨部门审核时至少添加一个跨部门")
    if needs is not False:
        #: 两节点流转要求每行有明确的部门负责人（审核人）；needs=False 的行会被服务端整体丢弃，不校验
        for row in rows:
            if row.dept_head_id is None:
                raise ValueError(f"请为跨部门「{row.department.strip() or '未命名'}」指定部门负责人")
    return rows


class LedgerCreateRequest(BaseModel):
    """新建偏差请求体。

    发现人默认取当前登录人，可选择实际发现人；上报人取当前登录人。除「是否需要跨部门审核」外均必填。
    """

    title: str = Field(..., min_length=1, max_length=255, description="偏差标题")
    department: str = Field(..., min_length=1, max_length=255, description="所属部门")
    discovery_date: date = Field(..., description="发现日期")
    discovery_time: str = Field(..., description="发现时间 HH:MM")
    discovery_location: str = Field(..., min_length=1, max_length=255, description="发现地点")
    discoverer_id: UUID | None = Field(None, description="发现人（缺省为当前登录人）")
    affected_items: str = Field(..., min_length=1, description="受影响的产品/物料/设备/仪器")
    batch_number: str = Field(..., min_length=1, max_length=255, description="批号/位号/编号")
    handler_ids: list[UUID] = Field(..., min_length=1, description="调查人（可多人）")
    needs_cross_dept_review: bool = Field(False, description="是否需要跨部门审核")
    cross_dept_reviewers: list[CrossDeptReviewerItem] = Field(
        default_factory=list, description="跨部门调查配置（开启跨部门时填写）"
    )
    description: str = Field(..., min_length=1, description="偏差描述")

    @field_validator("title", "department", "discovery_location", "affected_items", "batch_number", "description")
    @classmethod
    def _strip_required_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("该字段不能为空")
        return cleaned

    @field_validator("discovery_time")
    @classmethod
    def _check_time(cls, value: str) -> str:
        cleaned = value.strip()
        try:
            hour, minute = cleaned.split(":")
            hour_num, minute_num = int(hour), int(minute)
        except (ValueError, AttributeError) as exc:
            raise ValueError("发现时间格式应为 HH:MM") from exc
        if not (0 <= hour_num <= 23 and 0 <= minute_num <= 59):
            raise ValueError("发现时间超出有效范围")
        return f"{hour_num:02d}:{minute_num:02d}"

    @field_validator("handler_ids")
    @classmethod
    def _check_handlers(cls, value: list[UUID]) -> list[UUID]:
        # 去重并保持顺序，避免前端重复添加同一个人
        seen: set[UUID] = set()
        result: list[UUID] = []
        for item in value:
            if item not in seen:
                seen.add(item)
                result.append(item)
        if not result:
            raise ValueError("请至少选择一名调查人")
        return result

    @field_validator("cross_dept_reviewers")
    @classmethod
    def _check_cross_dept(
        cls,
        value: list[CrossDeptReviewerItem],
        info: ValidationInfo,
    ) -> list[CrossDeptReviewerItem]:
        return _validated_cross_dept_rows(info.data.get("needs_cross_dept_review"), value) or []


class StepHandlerPerson(BaseModel):
    """环节处理人 / 人名展示（含头像，前端统一「头像 + 姓名」）。"""

    id: UUID = Field(..., description="用户 ID")
    name: str = Field("-", description="姓名")
    avatar_url: str | None = Field(None, description="头像地址（飞书缩略图优先）")


class ReturnTargetItem(BaseModel):
    """可退回的前置环节（退回弹窗下拉数据）。"""

    step: str = Field(..., description="环节标识（退回时作为 target_step 回传）")
    label: str = Field(..., description="环节名称")
    role_label: str = Field(..., description="该环节责任角色")
    handlers: list[StepHandlerPerson] = Field(default_factory=list, description="该环节处理人")


class LedgerItem(BaseModel):
    """台账列表行。"""

    id: UUID
    code: str = Field(..., description="系统编号")
    final_code: str | None = Field(None, description="最终编号")
    display_code: str = Field(..., description="展示编号：最终编号优先")
    title: str
    department: str
    discovery_date: date
    status: str
    status_label: str = Field(..., description="状态中文标签")
    is_overdue: bool = Field(False, description="是否超期")
    overdue_days: int = Field(0, description="超期天数")
    current_handler: str | None = Field(None, description="当前处理人姓名或角色名")
    current_handlers: list[StepHandlerPerson] = Field(default_factory=list, description="当前处理人（含头像）")
    deviation_level: str | None = None
    level_label: str = Field("-", description="分级中文标签")
    reason_category: str | None = None
    source: str | None = Field(None, description="偏差来源")
    reporter_name: str | None = None
    reporter: StepHandlerPerson | None = Field(None, description="上报人（含头像）")
    handler_names: list[str] = Field(default_factory=list, description="调查人姓名")
    handlers: list[StepHandlerPerson] = Field(default_factory=list, description="调查人（含头像）")
    returned_step: str | None = None
    returned_step_label: str | None = None
    returned_by: UUID | None = Field(None, description="退回人")
    returned_by_name: str | None = None
    returned_at: datetime | None = None
    returned_from_step: str | None = Field(None, description="退回人所在环节（重提后回到该环节）")
    returned_from_step_label: str | None = None
    can_delete: bool = Field(False, description="当前登录人是否可删除本条（按状态 + 角色矩阵计算）")
    can_manage_edit: bool = Field(
        False,
        description="当前登录人是否可管理编辑本条（模块负责人/代表或超级管理员，可改状态、原因分类、分级与来源）",
    )
    created_at: datetime


class AttachmentItem(BaseModel):
    """附件元数据（二进制存 MinIO）。"""

    file_id: UUID
    file_name: str
    size: int = 0
    content_type: str | None = None
    uploaded_by: UUID | None = None
    uploaded_by_name: str | None = None
    uploaded_by_avatar: str | None = Field(None, description="上传人头像地址")
    uploaded_at: datetime | None = None
    kind: str = Field(
        "report",
        description="附件类别 report（调查报告）/ evidence（佐证材料）/ description_image（偏差描述图片）",
    )


class AiIssueItem(BaseModel):
    """AI 分析发现的一条问题（用于多次分析的结构化对比）。"""

    issue_type: str = Field("logic", max_length=32, description="问题类型：logic / regulation / typo")
    severity: str = Field("medium", max_length=16, description="严重程度 high / medium / low")
    quote: str = Field(..., min_length=1, max_length=1000, description="原文摘录或问题定位")
    suggestion: str = Field("", max_length=2000, description="修改建议")


class AiAnalysisData(BaseModel):
    """AI 结构化分析结果。"""

    description: str = ""
    reason: str = ""
    risk_assessment: str = ""
    capa_suggestion: str = ""
    issues: list[AiIssueItem] = Field(default_factory=list, description="问题清单（对比与差异高亮用）")
    analysis_type: str | None = Field(None, description="分析类型 logic / regulation / proofread")
    model: str | None = None
    generated_at: datetime | None = None


class AiAnalysisRecordItem(BaseModel):
    """一条 AI 分析历史记录。"""

    id: UUID
    ledger_id: UUID
    analysis_type: str
    analysis_type_label: str = Field("-", description="分析类型中文标签")
    result: AiAnalysisData
    model: str | None = None
    prompt_version: str | None = None
    document_file_id: UUID | None = None
    document_name: str | None = None
    document_version: int | None = Field(None, description="文档版本序号（1 起）")
    actor_id: UUID | None = None
    actor_name: str | None = None
    actor_avatar: str | None = Field(None, description="操作人头像地址")
    created_at: datetime


class AiAnalysisRecordListData(BaseModel):
    """分析记录分页列表。"""

    items: list[AiAnalysisRecordItem] = Field(default_factory=list)
    total: int = 0
    page: int = 1
    page_size: int = 20
    versions: list[int] = Field(default_factory=list, description="该台账出现过的文档版本序号（降序）")


class AiFieldDiffItem(BaseModel):
    """单字段差异（无 issues 时的兜底对比）。"""

    field: str
    base: str = ""
    target: str = ""


class AiAnalysisCompareData(BaseModel):
    """两次分析的对比结果：新增 / 已整改 / 仍存在。"""

    base_id: UUID
    target_id: UUID
    base_label: str = Field("", description="对比基准：时间 + 操作人 + 版本")
    target_label: str = Field("", description="对比对象：时间 + 操作人 + 版本")
    added: list[AiIssueItem] = Field(default_factory=list, description="本次新增的问题")
    resolved: list[AiIssueItem] = Field(default_factory=list, description="已整改的问题")
    persisting: list[AiIssueItem] = Field(default_factory=list, description="仍然存在的问题")
    field_diff: list[AiFieldDiffItem] = Field(default_factory=list, description="四段结论文本差异")


class CapaProposalItem(BaseModel):
    """CAPA 改进建议条目（内容简述 + 执行人 + 预计完成日期）。"""

    sequence: int = Field(0, ge=0, description="序号，请求方不传时由服务端按顺序回填")
    summary: str = Field(..., min_length=1, max_length=2000, description="CAPA 内容简述")
    executor_id: UUID | None = Field(None, description="执行人账号 ID（identity.users.id）；历史记录无此字段")
    executor: str | None = Field(
        None, max_length=255, description="执行人姓名（由执行人 ID 回显；历史记录为姓名字面值）"
    )
    expected_completion_date: date | None = Field(None, description="预计完成日期")

    @field_validator("summary")
    @classmethod
    def _strip_summary(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("CAPA 内容简述不能为空")
        return cleaned

    @field_validator("executor")
    @classmethod
    def _strip_executor(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class InvestigationRecordItem(BaseModel):
    """一条调查记录（结构化；旧记录仅 content，前端降级纯文本展示）。"""

    content: str = Field("", description="旧格式纯文本内容；新记录为空串")
    department: str | None = Field(None, description="跨部门调查记录的部门标记；主流程调查记录为 None")
    nonconformity_description: str = Field("", description="不符合事项描述")
    root_cause_analysis: str = Field("", description="根本原因分析")
    risk_assessment: str = Field("", description="风险评估")
    capa_proposals: list[CapaProposalItem] = Field(default_factory=list, description="改进建议（CAPA）")
    urgent_measures: str | None = Field(None, description="紧急处理措施（有值时黄色高亮展示）")
    attachments: list[AttachmentItem] = Field(default_factory=list, description="记录级附件（台账附件引用快照）")
    author_id: UUID | None = None
    author_name: str | None = None
    author_avatar: str | None = Field(None, description="作者头像地址")
    create_time: datetime | None = None


class ReviewOpinionItem(BaseModel):
    """一条审核意见（通过 / 退回 / 重提）。"""

    step: str
    step_label: str | None = None
    result: str
    author_id: UUID | None = None
    author_name: str | None = None
    author_avatar: str | None = Field(None, description="作者头像地址")
    content: str = ""
    is_override: bool = Field(False, description="是否代审（超管 / 质量负责人跨节点）")
    override_kind: str | None = Field(None, description="代审类型 superuser / quality_head")
    override_reason: str | None = Field(None, description="代审原因")
    create_time: datetime | None = None
    edited_at: datetime | None = Field(None, description="最后编辑时间（未编辑为空）")
    edited_by_id: UUID | None = Field(None, description="最后编辑人")
    edited_by_name: str | None = Field(None, description="最后编辑人姓名")
    edit_count: int = Field(0, description="编辑次数")
    original_content: str | None = Field(None, description="首次编辑前的原文（未编辑为空）")


class ReportVersionItem(BaseModel):
    """一版调查报告内容。"""

    content: str
    editor_id: UUID | None = None
    editor_name: str | None = None
    editor_avatar: str | None = Field(None, description="编辑人头像地址")
    edit_time: datetime | None = None
    change_summary: str | None = None


class LedgerStep(BaseModel):
    """步骤条单项。"""

    step: str
    label: str
    status: str
    role_label: str
    handlers: list[StepHandlerPerson] = Field(default_factory=list)
    applicable: bool = Field(True, description="本单是否需要经过该环节（步骤条仍展示，仅标注不适用）")
    skip_reason: str | None = Field(None, description="不适用原因（applicable 为 False 时）")
    auto_skip: bool = Field(False, description="该环节无处理人时由系统自动跳过")
    system: bool = Field(False, description="该环节由系统自动完成（无人工待办）")
    sub_items: list[CrossDeptStepSubItem] = Field(
        default_factory=list,
        description="跨部门环节逐行子节点（其余环节为空）",
    )


class LedgerDetail(LedgerItem):
    """偏差详情：主表 + 调查报告 + AI 分析 + 调查记录 + 审核全过程（无 CAPA）。"""

    discovery_time: str | None = None
    discovery_location: str
    discoverer_name: str | None = None
    discoverer: StepHandlerPerson | None = Field(None, description="发现人（含头像）")
    affected_items: str
    batch_number: str
    description: str
    needs_cross_dept_review: bool = False
    reason_category: str | None = None
    source: str | None = Field(None, description="偏差来源（所属QA审核通过前必选）")
    handler_ids: list[UUID] = Field(default_factory=list, description="调查人")
    cross_dept_reviewers: list[CrossDeptReviewerItem] = Field(default_factory=list)
    attachments: list[AttachmentItem] = Field(default_factory=list)
    ai_analysis: AiAnalysisData | None = None
    investigation_records: list[InvestigationRecordItem] = Field(default_factory=list)
    review_opinions: list[ReviewOpinionItem] = Field(default_factory=list)
    report_content: str | None = None
    report_versions: list[ReportVersionItem] = Field(default_factory=list)
    steps: list[LedgerStep] = Field(default_factory=list, description="8 环节步骤条")
    current_step: str | None = Field(None, description="当前环节（退回时为退回环节）")
    current_step_label: str | None = None
    status_updated_at: datetime | None = None
    can_operate: bool = Field(False, description="当前登录人是否可操作当前环节")
    allowed_actions: list[str] = Field(default_factory=list, description="当前登录人可执行的动作")
    viewer_is_quality_head: bool = Field(False, description="当前登录人是否质量负责人（可跨节点审核）")
    viewer_is_superuser: bool = Field(
        False,
        description="当前登录人是否超级管理员：为 true 时非本环节处理人操作需填「管理员代审原因」",
    )
    editable: bool = Field(False, description="基础信息是否可编辑")
    can_edit_investigation: bool = Field(
        False,
        description="调查人/上报人可否新增调查记录、上传或删除调查文档（调查中与审核阶段均开放）",
    )
    can_edit_cross_dept: bool = Field(
        False,
        description="可否增删改跨部门行（基础信息可编辑；或待调查时由调查人+上报人动态添加审核节点）",
    )
    can_delete_attachment: bool = Field(
        False,
        description="是否可删除台账附件（仅调查节点、本人提交前开放；提交后附件只能预览与下载）",
    )
    can_delete: bool = Field(False, description="当前登录人是否可删除本条（前端据此显示删除入口）")
    can_early_close: bool = Field(
        False,
        description="当前登录人是否可提前关闭本条（模块负责人/代表或超管，且流程未结束）",
    )
    ai_analysis_saved: bool = Field(False, description="是否已有保存成功的 AI 分析（上传/提交前置校验）")
    can_upload_report: bool = Field(False, description="当前登录人此刻是否能上传调查报告（受 AI 前置校验约束）")
    default_analysis_type: str = Field("logic", description="当前环节默认 AI 分析类型")
    last_analysis_record_id: UUID | None = Field(None, description="本次保存生成的 AI 分析记录 ID")
    investigation_drafts: list[InvestigationDraftItem] = Field(
        default_factory=list,
        description="当前查看人本人的调查记录草稿（按人隔离，提交后由服务端清除）",
    )
    return_targets: list[ReturnTargetItem] = Field(
        default_factory=list,
        description="当前查看人可退回的前置环节（按流程顺序，最近的在最后）；无退回权限时为空",
    )
    countersigns: list[CountersignRoundItem] = Field(
        default_factory=list,
        description="当前进行中的加签轮次（含原审核人与加签人通过情况）",
    )


class LedgerListData(BaseModel):
    """台账列表数据体。"""

    items: list[LedgerItem]
    total: int
    page: int
    page_size: int


class DistributionItem(BaseModel):
    """分布图单项。"""

    name: str
    count: int


class StatusDistributionItem(BaseModel):
    """状态分布项。"""

    status: str
    label: str
    count: int


class StepBreakdownItem(BaseModel):
    """环节分布项（步骤条各环节在办数量）。"""

    step: str
    label: str
    role_label: str
    status: str
    count: int = 0


class LedgerActivityItem(BaseModel):
    """偏差看盘实时动态事件（提交 / 审核通过 / 退回 / 重新提交 / 关闭）。"""

    key: str
    ledger_id: UUID
    code: str
    final_code: str | None = None
    title: str
    department: str
    action: str
    action_label: str
    step: str | None = None
    step_label: str | None = None
    actor_name: str | None = None
    content: str | None = None
    occurred_at: datetime


class LedgerStatisticsData(BaseModel):
    """偏差看盘统计。"""

    total: int = 0
    pending: int = 0
    returned: int = 0
    closed: int = 0
    overdue: int = 0
    today_review_count: int = 0
    department_distribution: list[DistributionItem] = Field(default_factory=list)
    status_distribution: list[StatusDistributionItem] = Field(default_factory=list)
    step_breakdown: list[StepBreakdownItem] = Field(default_factory=list)
    recent_activities: list[LedgerActivityItem] = Field(default_factory=list)


class OptionItem(BaseModel):
    """下拉候选。"""

    value: str
    label: str
    description: str | None = None


class OptionListData(BaseModel):
    """下拉候选集合。"""

    items: list[OptionItem]


class LedgerUpdateRequest(BaseModel):
    """基础信息修改（待 AI 分析 / 已退回可改全部；待调查仅可改跨部门两字段）。"""

    title: str | None = Field(None, min_length=1, max_length=255)
    department: str | None = Field(None, min_length=1, max_length=255)
    discovery_date: date | None = None
    discovery_time: str | None = None
    discovery_location: str | None = Field(None, min_length=1, max_length=255)
    affected_items: str | None = Field(None, min_length=1)
    batch_number: str | None = Field(None, min_length=1, max_length=255)
    description: str | None = Field(None, min_length=1)
    handler_ids: list[UUID] | None = Field(None, min_length=1)
    needs_cross_dept_review: bool | None = None
    cross_dept_reviewers: list[CrossDeptReviewerItem] | None = None

    @field_validator("title", "department", "discovery_location", "affected_items", "batch_number", "description")
    @classmethod
    def _strip_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("该字段不能为空")
        return cleaned

    @field_validator("cross_dept_reviewers")
    @classmethod
    def _check_cross_dept(
        cls,
        value: list[CrossDeptReviewerItem] | None,
        info: ValidationInfo,
    ) -> list[CrossDeptReviewerItem] | None:
        return _validated_cross_dept_rows(info.data.get("needs_cross_dept_review"), value)


class CompleteAiAnalysisRequest(BaseModel):
    """保存 AI 分析结果：只落库（历史 + 快照），不流转流程。"""

    ai_analysis: AiAnalysisData
    analysis_type: str | None = Field(None, description="分析类型，缺省按当前环节默认类型")
    document_file_id: UUID | None = Field(None, description="本次分析针对的报告附件 file_id")
    model: str | None = Field(None, max_length=128, description="生成模型标识（缺省按快照/默认值）")

    @field_validator("analysis_type")
    @classmethod
    def _check_analysis_type(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if value not in AI_ANALYSIS_TYPES:
            raise ValueError("非法分析类型")
        return value


class InvestigationRequest(BaseModel):
    """结构化调查记录（「提交调查」与「追加调查记录」共用）。"""

    nonconformity_description: str = Field("", max_length=5000, description="不符合事项描述（未引用附件时必填）")
    root_cause_analysis: str = Field("", max_length=5000, description="根本原因分析（未引用附件时必填）")
    risk_assessment: str = Field("", max_length=5000, description="风险评估（未引用附件时必填）")
    capa_proposals: list[CapaProposalItem] = Field(
        default_factory=list, description="改进建议（CAPA），未引用附件时至少一条"
    )
    urgent_measures: str | None = Field(None, max_length=5000, description="紧急处理措施，勾选后必填")
    attachment_file_ids: list[UUID] = Field(default_factory=list, description="记录附件（已上传台账的 file_id）")
    submit_content: str | None = Field(
        None, max_length=500, description="提交审核说明（选填，写入本次流转记录；为空时用默认文案）"
    )
    override_reason: str | None = Field(
        None,
        max_length=200,
        description="管理员代审原因：超级管理员替代调查人提交时必填（不少于 4 个字），将记入审计日志",
    )

    @field_validator("nonconformity_description", "root_cause_analysis", "risk_assessment")
    @classmethod
    def _strip_text_fields(cls, value: str) -> str:
        #: 只做归一化 strip，必填与否由 model_validator 结合附件引用统一判定
        return value.strip()

    @model_validator(mode="after")
    def _check_required_without_attachments(self) -> InvestigationRequest:
        """二选一规则：引用了台账附件（调查报告）即可提交；否则文本与 CAPA 维持必填。"""
        if self.attachment_file_ids:
            return self
        for label, value in (
            ("不符合事项描述", self.nonconformity_description),
            ("根本原因分析", self.root_cause_analysis),
            ("风险评估", self.risk_assessment),
        ):
            if not value.strip():
                raise ValueError(f"{label}不能为空；如以调查报告附件代替，请先引用至少 1 个附件")
        if not self.capa_proposals:
            raise ValueError("改进建议（CAPA）至少一条；如以调查报告附件代替，请先引用至少 1 个附件")
        return self

    @field_validator("urgent_measures")
    @classmethod
    def _strip_urgent(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("勾选有紧急处理措施时必须填写说明")
        return cleaned

    @field_validator("attachment_file_ids")
    @classmethod
    def _dedup_attachment_ids(cls, value: list[UUID]) -> list[UUID]:
        seen: set[UUID] = set()
        result: list[UUID] = []
        for item in value:
            if item not in seen:
                seen.add(item)
                result.append(item)
        return result

    @field_validator("submit_content")
    @classmethod
    def _strip_submit_content(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class InvestigationSubmitRequest(BaseModel):
    """已填写调查记录后，直接提交审核（不新建调查记录）。"""

    content: str | None = Field(None, max_length=500, description="提交审核说明（选填，写入本次流转记录）")
    override_reason: str | None = Field(
        None,
        max_length=200,
        description="管理员代审原因：超级管理员替代调查人提交时必填（不少于 4 个字），将记入审计日志",
    )

    @field_validator("content")
    @classmethod
    def _strip_content(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class CrossDeptInvestigationRequest(InvestigationRequest):
    """跨部门调查人向本部门行提交调查记录（复用调查记录二选一校验）。"""

    department: str = Field(..., min_length=1, max_length=255, description="跨部门部门名（行标识）")

    @field_validator("department")
    @classmethod
    def _strip_department(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("跨部门部门不能为空")
        return cleaned


class DraftCapaItem(BaseModel):
    """草稿里的 CAPA 行：允许未填完（正式提交时仍按 ``CapaProposalItem`` 校验）。"""

    sequence: int = Field(0, ge=0, description="序号，请求方不传时按顺序回填")
    summary: str = Field("", max_length=2000, description="CAPA 内容简述（草稿可空）")
    executor_id: UUID | None = Field(None, description="执行人账号 ID（identity.users.id）")
    executor: str | None = Field(None, max_length=255, description="执行人姓名快照")
    expected_completion_date: date | None = Field(None, description="预计完成日期")


class InvestigationDraftRequest(BaseModel):
    """调查记录草稿：只做长度与格式约束，必填规则留到正式提交时再校验。"""

    department: str | None = Field(None, max_length=255, description="跨部门行草稿的部门名；主流程调查草稿为空")
    nonconformity_description: str = Field("", max_length=5000, description="不符合事项描述")
    root_cause_analysis: str = Field("", max_length=5000, description="根本原因分析")
    risk_assessment: str = Field("", max_length=5000, description="风险评估")
    capa_proposals: list[DraftCapaItem] = Field(default_factory=list, description="改进建议（CAPA）行")
    has_urgent: bool = Field(False, description="是否勾选「有紧急处理措施」（保留勾选状态，便于回填）")
    urgent_measures: str | None = Field(None, max_length=5000, description="紧急处理措施")
    attachment_file_ids: list[UUID] = Field(default_factory=list, description="记录附件（已上传台账的 file_id）")

    @field_validator("department")
    @classmethod
    def _strip_draft_department(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("跨部门部门不能为空")
        return cleaned

    @field_validator("nonconformity_description", "root_cause_analysis", "risk_assessment")
    @classmethod
    def _strip_draft_text(cls, value: str) -> str:
        return value.strip()

    @field_validator("urgent_measures")
    @classmethod
    def _strip_draft_urgent(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @field_validator("attachment_file_ids")
    @classmethod
    def _dedup_draft_attachment_ids(cls, value: list[UUID]) -> list[UUID]:
        seen: set[UUID] = set()
        result: list[UUID] = []
        for item in value:
            if item not in seen:
                seen.add(item)
                result.append(item)
        return result


class InvestigationDraftItem(BaseModel):
    """一条调查记录草稿（仅返回当前查看人本人的草稿）。"""

    author_id: UUID | None = None
    author_name: str | None = None
    author_avatar: str | None = Field(None, description="作者头像地址")
    department: str | None = Field(None, description="跨部门行草稿的部门名；主流程调查草稿为 None")
    nonconformity_description: str = ""
    root_cause_analysis: str = ""
    risk_assessment: str = ""
    capa_proposals: list[DraftCapaItem] = Field(default_factory=list)
    has_urgent: bool = False
    urgent_measures: str | None = None
    attachment_file_ids: list[UUID] = Field(default_factory=list)
    updated_at: datetime | None = None


class ReviewRequest(BaseModel):
    """审核操作。步骤缺省时按当前状态推导。"""

    step: str | None = Field(None, description="审核环节，缺省按当前状态推导")
    result: str = Field(..., description="approved / rejected")
    content: str = Field("", description="审核意见（退回时必填）")
    target_step: str | None = Field(
        None,
        description="退回目标环节（仅 rejected 生效）：缺省退到上一环节，可选范围见详情 return_targets",
    )
    reason_category: str | None = Field(None, description="原因分类（QA 审核通过必填）")
    source: str | None = Field(None, description="偏差来源（所属QA审核通过前必选）")
    deviation_level: str | None = Field(None, description="偏差分级（QA 负责人通过前必填）")
    override_reason: str | None = Field(
        None,
        max_length=200,
        description="管理员代审原因：超级管理员替代本环节处理人操作时必填（不少于 4 个字），将记入审核意见与审计日志",
    )

    @field_validator("result")
    @classmethod
    def _check_result(cls, value: str) -> str:
        if value not in ("approved", "rejected"):
            raise ValueError("结论只能是 approved 或 rejected")
        return value

    @field_validator("content")
    @classmethod
    def _strip_content(cls, value: str) -> str:
        return value.strip()


class ReviewOpinionUpdateRequest(BaseModel):
    """编辑审核意见正文（不改环节 / 结论 / 作者 / 创建时间）。"""

    content: str = Field(..., min_length=1, max_length=2000, description="审核意见正文")
    create_time: datetime | None = Field(
        None,
        description="该条意见原创建时间：并发校验，与当前不一致时提示刷新重试",
    )
    author_id: UUID | None = Field(None, description="该条意见原作者：并发校验（可为空）")

    @field_validator("content")
    @classmethod
    def _strip_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("审核意见不能为空")
        return cleaned


class CountersignApproverItem(BaseModel):
    """加签轮次中的一个审核人（原审核人或加签人）。"""

    user_id: UUID
    name: str = Field("-", description="姓名")
    avatar_url: str | None = Field(None, description="头像地址")
    kind: str = Field("added", description="original（原审核人）/ added（加签人）")
    state: str = Field("pending", description="pending / approved / rejected")
    content: str | None = None
    acted_at: datetime | None = None


class CountersignRoundItem(BaseModel):
    """进行中的加签轮次：原审核人与加签人全部通过后节点才流转。"""

    id: UUID
    step: str
    step_label: str
    department: str | None = Field(None, description="跨部门行部门名；非跨部门为 null")
    created_by: UUID | None = None
    created_by_name: str | None = None
    created_at: datetime | None = None
    approvers: list[CountersignApproverItem] = Field(default_factory=list)
    can_withdraw: bool = Field(False, description="当前查看人（发起人）可撤回尚未处理的加签")


class CountersignCreateRequest(BaseModel):
    """发起加签：为当前环节（跨部门按部门行）增加并列审核人。"""

    step: str | None = Field(None, description="环节，缺省按当前状态推导")
    department: str | None = Field(None, description="跨部门环节必填：部门行名称")
    user_ids: list[UUID] = Field(..., min_length=1, description="加签人列表")
    override_reason: str | None = Field(
        None,
        max_length=200,
        description="管理员代审原因：超级管理员替代本环节处理人发起加签时必填（不少于 4 个字）",
    )

    @field_validator("user_ids")
    @classmethod
    def _dedup_users(cls, value: list[UUID]) -> list[UUID]:
        seen: set[UUID] = set()
        result: list[UUID] = []
        for item in value:
            if item not in seen:
                seen.add(item)
                result.append(item)
        if not result:
            raise ValueError("请至少选择一名加签人")
        return result


class ResubmitRequest(BaseModel):
    """退回后重新提交。"""

    content: str = Field("", description="重新提交说明")
    override_reason: str | None = Field(
        None,
        max_length=200,
        description="管理员代审原因：超级管理员替代上报人/调查人重新提交时必填（不少于 4 个字）",
    )


class FinalCodeRequest(BaseModel):
    """输入最终编号。"""

    final_code: str = Field(..., min_length=1, max_length=32, description="最终编号")
    content: str = Field("", description="备注")
    override_reason: str | None = Field(
        None,
        max_length=200,
        description="管理员代审原因：超级管理员替代所属 QA 录入编号时必填（不少于 4 个字），将记入审计日志",
    )

    @field_validator("final_code")
    @classmethod
    def _strip_code(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("请输入最终编号")
        return cleaned


class ReportSaveRequest(BaseModel):
    """保存调查报告正文并追加版本。"""

    content: str = Field(..., description="报告正文")
    change_summary: str | None = Field(None, max_length=255, description="修改说明")
    append_version: bool = Field(True, description="是否追加版本")


class BatchStatusRequest(BaseModel):
    """批量更新状态。"""

    ids: list[UUID] = Field(..., min_length=1, max_length=200)
    status: str = Field(..., description="目标状态")

    @field_validator("status")
    @classmethod
    def _check_status(cls, value: str) -> str:
        if value not in LEDGER_STATUSES:
            raise ValueError("非法状态")
        return value


class EarlyCloseRequest(BaseModel):
    """提前关闭偏差（未结束流程由模块负责人/代表或超管强制关闭）。"""

    reason: str = Field(..., min_length=4, max_length=200, description="提前关闭原因（必填，记入审核意见与审计）")

    @field_validator("reason")
    @classmethod
    def _strip_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 4:
            raise ValueError("提前关闭必须填写原因（不少于 4 个字）")
        return cleaned


class LedgerManageUpdateRequest(BaseModel):
    """管理编辑：模块负责人/代表或超管修改状态、原因分类、偏差分级与来源。"""

    status: str | None = Field(
        None,
        description="目标状态（仅未结束状态之间可改，不能设为已关闭/已取消/已退回）",
    )
    reason_category: str | None = Field(None, max_length=50, description="原因分类（传 null 表示清空）")
    deviation_level: str | None = Field(None, description="偏差分级 minor / moderate / major（传 null 表示清空）")
    source: str | None = Field(None, max_length=50, description="偏差来源（传 null 表示清空）")
    reason: str = Field(..., min_length=4, max_length=200, description="修改原因（必填，记入审核意见与审计）")

    @field_validator("status")
    @classmethod
    def _check_status(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if value not in LEDGER_STATUSES:
            raise ValueError("非法状态")
        return value

    @field_validator("reason_category")
    @classmethod
    def _strip_reason_category(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("原因分类不能为空")
        return cleaned

    @field_validator("deviation_level")
    @classmethod
    def _check_level(cls, value: str | None) -> str | None:
        if value is not None and value not in DEVIATION_LEVELS:
            raise ValueError("偏差分级取值不合法")
        return value

    @field_validator("source")
    @classmethod
    def _check_source(cls, value: str | None) -> str | None:
        if value is not None and value not in DEVIATION_SOURCES:
            raise ValueError("偏差来源取值不合法")
        return value

    @field_validator("reason")
    @classmethod
    def _strip_manage_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 4:
            raise ValueError("管理编辑必须填写修改原因（不少于 4 个字）")
        return cleaned


class AttachmentListData(BaseModel):
    """附件列表。"""

    items: list[AttachmentItem] = Field(default_factory=list)


class AttachmentAnchorRect(BaseModel):
    """锚点矩形：相对页面容器的 0-1 归一化坐标。"""

    x: float = Field(..., ge=0, le=1)
    y: float = Field(..., ge=0, le=1)
    w: float = Field(..., ge=0, le=1)
    h: float = Field(..., ge=0, le=1)


class AttachmentAnchor(BaseModel):
    """批注锚点：定位到段落 / 句子，换版或缩放后按文本指纹重锚。"""

    page_no: int = Field(..., ge=1, description="页码（1 起）")
    kind: Literal["pdf_text", "docx_paragraph"] = Field("pdf_text", description="定位方式")
    text: str = Field(..., min_length=1, max_length=500, description="选中文本")
    prefix: str = Field("", max_length=200, description="前文上下文")
    suffix: str = Field("", max_length=200, description="后文上下文")
    start: int | None = Field(None, ge=0, description="页 / 段内起始偏移")
    end: int | None = Field(None, ge=0, description="页 / 段内结束偏移")
    fingerprint: str | None = Field(None, max_length=64, description="段落文本哈希（重锚用）")
    rects: list[AttachmentAnchorRect] = Field(default_factory=list, max_length=50, description="高亮矩形")
    scale: float | None = Field(None, gt=0, description="选区时的页面缩放比")

    @model_validator(mode="after")
    def _check_offsets(self) -> AttachmentAnchor:
        if self.start is not None and self.end is not None and self.end < self.start:
            raise ValueError("锚点结束偏移不能小于起始偏移")
        return self


class AttachmentCommentCreateRequest(BaseModel):
    """新增文档批注。"""

    content: str = Field(..., min_length=1, max_length=2000, description="批注正文")
    page_no: int | None = Field(None, ge=1, description="页码（1 起），文档级批注留空")
    anchor_text: str | None = Field(None, max_length=500, description="选中文本锚点（旧字段，兼容）")
    anchor: AttachmentAnchor | None = Field(None, description="结构化锚点（段落 / 句子级定位）")

    @field_validator("content")
    @classmethod
    def _strip_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("批注内容不能为空")
        return cleaned

    @field_validator("anchor_text")
    @classmethod
    def _strip_anchor(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None


class AttachmentCommentUpdateRequest(BaseModel):
    """修改批注内容或处理状态（两者至少一个）。"""

    content: str | None = Field(None, min_length=1, max_length=2000, description="批注正文")
    status: Literal["open", "resolved"] | None = Field(None, description="处理状态：open / resolved")

    @field_validator("content")
    @classmethod
    def _strip_content(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("批注内容不能为空")
        return cleaned


class AttachmentCommentItem(BaseModel):
    """一条文档批注。"""

    id: UUID
    ledger_id: UUID
    file_id: UUID
    file_name: str
    page_no: int | None = Field(None, description="页码（1 起）")
    anchor_text: str | None = None
    anchor: AttachmentAnchor | None = Field(None, description="结构化锚点")
    content: str
    status: str = Field("open", description="open / resolved")
    author_id: UUID | None = None
    author_name: str | None = None
    author_avatar: str | None = Field(None, description="作者头像地址")
    resolved_by: UUID | None = None
    resolved_by_name: str | None = None
    resolved_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class AttachmentCommentListData(BaseModel):
    """某附件的批注列表。"""

    items: list[AttachmentCommentItem] = Field(default_factory=list)
    total: int = 0
    open_count: int = 0


class AttachmentCommentSummaryItem(BaseModel):
    """单个附件的批注计数（未处理 / 全部）。"""

    file_id: UUID
    open_count: int = 0
    total_count: int = 0


class AttachmentCommentSummaryData(BaseModel):
    """详情页附件角标用的批注汇总。"""

    items: list[AttachmentCommentSummaryItem] = Field(default_factory=list)


class BatchResultData(BaseModel):
    """批量操作结果。"""

    updated: int = 0


class DeleteResultData(BaseModel):
    """删除结果。"""

    id: UUID
    deleted: bool = True


# ============ 信封响应（code / data / message / meta） ============


class LedgerListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: LedgerListData
    meta: dict[str, Any] | None = None


class LedgerDetailApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: LedgerDetail
    meta: dict[str, Any] | None = None


class LedgerStatisticsApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: LedgerStatisticsData
    meta: dict[str, Any] | None = None


class LedgerOptionsApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: OptionListData
    meta: dict[str, Any] | None = None


class AttachmentListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: AttachmentListData
    meta: dict[str, Any] | None = None


class AttachmentCommentApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: AttachmentCommentItem
    meta: dict[str, Any] | None = None


class AttachmentCommentListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: AttachmentCommentListData
    meta: dict[str, Any] | None = None


class AttachmentCommentSummaryApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: AttachmentCommentSummaryData
    meta: dict[str, Any] | None = None


class BatchResultApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: BatchResultData
    meta: dict[str, Any] | None = None


class DeleteResultApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: DeleteResultData
    meta: dict[str, Any] | None = None


class AiAnalysisRecordListApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: AiAnalysisRecordListData
    meta: dict[str, Any] | None = None


class AiAnalysisRecordApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: AiAnalysisRecordItem
    meta: dict[str, Any] | None = None


class AiAnalysisCompareApiResponse(BaseModel):
    code: int = 200
    message: str = "success"
    data: AiAnalysisCompareData
    meta: dict[str, Any] | None = None


def status_options() -> list[OptionItem]:
    """把 12 态常量转成下拉候选。"""
    from .deviation_ledger_constants import status_label

    return [OptionItem(value=value, label=status_label(value)) for value in LEDGER_STATUSES]
