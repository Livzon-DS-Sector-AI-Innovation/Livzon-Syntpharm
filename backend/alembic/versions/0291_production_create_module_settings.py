"""create production.module_settings and seed Feishu bot/Bitable keys

Revision ID: 0291_production_create_module_settings
Revises: 0290_warehouse_create_module_settings
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0291_production_create_module_settings"
down_revision: str | None = "0290_warehouse_create_module_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_PRODUCTION_SEEDS: tuple[tuple[str, str, str, str, bool, str], ...] = (
    ("FEISHU_PRODUCT_APP_ID", "生产飞书机器人 App ID", "string", "飞书配置", False, "生产模块独立飞书机器人 App ID"),
    (
        "FEISHU_PRODUCT_APP_SECRET",
        "生产飞书机器人 App Secret",
        "string",
        "飞书配置",
        True,
        "生产模块独立飞书机器人 App Secret（加密存储）",
    ),
    ("FEISHU_PRODUCT_BITABLE_APP_TOKEN", "产品台账多维表格 App Token", "string", "飞书多维表格", True, "生产产品多维表格 App Token"),
    ("FEISHU_PRODUCT_BITABLE_TABLE_ID", "产品台账表 ID", "string", "飞书多维表格", False, "生产产品多维表格 Table ID"),
    (
        "FEISHU_PRODUCT_OUTPUT_APP_TOKEN",
        "产量记录多维表格 App Token",
        "string",
        "飞书多维表格",
        True,
        "生产产量记录多维表格 App Token",
    ),
    ("FEISHU_PRODUCT_OUTPUT_TABLE_ID", "产量记录表 ID", "string", "飞书多维表格", False, "生产产量记录多维表格 Table ID"),
)


def upgrade() -> None:
    op.create_table(
        "module_settings",
        sa.Column("key", sa.String(length=100), nullable=False, comment="Setting key (e.g., PPT_GEN_AI_CONFIG)"),
        sa.Column(
            "value",
            sa.Text(),
            server_default="",
            nullable=False,
            comment="Setting value (string / JSON / encrypted secret)",
        ),
        sa.Column(
            "value_type",
            sa.String(length=20),
            server_default="string",
            nullable=False,
            comment="Type hint: string, int, float, bool, json, llm_choice",
        ),
        sa.Column("description", sa.Text(), nullable=True, comment="Human-readable description for UI display"),
        sa.Column(
            "label",
            sa.String(length=100),
            nullable=True,
            comment="配置项中文名（未回填时界面回退显示 key）",
        ),
        sa.Column(
            "group_name",
            sa.String(length=50),
            nullable=True,
            comment="功能域分组名（如 AI 模型选择 / 飞书配置 / 运行参数）",
        ),
        sa.Column(
            "is_secret",
            sa.Boolean(),
            server_default="false",
            nullable=False,
            comment="是否密钥类配置（加密落库、列表仅返回掩码）",
        ),
        sa.Column(
            "value_hint",
            sa.String(length=200),
            nullable=True,
            comment="取值提示 / 取值范围（对 llm_choice 可存 text 或 vision）",
        ),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        sa.Column("updated_by", sa.Uuid(), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), server_default="false", nullable=False),
        sa.ForeignKeyConstraint(["created_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["updated_by"], ["identity.users.id"]),
        sa.PrimaryKeyConstraint("id"),
        schema="production",
        comment="Production module runtime settings",
    )
    op.create_index(
        op.f("ix_production_module_settings_key"),
        "module_settings",
        ["key"],
        unique=True,
        schema="production",
    )

    op.execute(
        sa.text(
            """
            INSERT INTO production.module_settings (
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            )
            SELECT
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            FROM core.module_settings
            WHERE module = 'production' AND is_deleted = false
            ON CONFLICT (key) DO NOTHING
            """
        )
    )

    for key, label, vtype, grp, is_sec, desc in _PRODUCTION_SEEDS:
        op.execute(
            sa.text(
                """
                INSERT INTO production.module_settings (
                    id, key, value, value_type, description, label, group_name, is_secret, value_hint, is_deleted
                )
                VALUES (
                    gen_random_uuid(), :key, '', :vtype, :desc, :label, :grp, :is_sec, NULL, false
                )
                ON CONFLICT (key) DO NOTHING
                """
            ).bindparams(key=key, vtype=vtype, desc=desc, label=label, grp=grp, is_sec=is_sec)
        )


def downgrade() -> None:
    op.drop_index(op.f("ix_production_module_settings_key"), table_name="module_settings", schema="production")
    op.drop_table("module_settings", schema="production")
