"""production: 销售计划（M2）

Revision ID: 0246_production_sales_plan
Revises: 0245_production_plan_lines_cells_events
Create Date: 2026-12-15

需求：飞书《需求文档-销售计划》。客户级明细录入；已定 / 待定在汇总层拆两个数值列；
全表统一 KG、两位小数；交期「首排写入、有变化才改」留痕；只提示不拦截（拦截仅在应用层
校验已发超计划 / 非正计划量 / 空白行状态）。

新建 4 张表：
``sales_plans`` / ``sales_plan_lines`` / ``sales_plan_summaries`` / ``sales_delivery_changes``。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

from alembic import op

revision: str = "0246_production_sales_plan"
down_revision: str | None = "0245_production_plan_lines_cells_events"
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
    # ── 1. sales_plans ────────────────────────────────────────────────
    op.create_table(
        "sales_plans",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("plan_no", sa.String(64), nullable=False, comment="计划编号"),
        sa.Column("plan_month", sa.String(7), nullable=False, comment="计划月份 YYYY-MM"),
        sa.Column(
            "status",
            sa.String(16),
            server_default="draft",
            nullable=False,
            comment="draft/submitted/approved/superseded",
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False, comment="版本号"),
        sa.Column(
            "parent_version_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.sales_plans.id"),
            nullable=True,
            comment="上一版本计划",
        ),
        sa.Column(
            "prepared_by", UUID(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True, comment="制表人"
        ),
        sa.Column("prepared_by_name", sa.String(64), nullable=True, comment="制表人姓名"),
        sa.Column("prepared_at", sa.DateTime(timezone=True), nullable=True, comment="制表时间"),
        sa.Column(
            "approved_by", UUID(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True, comment="批准人"
        ),
        sa.Column("approved_by_name", sa.String(64), nullable=True, comment="批准人姓名"),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True, comment="批准时间"),
        sa.Column("remark", sa.Text(), nullable=True, comment="备注"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="销售计划头",
    )
    op.create_index(
        "uq_production_sales_plans_plan_no",
        "sales_plans",
        ["plan_no"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    # ── 2. sales_plan_lines ───────────────────────────────────────────
    op.create_table(
        "sales_plan_lines",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "plan_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.sales_plans.id"),
            nullable=False,
            comment="计划头",
        ),
        sa.Column(
            "product_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.product_catalog.id"),
            nullable=False,
            comment="产品档案",
        ),
        sa.Column("standard", sa.String(32), nullable=False, comment="标准（冗余快照自产品档案）"),
        sa.Column(
            "customer_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.customer_catalog.id"),
            nullable=False,
            comment="客户（只能来自客户档案，禁止内联新建）",
        ),
        sa.Column("planned_qty_kg", sa.Numeric(14, 2), nullable=False, comment="计划数量 KG"),
        sa.Column(
            "salesperson_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.salespeople.id"),
            nullable=False,
            comment="业务员档案",
        ),
        sa.Column("delivery_date", sa.Date(), nullable=True, comment="工厂排产交货期（空=待排产）"),
        sa.Column(
            "delivery_status",
            sa.String(16),
            server_default="pending_schedule",
            nullable=False,
            comment="pending_schedule/scheduled（服务端派生）",
        ),
        sa.Column("batch_ref", sa.String(64), nullable=True, comment="批次号（行上文本，不与批次表关联）"),
        sa.Column("delivered_qty_kg", sa.Numeric(14, 2), server_default="0", nullable=False, comment="已发数量 KG"),
        sa.Column("remark", sa.Text(), nullable=True, comment="备注"),
        sa.CheckConstraint("planned_qty_kg > 0", name="ck_production_sales_plan_lines_planned_qty_positive"),
        sa.CheckConstraint("delivered_qty_kg >= 0", name="ck_production_sales_plan_lines_delivered_non_negative"),
        sa.CheckConstraint(
            "delivered_qty_kg <= planned_qty_kg",
            name="ck_production_sales_plan_lines_delivered_within_planned",
        ),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="销售计划客户明细",
    )

    # ── 3. sales_plan_summaries ───────────────────────────────────────
    op.create_table(
        "sales_plan_summaries",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "plan_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.sales_plans.id"),
            nullable=False,
            comment="计划头",
        ),
        sa.Column(
            "product_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.product_catalog.id"),
            nullable=False,
            comment="产品档案",
        ),
        sa.Column("standard", sa.String(32), nullable=False, comment="标准"),
        sa.Column(
            "sales_qty_kg",
            sa.Numeric(14, 2),
            server_default="0",
            nullable=False,
            comment="销量 KG（默认=明细合计，允许手工覆盖）",
        ),
        sa.Column(
            "internal_related_qty_kg",
            sa.Numeric(14, 2),
            server_default="0",
            nullable=False,
            comment="内供+关联方+自用 KG（自动）",
        ),
        sa.Column(
            "external_qty_kg",
            sa.Numeric(14, 2),
            server_default="0",
            nullable=False,
            comment="对外销量 KG（自动=销量-内供关联方）",
        ),
        sa.Column(
            "confirmed_qty_kg",
            sa.Numeric(14, 2),
            server_default="0",
            nullable=False,
            comment="已定 KG（手工）",
        ),
        sa.Column(
            "pending_qty_kg",
            sa.Numeric(14, 2),
            server_default="0",
            nullable=False,
            comment="待定 KG（手工）",
        ),
        sa.Column("closing_stock_kg", sa.Numeric(14, 2), nullable=True, comment="上月末结账库存 KG"),
        sa.Column("capacity_qty_kg", sa.Numeric(14, 2), nullable=True, comment="本月产能 KG"),
        sa.Column(
            "available_qty_kg",
            sa.Numeric(14, 2),
            server_default="0",
            nullable=False,
            comment="本月可供销售 KG（自动=结账库存+本月产能，不可覆盖）",
        ),
        sa.Column(
            "gap_qty_kg",
            sa.Numeric(14, 2),
            server_default="0",
            nullable=False,
            comment="缺口 KG（自动=销量-可供）",
        ),
        sa.Column("last_month_inbound_kg", sa.Numeric(14, 2), nullable=True, comment="上月实际入库产能 KG"),
        sa.Column("diff_note", sa.Text(), nullable=True, comment="差异说明（超容差必填）"),
        sa.Column(
            "blank_status",
            sa.String(32),
            nullable=True,
            comment="no_demand/pending/stopped/not_applicable（空白行必填）",
        ),
        sa.Column("row_remark", sa.Text(), nullable=True, comment="行备注"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="销售计划汇总行（品名+标准）",
    )
    op.create_index(
        "uq_production_sales_plan_summaries_scope",
        "sales_plan_summaries",
        ["plan_id", "product_id", "standard"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    # ── 4. sales_delivery_changes ─────────────────────────────────────
    op.create_table(
        "sales_delivery_changes",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "line_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.sales_plan_lines.id"),
            nullable=False,
            comment="销售明细行",
        ),
        sa.Column("old_date", sa.Date(), nullable=True, comment="原交期（首排为空）"),
        sa.Column("new_date", sa.Date(), nullable=False, comment="新交期"),
        sa.Column("reason", sa.Text(), nullable=True, comment="变更原因（变更时必填）"),
        sa.Column("batch_ref", sa.String(64), nullable=True, comment="批次号（快照）"),
        sa.Column(
            "changed_by", UUID(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True, comment="变更人"
        ),
        sa.Column("changed_by_name", sa.String(64), nullable=True, comment="变更人姓名"),
        sa.Column(
            "changed_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
            comment="变更时间",
        ),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="销售计划交期变更留痕（只增不删）",
    )


def downgrade() -> None:
    op.drop_table("sales_delivery_changes", schema=_SCHEMA)
    op.drop_index("uq_production_sales_plan_summaries_scope", table_name="sales_plan_summaries", schema=_SCHEMA)
    op.drop_table("sales_plan_summaries", schema=_SCHEMA)
    op.drop_table("sales_plan_lines", schema=_SCHEMA)
    op.drop_index("uq_production_sales_plans_plan_no", table_name="sales_plans", schema=_SCHEMA)
    op.drop_table("sales_plans", schema=_SCHEMA)
