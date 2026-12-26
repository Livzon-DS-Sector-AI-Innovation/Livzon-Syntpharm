"""create energy.module_settings, migrate core rows and seed AI/Bitable/sync keys

Revision ID: 0287_energy_create_module_settings
Revises: 0286_equipment_create_module_settings
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0287_energy_create_module_settings"
down_revision: str | None = "0286_equipment_create_module_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_ENERGY_SEEDS: tuple[tuple[str, str, str, str, str, bool, str | None, str], ...] = (
    ("ENERGY_ANALYSIS_AI_CONFIG", "", "llm_choice", "能耗 AI 诊断分析模型", "AI 模型选择", False, "text", "能耗异常诊断与单耗分析所选文本模型配置"),
    ("ENERGY_VISION_AI_CONFIG", "", "llm_choice", "能耗视觉识别模型", "AI 模型选择", False, "vision", "能耗图表/仪表图片视觉分析所选视觉模型配置"),
    ("ENERGY_AUTO_COLLECT_ENABLED", "false", "bool", "能耗自动采集开关", "运行参数", False, None, "是否开启能耗平台定时自动采集"),
    ("ENERGY_BITABLE_AUTO_SYNC_ENABLED", "false", "bool", "月度多维表格同步开关", "运行参数", False, None, "是否开启月度飞书多维表格定时同步"),
    ("ENERGY_BITABLE_SYNC_HOUR", "17", "int", "月度同步触发小时 (0-23)", "运行参数", False, "0-23", "每日执行月度能耗多维表格同步的小时数（热生效）"),
    ("ENERGY_BITABLE_DAILY_SYNC_HOUR", "17", "int", "每日同步触发小时 (0-23)", "运行参数", False, "0-23", "每日执行能耗多维表格导入与预警的小时数（热生效）"),
    ("FEISHU_ENERGY_APP_TOKEN", "", "string", "能耗多维表格 App Token", "飞书多维表格", True, None, "能耗汇总多维表格 App Token"),
    ("FEISHU_ENERGY_WORKSHOP_TABLE_ID", "", "string", "车间能耗表 ID", "飞书多维表格", False, None, "能耗车间统计多维表格 Table ID"),
    ("FEISHU_ENERGY_MONTHLY_TABLE_ID", "", "string", "月度能耗表 ID", "飞书多维表格", False, None, "能耗月度汇总多维表格 Table ID"),
    ("FEISHU_ENERGY_ALERT_APP_TOKEN", "", "string", "能耗预警多维表格 App Token", "飞书多维表格", True, None, "能耗日报/预警多维表格 App Token"),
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
        schema="energy",
        comment="Energy module runtime settings",
    )
    op.create_index(
        op.f("ix_energy_module_settings_key"),
        "module_settings",
        ["key"],
        unique=True,
        schema="energy",
    )

    op.execute(
        sa.text(
            """
            INSERT INTO energy.module_settings (
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            )
            SELECT
                id, key, value, value_type, description, label, group_name, is_secret, value_hint,
                created_at, updated_at, created_by, updated_by, is_deleted
            FROM core.module_settings
            WHERE module = 'energy' AND is_deleted = false
            ON CONFLICT (key) DO NOTHING
            """
        )
    )

    for key, default_val, vtype, label, grp, is_sec, hint, desc in _ENERGY_SEEDS:
        op.execute(
            sa.text(
                """
                INSERT INTO energy.module_settings (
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


def downgrade() -> None:
    op.drop_index(op.f("ix_energy_module_settings_key"), table_name="module_settings", schema="energy")
    op.drop_table("module_settings", schema="energy")
