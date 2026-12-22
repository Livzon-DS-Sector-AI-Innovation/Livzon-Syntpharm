"""add deviation ledger source

偏差来源：``quality.deviation_ledger.source`` 记录所属QA审核环节选择的来源
（固定枚举中文原值）。列可空，历史单据无来源。

Revision ID: 0269_add_deviation_ledger_source
Revises: 0268_add_deviation_ledger_countersigns
Create Date: 2026-12-22
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0269_add_deviation_ledger_source"
down_revision: str | None = "0268_add_deviation_ledger_countersigns"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"
_TABLE = "deviation_ledger"
_COLUMN = "source"


def upgrade() -> None:
    op.add_column(
        _TABLE,
        sa.Column(
            _COLUMN,
            sa.String(length=50),
            nullable=True,
            comment="偏差来源（所属QA审核通过前必选）",
        ),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_column(_TABLE, _COLUMN, schema=_SCHEMA)
