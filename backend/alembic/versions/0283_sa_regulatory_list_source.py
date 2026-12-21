"""add source to sa_regulatory_lists

Revision ID: 0243_sa_regulatory_list_source
Revises: 0242_sa_reaction_report_drafts
Create Date: 2026-12-14

清单管理页要区分「内置名录」和「企业上传」，否则删错清单时看不出哪份是系统自带的。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0243_sa_regulatory_list_source"
down_revision: str | None = "0242_sa_reaction_report_drafts"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "research"


def upgrade() -> None:
    op.add_column(
        "sa_regulatory_lists",
        sa.Column("source", sa.String(20), nullable=False, server_default="seed", comment="seed/upload"),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_column("sa_regulatory_lists", "source", schema=_SCHEMA)
