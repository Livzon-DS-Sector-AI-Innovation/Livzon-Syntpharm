"""审计日志与访问记录过期清理定时任务。

``audit.logs``（写操作审计）与 ``audit.access_events``（访问记录）都是
append-only 表（无软删除，过期即物理清理），保留期分别由
``AUDIT_RETENTION_DAYS``（默认 7 天）与 ``ACCESS_EVENT_RETENTION_DAYS``
（默认 90 天）控制，每天凌晨 04:00 清理一次，分批删除避免长事务锁表。

调度走 SchedulerEngine（`TaskDefinition` + `scheduler_registry`），
不再由 main.py 手写 ``asyncio`` 循环：这样任务会出现在「系统运维 → 定时任务」里，
可被运行时开关（``AUDIT_CLEANUP_ENABLED``）与手动触发统一管理。
"""

import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import async_session_factory
from app.platform.audit.access_models import AccessEvent
from app.platform.audit.models import AuditLog
from app.platform.scheduler import ScheduleConfig, ScheduleStrategy, TaskDefinition
from app.platform.scheduler.registry import scheduler_registry

logger = logging.getLogger(__name__)

# 每批删除条数：避免单条 DELETE 长事务锁住大表
_BATCH_SIZE = 5000

JOB_ID = "audit_cleanup_daily"


async def _delete_expired(session: AsyncSession, model: type[AuditLog] | type[AccessEvent], cutoff: datetime) -> int:
    """按批物理删除 ``created_at < cutoff`` 的行，返回删除总数。

    ``model`` 是 ``AuditLog`` 或 ``AccessEvent``（两者都有 ``id`` / ``created_at``）。
    """
    total_deleted = 0
    while True:
        ids = (
            (await session.execute(select(model.id).where(model.created_at < cutoff).limit(_BATCH_SIZE)))
            .scalars()
            .all()
        )
        if not ids:
            break
        await session.execute(delete(model).where(model.id.in_(ids)))
        await session.commit()
        total_deleted += len(ids)
    return total_deleted


def _resolve_retention(explicit: int | None, configured: int, label: str) -> int | None:
    """归一化保留期：None 取配置；<=0 返回 None 表示跳过清理。"""
    retention_days = configured if explicit is None else explicit
    if retention_days <= 0:
        logger.warning("%s=%d，跳过清理（保留期须为正数）", label, retention_days)
        return None
    return retention_days


async def cleanup_expired_audit_logs(retention_days: int | None = None) -> int:
    """删除超过保留期的写操作审计日志，返回删除总条数。

    ``retention_days`` 为 None 时读取 ``AUDIT_RETENTION_DAYS``；<=0 时跳过清理。
    """
    retention = _resolve_retention(retention_days, get_settings().AUDIT_RETENTION_DAYS, "AUDIT_RETENTION_DAYS")
    if retention is None:
        return 0

    cutoff = datetime.now(UTC) - timedelta(days=retention)
    async with async_session_factory() as session:
        total_deleted = await _delete_expired(session, AuditLog, cutoff)

    if total_deleted:
        logger.info("审计日志过期清理完成：删除 %d 条（保留 %d 天）", total_deleted, retention)
    return total_deleted


async def cleanup_expired_access_events(retention_days: int | None = None) -> int:
    """删除超过保留期的访问记录，返回删除总条数。

    ``retention_days`` 为 None 时读取 ``ACCESS_EVENT_RETENTION_DAYS``；<=0 时跳过清理。
    """
    retention = _resolve_retention(
        retention_days,
        get_settings().ACCESS_EVENT_RETENTION_DAYS,
        "ACCESS_EVENT_RETENTION_DAYS",
    )
    if retention is None:
        return 0

    cutoff = datetime.now(UTC) - timedelta(days=retention)
    async with async_session_factory() as session:
        total_deleted = await _delete_expired(session, AccessEvent, cutoff)

    if total_deleted:
        logger.info("访问记录过期清理完成：删除 %d 条（保留 %d 天）", total_deleted, retention)
    return total_deleted


async def _run_audit_cleanup() -> None:
    """调度引擎调用的无参入口：写操作审计与访问记录各自按保留期清理。"""
    await cleanup_expired_audit_logs()
    await cleanup_expired_access_events()


audit_cleanup_task = TaskDefinition(
    name="审计日志过期清理",
    schedule=ScheduleConfig(
        strategy=ScheduleStrategy.CRON,
        expression="0 4 * * *",
        timezone="Asia/Shanghai",
    ),
    coro=_run_audit_cleanup,
    module="platform",
    settings_toggle_key="AUDIT_CLEANUP_ENABLED",
    # 分批删除大量过期日志可能超过默认 300s，给足时间避免被引擎中途取消
    timeout_seconds=1800,
)


def register() -> Any:
    """注册审计清理任务（幂等，main.py lifespan 调用）。"""
    scheduler_registry.register_task(audit_cleanup_task)
    logger.info(
        "审计清理任务已注册（每天 04:00：写审计保留 %d 天、访问记录保留 %d 天）",
        get_settings().AUDIT_RETENTION_DAYS,
        get_settings().ACCESS_EVENT_RETENTION_DAYS,
    )
