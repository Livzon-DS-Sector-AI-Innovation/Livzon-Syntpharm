"""create research sa hazop tables

Revision ID: 0277_research_sa_hazop
Revises: 0276_research_safety_assessment
Create Date: 2026-12-10

需求 #255「反应安全评估」补齐 HAZOP 分析（对应原 safety-assessment 的
hazop_nodes / hazop_deviations / hazop_jobs 三张表）：

- sa_hazop_nodes：工序步骤转成的分析节点（操作类型/设计意图/原文片段）
- sa_hazop_deviations：参数 × 引导词 的偏差单元格，含原因/后果/现有措施/建议措施
  与三阶段判断（原有 / 削减后 / 建议后）。**只存判断（L 1-5、S A-E），
  得分与档位由风险矩阵现算**，避免存储值与矩阵不一致。
- sa_hazop_jobs：LLM 内容生成的异步任务状态

与原系统的字段差异：主键改为 UUID、补 BaseModel 审计列；原 step_index/run_id
保留（run_id 记录本次生成批次，便于将来做版本对比）。

跨模块外键：`sa_hazop_*` 表沿用 BaseModel 审计列，`created_by` / `updated_by`
通过可空、无级联删除的外键引用 `identity.users.id`，仅用于记录操作人。
该设计见 `docs/adr/0009-reaction-safety-assessment-reuses-rd-project.md`
「跨模块外键」一节，并按 PR #314 评审记录审批。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

from alembic import op

revision: str = "0298_research_sa_hazop"
down_revision: str | None = "0297_research_safety_assessment"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "research"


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
    # ------------------------------------------------------------ 节点
    op.create_table(
        "sa_hazop_nodes",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("reaction_id", UUID(as_uuid=True), sa.ForeignKey(f"{_SCHEMA}.sa_reactions.id"), nullable=False),
        sa.Column("run_id", UUID(as_uuid=True), nullable=False, comment="本次生成批次"),
        sa.Column("step_index", sa.Integer(), nullable=False, comment="工序序号"),
        sa.Column("operation", sa.String(50), nullable=True, comment="操作类型"),
        sa.Column("design_intent", sa.Text(), nullable=True, comment="设计意图"),
        sa.Column("source_passage", sa.Text(), nullable=True, comment="工艺描述原文片段"),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="反应安全评估-HAZOP 节点",
    )
    op.create_index("ix_sa_hazop_nodes_reaction", "sa_hazop_nodes", ["reaction_id"], schema=_SCHEMA)
    op.create_index("ix_sa_hazop_nodes_run", "sa_hazop_nodes", ["run_id"], schema=_SCHEMA)

    # ------------------------------------------------------------ 偏差
    op.create_table(
        "sa_hazop_deviations",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("node_id", UUID(as_uuid=True), sa.ForeignKey(f"{_SCHEMA}.sa_hazop_nodes.id"), nullable=False),
        sa.Column("parameter", sa.String(100), nullable=False, comment="工艺参数"),
        sa.Column("guide_word", sa.String(50), nullable=False, comment="引导词"),
        sa.Column("deviation_text", sa.String(200), nullable=False, comment="偏差描述"),
        sa.Column("applicable", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("causes", sa.Text(), nullable=True),
        sa.Column("consequences", sa.Text(), nullable=True),
        sa.Column("existing_safeguards", sa.Text(), nullable=True),
        sa.Column("recommendation", sa.Text(), nullable=True),
        sa.Column("original_likelihood", sa.Integer(), nullable=True),
        sa.Column("original_severity", sa.String(1), nullable=True),
        sa.Column("reduced_likelihood", sa.Integer(), nullable=True),
        sa.Column("reduced_severity", sa.String(1), nullable=True),
        sa.Column("suggested_likelihood", sa.Integer(), nullable=True),
        sa.Column("suggested_severity", sa.String(1), nullable=True),
        sa.Column("edited", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="反应安全评估-HAZOP 偏差",
    )
    op.create_index("ix_sa_hazop_deviations_node", "sa_hazop_deviations", ["node_id"], schema=_SCHEMA)

    # ------------------------------------------------------------ 生成任务
    op.create_table(
        "sa_hazop_jobs",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("reaction_id", UUID(as_uuid=True), sa.ForeignKey(f"{_SCHEMA}.sa_reactions.id"), nullable=False),
        sa.Column("run_id", UUID(as_uuid=True), nullable=False),
        sa.Column("job_id", UUID(as_uuid=True), nullable=True),
        sa.Column("status", sa.String(20), server_default="running", nullable=False),
        sa.Column("total", sa.Integer(), server_default="0", nullable=False),
        sa.Column("done", sa.Integer(), server_default="0", nullable=False),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="反应安全评估-HAZOP 生成任务",
    )
    op.create_index("ix_sa_hazop_jobs_reaction", "sa_hazop_jobs", ["reaction_id"], schema=_SCHEMA)


def downgrade() -> None:
    op.drop_index("ix_sa_hazop_jobs_reaction", "sa_hazop_jobs", schema=_SCHEMA)
    op.drop_table("sa_hazop_jobs", schema=_SCHEMA)

    op.drop_index("ix_sa_hazop_deviations_node", "sa_hazop_deviations", schema=_SCHEMA)
    op.drop_table("sa_hazop_deviations", schema=_SCHEMA)

    op.drop_index("ix_sa_hazop_nodes_run", "sa_hazop_nodes", schema=_SCHEMA)
    op.drop_index("ix_sa_hazop_nodes_reaction", "sa_hazop_nodes", schema=_SCHEMA)
    op.drop_table("sa_hazop_nodes", schema=_SCHEMA)
