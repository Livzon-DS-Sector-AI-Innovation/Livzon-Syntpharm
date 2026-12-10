"""warehouse material master

Revision ID: 0241_warehouse_material_master
Revises: 0240_warehouse_inbound_batch_balance
Create Date: 2026-12-07

「入库管理 → 新增物料」使用独立的物料档案表：只维护物料主数据，
不写入库台账、不同步飞书。物料编码与「名称+规格」在未软删行内唯一。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

from alembic import op

revision: str = "0241_warehouse_material_master"
down_revision: str | None = "0240_warehouse_inbound_batch_balance"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "warehouse"


def _audit_columns() -> list[sa.Column]:
    """BaseModel 的公共列。"""
    return [
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("created_by", UUID(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("updated_by", UUID(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    ]


def upgrade() -> None:
    op.create_table(
        "material_masters",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("material_code", sa.String(64), nullable=True, comment="物料编码"),
        sa.Column("name", sa.String(255), nullable=False, comment="物料名称"),
        sa.Column("spec", sa.String(255), nullable=True, comment="规格"),
        sa.Column("unit", sa.String(32), nullable=True, comment="单位"),
        sa.Column("supplier_name", sa.String(255), nullable=True, comment="供应商名称"),
        sa.Column("producer_name", sa.String(255), nullable=True, comment="生产商"),
        sa.Column("material_attribute", sa.String(128), nullable=True, comment="物态/物料属性"),
        sa.Column("belongs_to", sa.String(64), nullable=True, comment="所属（头孢/非头孢等）"),
        sa.Column(
            "source",
            sa.String(16),
            server_default="manual",
            nullable=False,
            comment="创建来源：manual/ocr",
        ),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False, comment="是否启用"),
        sa.Column("remark", sa.Text(), nullable=True, comment="备注"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="物料档案（物料主数据）",
    )
    op.create_index(
        "uq_warehouse_material_masters_code",
        "material_masters",
        ["material_code"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("is_deleted = false AND material_code IS NOT NULL"),
    )
    op.create_index(
        "ix_warehouse_material_masters_name",
        "material_masters",
        ["name"],
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_warehouse_material_masters_active",
        "material_masters",
        ["is_active"],
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_table("material_masters", schema=_SCHEMA)
