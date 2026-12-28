"""设备模块定时任务注册（基于平台 SchedulerEngine）。

- `equipment.maintenance_plan_auto_generate`：每天 00:05（Asia/Shanghai）扫描到期维护计划并自动生成工单
  （错开 00:00 飞书组织成员同步高峰；运行时热读 `MAINTENANCE_PLAN_AUTO_ENABLED` 开关）
- `equipment.work_order_timeout_scan`：每 60 秒扫描超时未接单工单并通知主管
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime

from sqlalchemy import select

from app.core.database import async_session_factory
from app.platform.scheduler import ScheduleConfig, ScheduleStrategy, TaskDefinition
from app.platform.scheduler.registry import scheduler_registry

logger = logging.getLogger(__name__)

MODULE = "equipment"
MAINTENANCE_PLAN_TASK = "equipment.maintenance_plan_auto_generate"
TIMEOUT_SCAN_TASK = "equipment.work_order_timeout_scan"


async def run_maintenance_plan_generation() -> None:
    """扫描到期的维护计划并自动生成工单（每次执行热读模块开关）。"""
    from app.shared.config_reader import get_module_setting_bool

    enabled = await get_module_setting_bool("equipment", "MAINTENANCE_PLAN_AUTO_ENABLED", True)
    if not enabled:
        logger.debug("维护计划自动生成已关闭，跳过本轮", extra={"biz_module": MODULE})
        return

    try:
        async with async_session_factory() as db:
            from app.modules.equipment.service.maintenance_plan import (
                generate_due_work_orders,
            )

            created_count, skipped_count = await generate_due_work_orders(db)
            await db.commit()

            logger.info(
                "维护计划自动生成完成: 创建 %d 个工单, 跳过 %d 个计划",
                created_count,
                skipped_count,
                extra={"biz_module": MODULE, "created_count": created_count, "skipped_count": skipped_count},
            )
    except Exception:
        logger.exception("维护计划自动生成任务异常", extra={"biz_module": MODULE})


async def scan_timeout_work_orders() -> None:
    """扫描超时未接单的工单并发送飞书超时通知。"""
    from app.modules.equipment.models.work_order import WorkOrder
    from app.platform.integrations.feishu.contact import get_department_leader
    from app.platform.integrations.feishu.message import send_timeout_notification
    from app.shared.module_settings import get_setting

    dept_id = (await get_setting("equipment", "FEISHU_DEPT_ID", "")).strip()
    if not dept_id:
        return

    async with async_session_factory() as db:
        try:
            from app.modules.equipment.service.maintenance_config import (
                get_claim_timeout_config,
            )

            config = await get_claim_timeout_config(db)
            result = await db.execute(
                select(WorkOrder).where(
                    WorkOrder.status == "待处理",
                    WorkOrder.is_deleted == False,  # noqa: E712
                )
            )
            pending_orders = result.scalars().all()

            now = datetime.now(UTC)
            priority_map = {
                "紧急": "emergency",
                "高": "high",
                "中": "medium",
                "低": "low",
            }
            for order in pending_orders:
                attr = priority_map.get(order.priority, "medium")
                timeout_minutes = getattr(config, attr, 60)
                elapsed = (now - order.reported_at).total_seconds() / 60
                if elapsed > timeout_minutes:
                    leader = await get_department_leader(dept_id)
                    leader_name = leader.get("name", "主管") if leader else "主管"
                    await send_timeout_notification(
                        order.work_order_no,
                        "设备",
                        leader_name,
                    )
                    logger.info(
                        "Timeout WO %s (%.0f min > %d min)",
                        order.work_order_no,
                        elapsed,
                        timeout_minutes,
                        extra={"biz_module": MODULE, "work_order_no": order.work_order_no},
                    )
        except Exception:
            logger.exception("设备工单超时扫描异常", extra={"biz_module": MODULE})
        finally:
            await db.rollback()


maintenance_plan_task = TaskDefinition(
    name=MAINTENANCE_PLAN_TASK,
    schedule=ScheduleConfig(
        strategy=ScheduleStrategy.CRON,
        expression="5 0 * * *",
        timezone="Asia/Shanghai",
    ),
    coro=run_maintenance_plan_generation,
    module=MODULE,
    timeout_seconds=300,
)

timeout_scan_task = TaskDefinition(
    name=TIMEOUT_SCAN_TASK,
    schedule=ScheduleConfig(
        strategy=ScheduleStrategy.INTERVAL,
        interval_seconds=60,
        timezone="Asia/Shanghai",
    ),
    coro=scan_timeout_work_orders,
    module=MODULE,
    timeout_seconds=55,
)


def register() -> None:
    """注册设备模块定时任务到统一调度引擎（幂等）。"""
    for task in (maintenance_plan_task, timeout_scan_task):
        if task.name not in scheduler_registry.tasks:
            scheduler_registry.register_task(task)
    logger.info("equipment scheduler tasks registered", extra={"biz_module": MODULE})
