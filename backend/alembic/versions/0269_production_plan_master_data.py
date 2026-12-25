"""production: 生产计划/销售计划主数据基座（M0）

Revision ID: 0269_production_plan_master_data
Revises: 0268_production_product_output_sync_retry_count
Create Date: 2026-12-14

需求：飞书《需求文档-生产计划》《需求文档-销售计划》。计划矩阵的行 = 车间 + 工序，
批量按「车间 + 工序 + 设备」维护，日批上限后台配置；销售计划按「品名 + 标准」汇总，
客户区分外部/内供/关联方/自用，业务员含无系统账号的外部人员。

本迁移只建主数据，不含计划行/单元格/销售明细（后续 0245–0247）。

注：唯一约束用「部分唯一索引 + is_deleted = false」实现，与 0241 warehouse 先例一致，
软删除后的编码可再次启用；``step_batch_sizes`` 的 ``equipment_code`` 可为空，
唯一索引对它取 ``COALESCE(equipment_code, '')``，否则 NULL 之间互不冲突会放过重复行。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

from alembic import op

revision: str = "0269_production_plan_master_data"
down_revision: str | None = "0268_production_product_output_sync_retry_count"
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
    op.create_table(
        "product_catalog",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(64), nullable=False, comment="产品编码"),
        sa.Column("name", sa.String(255), nullable=False, comment="品名"),
        sa.Column(
            "standard",
            sa.String(32),
            nullable=False,
            comment="标准：internal_normal/internal_consistency/export/self_use/internal_supply",
        ),
        sa.Column("spec", sa.String(255), nullable=True, comment="规格"),
        sa.Column("unit", sa.String(16), server_default="KG", nullable=False, comment="单位（固定 KG）"),
        sa.Column("product_type", sa.String(16), nullable=False, comment="finished/intermediate"),
        sa.Column("block", sa.String(32), nullable=False, comment="cephalosporin/non_cephalosporin"),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False, comment="是否启用"),
        sa.Column("remark", sa.Text(), nullable=True, comment="备注"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="产品档案（计划用产品编码/标准/规格）",
    )
    op.create_index(
        "uq_production_product_catalog_code",
        "product_catalog",
        ["code"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )
    op.create_index(
        "uq_production_product_catalog_name_standard",
        "product_catalog",
        ["name", "standard"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    op.create_table(
        "plan_workshops",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(16), nullable=False, comment="车间编码"),
        sa.Column("name", sa.String(255), nullable=False, comment="车间名称"),
        sa.Column("block", sa.String(32), nullable=False, comment="cephalosporin/non_cephalosporin"),
        sa.Column("clean_grade", sa.String(32), nullable=True, comment="洁净级别"),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False, comment="排序"),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False, comment="是否启用"),
        sa.Column("remark", sa.Text(), nullable=True, comment="备注"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="生产计划车间",
    )
    op.create_index(
        "uq_production_plan_workshops_code",
        "plan_workshops",
        ["code"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    op.create_table(
        "plan_steps",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(64), nullable=False, comment="工序编码"),
        sa.Column("name", sa.String(255), nullable=False, comment="工序名称"),
        sa.Column(
            "product_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.product_catalog.id"),
            nullable=False,
            comment="产出物产品档案",
        ),
        sa.Column("step_type", sa.String(16), nullable=False, comment="intermediate/finished"),
        sa.Column("unit", sa.String(16), server_default="KG", nullable=False, comment="单位（固定 KG）"),
        sa.Column("yield_rate", sa.Numeric(6, 4), nullable=True, comment="收率（0-1）"),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False, comment="是否启用"),
        sa.Column("remark", sa.Text(), nullable=True, comment="备注"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="生产计划工序",
    )
    op.create_index(
        "uq_production_plan_steps_code",
        "plan_steps",
        ["code"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    op.create_table(
        "plan_workshop_steps",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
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
        *_audit_columns(),
        schema=_SCHEMA,
        comment="车间可用工序",
    )
    op.create_index(
        "uq_production_plan_workshop_steps_scope",
        "plan_workshop_steps",
        ["workshop_id", "step_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    op.create_table(
        "plan_step_links",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "upstream_step_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.plan_steps.id"),
            nullable=False,
            comment="上游工序",
        ),
        sa.Column(
            "downstream_step_id",
            UUID(as_uuid=True),
            sa.ForeignKey("production.plan_steps.id"),
            nullable=False,
            comment="下游工序",
        ),
        sa.Column("consumption_kg_per_batch", sa.Numeric(14, 2), nullable=False, comment="下游每批耗用上游 KG"),
        sa.Column("remark", sa.Text(), nullable=True, comment="备注"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="工序前后道关系",
    )
    op.create_index(
        "uq_production_plan_step_links_scope",
        "plan_step_links",
        ["upstream_step_id", "downstream_step_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    op.create_table(
        "customer_catalog",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(64), nullable=False, comment="客户编码"),
        sa.Column("name", sa.String(255), nullable=False, comment="客户名称"),
        sa.Column(
            "customer_type",
            sa.String(32),
            nullable=False,
            comment="external/internal_supply/related_party/self_use",
        ),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False, comment="是否启用"),
        sa.Column("remark", sa.Text(), nullable=True, comment="备注"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="销售客户档案",
    )
    op.create_index(
        "uq_production_customer_catalog_code",
        "customer_catalog",
        ["code"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    op.create_table(
        "salespeople",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(64), nullable=False, comment="业务员姓名"),
        sa.Column(
            "identity_user_id",
            UUID(as_uuid=True),
            sa.ForeignKey("identity.users.id"),
            nullable=True,
            comment="关联系统账号",
        ),
        sa.Column(
            "is_external", sa.Boolean(), server_default=sa.text("true"), nullable=False, comment="是否外部业务员"
        ),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False, comment="是否启用"),
        sa.Column("remark", sa.Text(), nullable=True, comment="备注"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="销售业务员档案",
    )
    op.create_index(
        "uq_production_salespeople_name",
        "salespeople",
        ["name"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    op.create_table(
        "step_batch_sizes",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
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
        sa.Column("equipment_code", sa.String(64), nullable=True, comment="设备编码（文本，不建跨模块外键）"),
        sa.Column("equipment_name", sa.String(128), nullable=True, comment="设备名称"),
        sa.Column("batch_size_kg", sa.Numeric(12, 2), nullable=False, comment="批量 KG"),
        sa.Column("daily_batch_limit", sa.Integer(), nullable=False, comment="日批上限（仅后台配置可见）"),
        sa.Column("status", sa.String(16), server_default="draft", nullable=False, comment="draft/approved/archived"),
        sa.Column("effective_from", sa.Date(), nullable=False, comment="生效日期"),
        sa.Column(
            "approved_by",
            UUID(as_uuid=True),
            sa.ForeignKey("identity.users.id"),
            nullable=True,
            comment="审批人",
        ),
        sa.Column("approved_by_name", sa.String(64), nullable=True, comment="审批人姓名"),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True, comment="审批时间"),
        sa.Column("remark", sa.Text(), nullable=True, comment="备注"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="批量与日批上限（后台配置，计划页不展示上限）",
    )
    op.create_index(
        "uq_production_step_batch_sizes_scope",
        "step_batch_sizes",
        ["workshop_id", "step_id", sa.text("COALESCE(equipment_code, '')"), "effective_from"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )


def downgrade() -> None:
    op.drop_table("step_batch_sizes", schema=_SCHEMA)
    op.drop_table("salespeople", schema=_SCHEMA)
    op.drop_table("customer_catalog", schema=_SCHEMA)
    op.drop_table("plan_step_links", schema=_SCHEMA)
    op.drop_table("plan_workshop_steps", schema=_SCHEMA)
    op.drop_table("plan_steps", schema=_SCHEMA)
    op.drop_table("plan_workshops", schema=_SCHEMA)
    op.drop_table("product_catalog", schema=_SCHEMA)
