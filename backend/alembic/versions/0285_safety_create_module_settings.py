"""create safety.module_settings, migrate core rows and seed AI/Feishu keys

1. 创建 safety.module_settings；
2. 拷贝 core.module_settings 中 module='safety' 的非旧模型名行（排除 SAFETY_AI_TEXT_MODEL / SAFETY_AI_VISION_MODEL）；
3. 种 6 个安全模块 AI 功能组模型选择键（空值）及飞书机器人/群聊/Bitable 键。

Revision ID: 0285_safety_create_module_settings
Revises: 0284_hr_create_module_settings
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0285_safety_create_module_settings"
down_revision: str | None = "0284_hr_create_module_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SAFETY_SEEDS: tuple[tuple[str, str, str, str, bool, str | None, str], ...] = (
    ("PPT_GEN_AI_CONFIG", "安全培训 PPT 生成模型", "llm_choice", "AI 模型选择", False, "text", "安全培训 PPT 大纲生成所选文本模型配置"),
    (
        "KNOWLEDGE_AI_CONFIG",
        "安全知识卡片与摘要模型",
        "llm_choice",
        "AI 模型选择",
        False,
        "text",
        "安全知识卡片生成、摘要与选择器共用文本模型配置",
    ),
    (
        "HAZARD_TEXT_AI_CONFIG",
        "隐患识别与整改复核（文本）",
        "llm_choice",
        "AI 模型选择",
        False,
        "text",
        "安全隐患识别、整改复核与自然语言导出查询所选文本模型配置",
    ),
    (
        "HAZARD_VISION_AI_CONFIG",
        "隐患识别与整改复核（视觉）",
        "llm_choice",
        "AI 模型选择",
        False,
        "vision",
        "安全隐患与整改图片识别所选视觉模型配置",
    ),
    ("REGULATION_REVISION_AI_CONFIG", "法规修订分析模型", "llm_choice", "AI 模型选择", False, "text", "安全制度/法规修订分析所选文本模型配置"),
    (
        "SPECIAL_OP_REPORT_AI_CONFIG",
        "特殊作业报告模型",
        "llm_choice",
        "AI 模型选择",
        False,
        "text",
        "特殊作业报告分析与查询所选文本模型配置",
    ),
    ("FEISHU_SAFETY_APP_ID", "安全飞书机器人 App ID", "string", "飞书配置", False, None, "安全模块独立飞书机器人 App ID"),
    (
        "FEISHU_SAFETY_APP_SECRET",
        "安全飞书机器人 App Secret",
        "string",
        "飞书配置",
        True,
        None,
        "安全模块独立飞书机器人 App Secret（加密存储）",
    ),
    ("FEISHU_CHAT_ID", "安全通知群聊 ID", "string", "飞书配置", False, None, "安全定时播报目标群聊 Chat ID"),
    ("SAFETY_FEISHU_BITABLE_APP_TOKEN", "隐患多维表格 App Token", "string", "飞书配置", True, None, "安全隐患飞书多维表格 App Token"),
    ("SAFETY_FEISHU_BITABLE_HAZARD_TABLE_ID", "隐患台账表 ID", "string", "飞书配置", False, None, "安全隐患飞书多维表格 Table ID"),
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
        schema="safety",
        comment="Safety module runtime settings",
    )
    op.create_index(
        op.f("ix_safety_module_settings_key"),
        "module_settings",
        ["key"],
        unique=True,
        schema="safety",
    )

    op.execute(
        sa.text(
            """
            INSERT INTO safety.module_settings (
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            )
            SELECT
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            FROM core.module_settings
            WHERE module = 'safety'
              AND key NOT IN ('SAFETY_AI_TEXT_MODEL', 'SAFETY_AI_VISION_MODEL')
              AND is_deleted = false
            ON CONFLICT (key) DO NOTHING
            """
        )
    )

    for key, label, vtype, grp, is_sec, hint, desc in _SAFETY_SEEDS:
        op.execute(
            sa.text(
                """
                INSERT INTO safety.module_settings (
                    id, key, value, value_type, description, label, group_name, is_secret, value_hint, is_deleted
                )
                VALUES (
                    gen_random_uuid(), :key, '', :vtype, :desc, :label, :grp, :is_sec, :hint, false
                )
                ON CONFLICT (key) DO NOTHING
                """
            ).bindparams(key=key, vtype=vtype, desc=desc, label=label, grp=grp, is_sec=is_sec, hint=hint)
        )


def downgrade() -> None:
    op.drop_index(op.f("ix_safety_module_settings_key"), table_name="module_settings", schema="safety")
    op.drop_table("module_settings", schema="safety")
