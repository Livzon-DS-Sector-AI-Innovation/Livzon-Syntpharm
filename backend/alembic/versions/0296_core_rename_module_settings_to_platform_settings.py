"""rename core.module_settings to core.platform_settings after migrating business rows

1. 按 0283–0295 实际迁出的精确业务模块白名单删除 core.module_settings 中已迁业务行，并清理 core 死键 LLM_MODEL/AI_VISION_MODEL；
2. 同表更名 core.module_settings -> core.platform_settings（同步更名约束与索引以保证 alembic check 零漂移）；
3. 补种平台级运行时参数（登录锁定、审计/访问保留与开关、JWT 有效期、最大上传大小、平台飞书同步根部门）。

Revision ID: 0296_core_rename_module_settings_to_platform_settings
Revises: 0295_agent_create_module_settings
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0296_core_rename_module_settings_to_platform_settings"
down_revision: str | None = "0295_agent_create_module_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_MIGRATED_MODULES: tuple[str, ...] = (
    "quality",
    "quality-deviation",
    "hr",
    "safety",
    "equipment",
    "energy",
    "research",
    "registration",
    "regulatory_tracker",
    "docx_translator",
    "dossier_writer",
    "warehouse",
    "production",
    "procurement",
    "environment",
    "administration",
    "agent",
)

# (domain, key, default_val, value_type, label, group_name, value_hint, description)
_PLATFORM_SEEDS: tuple[tuple[str, str, str, str, str, str, str | None, str], ...] = (
    ("identity", "LOGIN_MAX_FAILURES", "5", "int", "登录连续失败锁定阈值", "登录与安全", "1-20", "连续登录失败达到该次数后锁定账号"),
    ("identity", "LOGIN_LOCKOUT_SECONDS", "900", "int", "登录锁定时长（秒）", "登录与安全", "60-86400", "账号触发锁定后的锁定持续秒数"),
    ("identity", "JWT_EXPIRE_SECONDS", "86400", "int", "JWT 登录有效期（秒）", "登录与安全", "300-604800", "新签发 JWT 令牌的有效期（对后续登录即时生效）"),
    ("identity", "FEISHU_SYNC_ROOT_DEPT_ID", "", "string", "飞书组织同步根部门 ID", "飞书平台同步", None, "通讯录组织同步根部门 ID"),
    ("identity", "FEISHU_SYNC_MEMBER_DEPT_ID", "", "string", "飞书成员同步根部门 ID", "飞书平台同步", None, "通讯录成员同步根部门 ID"),
    ("identity", "FEISHU_BOT_NAME", "", "string", "平台飞书机器人名称", "飞书平台同步", None, "群聊 @ 识别所用平台机器人名称"),
    ("audit", "AUDIT_RETENTION_DAYS", "7", "int", "操作审计日志保留天数", "审计与日志", "1-365", "超过该天数的操作审计日志将被定时清理"),
    ("audit", "AUDIT_CLEANUP_ENABLED", "true", "bool", "审计日志自动清理开关", "审计与日志", None, "是否启用审计与访问日志定时过期清理任务"),
    ("audit", "ACCESS_EVENT_RETENTION_DAYS", "90", "int", "访问记录保留天数", "审计与日志", "1-365", "页面访问/导出/拒访记录的保留天数"),
    ("audit", "ACCESS_EVENT_TRACKING_ENABLED", "true", "bool", "访问记录采集总开关", "审计与日志", None, "关闭后不再采集访问事件"),
    ("system", "MAX_UPLOAD_SIZE_MB", "50", "int", "全局文件上传大小上限（MB）", "系统运行参数", "1-500", "跨模块通用文件上传大小上限（热生效）"),
)


def upgrade() -> None:
    # 1. 删除已迁出到各业务模块表的精确白名单行 + core 死键
    op.execute(
        sa.text(
            "DELETE FROM core.module_settings WHERE module = ANY(:modules)"
        ).bindparams(modules=list(_MIGRATED_MODULES))
    )
    op.execute(
        sa.text(
            "DELETE FROM core.module_settings WHERE module = 'core' AND key IN ('LLM_MODEL', 'AI_VISION_MODEL')"
        )
    )

    # 2. 同表更名 + 同步更名约束和索引（零 alembic check 漂移）
    op.execute(sa.text("ALTER TABLE core.module_settings RENAME TO platform_settings"))
    op.execute(
        sa.text("ALTER TABLE core.platform_settings RENAME CONSTRAINT uq_module_setting TO uq_platform_setting")
    )
    op.execute(
        sa.text("ALTER INDEX core.ix_core_module_settings_key RENAME TO ix_core_platform_settings_key")
    )
    op.execute(
        sa.text("ALTER INDEX core.ix_core_module_settings_module RENAME TO ix_core_platform_settings_module")
    )
    op.execute(
        sa.text("COMMENT ON TABLE core.platform_settings IS 'Platform-level runtime configuration settings'")
    )
    op.execute(
        sa.text(
            "COMMENT ON COLUMN core.platform_settings.module IS 'Platform domain (identity, audit, system, menu)'"
        )
    )
    op.execute(
        sa.text("COMMENT ON COLUMN core.platform_settings.key IS 'Setting key (e.g., LOGIN_MAX_FAILURES)'")
    )
    op.execute(
        sa.text(
            "COMMENT ON COLUMN core.platform_settings.value_type IS 'Type hint: string, int, float, bool, json'"
        )
    )

    # 3. 补种平台级运行时参数
    for domain, key, val, vtype, label, grp, hint, desc in _PLATFORM_SEEDS:
        op.execute(
            sa.text(
                """
                INSERT INTO core.platform_settings (
                    id, module, key, value, value_type, description, label, group_name, is_secret, value_hint, is_deleted
                )
                VALUES (
                    gen_random_uuid(), :domain, :key, :val, :vtype, :desc, :label, :grp, false, :hint, false
                )
                ON CONFLICT (module, key) DO NOTHING
                """
            ).bindparams(
                domain=domain,
                key=key,
                val=val,
                vtype=vtype,
                desc=desc,
                label=label,
                grp=grp,
                hint=hint,
            )
        )


def downgrade() -> None:
    op.execute(
        sa.text("ALTER INDEX core.ix_core_platform_settings_module RENAME TO ix_core_module_settings_module")
    )
    op.execute(
        sa.text("ALTER INDEX core.ix_core_platform_settings_key RENAME TO ix_core_module_settings_key")
    )
    op.execute(
        sa.text("ALTER TABLE core.platform_settings RENAME CONSTRAINT uq_platform_setting TO uq_module_setting")
    )
    op.execute(sa.text("ALTER TABLE core.platform_settings RENAME TO module_settings"))
    op.execute(
        sa.text("COMMENT ON TABLE core.module_settings IS 'Module runtime configuration settings'")
    )

    # 通过只读 SELECT 从 13 个业务模块表回填至 core.module_settings（仅写 core，遵守单模块规则）
    backfill_tables: tuple[tuple[str, str], ...] = (
        ("quality", "quality"),
        ("hr", "hr"),
        ("safety", "safety"),
        ("equipment", "equipment"),
        ("energy", "energy"),
        ("research", "research"),
        ("registration", "registration"),
        ("warehouse", "warehouse"),
        ("production", "production"),
        ("procurement", "procurement"),
        ("environment", "environment"),
        ("administration", "administration"),
        ("agent", "agent"),
    )
    for schema_name, mod_name in backfill_tables:
        op.execute(
            sa.text(
                f"""
                INSERT INTO core.module_settings (
                    id, module, key, value, value_type, description, label, group_name, is_secret, value_hint,
                    created_at, updated_at, created_by, updated_by, is_deleted
                )
                SELECT
                    id, '{mod_name}', key, value, value_type, description, label, group_name, is_secret, value_hint,
                    created_at, updated_at, created_by, updated_by, is_deleted
                FROM {schema_name}.module_settings
                WHERE is_deleted = false AND value_type <> 'llm_choice'
                ON CONFLICT (module, key) DO NOTHING
                """
            )
        )
