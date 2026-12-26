"""create quality.module_settings, migrate core/sop_ai_config rows and seed AI choices

1. 创建 quality.module_settings；
2. 幂等拷贝 core.module_settings 中 module IN ('quality', 'quality-deviation') 的行；
3. 将 quality.sop_ai_config 并入 quality.module_settings（键前缀 SOP_AI_ 或保留原键，doc_check 与 sop_ai 统一热读）并 DROP quality.sop_ai_config；
4. 种 9 个质量模块 AI 功能组模型选择键（空值，value_type='llm_choice'）。

Revision ID: 0283_quality_create_module_settings
Revises: 0282_core_llm_drop_is_active
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0283_quality_create_module_settings"
down_revision: str | None = "0282_core_llm_drop_is_active"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_AI_SEEDS: tuple[tuple[str, str, str, str], ...] = (
    ("CPV_CQA_AI_CONFIG", "CPV 关键质量属性分析模型", "text", "CPV CQA AI 分析所选文本模型配置"),
    ("LABEL_VERIFICATION_AI_CONFIG", "标签复核模型", "vision", "标签复核视频/图片比对所选视觉模型配置"),
    ("DEVIATION_LEDGER_AI_CONFIG", "偏差台账 AI 分析模型", "text", "质量事项/偏差台账 AI 分析所选文本模型配置"),
    ("DOC_CHECK_AI_CONFIG", "QMS 文件审核模型", "text", "QMS 文件审核所选文本模型配置"),
    ("SOP_AI_CONFIG", "SOP AI 文件校验模型", "text", "SOP AI 冲突与合规校验所选文本模型配置"),
    ("INSTRUMENT_OCR_AI_CONFIG", "仪器校准识别模型", "vision", "仪器标签 OCR 识别所选视觉模型配置"),
    ("INSPECTION_TABLE_OCR_AI_CONFIG", "检验表识别模型", "vision", "检验表图片识别所选视觉模型配置"),
    ("MATERIAL_REPORT_OCR_AI_CONFIG", "原料报告单识别模型", "vision", "原料报告单图片识别所选视觉模型配置"),
    ("REAGENT_LABEL_OCR_AI_CONFIG", "试剂标签识别模型", "vision", "试剂标签图片识别所选视觉模型配置"),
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
        schema="quality",
        comment="Quality module runtime settings",
    )
    op.create_index(
        op.f("ix_quality_module_settings_key"),
        "module_settings",
        ["key"],
        unique=True,
        schema="quality",
    )

    # 1. 拷贝 core.module_settings 中 quality / quality-deviation 行
    op.execute(
        sa.text(
            """
            INSERT INTO quality.module_settings (
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            )
            SELECT
                id,
                CASE WHEN module = 'quality-deviation' AND key = 'NOTIFY' THEN 'DEVIATION_NOTIFY' ELSE key END,
                value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            FROM core.module_settings
            WHERE module IN ('quality', 'quality-deviation') AND is_deleted = false
            ON CONFLICT (key) DO NOTHING
            """
        )
    )

    # 2. 合并 quality.sop_ai_config 行（键前缀 SOP_AI_CONFIG_ 避免与功能模型键冲突，保留现值）
    op.execute(
        sa.text(
            """
            INSERT INTO quality.module_settings (
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            )
            SELECT
                gen_random_uuid(),
                'SOP_AI_' || config_key,
                config_value,
                'string',
                description,
                'SOP AI · ' || config_key,
                'SOP AI 参数',
                false,
                NULL,
                created_at, updated_at, created_by, updated_by, false
            FROM quality.sop_ai_config
            WHERE is_deleted = false
            ON CONFLICT (key) DO NOTHING
            """
        )
    )

    # 3. 种 9 个 AI 功能组模型选择键（空值）
    for key, label, model_type, desc in _AI_SEEDS:
        op.execute(
            sa.text(
                """
                INSERT INTO quality.module_settings (
                    id, key, value, value_type, description, label, group_name, is_secret, value_hint, is_deleted
                )
                VALUES (
                    gen_random_uuid(), :key, '', 'llm_choice', :desc, :label, 'AI 模型选择', false, :hint, false
                )
                ON CONFLICT (key) DO NOTHING
                """
            ).bindparams(key=key, desc=desc, label=label, hint=model_type)
        )

    op.drop_table("sop_ai_config", schema="quality")


def downgrade() -> None:
    op.create_table(
        "sop_ai_config",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("config_key", sa.String(length=100), nullable=False),
        sa.Column("config_value", sa.Text(), nullable=False),
        sa.Column("description", sa.String(length=500), nullable=True),
        sa.Column("operator", sa.String(length=100), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("is_enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        sa.Column("updated_by", sa.Uuid(), nullable=True),
        sa.ForeignKeyConstraint(["created_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["updated_by"], ["identity.users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("config_key"),
        schema="quality",
    )
    op.execute(
        sa.text(
            """
            INSERT INTO quality.sop_ai_config (
                id, config_key, config_value, description, is_deleted, is_enabled, sort_order,
                created_at, updated_at, created_by, updated_by
            )
            SELECT
                id::text,
                substring(key FROM 8),
                value,
                left(description, 500),
                false, true, 0,
                created_at, updated_at, created_by, updated_by
            FROM quality.module_settings
            WHERE key LIKE 'SOP_AI_%' AND key <> 'SOP_AI_CONFIG' AND is_deleted = false
            ON CONFLICT (config_key) DO NOTHING
            """
        )
    )
    op.drop_index(op.f("ix_quality_module_settings_key"), table_name="module_settings", schema="quality")
    op.drop_table("module_settings", schema="quality")
