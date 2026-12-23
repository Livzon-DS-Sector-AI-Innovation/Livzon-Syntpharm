"""反应安全评估 ORM 模型（11 张 sa_ 表，schema=research）。

外键约定：
- 项目锚点固定为 ``research.rd_projects``（需求 #255 Q1）
- 子表之间用 UUID 外键，删除为软删除，物理删除只发生在迁移 downgrade
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.base_model import BaseModel

SCHEMA = "research"


class SaReaction(BaseModel):
    """一次反应评估：等价于研发项目某个合成步骤。"""

    __tablename__ = "sa_reactions"
    __table_args__ = (
        CheckConstraint(
            "status IN ('draft', 'assessing', 'assessed', 'failed')",
            name="ck_sa_reactions_status",
        ),
        Index(
            "uq_sa_reactions_project_step",
            "project_id",
            "step_no",
            unique=True,
            postgresql_where=text("is_deleted = false"),
        ),
        Index("ix_sa_reactions_project_id", "project_id"),
        {"schema": SCHEMA, "comment": "反应安全评估-反应"},
    )

    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("research.rd_projects.id"),
        comment="所属研发项目",
    )
    step_no: Mapped[int] = mapped_column(Integer, comment="第几步合成步骤")
    step_name: Mapped[str] = mapped_column(String(200), comment="步骤名称")
    equation_text: Mapped[str | None] = mapped_column(Text, nullable=True, comment="反应方程式原文")
    equation_format: Mapped[str | None] = mapped_column(String(20), nullable=True, comment="cdxml/cdx/int/manual")
    equation_object_key: Mapped[str | None] = mapped_column(
        String(500), nullable=True, comment="原始结构文件的 MinIO 对象键"
    )
    equation_smiles: Mapped[dict[str, Any] | None] = mapped_column(
        JSON, nullable=True, comment='反应物/产物 SMILES：{"reactants": [], "products": []}，用于画方程式结构图'
    )
    is_balanced: Mapped[bool | None] = mapped_column(Boolean, nullable=True, comment="配平校验结果，None 表示未校验")
    balance_message: Mapped[str | None] = mapped_column(Text, nullable=True, comment="配平校验说明")
    process_description: Mapped[str | None] = mapped_column(Text, nullable=True, comment="工艺描述原文")
    #: 免于量热测试：低热风险步骤可不做 RC1/DSC，但必须在报告里说明，不能留空
    thermal_waived: Mapped[bool] = mapped_column(Boolean, default=False, comment="是否免于量热测试")
    thermal_waive_reason: Mapped[str | None] = mapped_column(String(300), nullable=True, comment="免量热测试的理由")
    intro_draft: Mapped[str | None] = mapped_column(Text, nullable=True, comment="AI 起草的项目介绍")
    conclusion_draft: Mapped[str | None] = mapped_column(Text, nullable=True, comment="AI 起草的结论")
    draft_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="草稿生成时间")
    process_object_key: Mapped[str | None] = mapped_column(
        String(500), nullable=True, comment="工艺描述 .docx 的 MinIO 对象键（供下载原文件）"
    )
    process_file_name: Mapped[str | None] = mapped_column(String(500), nullable=True, comment="工艺描述原文件名")
    status: Mapped[str] = mapped_column(String(20), default="draft", comment="draft/assessing/assessed/failed")
    latest_grade: Mapped[str | None] = mapped_column(String(10), nullable=True, comment="最近一次评级 low/medium/high")
    latest_run_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True, comment="最近一次评估运行（不建外键，避免环形依赖）"
    )
    assessed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, comment="最近评估完成时间"
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class SaMaterial(BaseModel):
    """反应物料清单条目。"""

    __tablename__ = "sa_materials"
    __table_args__ = (
        CheckConstraint(
            "role IN ('reactant', 'product', 'reagent', 'solvent', 'catalyst', 'impurity')",
            name="ck_sa_materials_role",
        ),
        Index("ix_sa_materials_reaction_id", "reaction_id"),
        Index("ix_sa_materials_cas", "cas_number"),
        {"schema": SCHEMA, "comment": "反应安全评估-物料"},
    )

    reaction_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("research.sa_reactions.id"), comment="所属反应"
    )
    role: Mapped[str] = mapped_column(String(20), comment="reactant/product/reagent/solvent/catalyst/impurity")
    name: Mapped[str] = mapped_column(String(200), comment="物质名称")
    #: 别名：内部代号、工艺描述里的另一种写法，多个用「/」分隔。
    #: 用途：①「提取投料量」按名称匹配时把别名一起匹配；② 报告表1 只显示规范名。
    alias: Mapped[str | None] = mapped_column(String(300), nullable=True, comment="别名（代号等，多个用 / 分隔）")
    cas_number: Mapped[str | None] = mapped_column(String(50), nullable=True, comment="CAS 号")
    molecular_formula: Mapped[str | None] = mapped_column(String(200), nullable=True, comment="分子式")
    molecular_weight: Mapped[float | None] = mapped_column(Float, nullable=True, comment="分子量")
    smiles: Mapped[str | None] = mapped_column(String(1000), nullable=True, comment="SMILES（结构式渲染用）")
    iupac_name: Mapped[str | None] = mapped_column(String(500), nullable=True, comment="IUPAC 名称")
    equivalents: Mapped[float | None] = mapped_column(Float, nullable=True, comment="当量")
    mass: Mapped[float | None] = mapped_column(Float, nullable=True, comment="投料质量（g）")
    is_limiting: Mapped[bool] = mapped_column(Boolean, default=False, comment="是否限制性底物")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, comment="展示顺序")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class SaMaterialHazard(BaseModel):
    """物质危害档案：按 CAS 缓存，避免重复调用外部服务。"""

    __tablename__ = "sa_material_hazards"
    __table_args__ = (
        # 软删除后可再录入同一 CAS：唯一性只约束未删除行（与 0276 迁移一致）
        Index("uq_sa_material_hazards_cas", "cas_number", unique=True, postgresql_where=text("is_deleted = false")),
        Index("ix_sa_material_hazards_name", "name"),
        {"schema": SCHEMA, "comment": "反应安全评估-物质危害档案"},
    )

    cas_number: Mapped[str] = mapped_column(String(50), comment="CAS 号")
    name: Mapped[str] = mapped_column(String(200), comment="物质名称")
    molecular_formula: Mapped[str | None] = mapped_column(String(200), nullable=True, comment="分子式")
    pubchem_cid: Mapped[str | None] = mapped_column(String(50), nullable=True, comment="PubChem CID")
    ghs_codes: Mapped[list[str] | None] = mapped_column(JSON, nullable=True, comment="GHS 危险性类别编码")
    hazard_statements: Mapped[list[str] | None] = mapped_column(JSON, nullable=True, comment="H 码描述")
    pictograms: Mapped[list[str] | None] = mapped_column(JSON, nullable=True, comment="象形图标识")
    physical_properties: Mapped[dict[str, Any] | None] = mapped_column(
        JSON, nullable=True, comment="沸点/闪点/自燃点等"
    )
    source: Mapped[str] = mapped_column(String(20), default="pubchem", comment="pubchem/sds/manual")
    fetched_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, comment="最近一次抓取时间"
    )
    raw_payload: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True, comment="原始响应快照")


class SaSdsFile(BaseModel):
    """SDS 文件及其解析结果。"""

    __tablename__ = "sa_sds_files"
    __table_args__ = (
        Index("ix_sa_sds_files_hazard_id", "hazard_id"),
        Index("ix_sa_sds_files_cas", "cas_number"),
        {"schema": SCHEMA, "comment": "反应安全评估-SDS 文件"},
    )

    hazard_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("research.sa_material_hazards.id"), nullable=True, comment="关联危害档案"
    )
    cas_number: Mapped[str | None] = mapped_column(String(50), nullable=True, comment="CAS 号")
    file_name: Mapped[str] = mapped_column(String(500), comment="原始文件名")
    object_key: Mapped[str] = mapped_column(String(500), comment="MinIO 对象键")
    file_size: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="字节数")
    content_type: Mapped[str | None] = mapped_column(String(100), nullable=True, comment="MIME")
    parsed: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True, comment="解析后的 SDS 段内容")
    parse_error: Mapped[str | None] = mapped_column(Text, nullable=True, comment="解析失败原因")


class SaThermalStudy(BaseModel):
    """放热研究报告及其抽取值。"""

    __tablename__ = "sa_thermal_studies"
    __table_args__ = (
        Index("ix_sa_thermal_studies_reaction_id", "reaction_id"),
        {"schema": SCHEMA, "comment": "反应安全评估-放热研究"},
    )

    reaction_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("research.sa_reactions.id"), comment="所属反应"
    )
    file_name: Mapped[str | None] = mapped_column(String(500), nullable=True, comment="原始文件名")
    object_key: Mapped[str | None] = mapped_column(String(500), nullable=True, comment="MinIO 对象键")
    file_size: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="字节数")
    params: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True, comment="8 个放热参数")
    source: Mapped[str] = mapped_column(String(20), default="pdf", comment="pdf/manual")
    study_ref: Mapped[str | None] = mapped_column(String(200), nullable=True, comment="报告编号")
    report_page: Mapped[str | None] = mapped_column(
        String(100), nullable=True, comment="报告中对应页码，如「第23、25页」"
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class SaAssessmentRun(BaseModel):
    """一次评估运行（保留历史，可重评）。"""

    __tablename__ = "sa_assessment_runs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('running', 'succeeded', 'failed')",
            name="ck_sa_assessment_runs_status",
        ),
        Index("ix_sa_assessment_runs_reaction_created", "reaction_id", "created_at"),
        Index("ix_sa_assessment_runs_job_id", "job_id"),
        {"schema": SCHEMA, "comment": "反应安全评估-评估运行"},
    )

    reaction_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("research.sa_reactions.id"), comment="所属反应"
    )
    job_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True, comment="core.background_jobs 任务 ID"
    )
    status: Mapped[str] = mapped_column(String(20), default="running", comment="running/succeeded/failed")
    stage: Mapped[str | None] = mapped_column(String(50), nullable=True, comment="当前阶段文案")
    attempt: Mapped[int] = mapped_column(Integer, default=0, comment="已尝试次数（自动重试用）")
    grade: Mapped[str | None] = mapped_column(String(10), nullable=True, comment="本次评级")
    snapshot: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True, comment="评估结果快照")
    error: Mapped[str | None] = mapped_column(Text, nullable=True, comment="失败原因")
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="开始时间")
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="结束时间")


class SaAssessmentFinding(BaseModel):
    """评估发现：热风险、危害、投料、三废、法规各分类的结论条目。"""

    __tablename__ = "sa_assessment_findings"
    __table_args__ = (
        CheckConstraint(
            "category IN ('thermal', 'hazard', 'feeding', 'waste', 'regulatory')",
            name="ck_sa_assessment_findings_category",
        ),
        Index("ix_sa_assessment_findings_run_id", "run_id"),
        {"schema": SCHEMA, "comment": "反应安全评估-评估发现"},
    )

    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("research.sa_assessment_runs.id"), comment="所属运行"
    )
    category: Mapped[str] = mapped_column(String(20), comment="thermal/hazard/feeding/waste/regulatory")
    severity: Mapped[str] = mapped_column(String(10), default="info", comment="info/low/medium/high")
    title: Mapped[str] = mapped_column(String(200), comment="标题")
    detail: Mapped[str | None] = mapped_column(Text, nullable=True, comment="详细说明")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, comment="展示顺序")


class SaFeedingRisk(BaseModel):
    """投料环节风险条目。"""

    __tablename__ = "sa_feeding_risks"
    __table_args__ = (
        Index("ix_sa_feeding_risks_run_id", "run_id"),
        Index("ix_sa_feeding_risks_reaction_id", "reaction_id"),
        {"schema": SCHEMA, "comment": "反应安全评估-投料风险"},
    )

    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("research.sa_assessment_runs.id"), comment="所属运行"
    )
    reaction_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("research.sa_reactions.id"), comment="所属反应"
    )
    step_desc: Mapped[str] = mapped_column(Text, comment="投料步骤描述")
    risk_level: Mapped[str] = mapped_column(String(10), default="low", comment="low/medium/high")
    reason: Mapped[str | None] = mapped_column(Text, nullable=True, comment="风险原因")
    suggestion: Mapped[str | None] = mapped_column(Text, nullable=True, comment="控制建议")
    source: Mapped[str] = mapped_column(String(20), default="llm", comment="llm/manual")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, comment="展示顺序")


class SaWasteStream(BaseModel):
    """三废推断结果。"""

    __tablename__ = "sa_waste_streams"
    __table_args__ = (
        CheckConstraint("waste_type IN ('gas', 'liquid', 'solid')", name="ck_sa_waste_streams_type"),
        Index("ix_sa_waste_streams_run_id", "run_id"),
        {"schema": SCHEMA, "comment": "反应安全评估-三废"},
    )

    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("research.sa_assessment_runs.id"), comment="所属运行"
    )
    waste_type: Mapped[str] = mapped_column(String(20), comment="gas/liquid/solid")
    component: Mapped[str] = mapped_column(String(200), comment="主要成分")
    amount: Mapped[str | None] = mapped_column(String(100), nullable=True, comment="估算量")
    handling: Mapped[str | None] = mapped_column(Text, nullable=True, comment="处置建议")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, comment="展示顺序")


class SaRegulatoryList(BaseModel):
    """法规清单定义（四类清单）。"""

    __tablename__ = "sa_regulatory_lists"
    __table_args__ = (
        # 软删除后可再录入同一编码：唯一性只约束未删除行（与 0276 迁移一致）
        Index("uq_sa_regulatory_lists_code", "code", unique=True, postgresql_where=text("is_deleted = false")),
        {"schema": SCHEMA, "comment": "反应安全评估-法规清单"},
    )

    code: Mapped[str] = mapped_column(String(50), comment="清单编码")
    name: Mapped[str] = mapped_column(String(200), comment="清单名称")
    authority: Mapped[str | None] = mapped_column(String(100), nullable=True, comment="发布机构")
    version: Mapped[str | None] = mapped_column(String(50), nullable=True, comment="版本/年份")
    description: Mapped[str | None] = mapped_column(Text, nullable=True, comment="说明")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, comment="是否启用")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, comment="展示顺序")
    source: Mapped[str] = mapped_column(
        String(20), default="seed", server_default="seed", comment="seed=内置名录 / upload=企业上传"
    )


class SaRegulatoryHit(BaseModel):
    """物质与法规清单的命中记录。"""

    __tablename__ = "sa_regulatory_hits"
    __table_args__ = (
        Index("ix_sa_regulatory_hits_list_id", "list_id"),
        Index("ix_sa_regulatory_hits_cas", "cas_number"),
        {"schema": SCHEMA, "comment": "反应安全评估-法规命中"},
    )

    list_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("research.sa_regulatory_lists.id"), comment="所属清单"
    )
    cas_number: Mapped[str] = mapped_column(String(50), comment="CAS 号")
    material_name: Mapped[str] = mapped_column(String(200), comment="物质名称")
    matched_item: Mapped[str] = mapped_column(String(500), comment="命中条目名称")
    category: Mapped[str | None] = mapped_column(String(100), nullable=True, comment="条目类别")
    limit_value: Mapped[str | None] = mapped_column(String(200), nullable=True, comment="限值/阈值")
    source: Mapped[str] = mapped_column(String(20), default="seed", comment="seed/manual")
    raw_payload: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True, comment="原始条目")


class SaHazopNode(BaseModel):
    """HAZOP 节点：一个工序步骤转成的分析单元。"""

    __tablename__ = "sa_hazop_nodes"
    __table_args__ = (
        Index("ix_sa_hazop_nodes_reaction", "reaction_id"),
        Index("ix_sa_hazop_nodes_run", "run_id"),
        {"schema": SCHEMA, "comment": "反应安全评估-HAZOP 节点"},
    )

    reaction_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("research.sa_reactions.id"), comment="所属反应"
    )
    run_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), comment="本次生成批次")
    step_index: Mapped[int] = mapped_column(Integer, comment="工序序号（从 1 开始）")
    operation: Mapped[str | None] = mapped_column(String(50), nullable=True, comment="操作类型：投料/反应/淬灭…")
    design_intent: Mapped[str | None] = mapped_column(Text, nullable=True, comment="设计意图")
    source_passage: Mapped[str | None] = mapped_column(Text, nullable=True, comment="工艺描述原文片段")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, comment="展示顺序")


class SaHazopDeviation(BaseModel):
    """HAZOP 偏差单元格：参数 × 引导词，含内容与三阶段判断。

    只存判断（likelihood 1-5 / severity A-E），得分与档位读取时现算，
    避免存储结果与风险矩阵不一致。
    """

    __tablename__ = "sa_hazop_deviations"
    __table_args__ = (
        Index("ix_sa_hazop_deviations_node", "node_id"),
        {"schema": SCHEMA, "comment": "反应安全评估-HAZOP 偏差"},
    )

    node_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("research.sa_hazop_nodes.id"), comment="所属节点"
    )
    parameter: Mapped[str] = mapped_column(String(100), comment="工艺参数")
    guide_word: Mapped[str] = mapped_column(String(50), comment="引导词")
    deviation_text: Mapped[str] = mapped_column(String(200), comment="偏差描述")
    applicable: Mapped[bool] = mapped_column(Boolean, default=True, comment="工艺上是否成立")

    causes: Mapped[str | None] = mapped_column(Text, nullable=True, comment="原因")
    consequences: Mapped[str | None] = mapped_column(Text, nullable=True, comment="后果")
    existing_safeguards: Mapped[str | None] = mapped_column(Text, nullable=True, comment="现有安全措施")
    recommendation: Mapped[str | None] = mapped_column(Text, nullable=True, comment="建议措施")

    original_likelihood: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="原有阶段-可能性 1-5")
    original_severity: Mapped[str | None] = mapped_column(String(1), nullable=True, comment="原有阶段-严重度 A-E")
    reduced_likelihood: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="削减后-可能性 1-5")
    reduced_severity: Mapped[str | None] = mapped_column(String(1), nullable=True, comment="削减后-严重度 A-E")
    suggested_likelihood: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="建议后-可能性 1-5")
    suggested_severity: Mapped[str | None] = mapped_column(String(1), nullable=True, comment="建议后-严重度 A-E")

    edited: Mapped[bool] = mapped_column(Boolean, default=False, comment="是否人工修订过")
    sort_order: Mapped[int] = mapped_column(Integer, default=0, comment="展示顺序")


class SaHazopJob(BaseModel):
    """HAZOP 内容生成任务（LLM 耗时较长，异步执行）。"""

    __tablename__ = "sa_hazop_jobs"
    __table_args__ = (
        Index("ix_sa_hazop_jobs_reaction", "reaction_id"),
        {"schema": SCHEMA, "comment": "反应安全评估-HAZOP 生成任务"},
    )

    reaction_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("research.sa_reactions.id"), comment="所属反应"
    )
    run_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), comment="对应的网格批次")
    job_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True, comment="后台任务 id")
    status: Mapped[str] = mapped_column(String(20), default="running", comment="running/succeeded/failed")
    total: Mapped[int] = mapped_column(Integer, default=0, comment="待生成偏差数")
    done: Mapped[int] = mapped_column(Integer, default=0, comment="已生成偏差数")
    error: Mapped[str | None] = mapped_column(Text, nullable=True, comment="失败原因")
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="完成时间")


class SaReportExport(BaseModel):
    """报告导出记录：每导出一次留一条，供页面回看与再次下载。

    导出文件本身存 MinIO，这里只记元数据。删除记录是软删，文件保留，
    避免"点错删除"之后连文件也找不回来。
    """

    __tablename__ = "sa_report_exports"
    __table_args__ = (
        Index("ix_sa_report_exports_project", "project_id"),
        Index("ix_sa_report_exports_reaction", "reaction_id"),
        {"schema": SCHEMA},
    )

    #: reaction=单反应报告 / project=项目汇总报告
    scope: Mapped[str] = mapped_column(String(20), default="reaction", comment="reaction/project")
    project_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), comment="所属项目")
    reaction_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True, comment="单反应报告才有")
    step_name: Mapped[str | None] = mapped_column(String(200), nullable=True, comment="反应步骤名（便于辨认）")
    file_name: Mapped[str] = mapped_column(String(500), comment="下载时使用的文件名")
    object_key: Mapped[str] = mapped_column(String(500), comment="MinIO 对象键")
    file_size: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="字节数")
    template_name: Mapped[str | None] = mapped_column(String(200), nullable=True, comment="导出所用母本")
