"""quality cpv bind qc product and enabled standards

Revision ID: 0237_quality_cpv_bind_qc_product
Revises: 0236_quality_qc_batch_production_date
Create Date: 2026-12-03

CPV 品种不再维护独立台账，改为绑定质量检验品种：
- cpv_products.qc_product_id：未软删且非空时唯一，一个 QC 品种最多绑定一个 CPV 品种
- cpv_product_standards：该 CPV 品种启用哪些标准（ChP/USP/EP）

只涉及 quality schema。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0237_quality_cpv_bind_qc_product"
down_revision: str = "0236_quality_qc_batch_production_date"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"
_NOT_DELETED = sa.text("is_deleted = false")


def upgrade() -> None:
    op.add_column(
        "cpv_products",
        sa.Column(
            "qc_product_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey(f"{_SCHEMA}.qc_products.id"),
            nullable=True,
            comment="绑定的质量检验品种",
        ),
        schema=_SCHEMA,
    )
    op.create_index(
        "uq_cpv_products_qc_product",
        "cpv_products",
        ["qc_product_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("is_deleted = false AND qc_product_id IS NOT NULL"),
    )

    op.create_table(
        "cpv_product_standards",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "cpv_product_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey(f"{_SCHEMA}.cpv_products.id"),
            nullable=False,
            comment="CPV 品种ID",
        ),
        sa.Column(
            "qc_standard_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey(f"{_SCHEMA}.qc_standards.id"),
            nullable=False,
            comment="质量检验标准ID",
        ),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0", comment="展示排序"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("created_by", sa.Uuid(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("updated_by", sa.Uuid(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default="false"),
        schema=_SCHEMA,
        comment="CPV-品种启用的质量标准",
    )
    op.create_index(
        "uq_cpv_product_standards_product_standard",
        "cpv_product_standards",
        ["cpv_product_id", "qc_standard_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )
    op.create_index(
        "ix_cpv_product_standards_product",
        "cpv_product_standards",
        ["cpv_product_id"],
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_index("ix_cpv_product_standards_product", table_name="cpv_product_standards", schema=_SCHEMA)
    op.drop_index(
        "uq_cpv_product_standards_product_standard",
        table_name="cpv_product_standards",
        schema=_SCHEMA,
    )
    op.drop_table("cpv_product_standards", schema=_SCHEMA)
    op.drop_index("uq_cpv_products_qc_product", table_name="cpv_products", schema=_SCHEMA)
    op.drop_column("cpv_products", "qc_product_id", schema=_SCHEMA)
