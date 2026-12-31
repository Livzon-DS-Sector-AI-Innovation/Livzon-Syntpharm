"""create research safety assessment tables

Revision ID: 0276_research_safety_assessment
Revises: 0267_drugs_registration_number_partial_unique
Create Date: 2026-12-02

需求 #255「反应安全评估」落入 research 模块，本期新建 11 张 sa_ 表（research schema）：

- sa_reactions：一次反应评估，等价于研发项目的一个合成步骤（锚点 research.rd_projects）
- sa_materials：反应物料清单
- sa_material_hazards：按 CAS 缓存的物质危害档案
- sa_sds_files：SDS 文件与解析结果
- sa_thermal_studies：放热研究报告与 8 个参数
- sa_assessment_runs：评估运行（保留历史、可重评）
- sa_assessment_findings：评估发现（热风险/危害/投料/三废/法规）
- sa_feeding_risks：投料环节风险
- sa_waste_streams：三废推断
- sa_regulatory_lists：法规清单定义
- sa_regulatory_hits：法规命中记录

同时给 rd_deliverable_templates 增加 3 个**可空**文件列，供「工艺安全评估报告」母本上传；
旧的四类 Markdown 模板行为不变。

唯一性约束统一采用「仅未软删行唯一」的部分唯一索引。

跨模块外键：所有 `sa_*` 表沿用 BaseModel 审计列，`created_by` / `updated_by`
通过可空、无级联删除的外键引用 `identity.users.id`，仅用于记录操作人。
该设计见 `docs/adr/0009-reaction-safety-assessment-reuses-rd-project.md`
「跨模块外键」一节，并按 PR #314 评审记录审批。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

from alembic import op

revision: str = "0297_research_safety_assessment"
down_revision: str | None = "0296_core_rename_module_settings_to_platform_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "research"
_NOT_DELETED = sa.text("is_deleted = false")


def _audit_columns() -> list[sa.Column]:
    """BaseModel 的公共列。"""
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("created_by", UUID(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("updated_by", UUID(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    ]


def upgrade() -> None:
    # ------------------------------------------------------------ 法规清单
    op.create_table(
        "sa_regulatory_lists",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(50), nullable=False, comment="清单编码"),
        sa.Column("name", sa.String(200), nullable=False, comment="清单名称"),
        sa.Column("authority", sa.String(100), nullable=True, comment="发布机构"),
        sa.Column("version", sa.String(50), nullable=True, comment="版本/年份"),
        sa.Column("description", sa.Text(), nullable=True, comment="说明"),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False, comment="是否启用"),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False, comment="展示排序"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="反应安全评估-法规清单",
    )
    op.create_index(
        "uq_sa_regulatory_lists_code",
        "sa_regulatory_lists",
        ["code"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    # ------------------------------------------------------------ 物质危害
    op.create_table(
        "sa_material_hazards",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("cas_number", sa.String(50), nullable=False, comment="CAS 号"),
        sa.Column("name", sa.String(200), nullable=False, comment="物质名称"),
        sa.Column("molecular_formula", sa.String(200), nullable=True, comment="分子式"),
        sa.Column("pubchem_cid", sa.String(50), nullable=True, comment="PubChem CID"),
        sa.Column("ghs_codes", sa.JSON(), nullable=True, comment="GHS 危险性类别编码"),
        sa.Column("hazard_statements", sa.JSON(), nullable=True, comment="H 码描述"),
        sa.Column("pictograms", sa.JSON(), nullable=True, comment="象形图标识"),
        sa.Column("physical_properties", sa.JSON(), nullable=True, comment="沸点/闪点/自燃点等"),
        sa.Column("source", sa.String(20), server_default="pubchem", nullable=False, comment="pubchem/sds/manual"),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=True, comment="最近一次抓取时间"),
        sa.Column("raw_payload", sa.JSON(), nullable=True, comment="原始响应快照"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="反应安全评估-物质危害档案",
    )
    op.create_index(
        "uq_sa_material_hazards_cas",
        "sa_material_hazards",
        ["cas_number"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )
    op.create_index("ix_sa_material_hazards_name", "sa_material_hazards", ["name"], schema=_SCHEMA)

    # ------------------------------------------------------------ 反应
    op.create_table(
        "sa_reactions",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "project_id",
            UUID(as_uuid=True),
            sa.ForeignKey("research.rd_projects.id"),
            nullable=False,
            comment="所属研发项目",
        ),
        sa.Column("step_no", sa.Integer(), nullable=False, comment="第几步合成步骤"),
        sa.Column("step_name", sa.String(200), nullable=False, comment="步骤名称"),
        sa.Column("equation_text", sa.Text(), nullable=True, comment="反应方程式原文"),
        sa.Column("equation_format", sa.String(20), nullable=True, comment="cdxml/cdx/int/manual"),
        sa.Column("equation_object_key", sa.String(500), nullable=True, comment="结构文件的 MinIO 对象键"),
        sa.Column("is_balanced", sa.Boolean(), nullable=True, comment="配平校验结果"),
        sa.Column("balance_message", sa.Text(), nullable=True, comment="配平校验说明"),
        sa.Column("process_description", sa.Text(), nullable=True, comment="工艺描述原文"),
        sa.Column(
            "status", sa.String(20), server_default="draft", nullable=False, comment="draft/assessing/assessed/failed"
        ),
        sa.Column("latest_grade", sa.String(10), nullable=True, comment="最近一次评级"),
        sa.Column("latest_run_id", UUID(as_uuid=True), nullable=True, comment="最近一次运行（不建外键避免环依赖）"),
        sa.Column("assessed_at", sa.DateTime(timezone=True), nullable=True, comment="最近评估完成时间"),
        sa.Column("notes", sa.Text(), nullable=True, comment="备注"),
        sa.CheckConstraint(
            "status IN ('draft', 'assessing', 'assessed', 'failed')",
            name="ck_sa_reactions_status",
        ),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="反应安全评估-反应",
    )
    op.create_index("ix_sa_reactions_project_id", "sa_reactions", ["project_id"], schema=_SCHEMA)
    op.create_index(
        "uq_sa_reactions_project_step",
        "sa_reactions",
        ["project_id", "step_no"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    # ------------------------------------------------------------ 物料
    op.create_table(
        "sa_materials",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "reaction_id",
            UUID(as_uuid=True),
            sa.ForeignKey("research.sa_reactions.id"),
            nullable=False,
            comment="所属反应",
        ),
        sa.Column("role", sa.String(20), nullable=False, comment="reactant/product/reagent/solvent/catalyst/impurity"),
        sa.Column("name", sa.String(200), nullable=False, comment="物质名称"),
        sa.Column("cas_number", sa.String(50), nullable=True, comment="CAS 号"),
        sa.Column("molecular_formula", sa.String(200), nullable=True, comment="分子式"),
        sa.Column("molecular_weight", sa.Float(), nullable=True, comment="分子量"),
        sa.Column("equivalents", sa.Float(), nullable=True, comment="当量"),
        sa.Column("mass", sa.Float(), nullable=True, comment="投料质量（g）"),
        sa.Column(
            "is_limiting",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
            comment="是否限制性底物",
        ),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False, comment="展示排序"),
        sa.Column("notes", sa.Text(), nullable=True, comment="备注"),
        sa.CheckConstraint(
            "role IN ('reactant', 'product', 'reagent', 'solvent', 'catalyst', 'impurity')",
            name="ck_sa_materials_role",
        ),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="反应安全评估-物料",
    )
    op.create_index("ix_sa_materials_reaction_id", "sa_materials", ["reaction_id"], schema=_SCHEMA)
    op.create_index("ix_sa_materials_cas", "sa_materials", ["cas_number"], schema=_SCHEMA)

    # ------------------------------------------------------------ SDS
    op.create_table(
        "sa_sds_files",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "hazard_id",
            UUID(as_uuid=True),
            sa.ForeignKey("research.sa_material_hazards.id"),
            nullable=True,
            comment="关联危害档案",
        ),
        sa.Column("cas_number", sa.String(50), nullable=True, comment="CAS 号"),
        sa.Column("file_name", sa.String(500), nullable=False, comment="原始文件名"),
        sa.Column("object_key", sa.String(500), nullable=False, comment="MinIO 对象键"),
        sa.Column("file_size", sa.Integer(), nullable=True, comment="字节数"),
        sa.Column("content_type", sa.String(100), nullable=True, comment="MIME"),
        sa.Column("parsed", sa.JSON(), nullable=True, comment="解析后的 SDS 段内容"),
        sa.Column("parse_error", sa.Text(), nullable=True, comment="解析失败原因"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="反应安全评估-SDS 文件",
    )
    op.create_index("ix_sa_sds_files_hazard_id", "sa_sds_files", ["hazard_id"], schema=_SCHEMA)
    op.create_index("ix_sa_sds_files_cas", "sa_sds_files", ["cas_number"], schema=_SCHEMA)

    # ------------------------------------------------------------ 放热研究
    op.create_table(
        "sa_thermal_studies",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "reaction_id",
            UUID(as_uuid=True),
            sa.ForeignKey("research.sa_reactions.id"),
            nullable=False,
            comment="所属反应",
        ),
        sa.Column("file_name", sa.String(500), nullable=True, comment="原始文件名"),
        sa.Column("object_key", sa.String(500), nullable=True, comment="MinIO 对象键"),
        sa.Column("file_size", sa.Integer(), nullable=True, comment="字节数"),
        sa.Column("params", sa.JSON(), nullable=True, comment="8 个放热参数"),
        sa.Column("source", sa.String(20), server_default="pdf", nullable=False, comment="pdf/manual"),
        sa.Column("study_ref", sa.String(200), nullable=True, comment="报告编号"),
        sa.Column("notes", sa.Text(), nullable=True, comment="备注"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="反应安全评估-放热研究",
    )
    op.create_index("ix_sa_thermal_studies_reaction_id", "sa_thermal_studies", ["reaction_id"], schema=_SCHEMA)

    # ------------------------------------------------------------ 评估运行
    op.create_table(
        "sa_assessment_runs",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "reaction_id",
            UUID(as_uuid=True),
            sa.ForeignKey("research.sa_reactions.id"),
            nullable=False,
            comment="所属反应",
        ),
        sa.Column("job_id", UUID(as_uuid=True), nullable=True, comment="core.background_jobs 任务 ID"),
        sa.Column(
            "status", sa.String(20), server_default="running", nullable=False, comment="running/succeeded/failed"
        ),
        sa.Column("stage", sa.String(50), nullable=True, comment="当前阶段文案"),
        sa.Column("grade", sa.String(10), nullable=True, comment="本次评级"),
        sa.Column("snapshot", sa.JSON(), nullable=True, comment="评估结果快照"),
        sa.Column("error", sa.Text(), nullable=True, comment="失败原因"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True, comment="开始时间"),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True, comment="结束时间"),
        sa.CheckConstraint(
            "status IN ('running', 'succeeded', 'failed')",
            name="ck_sa_assessment_runs_status",
        ),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="反应安全评估-评估运行",
    )
    op.create_index(
        "ix_sa_assessment_runs_reaction_created",
        "sa_assessment_runs",
        ["reaction_id", "created_at"],
        schema=_SCHEMA,
    )
    op.create_index("ix_sa_assessment_runs_job_id", "sa_assessment_runs", ["job_id"], schema=_SCHEMA)

    # ------------------------------------------------------------ 评估发现
    op.create_table(
        "sa_assessment_findings",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "run_id",
            UUID(as_uuid=True),
            sa.ForeignKey("research.sa_assessment_runs.id"),
            nullable=False,
            comment="所属运行",
        ),
        sa.Column("category", sa.String(20), nullable=False, comment="thermal/hazard/feeding/waste/regulatory"),
        sa.Column("severity", sa.String(10), server_default="info", nullable=False, comment="info/low/medium/high"),
        sa.Column("title", sa.String(200), nullable=False, comment="标题"),
        sa.Column("detail", sa.Text(), nullable=True, comment="详细说明"),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False, comment="展示排序"),
        sa.CheckConstraint(
            "category IN ('thermal', 'hazard', 'feeding', 'waste', 'regulatory')",
            name="ck_sa_assessment_findings_category",
        ),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="反应安全评估-评估发现",
    )
    op.create_index("ix_sa_assessment_findings_run_id", "sa_assessment_findings", ["run_id"], schema=_SCHEMA)

    # ------------------------------------------------------------ 投料风险
    op.create_table(
        "sa_feeding_risks",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "run_id",
            UUID(as_uuid=True),
            sa.ForeignKey("research.sa_assessment_runs.id"),
            nullable=False,
            comment="所属运行",
        ),
        sa.Column(
            "reaction_id",
            UUID(as_uuid=True),
            sa.ForeignKey("research.sa_reactions.id"),
            nullable=False,
            comment="所属反应",
        ),
        sa.Column("step_desc", sa.Text(), nullable=False, comment="投料步骤描述"),
        sa.Column("risk_level", sa.String(10), server_default="low", nullable=False, comment="low/medium/high"),
        sa.Column("reason", sa.Text(), nullable=True, comment="风险原因"),
        sa.Column("suggestion", sa.Text(), nullable=True, comment="控制建议"),
        sa.Column("source", sa.String(20), server_default="llm", nullable=False, comment="llm/manual"),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False, comment="展示排序"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="反应安全评估-投料风险",
    )
    op.create_index("ix_sa_feeding_risks_run_id", "sa_feeding_risks", ["run_id"], schema=_SCHEMA)
    op.create_index("ix_sa_feeding_risks_reaction_id", "sa_feeding_risks", ["reaction_id"], schema=_SCHEMA)

    # ------------------------------------------------------------ 三废
    op.create_table(
        "sa_waste_streams",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "run_id",
            UUID(as_uuid=True),
            sa.ForeignKey("research.sa_assessment_runs.id"),
            nullable=False,
            comment="所属运行",
        ),
        sa.Column("waste_type", sa.String(20), nullable=False, comment="gas/liquid/solid"),
        sa.Column("component", sa.String(200), nullable=False, comment="主要成分"),
        sa.Column("amount", sa.String(100), nullable=True, comment="估算量"),
        sa.Column("handling", sa.Text(), nullable=True, comment="处置建议"),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False, comment="展示排序"),
        sa.CheckConstraint("waste_type IN ('gas', 'liquid', 'solid')", name="ck_sa_waste_streams_type"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="反应安全评估-三废",
    )
    op.create_index("ix_sa_waste_streams_run_id", "sa_waste_streams", ["run_id"], schema=_SCHEMA)

    # ------------------------------------------------------------ 法规命中
    op.create_table(
        "sa_regulatory_hits",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "list_id",
            UUID(as_uuid=True),
            sa.ForeignKey("research.sa_regulatory_lists.id"),
            nullable=False,
            comment="所属清单",
        ),
        sa.Column("cas_number", sa.String(50), nullable=False, comment="CAS 号"),
        sa.Column("material_name", sa.String(200), nullable=False, comment="物质名称"),
        sa.Column("matched_item", sa.String(500), nullable=False, comment="命中条目名称"),
        sa.Column("category", sa.String(100), nullable=True, comment="条目类别"),
        sa.Column("limit_value", sa.String(200), nullable=True, comment="限值/阈值"),
        sa.Column("source", sa.String(20), server_default="seed", nullable=False, comment="seed/manual"),
        sa.Column("raw_payload", sa.JSON(), nullable=True, comment="原始条目"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="反应安全评估-法规命中",
    )
    op.create_index("ix_sa_regulatory_hits_list_id", "sa_regulatory_hits", ["list_id"], schema=_SCHEMA)
    op.create_index("ix_sa_regulatory_hits_cas", "sa_regulatory_hits", ["cas_number"], schema=_SCHEMA)

    # ------------------------------------------------- 交付物模板：母本文件列
    op.add_column(
        "rd_deliverable_templates",
        sa.Column("file_object_key", sa.String(500), nullable=True, comment="母本文件 MinIO 对象键"),
        schema=_SCHEMA,
    )
    op.add_column(
        "rd_deliverable_templates",
        sa.Column("file_name", sa.String(500), nullable=True, comment="母本文件名"),
        schema=_SCHEMA,
    )
    op.add_column(
        "rd_deliverable_templates",
        sa.Column("file_size", sa.Integer(), nullable=True, comment="母本文件字节数"),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_column("rd_deliverable_templates", "file_size", schema=_SCHEMA)
    op.drop_column("rd_deliverable_templates", "file_name", schema=_SCHEMA)
    op.drop_column("rd_deliverable_templates", "file_object_key", schema=_SCHEMA)

    op.drop_index("ix_sa_regulatory_hits_cas", "sa_regulatory_hits", schema=_SCHEMA)
    op.drop_index("ix_sa_regulatory_hits_list_id", "sa_regulatory_hits", schema=_SCHEMA)
    op.drop_table("sa_regulatory_hits", schema=_SCHEMA)

    op.drop_index("ix_sa_waste_streams_run_id", "sa_waste_streams", schema=_SCHEMA)
    op.drop_table("sa_waste_streams", schema=_SCHEMA)

    op.drop_index("ix_sa_feeding_risks_reaction_id", "sa_feeding_risks", schema=_SCHEMA)
    op.drop_index("ix_sa_feeding_risks_run_id", "sa_feeding_risks", schema=_SCHEMA)
    op.drop_table("sa_feeding_risks", schema=_SCHEMA)

    op.drop_index("ix_sa_assessment_findings_run_id", "sa_assessment_findings", schema=_SCHEMA)
    op.drop_table("sa_assessment_findings", schema=_SCHEMA)

    op.drop_index("ix_sa_assessment_runs_job_id", "sa_assessment_runs", schema=_SCHEMA)
    op.drop_index("ix_sa_assessment_runs_reaction_created", "sa_assessment_runs", schema=_SCHEMA)
    op.drop_table("sa_assessment_runs", schema=_SCHEMA)

    op.drop_index("ix_sa_thermal_studies_reaction_id", "sa_thermal_studies", schema=_SCHEMA)
    op.drop_table("sa_thermal_studies", schema=_SCHEMA)

    op.drop_index("ix_sa_sds_files_cas", "sa_sds_files", schema=_SCHEMA)
    op.drop_index("ix_sa_sds_files_hazard_id", "sa_sds_files", schema=_SCHEMA)
    op.drop_table("sa_sds_files", schema=_SCHEMA)

    op.drop_index("ix_sa_materials_cas", "sa_materials", schema=_SCHEMA)
    op.drop_index("ix_sa_materials_reaction_id", "sa_materials", schema=_SCHEMA)
    op.drop_table("sa_materials", schema=_SCHEMA)

    op.drop_index(
        "uq_sa_reactions_project_step",
        "sa_reactions",
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )
    op.drop_index("ix_sa_reactions_project_id", "sa_reactions", schema=_SCHEMA)
    op.drop_table("sa_reactions", schema=_SCHEMA)

    op.drop_index("ix_sa_material_hazards_name", "sa_material_hazards", schema=_SCHEMA)
    op.drop_index(
        "uq_sa_material_hazards_cas",
        "sa_material_hazards",
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )
    op.drop_table("sa_material_hazards", schema=_SCHEMA)

    op.drop_index(
        "uq_sa_regulatory_lists_code",
        "sa_regulatory_lists",
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )
    op.drop_table("sa_regulatory_lists", schema=_SCHEMA)
