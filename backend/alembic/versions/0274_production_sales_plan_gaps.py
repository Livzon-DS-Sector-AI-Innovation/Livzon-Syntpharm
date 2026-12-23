"""production sales plan: delivery cancel / line import batch / plan version index

Revision ID: 0274_production_sales_plan_gaps
Revises: 0273_drop_production_process_records_balance
Create Date: 2026-12-17

补齐销售计划（production schema）三处结构缺口：

1. ``sales_delivery_changes.new_date`` 改为可空：支持「批次取消 → 交期置回待排产」留痕（TC-XS-11）。
2. ``sales_plan_lines.import_batch_id``：销售计划明细导入（吨→KG）的批次号，用于按批撤销（TC-XS-06）。
3. 销售计划编号唯一索引由 ``(plan_no)`` 改为 ``(plan_no, version)``：支持滚动更新形成新版本（历史版本可查）。

仅动 ``production`` schema（单模块原则）。
"""

import sqlalchemy as sa

from alembic import op

revision: str = "0274_production_sales_plan_gaps"
down_revision: str | None = "0273_drop_production_process_records_balance"
branch_labels: str | None = None
depends_on: str | None = None

_SCHEMA = "production"


def upgrade() -> None:
    # 1. 交期留痕允许 new_date 为空（取消排期）
    op.alter_column(
        "sales_delivery_changes",
        "new_date",
        existing_type=sa.Date(),
        nullable=True,
        schema=_SCHEMA,
    )

    # 2. 明细导入批次号
    op.add_column(
        "sales_plan_lines",
        sa.Column("import_batch_id", sa.String(64), nullable=True, comment="导入批次号（明细导入时必填）"),
        schema=_SCHEMA,
    )

    # 3. 计划编号唯一约束改为 (plan_no, version)
    op.drop_index("uq_production_sales_plans_plan_no", table_name="sales_plans", schema=_SCHEMA)
    op.create_index(
        "uq_production_sales_plans_plan_no_version",
        "sales_plans",
        ["plan_no", "version"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("is_deleted = false"),
    )


def downgrade() -> None:
    op.drop_index("uq_production_sales_plans_plan_no_version", table_name="sales_plans", schema=_SCHEMA)
    op.create_index(
        "uq_production_sales_plans_plan_no",
        "sales_plans",
        ["plan_no"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("is_deleted = false"),
    )
    op.drop_column("sales_plan_lines", "import_batch_id", schema=_SCHEMA)
    op.alter_column(
        "sales_delivery_changes",
        "new_date",
        existing_type=sa.Date(),
        nullable=False,
        schema=_SCHEMA,
    )
