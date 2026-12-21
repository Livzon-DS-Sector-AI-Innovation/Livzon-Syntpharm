"""Warehouse Feishu event handlers."""

import logging
from typing import Any

from app.core.database import async_session_factory
from app.core.events import event_bus
from app.modules.warehouse.service import WarehouseService
from app.platform.integrations.feishu.utils import FEISHU_BITABLE_RECORD_CHANGED_EVENT

logger = logging.getLogger(__name__)
MODULE = "warehouse"
_registered = False


async def handle_bitable_record_changed(
    *,
    file_token: str,
    table_id: str,
    revision: int | None,
    update_time: int | None,
    actions: list[dict[str, str | None]],
) -> None:
    async with async_session_factory() as session:
        service = WarehouseService(session)
        result = await service.handle_feishu_bitable_record_changed(
            file_token=file_token,
            table_id=table_id,
            revision=revision,
            update_time=update_time,
            actions=actions,
        )
        if result.get("matched"):
            logger.info(
                "仓储飞书多维表变更事件已处理",
                extra={
                    "biz_module": MODULE,
                    "table_kind": result.get("table_kind"),
                    "sync_status": result.get("status"),
                },
            )
    await _trigger_inbound_sync(table_id)


async def _trigger_inbound_sync(table_id: str) -> None:
    """入库多维表发生变更时触发一次同步（60 秒去抖，避免批量改表刷爆任务）。"""
    from uuid import UUID

    from app.core.jobs import submit_job_safe
    from app.core.redis import redis_client
    from app.modules.warehouse.inbound_config import load_inbound_sync_config
    from app.modules.warehouse.inbound_sync import sync_inbound_from_feishu

    try:
        config = await load_inbound_sync_config()
        if not config.configured or config.table_id != table_id:
            return
        debounce_key = f"warehouse:inbound:event-sync:{table_id}"
        acquired = await redis_client.set(debounce_key, "1", ex=60, nx=True)
        if not acquired:
            logger.info(
                "inbound sync debounced, skip event trigger",
                extra={"biz_module": MODULE, "table_id": table_id},
            )
            return

        async def _runner(_job_id: UUID) -> dict[str, Any]:
            log_id = await sync_inbound_from_feishu(trigger_type="event")
            return {"log_id": str(log_id)}

        await submit_job_safe("warehouse.feishu-to-inbound-sync", _runner)
    except Exception:  # noqa: BLE001 - 事件副作用失败不得中断主流程
        logger.exception(
            "trigger inbound sync from feishu event failed",
            extra={"biz_module": MODULE, "table_id": table_id},
        )


async def _handle_bitable_record_changed_event(data: Any) -> None:
    if not isinstance(data, dict):
        logger.warning(
            "仓储飞书事件 payload 非法",
            extra={"biz_module": MODULE, "payload_type": type(data).__name__},
        )
        return

    await handle_bitable_record_changed(
        file_token=str(data.get("file_token") or ""),
        table_id=str(data.get("table_id") or ""),
        revision=data.get("revision"),
        update_time=data.get("update_time"),
        actions=data.get("actions") or [],
    )


def register_feishu_event_handlers() -> None:
    global _registered
    if _registered:
        return
    event_bus.subscribe(
        FEISHU_BITABLE_RECORD_CHANGED_EVENT,
        _handle_bitable_record_changed_event,
    )
    _registered = True
