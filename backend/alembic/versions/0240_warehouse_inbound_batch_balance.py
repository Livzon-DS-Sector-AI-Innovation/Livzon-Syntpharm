"""warehouse inbound records add batch balance

Revision ID: 0240_warehouse_inbound_batch_balance
Revises: 0239_warehouse_inbound_record_fields
Create Date: 2026-12-07

飞书「原料入库管理」表的「批结存量」是在该批次上的实时结存（Lookup 到出库表），
台账补一列冗余存储，每次同步刷新，方便在看板上直接看到剩余量。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0240_warehouse_inbound_batch_balance"
down_revision: str | None = "0239_warehouse_inbound_record_fields"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "warehouse"
_TABLES = ("raw_material_inbound_records", "tanker_inbound_records")

_COLUMN = sa.Column(
    "batch_balance",
    sa.Numeric(18, 4),
    nullable=True,
    comment="批结存量（飞书实时结存，每次同步刷新）",
)


def upgrade() -> None:
    for table_name in _TABLES:
        op.add_column(table_name, _COLUMN.copy(), schema=_SCHEMA)


def downgrade() -> None:
    for table_name in _TABLES:
        op.drop_column(table_name, "batch_balance", schema=_SCHEMA)
