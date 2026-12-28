"""产量记录飞书推送失败自动重试定时任务。

推送失败时 ``push_to_feishu`` 会把记录标记为 ``sync_status='failed'`` 并累计
``sync_retry_count``；本任务每 5 分钟扫描这些记录，按产品分组调用
``sync_push(only_failed=True)`` 自动重推（``backend/AGENTS.md``「降级策略」）。

达到 ``MAX_SYNC_RETRIES`` 次的记录不再自动重试（避免无限重试），保留 failed
状态等待人工推送；失败标记与重试次数由 ``ProductSyncService`` 维护。

任务注册幂等，``main.py`` lifespan 里 try/except 调用。
"""

from __future__ import annotations

import logging
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory
from app.modules.production.product.feishu.sync import MAX_SYNC_RETRIES
from app.modules.production.product.sync_config_service import ProductSyncConfigService
from app.platform.scheduler import ScheduleConfig, ScheduleStrategy, TaskDefinition
from app.platform.scheduler.registry import scheduler_registry

logger = logging.getLogger(__name__)

MODULE = "production"
RETRY_TASK = "production.product_sync_retry_failed"
RETRY_INTERVAL_SECONDS = 300


async def _retry_for_product(session: AsyncSession, product_id: UUID) -> None:
    try:
        config = await ProductSyncConfigService(session).get_config(product_id)
        if not config:
            logger.warning(
                "失败推送记录所属产品未配置同步，跳过自动重试",
                extra={"biz_module": MODULE, "product_id": str(product_id)},
            )
            return
        result = await ProductSyncConfigService(session).sync_push(product_id, only_failed=True)
        logger.info(
            "飞书推送失败记录自动重试完成",
            extra={
                "biz_module": MODULE,
                "product_id": str(product_id),
                "imported": result.imported,
                "updated": result.updated,
                "error_count": len(result.errors),
            },
        )
    except Exception:
        logger.exception(
            "飞书推送失败记录自动重试出错",
            extra={"biz_module": MODULE, "product_id": str(product_id)},
        )


async def retry_failed_pushes() -> None:
    """扫描 sync_status='failed' 且未超重试上限的记录并按产品重推。"""
    try:
        async with async_session_factory() as session:
            result = await session.execute(
                text("""
                    SELECT DISTINCT product_id
                    FROM production.product_outputs
                    WHERE is_deleted = false
                    AND sync_status = 'failed'
                    AND sync_retry_count < :max_retries
                """),
                {"max_retries": MAX_SYNC_RETRIES},
            )
            rows = result.fetchall()
            product_ids = [row[0] for row in rows if row[0] is not None]
            skipped = sum(1 for row in rows if row[0] is None)
            if skipped:
                logger.warning(
                    "存在未关联产品的失败推送记录，无法自动重试",
                    extra={"biz_module": MODULE, "count": skipped},
                )
            if not product_ids:
                return

            for product_id in product_ids:
                await _retry_for_product(session, product_id)
    except Exception:
        logger.exception("飞书推送失败记录自动重试任务异常", extra={"biz_module": MODULE})


retry_failed_sync_task = TaskDefinition(
    name=RETRY_TASK,
    schedule=ScheduleConfig(
        strategy=ScheduleStrategy.INTERVAL,
        interval_seconds=RETRY_INTERVAL_SECONDS,
        timezone="Asia/Shanghai",
    ),
    coro=retry_failed_pushes,
    module=MODULE,
    timeout_seconds=600,
)


def register() -> None:
    """注册产量记录推送失败自动重试任务；重复调用安全。"""
    if retry_failed_sync_task.name in scheduler_registry.tasks:
        return
    scheduler_registry.register_task(retry_failed_sync_task)
    logger.info("production product sync retry scheduler registered")
