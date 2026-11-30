"""离职流程定时任务注册（需求文档-人事-002）。

- hr.offboarding_sync：每 5 分钟增量同步飞书审批实例
- hr.offboarding_reconcile：每日 01:00 全量对账（差异进待核对）
- hr.offboarding_remind：每小时催办超时/卡点节点
"""

from __future__ import annotations

import logging

from app.modules.hr.offboarding_sync import (
    run_offboarding_reconcile,
    run_offboarding_reminders,
    run_offboarding_sync,
)
from app.platform.scheduler import ScheduleConfig, ScheduleStrategy, TaskDefinition
from app.platform.scheduler.registry import scheduler_registry

logger = logging.getLogger(__name__)


async def _sync_job() -> None:
    await run_offboarding_sync()


async def _reconcile_job() -> None:
    await run_offboarding_reconcile()


async def _remind_job() -> None:
    await run_offboarding_reminders()

SYNC_TASK = "hr.offboarding_sync"
RECONCILE_TASK = "hr.offboarding_reconcile"
REMIND_TASK = "hr.offboarding_remind"

offboarding_sync_task = TaskDefinition(
    name=SYNC_TASK,
    schedule=ScheduleConfig(
        strategy=ScheduleStrategy.CRON,
        expression="*/5 * * * *",
        timezone="Asia/Shanghai",
    ),
    coro=_sync_job,
    module="hr",
    timeout_seconds=600,
)

offboarding_reconcile_task = TaskDefinition(
    name=RECONCILE_TASK,
    schedule=ScheduleConfig(
        strategy=ScheduleStrategy.CRON,
        expression="0 1 * * *",
        timezone="Asia/Shanghai",
    ),
    coro=_reconcile_job,
    module="hr",
    timeout_seconds=1800,
)

offboarding_remind_task = TaskDefinition(
    name=REMIND_TASK,
    schedule=ScheduleConfig(
        strategy=ScheduleStrategy.CRON,
        expression="0 * * * *",
        timezone="Asia/Shanghai",
    ),
    coro=_remind_job,
    module="hr",
    timeout_seconds=900,
)


def register() -> None:
    """注册离职流程定时任务；重复调用安全。"""
    for task in (offboarding_sync_task, offboarding_reconcile_task, offboarding_remind_task):
        if task.name in scheduler_registry.tasks:
            continue
        scheduler_registry.register_task(task)
    logger.info("离职流程定时任务已注册（5min 同步 / 01:00 对账 / 每小时催办）")
