"""Auto-seed module — runs during application startup to ensure required
configuration data exists in the database.

All seed functions are idempotent: they check for existing data before
inserting, so re-running is safe.

- 平台级运行时配置种子写入 `core.platform_settings`
- 业务模块运行时配置种子写入各模块自有 `{schema}.module_settings`
"""

import logging

from sqlalchemy import select

from app.core.database import async_session_factory

logger = logging.getLogger(__name__)


# ── 平台级运行配置（core.platform_settings）─────────────────────

_PLATFORM_DEFAULT_SETTINGS: tuple[tuple[str, str, str, str, str, str, str | None, str], ...] = (
    ("identity", "USERNAME_PREFIX", "YTH", "string", "账号前缀", "登录与安全", None, "自动生成登录账号的前缀"),
    (
        "identity",
        "H5_LOGIN_ENABLED",
        "true",
        "bool",
        "飞书 H5 免登开关",
        "登录与安全",
        None,
        "飞书客户端内网页应用免登（H5 JSSDK），关闭后前端退回 OAuth 授权跳转",
    ),
    (
        "identity",
        "AUTO_DISABLE_RESIGNED",
        "false",
        "bool",
        "离职自动禁用账号",
        "飞书平台同步",
        None,
        "飞书通讯录同步时自动禁用离职人员账号",
    ),
    (
        "identity",
        "LOGIN_MAX_FAILURES",
        "5",
        "int",
        "登录连续失败锁定阈值",
        "登录与安全",
        "1-20",
        "连续登录失败达到该次数后锁定账号",
    ),
    (
        "identity",
        "LOGIN_LOCKOUT_SECONDS",
        "900",
        "int",
        "登录锁定时长（秒）",
        "登录与安全",
        "60-86400",
        "账号触发锁定后的锁定持续秒数",
    ),
    (
        "identity",
        "JWT_EXPIRE_SECONDS",
        "86400",
        "int",
        "JWT 登录有效期（秒）",
        "登录与安全",
        "300-604800",
        "新签发 JWT 令牌的有效期（秒）",
    ),
    (
        "identity",
        "FEISHU_SYNC_ROOT_DEPT_ID",
        "",
        "string",
        "飞书组织同步根部门 ID",
        "飞书平台同步",
        None,
        "通讯录组织同步根部门 ID",
    ),
    (
        "identity",
        "FEISHU_SYNC_MEMBER_DEPT_ID",
        "",
        "string",
        "飞书成员同步根部门 ID",
        "飞书平台同步",
        None,
        "通讯录成员同步根部门 ID",
    ),
    (
        "identity",
        "FEISHU_BOT_NAME",
        "",
        "string",
        "平台飞书机器人名称",
        "飞书平台同步",
        None,
        "群聊 @ 识别所用平台机器人名称",
    ),
    (
        "audit",
        "AUDIT_RETENTION_DAYS",
        "7",
        "int",
        "操作审计日志保留天数",
        "审计与日志",
        "1-365",
        "超过该天数的操作审计日志将被定时清理",
    ),
    (
        "audit",
        "AUDIT_CLEANUP_ENABLED",
        "true",
        "bool",
        "审计日志自动清理开关",
        "审计与日志",
        None,
        "是否启用审计与访问日志定时过期清理任务",
    ),
    (
        "audit",
        "ACCESS_EVENT_RETENTION_DAYS",
        "90",
        "int",
        "访问记录保留天数",
        "审计与日志",
        "1-365",
        "页面访问/导出/拒访记录的保留天数",
    ),
    (
        "audit",
        "ACCESS_EVENT_TRACKING_ENABLED",
        "true",
        "bool",
        "访问记录采集总开关",
        "审计与日志",
        None,
        "关闭后不再采集访问事件",
    ),
    (
        "system",
        "MAX_UPLOAD_SIZE_MB",
        "50",
        "int",
        "全局文件上传大小上限（MB）",
        "系统运行参数",
        "1-500",
        "跨模块通用文件上传大小上限（热生效）",
    ),
)


async def _seed_platform_settings() -> None:
    """确保平台默认运行配置存在于 `core.platform_settings`。"""
    from app.core.config_model import PlatformSetting

    async with async_session_factory() as session:
        result = await session.execute(select(PlatformSetting.module, PlatformSetting.key))
        existing = {(row.module, row.key) for row in result.fetchall()}

        added = 0
        for domain, key, value, value_type, label, group_name, hint, description in _PLATFORM_DEFAULT_SETTINGS:
            if (domain, key) in existing:
                continue
            session.add(
                PlatformSetting(
                    module=domain,
                    key=key,
                    value=value,
                    value_type=value_type,
                    label=label,
                    group_name=group_name,
                    value_hint=hint,
                    description=description,
                )
            )
            added += 1

        await session.commit()
        if added:
            logger.info("Seeded %d new platform settings", added)


# ── 统一入口 ─────────────────────────────────────────────────────


async def run_seeds() -> None:
    """执行所有种子数据初始化。任何一项失败不阻塞启动。"""
    from app.modules.registration.docx_translator.seed import run_seed as run_docx_translator_seed
    from app.modules.registration.dossier_writer.seed import run_seed as run_dossier_writer_seed
    from app.modules.registration.regulatory_tracker.seed import run_seed as run_regulatory_tracker_seed

    seeds = [
        ("platform_settings", _seed_platform_settings),
        ("regulatory_tracker", run_regulatory_tracker_seed),
        ("dossier_writer", run_dossier_writer_seed),
        ("docx_translator", run_docx_translator_seed),
    ]

    logger.info("Running auto-seeds...")
    for name, fn in seeds:
        try:
            await fn()
        except Exception:
            logger.exception("Seed '%s' failed (non-fatal)", name)
    logger.info("Auto-seeds complete")
