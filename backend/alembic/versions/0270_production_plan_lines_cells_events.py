"""production: 生产计划矩阵（M1）

Revision ID: 0270_production_plan_lines_cells_events
Revises: 0269_production_plan_master_data
Create Date: 2026-12-15

需求：飞书《需求文档-生产计划》。行 = 车间 + 生产步骤，列 = 逐日，格内只填整数批数，
产量 = 批数 × 批量由服务端计算；计划表不出现批号；事件（清场换批 / 验证与确认 /
检修与设备更换 / 外部占用）占产不计产量、支持跨月。

本迁移：
1. ``production_plans`` 扩周期 / 版本 / 签批 / 锁定字段，状态枚举扩到 8 值（无 CHECK 约束）。
2. 新建 ``plan_lines / plan_cells / plan_events / plan_outsource_records / plan_change_logs``。

``period_start`` / ``period_end`` 先以可空加入，按 ``plan_month`` 回填（缺失时取当前自然月）
后再置 NOT NULL，保证已有数据的库也能升级。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

from alembic import op

revision: str = "0270_production_plan_lines_cells_events"
down_revision: str | None = "0269_production_plan_master_data"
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


def _user_column(name: str, comment: str) -> sa.Column:
    return sa.Column(name, UUID(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True, comment=comment)


def _user_name_column(name: str, comment: str) -> sa.Column:
    return sa.Column(name, sa.String(64), nullable=True, comment=comment)


def _time_column(name: str, comment: str) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=True, comment=comment)


def upgrade() -> None:
    # ── 1. production_plans 扩字段 ──────────────────────────────────────
    op.add_column(
        "production_plans",
        sa.Column("period_start", sa.Date(), nullable=True, comment="周期开始"),
        schema=_SCHEMA,
    )
    op.add_column(
        "production_plans",
        sa.Column("period_end", sa.Date(), nullable=True, comment="周期结束"),
        schema=_SCHEMA,
    )
    op.add_column(
        "production_plans",
        sa.Column(
            "period_type",
            sa.String(16),
            server_default="natural_month",
            nullable=False,
            comment="natural_month/rolling_window",
        ),
        schema=_SCHEMA,
    )
    op.add_column(
        "production_plans",
        sa.Column("version", sa.Integer(), server_default="1", nullable=False, comment="版本号"),
        schema=_SCHEMA,
    )
    op.add_column(
        "production_plans",
        sa.Column(
            "parent_version_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.production_plans.id"),
            nullable=True,
            comment="上一版本计划",
        ),
        schema=_SCHEMA,
    )
    op.add_column("production_plans", _user_column("prepared_by", "制表人"), schema=_SCHEMA)
    op.add_column("production_plans", _user_name_column("prepared_by_name", "制表人姓名"), schema=_SCHEMA)
    op.add_column("production_plans", _time_column("prepared_at", "制表时间"), schema=_SCHEMA)
    op.add_column("production_plans", _user_column("reviewed_by", "审核人"), schema=_SCHEMA)
    op.add_column("production_plans", _user_name_column("reviewed_by_name", "审核人姓名"), schema=_SCHEMA)
    op.add_column("production_plans", _time_column("reviewed_at", "审核时间"), schema=_SCHEMA)
    op.add_column("production_plans", _user_column("approved_by", "批准人"), schema=_SCHEMA)
    op.add_column("production_plans", _user_name_column("approved_by_name", "批准人姓名"), schema=_SCHEMA)
    op.add_column("production_plans", _time_column("approved_at", "批准时间"), schema=_SCHEMA)
    op.add_column(
        "production_plans",
        sa.Column("is_locked", sa.Boolean(), server_default=sa.text("false"), nullable=False, comment="签批后锁定"),
        schema=_SCHEMA,
    )

    # 存量行按 plan_month 回填周期（YYYY-MM），无法解析时取当前自然月
    op.execute(
        sa.text(
            """
            UPDATE production.production_plans
            SET period_start = COALESCE(
                CASE
                    WHEN plan_month ~ '^[0-9]{4}-[0-9]{2}$' THEN to_date(plan_month, 'YYYY-MM')
                END,
                date_trunc('month', now())::date
            )
            WHERE period_start IS NULL
            """
        )
    )
    op.execute(
        sa.text(
            """
            UPDATE production.production_plans
            SET period_end = (period_start + interval '1 month - 1 day')::date
            WHERE period_end IS NULL
            """
        )
    )
    op.alter_column("production_plans", "period_start", nullable=False, schema=_SCHEMA)
    op.alter_column("production_plans", "period_end", nullable=False, schema=_SCHEMA)

    # ── 2. plan_lines ─────────────────────────────────────────────────
    op.create_table(
        "plan_lines",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "plan_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.production_plans.id"),
            nullable=False,
            comment="计划头",
        ),
        sa.Column(
            "workshop_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.plan_workshops.id"),
            nullable=False,
            comment="车间",
        ),
        sa.Column(
            "step_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.plan_steps.id"),
            nullable=False,
            comment="工序",
        ),
        sa.Column(
            "product_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.product_catalog.id"),
            nullable=False,
            comment="产出物产品档案",
        ),
        sa.Column(
            "batch_size_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.step_batch_sizes.id"),
            nullable=False,
            comment="批量配置来源",
        ),
        sa.Column(
            "batch_size_kg",
            sa.Numeric(12, 2),
            nullable=False,
            comment="批量 KG（快照，主数据变更不影响历史计划）",
        ),
        sa.Column("unit", sa.String(16), server_default="KG", nullable=False, comment="单位（固定 KG）"),
        sa.Column(
            "plan_nature",
            sa.String(32),
            nullable=False,
            comment="formal/mass_production/trial/rd_sample/contract_processing/outsourced",
        ),
        sa.Column(
            "zero_status",
            sa.String(32),
            nullable=True,
            comment="no_demand/stopped/to_schedule/maintenance（全月 0 批必填）",
        ),
        sa.Column("row_note", sa.Text(), nullable=True, comment="行备注"),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False, comment="排序"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="生产计划行（车间 + 工序）",
    )
    op.create_index(
        "uq_production_plan_lines_scope",
        "plan_lines",
        ["plan_id", "workshop_id", "step_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    # ── 3. plan_cells ─────────────────────────────────────────────────
    op.create_table(
        "plan_cells",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "line_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.plan_lines.id"),
            nullable=False,
            comment="计划行",
        ),
        sa.Column("plan_date", sa.Date(), nullable=False, comment="日期"),
        sa.Column("batch_count", sa.Integer(), nullable=True, comment="计划批数（整数）"),
        sa.Column("actual_batch_count", sa.Integer(), nullable=True, comment="实际批数（车间填报）"),
        sa.Column(
            "shortage_reason",
            sa.String(32),
            nullable=True,
            comment="欠产原因：equipment_failure/material_shortage/staff_shortage/validation_occupied",
        ),
        sa.Column("note", sa.Text(), nullable=True, comment="备注（阶段标记等，不占产不计产量）"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="生产计划日单元格（整数批数）",
    )
    op.create_index(
        "uq_production_plan_cells_scope",
        "plan_cells",
        ["line_id", "plan_date"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    # ── 4. plan_events ────────────────────────────────────────────────
    op.create_table(
        "plan_events",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "line_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.plan_lines.id"),
            nullable=False,
            comment="计划行",
        ),
        sa.Column(
            "event_type",
            sa.String(32),
            nullable=False,
            comment="cleaning/validation/maintenance/external",
        ),
        sa.Column("start_date", sa.Date(), nullable=False, comment="开始日期"),
        sa.Column("end_date", sa.Date(), nullable=False, comment="结束日期（可跨月）"),
        sa.Column("note", sa.Text(), nullable=True, comment="备注"),
        sa.CheckConstraint("end_date >= start_date", name="ck_production_plan_events_date_range"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="计划占产事件（不计产量）",
    )

    # ── 5. plan_outsource_records ─────────────────────────────────────
    op.create_table(
        "plan_outsource_records",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "line_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.plan_lines.id"),
            nullable=False,
            comment="计划行",
        ),
        sa.Column("sent_batches", sa.Integer(), nullable=False, comment="发出批数"),
        sa.Column("sent_qty_kg", sa.Numeric(14, 2), nullable=False, comment="发出数量 KG"),
        sa.Column("returned_batches", sa.Integer(), nullable=True, comment="回货批数"),
        sa.Column("returned_qty_kg", sa.Numeric(14, 2), nullable=True, comment="回货数量 KG"),
        sa.Column("returned_date", sa.Date(), nullable=True, comment="回货日期"),
        sa.Column("diff_note", sa.Text(), nullable=True, comment="回货与发出差异说明"),
        sa.Column("status", sa.String(16), server_default="sent", nullable=False, comment="sent/partial/closed"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="计划委外发出与回货登记",
    )

    # ── 6. plan_change_logs ───────────────────────────────────────────
    op.create_table(
        "plan_change_logs",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "plan_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.production_plans.id"),
            nullable=False,
            comment="计划头",
        ),
        sa.Column(
            "line_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.plan_lines.id"),
            nullable=True,
            comment="计划行（可空）",
        ),
        sa.Column("field", sa.String(64), nullable=False, comment="变更字段"),
        sa.Column("old_value", sa.Text(), nullable=True, comment="变更前"),
        sa.Column("new_value", sa.Text(), nullable=True, comment="变更后"),
        sa.Column("reason", sa.Text(), nullable=False, comment="变更原因"),
        sa.Column("affected_batches", sa.Text(), nullable=False, comment="影响批次"),
        sa.Column("created_by_name", sa.String(64), nullable=True, comment="变更人姓名"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="计划变更留痕（只增不删）",
    )


def downgrade() -> None:
    op.drop_table("plan_change_logs", schema=_SCHEMA)
    op.drop_table("plan_outsource_records", schema=_SCHEMA)
    op.drop_table("plan_events", schema=_SCHEMA)
    op.drop_table("plan_cells", schema=_SCHEMA)
    op.drop_index("uq_production_plan_lines_scope", table_name="plan_lines", schema=_SCHEMA)
    op.drop_table("plan_lines", schema=_SCHEMA)

    op.drop_column("production_plans", "is_locked", schema=_SCHEMA)
    op.drop_column("production_plans", "approved_at", schema=_SCHEMA)
    op.drop_column("production_plans", "approved_by_name", schema=_SCHEMA)
    op.drop_column("production_plans", "approved_by", schema=_SCHEMA)
    op.drop_column("production_plans", "reviewed_at", schema=_SCHEMA)
    op.drop_column("production_plans", "reviewed_by_name", schema=_SCHEMA)
    op.drop_column("production_plans", "reviewed_by", schema=_SCHEMA)
    op.drop_column("production_plans", "prepared_at", schema=_SCHEMA)
    op.drop_column("production_plans", "prepared_by_name", schema=_SCHEMA)
    op.drop_column("production_plans", "prepared_by", schema=_SCHEMA)
    op.drop_column("production_plans", "parent_version_id", schema=_SCHEMA)
    op.drop_column("production_plans", "version", schema=_SCHEMA)
    op.drop_column("production_plans", "period_type", schema=_SCHEMA)
    op.drop_column("production_plans", "period_end", schema=_SCHEMA)
    op.drop_column("production_plans", "period_start", schema=_SCHEMA)
