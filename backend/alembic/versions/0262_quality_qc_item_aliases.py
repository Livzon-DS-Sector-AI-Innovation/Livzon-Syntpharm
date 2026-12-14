"""qc item aliases

Revision ID: 0253_quality_qc_item_aliases
Revises: 0252_quality_cpv_allow_multi_standard
Create Date: 2026-12-09

标准表里的项目名与检验台账项目名写法不一致时（如「有关物质-反乌头酸（%）」
对「反式乌头酸」），允许用户手动指定一次，并把这条对应关系记住。

别名按品种隔离：只对该品种生效，不跨品种。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0262_quality_qc_item_aliases"
down_revision: str | None = "0261_quality_cpv_allow_multi_standard"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"


def upgrade() -> None:
    op.create_table(
        "qc_item_aliases",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "product_id",
            sa.Uuid(),
            sa.ForeignKey("quality.qc_products.id"),
            nullable=False,
            comment="所属品种",
        ),
        sa.Column("alias_key", sa.String(200), nullable=False, comment="标准表项目名归一化后的键"),
        sa.Column("alias_name", sa.String(200), nullable=False, comment="标准表里的原始写法"),
        sa.Column("target_name", sa.String(200), nullable=False, comment="台账里的项目名"),
        sa.Column("is_enabled", sa.Boolean(), nullable=False, server_default="true", comment="是否启用"),
        sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("updated_by", sa.Uuid(), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        schema=_SCHEMA,
        comment="质量检验-标准表项目名别名",
    )
    op.create_index(
        "uq_qc_item_aliases_product_key",
        "qc_item_aliases",
        ["product_id", "alias_key"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("is_deleted = false"),
    )
    print("[0262] 已创建 qc_item_aliases")


def downgrade() -> None:
    op.drop_index("uq_qc_item_aliases_product_key", table_name="qc_item_aliases", schema=_SCHEMA)
    op.drop_table("qc_item_aliases", schema=_SCHEMA)
