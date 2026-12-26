"""create warehouse.module_settings, migrate core rows and seed AI feature choices

Revision ID: 0290_warehouse_create_module_settings
Revises: 0289_registration_create_module_settings
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0290_warehouse_create_module_settings"
down_revision: str | None = "0289_registration_create_module_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_WAREHOUSE_SEEDS: tuple[tuple[str, str, str, str], ...] = (
    ("MATERIAL_OCR_VISION_AI_CONFIG", "物料单据视觉识别模型", "vision", "仓储来料检验单图片/PDF 识别所选视觉模型配置"),
    ("MATERIAL_OCR_TEXT_AI_CONFIG", "物料信息文本解析模型", "text", "仓储来料检验单文本解析所选文本模型配置"),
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
        schema="warehouse",
        comment="Warehouse module runtime settings",
    )
    op.create_index(
        op.f("ix_warehouse_module_settings_key"),
        "module_settings",
        ["key"],
        unique=True,
        schema="warehouse",
    )

    op.execute(
        sa.text(
            """
            INSERT INTO warehouse.module_settings (
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            )
            SELECT
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            FROM core.module_settings
            WHERE module = 'warehouse' AND is_deleted = false
            ON CONFLICT (key) DO NOTHING
            """
        )
    )

    for key, label, model_type, desc in _WAREHOUSE_SEEDS:
        op.execute(
            sa.text(
                """
                INSERT INTO warehouse.module_settings (
                    id, key, value, value_type, description, label, group_name, is_secret, value_hint, is_deleted
                )
                VALUES (
                    gen_random_uuid(), :key, '', 'llm_choice', :desc, :label, 'AI 模型选择', false, :hint, false
                )
                ON CONFLICT (key) DO NOTHING
                """
            ).bindparams(key=key, desc=desc, label=label, hint=model_type)
        )


def downgrade() -> None:
    op.drop_index(op.f("ix_warehouse_module_settings_key"), table_name="module_settings", schema="warehouse")
    op.drop_table("module_settings", schema="warehouse")
