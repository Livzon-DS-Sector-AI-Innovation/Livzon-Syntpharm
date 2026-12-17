"""sa_reactions.thermal_waived / thermal_waive_reason

Revision ID: 0247_sa_thermal_waived
Revises: 0246_sa_material_alias
Create Date: 2026-12-17

低热风险步骤不一定做 RC1/DSC（量热成本高）。但此前不做量热时，报告
「反应热风险评估」整章是空的，评审必然追问。这里给一个正式标记：
勾选后报告输出「经工艺风险评估为低热风险，未开展量热测试（理由：…）」，
概览显示「免评估（已说明）」，而不是「未评估」。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0247_sa_thermal_waived"
down_revision: str | None = "0246_sa_material_alias"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "research"


def upgrade() -> None:
    op.add_column(
        "sa_reactions",
        sa.Column("thermal_waived", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        schema=_SCHEMA,
    )
    op.add_column(
        "sa_reactions",
        sa.Column("thermal_waive_reason", sa.String(length=300), nullable=True),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_column("sa_reactions", "thermal_waive_reason", schema=_SCHEMA)
    op.drop_column("sa_reactions", "thermal_waived", schema=_SCHEMA)
