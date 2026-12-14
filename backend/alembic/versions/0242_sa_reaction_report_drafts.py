"""add report prose drafts to sa_reactions

Revision ID: 0242_sa_reaction_report_drafts
Revises: 0241_sa_thermal_report_page
Create Date: 2026-12-14

报告的「项目介绍」与「结论」原系统是 LLM 起草的多段叙述，平台此前是模板拼装的一句话。
这里把草稿落到库上：导出时若无草稿才生成一次，避免每次导出都花十几秒并重复扣 token。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0242_sa_reaction_report_drafts"
down_revision: str | None = "0241_sa_thermal_report_page"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "research"


def upgrade() -> None:
    op.add_column(
        "sa_reactions",
        sa.Column("intro_draft", sa.Text(), nullable=True, comment="AI 起草的项目介绍"),
        schema=_SCHEMA,
    )
    op.add_column(
        "sa_reactions",
        sa.Column("conclusion_draft", sa.Text(), nullable=True, comment="AI 起草的结论"),
        schema=_SCHEMA,
    )
    op.add_column(
        "sa_reactions",
        sa.Column("draft_at", sa.DateTime(timezone=True), nullable=True, comment="草稿生成时间"),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_column("sa_reactions", "draft_at", schema=_SCHEMA)
    op.drop_column("sa_reactions", "conclusion_draft", schema=_SCHEMA)
    op.drop_column("sa_reactions", "intro_draft", schema=_SCHEMA)
