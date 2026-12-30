"""QC 设备校准到期定时调度任务（接入 SchedulerEngine，热读 module_settings 动态生效）."""

from __future__ import annotations

import logging

from app.core.database import async_session_factory
from app.modules.quality.qc_equipment.service.reminder import run_scheduled_reminder_scan
from app.platform.scheduler import ScheduleConfig, ScheduleStrategy, TaskDefinition
from app.platform.scheduler.registry import scheduler_registry

logger = logging.getLogger(__name__)


async def _run_qc_equipment_reminder_tick() -> None:
    """每 5 分钟轻量检查是否到达配置的每日提醒时间，内部做当日幂等防重."""
    try:
        async with async_session_factory() as db:
            stats = await run_scheduled_reminder_scan(db)
            await db.commit()
            if stats["sent"] or stats["failed"]:
                logger.info(
                    "QC 设备校准定时提醒完成: %s",
                    stats,
                    extra={"biz_module": "quality.qc_equipment"},
                )
    except Exception:
        logger.exception("QC 设备校准定时提醒执行失败", extra={"biz_module": "quality.qc_equipment"})


qc_equipment_reminder_task = TaskDefinition(
    name="QC设备校准到期提醒",
    schedule=ScheduleConfig(
        strategy=ScheduleStrategy.INTERVAL,
        interval_seconds=300,
        timezone="Asia/Shanghai",
    ),
    coro=_run_qc_equipment_reminder_tick,
    module="quality",
    settings_toggle_key="",
)


def register() -> None:
    scheduler_registry.register_task(qc_equipment_reminder_task)
    logger.info("QC 设备校准到期提醒任务已注册至 SchedulerEngine（热读配置时间）")
