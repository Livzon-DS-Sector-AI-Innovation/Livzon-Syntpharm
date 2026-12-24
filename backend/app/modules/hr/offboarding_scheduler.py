"""SchedulerEngine registration for HR offboarding sync, reconcile, and remind tasks."""

from __future__ import annotations

import logging

from app.modules.hr.offboarding_sync import (
    run_scheduled_offboarding_reconcile,
    run_scheduled_offboarding_remind,
    run_scheduled_offboarding_sync,
)
from app.platform.scheduler import ScheduleConfig, ScheduleStrategy, TaskDefinition
from app.platform.scheduler.registry import scheduler_registry

logger = logging.getLogger(__name__)

SYNC_TASK_NAME = "hr.offboarding_sync"
RECONCILE_TASK_NAME = "hr.offboarding_reconcile"
REMIND_TASK_NAME = "hr.offboarding_remind"

_TASKS: tuple[TaskDefinition, ...] = (
    TaskDefinition(
        name=SYNC_TASK_NAME,
        schedule=ScheduleConfig(
            strategy=ScheduleStrategy.INTERVAL,
            interval_seconds=300,
        ),
        coro=run_scheduled_offboarding_sync,
        module="hr",
        timeout_seconds=300,
    ),
    TaskDefinition(
        name=RECONCILE_TASK_NAME,
        schedule=ScheduleConfig(
            strategy=ScheduleStrategy.CRON,
            expression="0 1 * * *",
            timezone="Asia/Shanghai",
        ),
        coro=run_scheduled_offboarding_reconcile,
        module="hr",
        timeout_seconds=600,
    ),
    TaskDefinition(
        name=REMIND_TASK_NAME,
        schedule=ScheduleConfig(
            strategy=ScheduleStrategy.CRON,
            expression="0 * * * *",
            timezone="Asia/Shanghai",
        ),
        coro=run_scheduled_offboarding_remind,
        module="hr",
        timeout_seconds=300,
    ),
)


def register() -> None:
    """Register HR offboarding tasks idempotently."""
    registered = 0
    for task in _TASKS:
        if task.name in scheduler_registry.tasks:
            continue
        scheduler_registry.register_task(task)
        registered += 1
    if registered:
        logger.info("HR offboarding scheduler registered", extra={"biz_module": "hr", "task_count": registered})
