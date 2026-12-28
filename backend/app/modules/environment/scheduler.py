"""Environment module scheduled tasks registered on SchedulerEngine."""

from __future__ import annotations

import logging

from app.core.database import async_session_factory
from app.platform.scheduler import ScheduleConfig, ScheduleStrategy, TaskDefinition
from app.platform.scheduler.registry import scheduler_registry
from app.shared.config_reader import get_module_setting_bool

logger = logging.getLogger(__name__)


async def _run_carbon_reminder_daily() -> None:
    enabled = await get_module_setting_bool("environment", "ENV_CARBON_REMINDER_ENABLED", True)
    if not enabled:
        logger.info("活性炭到期提醒任务已关闭，跳过执行", extra={"biz_module": "environment"})
        return
    try:
        from app.modules.environment.service import EnvironmentService

        async with async_session_factory() as session:
            stats = await EnvironmentService(session).run_carbon_reminders()
            logger.info(
                "活性炭到期提醒扫描完成: scanned=%s 30d=%s 15d=%s overdue=%s skipped=%s failed=%s",
                stats.scanned,
                stats.reminded_30d,
                stats.reminded_15d,
                stats.marked_overdue,
                stats.skipped,
                stats.failed,
                extra={"biz_module": "environment"},
            )
    except Exception:
        logger.exception("活性炭到期提醒定时任务执行失败", extra={"biz_module": "environment"})


async def _run_waste_sync_catchup() -> None:
    enabled = await get_module_setting_bool("environment", "ENV_WASTE_SYNC_ENABLED", False)
    if not enabled:
        return
    try:
        from app.modules.environment.service import EnvironmentService

        async with async_session_factory() as session:
            res = await EnvironmentService(session).run_waste_sync_catchup()
            logger.info(
                "危废同步补偿完成: scanned=%s created=%s pulled=%s pushed=%s errors=%s",
                res.messages_scanned,
                res.messages_created,
                res.bitable_pulled,
                res.bitable_pushed,
                len(res.errors),
                extra={"biz_module": "environment"},
            )
    except Exception:
        logger.exception("危废同步补偿定时任务执行失败", extra={"biz_module": "environment"})


carbon_reminder_task = TaskDefinition(
    name="environment_carbon_reminder_daily",
    schedule=ScheduleConfig(
        strategy=ScheduleStrategy.CRON,
        expression="0 9 * * *",
        timezone="Asia/Shanghai",
    ),
    coro=_run_carbon_reminder_daily,
    module="environment",
    settings_toggle_key="",
)

waste_sync_catchup_task = TaskDefinition(
    name="environment_waste_sync_catchup",
    schedule=ScheduleConfig(
        strategy=ScheduleStrategy.INTERVAL,
        interval_seconds=600,
    ),
    coro=_run_waste_sync_catchup,
    module="environment",
    settings_toggle_key="",
)


def register() -> None:
    scheduler_registry.register_task(carbon_reminder_task)
    scheduler_registry.register_task(waste_sync_catchup_task)
    logger.info("环保管理定时任务已注册（活性炭每日 09:00 提醒 / 危废每 10 分钟对账）")
