"""deviation ai analysis history, comment anchor, return point-to-point

偏差管理 5 项优化（审核与报告管理）所需的库结构，全部落在 quality 模块：

- 新建 ``quality.deviation_ai_analysis_record``：AI 分析每次保存独立留痕、永久保留，
  支持按文档版本切换与两两对比；主表 ``deviation_ledger.ai_analysis`` 继续作为最新快照。
- ``quality.deviation_attachment_comment`` 增加 ``anchor`` JSONB：批注定位到段落/句子
  （页码、选中文本、前后文、偏移、归一化矩形、文本指纹），旧 ``anchor_text`` 保留兼容。
- ``quality.deviation_ledger`` 增加退回人四列：重提后点对点回到原退回人环节，
  与 ``returned_step``（修改责任环节）配合使用，历史数据为空时走原逻辑。

只新增表 / 列，并同步两处历史列注释（``anchor_text`` / ``returned_step``），不删改任何历史列，
可安全回滚（downgrade 删除本迁移新增对象并把注释还原）。

Revision ID: 0234_deviation_ai_history_and_return_flow
Revises: 0233_audit_access_events
Create Date: 2026-12-02
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0248_deviation_ai_history_and_return_flow"
down_revision: str | None = "0247_quality_cqa_group_rules_pharmacopoeia"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"
_LEDGER = "deviation_ledger"
_COMMENT = "deviation_attachment_comment"
_AI_RECORD = "deviation_ai_analysis_record"


def _base_columns() -> list[sa.Column]:
    """与 app.shared.base_model.BaseModel 对齐的公共列。"""
    return [
        sa.Column("id", PG_UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("created_by", PG_UUID(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("updated_by", PG_UUID(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    ]


def upgrade() -> None:
    op.add_column(
        _LEDGER,
        sa.Column("returned_by", PG_UUID(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True,
                  comment="退回人（点对点回流目标）"),
        schema=_SCHEMA,
    )
    op.add_column(
        _LEDGER,
        sa.Column("returned_by_name", sa.String(length=255), nullable=True, comment="退回人姓名快照"),
        schema=_SCHEMA,
    )
    op.add_column(
        _LEDGER,
        sa.Column("returned_at", sa.DateTime(timezone=True), nullable=True, comment="退回时间"),
        schema=_SCHEMA,
    )
    op.add_column(
        _LEDGER,
        sa.Column("returned_from_step", sa.String(length=40), nullable=True,
                  comment="退回人所在环节（重提后直接回到该环节）"),
        schema=_SCHEMA,
    )

    op.add_column(
        _COMMENT,
        sa.Column(
            "anchor",
            JSONB,
            nullable=True,
            comment="结构化锚点 {page_no, kind, text, prefix, suffix, start, end, fingerprint, rects[], scale}",
        ),
        schema=_SCHEMA,
    )

    # 模型侧注释同步更新（anchor_text 让位给 anchor；returned_step 语义写明为修改责任环节）
    op.alter_column(
        _COMMENT,
        "anchor_text",
        existing_type=sa.String(length=500),
        existing_nullable=True,
        comment="选中文本锚点（兼容旧数据，新批注写 anchor）",
        schema=_SCHEMA,
    )
    op.alter_column(
        _LEDGER,
        "returned_step",
        existing_type=sa.String(length=40),
        existing_nullable=True,
        comment="退回时所在环节（修改责任环节）",
        schema=_SCHEMA,
    )

    op.create_table(
        _AI_RECORD,
        *_base_columns(),
        sa.Column(
            "ledger_id",
            PG_UUID(as_uuid=True),
            sa.ForeignKey(f"{_SCHEMA}.deviation_ledger.id"),
            nullable=False,
            comment="所属偏差台账",
        ),
        sa.Column(
            "analysis_type",
            sa.String(length=32),
            server_default=sa.text("'logic'"),
            nullable=False,
            comment="分析类型 logic / regulation / proofread",
        ),
        sa.Column(
            "result",
            JSONB,
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
            comment="分析结果 {description, reason, risk_assessment, capa_suggestion, issues[]}",
        ),
        sa.Column("model", sa.String(length=128), nullable=True, comment="生成模型标识"),
        sa.Column("prompt_version", sa.String(length=16), nullable=True, comment="prompt 版本"),
        sa.Column("document_file_id", PG_UUID(as_uuid=True), nullable=True, comment="分析所针对的报告附件 file_id"),
        sa.Column("document_name", sa.String(length=255), nullable=True, comment="报告文件名快照"),
        sa.Column("document_version", sa.Integer(), nullable=True, comment="文档版本序号（按报告上传顺序，1 起）"),
        sa.Column("document_hash", sa.String(length=64), nullable=True, comment="报告内容哈希（换版识别）"),
        sa.Column(
            "actor_id",
            PG_UUID(as_uuid=True),
            sa.ForeignKey("identity.users.id"),
            nullable=True,
            comment="操作人",
        ),
        sa.Column("actor_name", sa.String(length=255), nullable=True, comment="操作人姓名快照"),
        sa.CheckConstraint(
            "analysis_type IN ('logic', 'regulation', 'proofread')",
            name="ck_deviation_ai_analysis_type",
        ),
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_deviation_ai_analysis_ledger_time",
        _AI_RECORD,
        ["ledger_id", "created_at"],
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_deviation_ai_analysis_ledger_version",
        _AI_RECORD,
        ["ledger_id", "document_version", "is_deleted"],
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_index("ix_deviation_ai_analysis_ledger_version", table_name=_AI_RECORD, schema=_SCHEMA)
    op.drop_index("ix_deviation_ai_analysis_ledger_time", table_name=_AI_RECORD, schema=_SCHEMA)
    op.drop_table(_AI_RECORD, schema=_SCHEMA)
    op.drop_column(_COMMENT, "anchor", schema=_SCHEMA)
    op.drop_column(_LEDGER, "returned_from_step", schema=_SCHEMA)
    op.drop_column(_LEDGER, "returned_at", schema=_SCHEMA)
    op.drop_column(_LEDGER, "returned_by_name", schema=_SCHEMA)
    op.drop_column(_LEDGER, "returned_by", schema=_SCHEMA)

    # 注释回滚到迁移前文本
    op.alter_column(
        _LEDGER,
        "returned_step",
        existing_type=sa.String(length=40),
        existing_nullable=True,
        comment="退回时所在环节",
        schema=_SCHEMA,
    )
    op.alter_column(
        _COMMENT,
        "anchor_text",
        existing_type=sa.String(length=500),
        existing_nullable=True,
        comment="选中文本锚点（预留，Phase 2 高亮用）",
        schema=_SCHEMA,
    )
