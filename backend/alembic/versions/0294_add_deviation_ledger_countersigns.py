"""add deviation ledger countersigns

偏差节点加签：``quality.deviation_ledger.countersigns`` JSONB 记录每个环节
（跨部门按部门行）的加签轮次与各审核人结论。原审核人与加签人全部通过后节点才推进；
列默认空数组，历史数据即「未加签」。

Revision ID: 0294_add_deviation_ledger_countersigns
Revises: 0293_deprecate_production_retired_permissions
Create Date: 2026-12-22
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0294_add_deviation_ledger_countersigns"
down_revision: str | None = "0293_deprecate_production_retired_permissions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"
_TABLE = "deviation_ledger"
_COLUMN = "countersigns"


def upgrade() -> None:
    op.add_column(
        _TABLE,
        sa.Column(
            _COLUMN,
            JSONB,
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
            comment="加签轮次 [{id, step, department, state, created_by, created_by_name,"
            " created_at, finished_at, approvers:[{user_id, user_name, kind, state,"
            " content, acted_at}]}]，原审核人与加签人全部通过后节点才流转",
        ),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_column(_TABLE, _COLUMN, schema=_SCHEMA)
