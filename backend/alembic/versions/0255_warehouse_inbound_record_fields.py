"""warehouse inbound records align with feishu bitable fields

Revision ID: 0255_warehouse_inbound_record_fields
Revises: 0254_warehouse_inbound_automation
Create Date: 2026-12-07

入库台账与飞书「原料入库管理」多维表字段对齐，两张入库表同步新增：

- producer_name：生产商
- belongs_to：所属（头孢/非头孢/共用/环保专用/锅炉专用/溶回专用）
- quality_status：质量状态（合格/放行/免检/待验/不合格/过效期/项目停止），
  与既有 status（inbound/void）语义分离
- production_date / expiry_date / retest_date：生产日期 / 有效期至 / 复验期至
- operator_name：操作人

物态复用既有 material_attribute 列，不新增列。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0255_warehouse_inbound_record_fields"
down_revision: str | None = "0254_warehouse_inbound_automation"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "warehouse"
_TABLES = ("raw_material_inbound_records", "tanker_inbound_records")

_NEW_COLUMNS: dict[str, sa.Column] = {
    "producer_name": sa.Column("producer_name", sa.String(255), nullable=True, comment="生产商"),
    "belongs_to": sa.Column("belongs_to", sa.String(64), nullable=True, comment="所属（头孢/非头孢等）"),
    "quality_status": sa.Column(
        "quality_status",
        sa.String(32),
        nullable=True,
        comment="质量状态（合格/放行等）",
    ),
    "production_date": sa.Column("production_date", sa.Date(), nullable=True, comment="生产日期"),
    "expiry_date": sa.Column("expiry_date", sa.Date(), nullable=True, comment="有效期至"),
    "retest_date": sa.Column("retest_date", sa.Date(), nullable=True, comment="复验期至"),
    "operator_name": sa.Column("operator_name", sa.String(64), nullable=True, comment="操作人"),
}

_INDEXES = {
    "raw_material_inbound_records": "ix_warehouse_raw_inbound_quality_status",
    "tanker_inbound_records": "ix_warehouse_tanker_inbound_quality_status",
}


def upgrade() -> None:
    for table_name in _TABLES:
        for column in _NEW_COLUMNS.values():
            op.add_column(table_name, column.copy(), schema=_SCHEMA)
        op.create_index(
            _INDEXES[table_name],
            table_name,
            ["quality_status"],
            schema=_SCHEMA,
        )


def downgrade() -> None:
    for table_name in _TABLES:
        op.drop_index(_INDEXES[table_name], table_name=table_name, schema=_SCHEMA)
        for column_name in reversed(list(_NEW_COLUMNS)):
            op.drop_column(table_name, column_name, schema=_SCHEMA)
