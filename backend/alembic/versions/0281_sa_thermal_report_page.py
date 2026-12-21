"""add report_page to sa_thermal_studies

Revision ID: 0241_sa_thermal_report_page
Revises: 0240_sa_reaction_equation_smiles
Create Date: 2026-12-14

原系统报告的「反应热风险辨识汇总表」最后一列是「评估报告页码」（如「第23、25页」），
指向放热报告 PDF 的具体页，方便评审回查原始数据。平台此前没有这个字段，报告里该列一直空着。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0241_sa_thermal_report_page"
down_revision: str | None = "0240_sa_reaction_equation_smiles"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "research"


def upgrade() -> None:
    op.add_column(
        "sa_thermal_studies",
        sa.Column("report_page", sa.String(100), nullable=True, comment="报告中对应页码，如「第23、25页」"),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_column("sa_thermal_studies", "report_page", schema=_SCHEMA)
