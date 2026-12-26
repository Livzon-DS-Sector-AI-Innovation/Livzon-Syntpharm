"""create equipment.module_settings, merge maintenance_config and seed AI/Feishu keys

1. 创建 equipment.module_settings；
2. 拷贝 core.module_settings 中 module='equipment' 的行；
3. 将 equipment.maintenance_config（纯键值表）并入 equipment.module_settings 并可逆 DROP；
4. 种设备巡检文本/视觉 AI 模型选择键及飞书机器人/群聊/部门键。

Revision ID: 0286_equipment_create_module_settings
Revises: 0285_safety_create_module_settings
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0286_equipment_create_module_settings"
down_revision: str | None = "0285_safety_create_module_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_EQUIPMENT_SEEDS: tuple[tuple[str, str, str, str, str, bool, str | None, str], ...] = (
    ("INSPECTION_TEXT_AI_CONFIG", "", "llm_choice", "设备巡检文本分析模型", "AI 模型选择", False, "text", "设备巡检人工纠正解析所选文本模型配置"),
    ("INSPECTION_VISION_AI_CONFIG", "", "llm_choice", "设备巡检图片识别模型", "AI 模型选择", False, "vision", "设备巡检照片识别所选视觉模型配置"),
    ("FEISHU_EQUIPMENT_APP_ID", "", "string", "设备飞书机器人 App ID", "飞书配置", False, None, "设备模块独立飞书机器人 App ID"),
    (
        "FEISHU_EQUIPMENT_APP_SECRET",
        "",
        "string",
        "设备飞书机器人 App Secret",
        "飞书配置",
        True,
        None,
        "设备模块独立飞书机器人 App Secret（加密存储）",
    ),
    ("EQUIPMENT_FEISHU_WS_ENABLED", "false", "bool", "设备飞书长连接开关", "飞书配置", False, None, "是否启用设备模块飞书 WebSocket 长连接"),
    ("FEISHU_DEPT_ID", "", "string", "设备部飞书部门 ID", "飞书配置", False, None, "设备工单认领/提醒所用飞书部门 ID"),
    ("FEISHU_CHAT_ID", "", "string", "设备通知群聊 ID", "飞书配置", False, None, "设备巡检/定时通知目标飞书群聊 ID"),
    ("MAINTENANCE_PLAN_AUTO_ENABLED", "true", "bool", "维保计划自动生成开关", "运行参数", False, None, "是否自动按周期生成设备维保工单"),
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
        schema="equipment",
        comment="Equipment module runtime settings",
    )
    op.create_index(
        op.f("ix_equipment_module_settings_key"),
        "module_settings",
        ["key"],
        unique=True,
        schema="equipment",
    )

    op.execute(
        sa.text(
            """
            INSERT INTO equipment.module_settings (
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            )
            SELECT
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            FROM core.module_settings
            WHERE module = 'equipment' AND is_deleted = false
            ON CONFLICT (key) DO NOTHING
            """
        )
    )

    # 合并 equipment.maintenance_config（前缀 MAINT_CONFIG_ 避免与现有键冲突）
    op.execute(
        sa.text(
            """
            INSERT INTO equipment.module_settings (
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            )
            SELECT
                id,
                'MAINT_CONFIG_' || config_key,
                config_value,
                'string',
                '由原 maintenance_config 迁移：' || config_key,
                '维保配置 · ' || config_key,
                '维保运行参数',
                false,
                NULL,
                created_at, updated_at, created_by, updated_by, false
            FROM equipment.maintenance_config
            WHERE is_deleted = false
            ON CONFLICT (key) DO NOTHING
            """
        )
    )

    for key, default_val, vtype, label, grp, is_sec, hint, desc in _EQUIPMENT_SEEDS:
        op.execute(
            sa.text(
                """
                INSERT INTO equipment.module_settings (
                    id, key, value, value_type, description, label, group_name, is_secret, value_hint, is_deleted
                )
                VALUES (
                    gen_random_uuid(), :key, :val, :vtype, :desc, :label, :grp, :is_sec, :hint, false
                )
                ON CONFLICT (key) DO NOTHING
                """
            ).bindparams(
                key=key,
                val=default_val,
                vtype=vtype,
                desc=desc,
                label=label,
                grp=grp,
                is_sec=is_sec,
                hint=hint,
            )
        )

    op.drop_table("maintenance_config", schema="equipment")


def downgrade() -> None:
    op.create_table(
        "maintenance_config",
        sa.Column("config_key", sa.String(length=100), nullable=False, comment="配置键"),
        sa.Column("config_value", sa.String(length=500), nullable=False, comment="配置值"),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False, comment="更新时间"),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        sa.Column("updated_by", sa.Uuid(), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), server_default="false", nullable=False),
        sa.ForeignKeyConstraint(["created_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["updated_by"], ["identity.users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("config_key"),
        schema="equipment",
    )
    op.execute(
        sa.text(
            """
            INSERT INTO equipment.maintenance_config (
                id, config_key, config_value, created_at, updated_at, created_by, updated_by, is_deleted
            )
            SELECT
                id,
                substring(key FROM 14),
                left(value, 500),
                created_at, updated_at, created_by, updated_by, false
            FROM equipment.module_settings
            WHERE key LIKE 'MAINT_CONFIG_%' AND is_deleted = false
            ON CONFLICT (config_key) DO NOTHING
            """
        )
    )
    op.drop_index(op.f("ix_equipment_module_settings_key"), table_name="module_settings", schema="equipment")
    op.drop_table("module_settings", schema="equipment")
