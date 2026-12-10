"""原料入库定时任务：Excel→飞书主任务与补偿、飞书→入库同步。

- 16:00 主任务：把补录完成的请验表同步到飞书多维表；
- 16:20 补偿：仅当当日没有成功记录时重试一次，保证 16:30 前完成；
- 16:25 入库同步：把飞书多维表的新记录落到智合入库台账。

任务注册幂等，``main.py`` lifespan 里 try/except 调用。
"""

from __future__ import annotations

import logging

from app.core.database import async_session_factory
from app.modules.warehouse.excel_sync import sync_excel_to_feishu
from app.modules.warehouse.inbound_config import load_excel_config
from app.modules.warehouse.inbound_sync import sync_inbound_from_feishu
from app.modules.warehouse.repository import WarehouseRepository
from app.platform.scheduler import ScheduleConfig, ScheduleStrategy, TaskDefinition
from app.platform.scheduler.registry import scheduler_registry

logger = logging.getLogger(__name__)

MODULE = "warehouse"
EXCEL_SYNC_TASK = "warehouse.excel_to_feishu_sync"
EXCEL_COMPENSATION_TASK = "warehouse.excel_to_feishu_compensation"
INBOUND_SYNC_TASK = "warehouse.feishu_to_inbound_sync"
EXCEL_DIRECTION = "excel_to_feishu"


async def _excel_configured() -> bool:
    """请验表路径未配置时直接跳过，避免每天写一条必然失败的同步日志污染「最近一次」。"""
    config = await load_excel_config()
    if config.configured:
        return True
    logger.info("excel path not configured, skip scheduled excel sync", extra={"biz_module": MODULE})
    return False


async def run_excel_sync() -> None:
    try:
        if not await _excel_configured():
            return
        await sync_excel_to_feishu(trigger_type="scheduled")
    except Exception:  # noqa: BLE001 - 定时任务不允许抛到调度器
        logger.exception("scheduled excel sync failed", extra={"biz_module": MODULE})


async def run_excel_compensation() -> None:
    try:
        if not await _excel_configured():
            return
        async with async_session_factory() as session:
            has_success = await WarehouseRepository(session).has_successful_sync_today(direction=EXCEL_DIRECTION)
        if has_success:
            logger.info("excel sync already succeeded today, skip compensation", extra={"biz_module": MODULE})
            return
        await sync_excel_to_feishu(trigger_type="scheduled")
    except Exception:  # noqa: BLE001
        logger.exception("scheduled excel sync compensation failed", extra={"biz_module": MODULE})


async def run_inbound_sync() -> None:
    try:
        await sync_inbound_from_feishu(trigger_type="scheduled")
    except Exception:  # noqa: BLE001
        logger.exception("scheduled inbound sync failed", extra={"biz_module": MODULE})


excel_sync_task = TaskDefinition(
    name=EXCEL_SYNC_TASK,
    schedule=ScheduleConfig(
        strategy=ScheduleStrategy.CRON,
        expression="0 16 * * *",
        timezone="Asia/Shanghai",
    ),
    coro=run_excel_sync,
    module=MODULE,
    timeout_seconds=900,
)

excel_compensation_task = TaskDefinition(
    name=EXCEL_COMPENSATION_TASK,
    schedule=ScheduleConfig(
        strategy=ScheduleStrategy.CRON,
        expression="20 16 * * *",
        timezone="Asia/Shanghai",
    ),
    coro=run_excel_compensation,
    module=MODULE,
    timeout_seconds=900,
)

inbound_sync_task = TaskDefinition(
    name=INBOUND_SYNC_TASK,
    schedule=ScheduleConfig(
        strategy=ScheduleStrategy.CRON,
        expression="25 16 * * *",
        timezone="Asia/Shanghai",
    ),
    coro=run_inbound_sync,
    module=MODULE,
    timeout_seconds=900,
)


def register() -> None:
    """注册原料入库相关定时任务；重复调用安全。"""
    for task in (excel_sync_task, excel_compensation_task, inbound_sync_task):
        if task.name in scheduler_registry.tasks:
            continue
        scheduler_registry.register_task(task)
    logger.info("warehouse inbound schedulers registered")
