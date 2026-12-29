"""Environment module Feishu WS client, group message collector, and Bitable bidirectional sync."""

from __future__ import annotations

import asyncio
import json
import logging
import ssl
import time
from datetime import UTC, datetime
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
import websockets

from app.core.config import get_settings
from app.core.redis import redis_client
from app.platform.integrations.feishu.bitable import BitableClient
from app.platform.integrations.feishu.utils import OPEN_API_BASE_URL

logger = logging.getLogger(__name__)

_WS_ENDPOINT_URL = "https://open.feishu.cn/callback/ws/endpoint"
_TENANT_TOKEN_URL = f"{OPEN_API_BASE_URL}/auth/v3/tenant_access_token/internal"
_ECHO_PREFIX = "env:bitable:echo:"
_ECHO_TTL_SECONDS = 30
_DEDUP_PREFIX = "env:feishu:msg:"
_DEDUP_TTL_SECONDS = 300

_stop: asyncio.Event | None = None
_ws_task: asyncio.Task[None] | None = None
_ws_connected: bool = False
_ping_interval: int = 120


class EnvFeishuAuth:
    """Independent tenant access token cache for environment Feishu app."""

    _token: str | None = None
    _expire_at: float = 0.0

    def __init__(self, app_id: str, app_secret: str) -> None:
        self._app_id = app_id
        self._app_secret = app_secret

    async def get_token(self) -> str:
        now = time.monotonic()
        if EnvFeishuAuth._token and now < EnvFeishuAuth._expire_at:
            return EnvFeishuAuth._token
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                _TENANT_TOKEN_URL,
                json={"app_id": self._app_id, "app_secret": self._app_secret},
            )
            resp.raise_for_status()
            body = resp.json()
        if body.get("code") != 0:
            raise RuntimeError(f"获取环保飞书 token 失败: code={body.get('code')} msg={body.get('msg')}")
        token = str(body.get("tenant_access_token") or "")
        expire = int(body.get("expire") or 7200)
        EnvFeishuAuth._token = token
        EnvFeishuAuth._expire_at = now + max(expire - 120, 60)
        return token


def is_env_ws_connected() -> bool:
    return _ws_connected


def get_env_feishu_auth() -> EnvFeishuAuth:
    cfg = get_settings().feishu.environment.credentials
    return EnvFeishuAuth(app_id=cfg.app_id, app_secret=cfg.app_secret)


def is_env_feishu_configured() -> bool:
    cfg = get_settings().feishu.environment
    return bool(cfg.credentials.app_id and cfg.credentials.app_secret)


def get_env_bitable_client() -> BitableClient | None:
    cfg = get_settings().feishu.environment
    if not (cfg.credentials.app_id and cfg.credentials.app_secret and cfg.waste_bitable_app_token):
        return None
    # BitableClient accepts any auth object implementing async get_token()
    return BitableClient(auth=get_env_feishu_auth(), app_token=cfg.waste_bitable_app_token)  # type: ignore[arg-type]


async def mark_bitable_echo(feishu_record_id: str) -> None:
    """Set short Redis marker so callbacks caused by our own writes do not loop."""
    if not feishu_record_id:
        return
    try:
        await redis_client.set(f"{_ECHO_PREFIX}{feishu_record_id}", "1", ex=_ECHO_TTL_SECONDS)
    except Exception:  # noqa: BLE001 — Redis 抖动不得阻塞主写入
        logger.warning("Failed to mark bitable echo key", extra={"biz_module": "environment"})


async def is_bitable_echo(feishu_record_id: str) -> bool:
    if not feishu_record_id:
        return False
    try:
        val = await redis_client.get(f"{_ECHO_PREFIX}{feishu_record_id}")
        return bool(val)
    except Exception:  # noqa: BLE001
        return False


def build_waste_bitable_fields(record: Any) -> dict[str, Any]:
    """Map HazardousWasteRecord ORM object to Feishu Bitable fields."""
    inbound_ms = int(
        datetime(record.inbound_date.year, record.inbound_date.month, record.inbound_date.day, tzinfo=UTC).timestamp()
        * 1000
    )
    status_label = {"pending": "待确认", "confirmed": "已确认", "voided": "已作废"}.get(record.status, record.status)
    source_label = "自动识别" if record.source == "auto" else "人工补录"
    fields: dict[str, Any] = {
        "日期": inbound_ms,
        "车间": record.workshop_name or "",
        "危废名称": record.standard_waste_name or record.raw_waste_name or "",
        "入库重量(kg)": float(record.weight_kg) if record.weight_kg is not None else None,
        "信息来源": source_label,
        "状态": status_label,
        "群消息原文": record.raw_message or "",
        "备注": record.remark or "",
        "平台记录ID": str(record.id),
    }
    return {k: v for k, v in fields.items() if v is not None}


async def push_waste_record_to_bitable(record: Any) -> tuple[bool, str | None, str | None]:
    """Push a local waste record to Feishu Bitable (create or update).

    Returns (ok, feishu_record_id, error_message).
    """
    cfg = get_settings().feishu.environment
    client = get_env_bitable_client()
    if client is None or not cfg.waste_bitable_table_id:
        return False, record.feishu_record_id, "未配置环保多维表格"

    fields = build_waste_bitable_fields(record)
    try:
        if record.feishu_record_id:
            await mark_bitable_echo(record.feishu_record_id)
            await client.update_record(cfg.waste_bitable_table_id, record.feishu_record_id, fields)
            return True, record.feishu_record_id, None
        created = await client.create_record(cfg.waste_bitable_table_id, fields)
        new_id = str(created.get("record_id") or "")
        if new_id:
            await mark_bitable_echo(new_id)
        return bool(new_id), new_id or None, None if new_id else "多维表格未返回 record_id"
    except Exception as exc:  # noqa: BLE001 — 外部调用失败降级记录状态
        logger.warning(
            "push waste record to bitable failed",
            extra={"biz_module": "environment", "error_type": type(exc).__name__},
        )
        return False, record.feishu_record_id, str(exc)[:500]


async def fetch_recent_waste_group_messages(limit: int = 50) -> list[dict[str, Any]]:
    """Fetch recent text messages from configured hazardous waste Feishu group chat."""
    cfg = get_settings().feishu.environment
    if not (cfg.credentials.app_id and cfg.credentials.app_secret and cfg.waste_chat_id):
        return []
    auth = get_env_feishu_auth()
    token = await auth.get_token()
    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.get(
            f"{OPEN_API_BASE_URL}/im/v1/messages",
            headers={"Authorization": f"Bearer {token}"},
            params={
                "container_id_type": "chat",
                "container_id": cfg.waste_chat_id,
                "sort_type": "ByCreateTimeDesc",
                "page_size": min(max(limit, 1), 50),
            },
        )
        resp.raise_for_status()
        body = resp.json()
    if body.get("code") != 0:
        raise RuntimeError(f"拉取危废群消息失败: code={body.get('code')} msg={body.get('msg')}")
    items = body.get("data", {}).get("items", []) or []
    return list(items)


async def fetch_all_waste_bitable_records() -> list[dict[str, Any]]:
    """Fetch records from configured hazardous waste Feishu Bitable."""
    cfg = get_settings().feishu.environment
    client = get_env_bitable_client()
    if client is None or not cfg.waste_bitable_table_id:
        return []
    return await client.search_records(cfg.waste_bitable_table_id, page_size=500)


async def _handle_ws_event(event: dict[str, Any]) -> None:
    from app.core.database import async_session_factory
    from app.modules.environment.service import EnvironmentService

    header = event.get("header", {})
    event_type = str(header.get("event_type") or event.get("type") or "")
    event_data = event.get("event", event)
    cfg = get_settings().feishu.environment

    if event_type == "im.message.receive_v1":
        msg = event_data.get("message", {}) or {}
        if cfg.waste_chat_id and msg.get("chat_id") != cfg.waste_chat_id:
            return
        msg_id = str(msg.get("message_id") or "")
        msg_type = str(msg.get("message_type") or "")
        if not msg_id or msg_type != "text":
            return
        try:
            is_new = await redis_client.set(f"{_DEDUP_PREFIX}{msg_id}", "1", ex=_DEDUP_TTL_SECONDS, nx=True)
            if not is_new:
                return
        except Exception:  # noqa: BLE001
            pass
        try:
            content_obj = json.loads(msg.get("content") or "{}")
            text = str(content_obj.get("text") or "").strip()
        except (json.JSONDecodeError, TypeError):
            return
        if not text:
            return
        async with async_session_factory() as session:
            service = EnvironmentService(session)
            await service.ingest_waste_group_message(message_id=msg_id, raw_text=text)
        return

    if event_type == "drive.file.bitable_record_changed_v1":
        file_token = str(event_data.get("file_token") or "")
        table_id = str(event_data.get("table_id") or "")
        if cfg.waste_bitable_app_token and file_token != cfg.waste_bitable_app_token:
            return
        if cfg.waste_bitable_table_id and table_id != cfg.waste_bitable_table_id:
            return
        actions = event_data.get("action_list") or []
        deleted_ids: list[str] = []
        changed_ids: list[str] = []
        for action in actions:
            rec_id = str(action.get("record_id") or "")
            act = str(action.get("action") or "")
            if not rec_id:
                continue
            if await is_bitable_echo(rec_id):
                continue
            if "deleted" in act:
                deleted_ids.append(rec_id)
            else:
                changed_ids.append(rec_id)
        async with async_session_factory() as session:
            service = EnvironmentService(session)
            if deleted_ids:
                await service.mark_waste_bitable_deleted(deleted_ids)
            if changed_ids:
                await service.pull_waste_bitable_updates(target_record_ids=set(changed_ids))


async def _get_ws_url_and_config() -> tuple[str | None, int]:
    cfg = get_settings().feishu.environment.credentials
    if not (cfg.app_id and cfg.app_secret):
        return None, 0
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            _WS_ENDPOINT_URL,
            json={"AppID": cfg.app_id, "AppSecret": cfg.app_secret},
        )
        if resp.status_code != 200:
            return None, 0
        body = resp.json()
        if body.get("code") != 0:
            logger.error("环境模块获取飞书 WS URL 失败: code=%s msg=%s", body.get("code"), body.get("msg"))
            return None, 0
        url = str(body.get("data", {}).get("URL") or "")
        q = parse_qs(urlparse(url).query)
        service_id = int(q.get("service_id", ["0"])[0] or "0")
        client_config = body.get("data", {}).get("ClientConfig", {})
        global _ping_interval
        if isinstance(client_config, dict) and int(client_config.get("PingInterval", 0) or 0) > 0:
            _ping_interval = int(client_config["PingInterval"])
        return url, service_id


def _build_ping_frame(service_id: int) -> bytes:
    from lark_oapi.ws.const import HEADER_TYPE
    from lark_oapi.ws.enum import FrameType, MessageType
    from lark_oapi.ws.pb.pbbp2_pb2 import Frame

    frame = Frame()
    header = frame.headers.add()
    header.key = HEADER_TYPE
    header.value = MessageType.PING.value
    frame.service = service_id
    frame.method = FrameType.CONTROL.value
    frame.SeqID = 0
    frame.LogID = 0
    return bytes(frame.SerializeToString())


def _build_ack_frame(frame: Any, biz_rt: int) -> bytes:
    from lark_oapi.ws.const import HEADER_BIZ_RT

    header = frame.headers.add()
    header.key = HEADER_BIZ_RT
    header.value = str(biz_rt)
    frame.payload = json.dumps({"code": 200}).encode("utf-8")
    return bytes(frame.SerializeToString())


async def _ping_loop(ws: Any, service_id: int, stop_event: asyncio.Event) -> None:
    while not stop_event.is_set():
        try:
            await ws.send(_build_ping_frame(service_id))
        except Exception:  # noqa: BLE001
            return
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=_ping_interval)
            return
        except TimeoutError:
            continue


async def start_env_ws() -> None:
    """Start environment module Feishu WebSocket listener loop."""
    global _stop, _ws_connected
    settings = get_settings()
    if settings.APP_ENV == "e2e":
        return
    cfg = settings.feishu.environment
    if not cfg.ws_enabled or not is_env_feishu_configured():
        logger.info("环保模块飞书 WS 未启用或凭证未配置，跳过启动")
        return

    _stop = asyncio.Event()
    from lark_oapi.ws.const import HEADER_TYPE
    from lark_oapi.ws.enum import FrameType, MessageType
    from lark_oapi.ws.pb.pbbp2_pb2 import Frame

    logger.info("启动环保模块飞书 WebSocket 长连接")
    ssl_ctx = ssl.create_default_context()
    while not _stop.is_set():
        ping_task: asyncio.Task[None] | None = None
        try:
            ws_url, service_id = await _get_ws_url_and_config()
            if not ws_url:
                await asyncio.sleep(10)
                continue
            async with websockets.connect(ws_url, ssl=ssl_ctx, ping_interval=None) as ws:
                _ws_connected = True
                ping_task = asyncio.create_task(_ping_loop(ws, service_id, _stop))
                async for raw_msg in ws:
                    if _stop.is_set():
                        break
                    if not isinstance(raw_msg, (bytes, bytearray)):
                        continue
                    frame = Frame()
                    frame.ParseFromString(raw_msg)
                    if frame.method != FrameType.DATA.value:
                        continue
                    msg_type = next((h.value for h in frame.headers if h.key == HEADER_TYPE), "")
                    if msg_type == MessageType.EVENT.value and frame.payload:
                        event = json.loads(frame.payload.decode("utf-8"))
                        try:
                            await _handle_ws_event(event)
                        except Exception:
                            logger.exception("环保飞书 WS 事件处理异常")
                    await ws.send(_build_ack_frame(frame, 0))
        except Exception:
            logger.exception("环保飞书 WS 连接异常，10s 后重试")
        finally:
            _ws_connected = False
            if ping_task is not None:
                ping_task.cancel()
        if not _stop.is_set():
            await asyncio.sleep(10)


def stop_env_ws() -> None:
    if _stop is not None:
        _stop.set()
    if _ws_task is not None and not _ws_task.done():
        _ws_task.cancel()
