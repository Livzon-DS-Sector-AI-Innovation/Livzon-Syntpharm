"""add drug registration number and resume review date

Revision ID: 0274_add_drug_registration_and_resume
Revises: 0273_seed_2025_2027_holidays
Create Date: 2026-12-20

申报进度优化：药品新增「登记号」（CDE 登记平台号，Y 开头，新建必填、存量补填），
节点新增「CDE 恢复审评日期」（仅节点8「发补递交」使用，用于精确推算节点9/10）。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0274_add_drug_registration_and_resume"
down_revision: str | None = "0273_seed_2025_2027_holidays"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "drugs",
        sa.Column(
            "registration_number",
            sa.String(length=128),
            nullable=True,
            comment="登记号（CDE 登记平台，Y 开头）",
        ),
        schema="registration",
    )
    op.create_unique_constraint(
        "uq_drugs_registration_number",
        "drugs",
        ["registration_number"],
        schema="registration",
    )
    op.add_column(
        "drug_nodes",
        sa.Column(
            "resume_review_date", sa.Date(), nullable=True, comment="CDE 恢复审评日期（仅节点8「发补递交」使用）"
        ),
        schema="registration",
    )


def downgrade() -> None:
    op.drop_constraint("uq_drugs_registration_number", "drugs", type_="unique", schema="registration")
    op.drop_column("drugs", "registration_number", schema="registration")
    op.drop_column("drug_nodes", "resume_review_date", schema="registration")
