"""production: 产销衔接与导入（M3）

Revision ID: 0247_production_plan_sales_linkage
Revises: 0246_production_sales_plan
Create Date: 2026-12-15

需求：开发计划 §5.4。新建 4 张表：
``sales_stock_snapshots`` / ``shipment_records`` / ``invoice_records`` / ``plan_gap_items``。
数量列一律 Numeric(14,2)（KG）；软删除局部唯一。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID

from alembic import op

revision: str = "0247_production_plan_sales_linkage"
down_revision: str | None = "0246_production_sales_plan"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "production"

_NOT_DELETED = sa.text("is_deleted = false")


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
    # ── 1. sales_stock_snapshots ──────────────────────────────────────
    op.create_table(
        "sales_stock_snapshots",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("plan_month", sa.String(7), nullable=False, comment="计划月份 YYYY-MM"),
        sa.Column(
            "product_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.product_catalog.id"),
            nullable=False,
            comment="产品档案",
        ),
        sa.Column("standard", sa.String(32), nullable=False, comment="标准（冗余快照自产品档案）"),
        sa.Column("closing_stock_kg", sa.Numeric(14, 2), nullable=False, comment="上月末结账库存 KG"),
        sa.Column(
            "source",
            sa.String(16),
            server_default="manual",
            nullable=False,
            comment="manual/import",
        ),
        sa.Column("import_batch_id", sa.String(64), nullable=True, comment="导入批次号（导入时必填）"),
        sa.Column("remark", sa.Text(), nullable=True, comment="备注"),
        sa.CheckConstraint("closing_stock_kg >= 0", name="ck_production_sales_stock_snapshots_non_negative"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="销售结账库存快照",
    )
    op.create_index(
        "uq_production_sales_stock_snapshots_scope",
        "sales_stock_snapshots",
        ["plan_month", "product_id", "standard"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    # ── 2. shipment_records ───────────────────────────────────────────
    op.create_table(
        "shipment_records",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("shipment_no", sa.String(64), nullable=False, comment="发货单号"),
        sa.Column(
            "customer_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.customer_catalog.id"),
            nullable=False,
            comment="客户",
        ),
        sa.Column(
            "product_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.product_catalog.id"),
            nullable=False,
            comment="产品档案",
        ),
        sa.Column("standard", sa.String(32), nullable=False, comment="标准"),
        sa.Column("shipped_qty_kg", sa.Numeric(14, 2), nullable=False, comment="发货数量 KG"),
        sa.Column("shipped_date", sa.Date(), nullable=False, comment="发货日期"),
        sa.Column("batch_no", sa.String(64), nullable=True, comment="批号"),
        sa.Column("import_batch_id", sa.String(64), nullable=False, comment="导入批次号"),
        sa.Column("raw_fields", JSONB(), nullable=False, comment="原始导入字段"),
        sa.CheckConstraint("shipped_qty_kg > 0", name="ck_production_shipment_records_qty_positive"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="销售发货单导入记录",
    )

    # ── 3. invoice_records ────────────────────────────────────────────
    op.create_table(
        "invoice_records",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("invoice_no", sa.String(64), nullable=False, comment="发票号"),
        sa.Column(
            "customer_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.customer_catalog.id"),
            nullable=False,
            comment="客户",
        ),
        sa.Column(
            "product_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.product_catalog.id"),
            nullable=False,
            comment="产品档案",
        ),
        sa.Column("standard", sa.String(32), nullable=False, comment="标准"),
        sa.Column("invoiced_qty_kg", sa.Numeric(14, 2), nullable=False, comment="开票数量 KG"),
        sa.Column("invoice_date", sa.Date(), nullable=False, comment="开票日期"),
        sa.Column("import_batch_id", sa.String(64), nullable=False, comment="导入批次号"),
        sa.Column("raw_fields", JSONB(), nullable=False, comment="原始导入字段"),
        sa.CheckConstraint("invoiced_qty_kg > 0", name="ck_production_invoice_records_qty_positive"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="销售开票记录导入记录",
    )

    # ── 4. plan_gap_items ─────────────────────────────────────────────
    op.create_table(
        "plan_gap_items",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "sales_plan_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.sales_plans.id"),
            nullable=False,
            comment="销售计划头",
        ),
        sa.Column(
            "product_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.product_catalog.id"),
            nullable=False,
            comment="产品档案",
        ),
        sa.Column("standard", sa.String(32), nullable=False, comment="标准"),
        sa.Column("gap_qty_kg", sa.Numeric(14, 2), nullable=False, comment="缺口 KG"),
        sa.Column("affected_customers", JSONB(), nullable=True, comment="受损客户信息（仅外部客户）"),
        sa.Column(
            "status",
            sa.String(16),
            server_default="open",
            nullable=False,
            comment="open/pushed/resolved",
        ),
        sa.Column("pushed_at", sa.DateTime(timezone=True), nullable=True, comment="推送时间"),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True, comment="缺口消除时间"),
        sa.CheckConstraint("gap_qty_kg >= 0", name="ck_production_plan_gap_items_gap_non_negative"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="销售缺口清单",
    )
    op.create_index(
        "uq_production_plan_gap_items_scope",
        "plan_gap_items",
        ["sales_plan_id", "product_id", "standard"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )


def downgrade() -> None:
    op.drop_index("uq_production_plan_gap_items_scope", table_name="plan_gap_items", schema=_SCHEMA)
    op.drop_table("plan_gap_items", schema=_SCHEMA)
    op.drop_table("invoice_records", schema=_SCHEMA)
    op.drop_table("shipment_records", schema=_SCHEMA)
    op.drop_index(
        "uq_production_sales_stock_snapshots_scope",
        table_name="sales_stock_snapshots",
        schema=_SCHEMA,
    )
    op.drop_table("sales_stock_snapshots", schema=_SCHEMA)
