"""访问记录写入服务。

四类事件：page_view（页面访问）、download（数据导出/下载）、denied（访问被拒）、
external_link（跳转外部系统）。写入方分为两种：

- 前端上报（page_view / external_link）：走请求会话，正常事务提交；
- 后端钩子（download / denied）：走 ``record_access_event_best_effort`` 独立会话，
  任何异常只记 warning，绝不影响原响应/原异常。

去重与限流只作用于前端上报的 page_view：同用户同路由 5 秒内只留一条，
单用户每分钟最多 60 条；Redis 不可用时降级放行（宁可多记，不可漏记）。
"""

import logging
import re
import time
import uuid
from datetime import UTC, datetime, timedelta
from urllib.parse import unquote

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory
from app.core.redis import redis_client
from app.platform.audit.access_models import (
    ALL_EVENT_TYPES,
    CLIENT_REPORTED_EVENTS,
    EVENT_DENIED,
    EVENT_DOWNLOAD,
    EVENT_PAGE_VIEW,
    AccessEvent,
)
from app.platform.audit.context import get_audit_context, sanitize_text
from app.platform.audit.request_meta import client_ip, module_path_of, resolve_user_id

logger = logging.getLogger(__name__)

PAGE_VIEW_DEDUP_SECONDS = 2
# 离开页面补报停留时长时，回填最近一条未填 duration 的同路由记录的窗口
PAGE_VIEW_COMPLETE_WINDOW_MINUTES = 30
RATE_LIMIT_PER_MINUTE = 60
_RATE_LIMIT_KEY_TTL = 120

_ROUTE_MAX = 255
_LABEL_MAX = 255
_MODULE_MAX = 64
_TARGET_MAX = 512
_API_PATH_MAX = 512
_IP_MAX = 64
_METHOD_MAX = 16

# 下载判定：附件响应，或路径形如 /export、/download（含 /files/{id}/download）
_DOWNLOAD_PATH_PATTERN = re.compile(r"/(export|download)(/|$)")
_FILENAME_STAR_PATTERN = re.compile(r"filename\*=utf-8''([^;]+)", re.IGNORECASE)
_FILENAME_PATTERN = re.compile(r'filename="?([^";]+)"?', re.IGNORECASE)


def _clean(value: str | None, limit: int) -> str | None:
    return sanitize_text(value, limit=limit)


def is_reportable_event(event_type: str) -> bool:
    """前端上报只允许 page_view / external_link；download、denied 由后端产生。"""
    return event_type in CLIENT_REPORTED_EVENTS


def parse_download_filename(content_disposition: str | None) -> str | None:
    """从 Content-Disposition 里取文件名（优先 RFC 5987 的 filename*）。"""
    if not content_disposition:
        return None
    match = _FILENAME_STAR_PATTERN.search(content_disposition)
    if match:
        return unquote(match.group(1).strip())
    match = _FILENAME_PATTERN.search(content_disposition)
    if match:
        return match.group(1).strip()
    return None


def classify_download_request(
    *,
    method: str,
    path: str,
    status_code: int,
    content_disposition: str | None,
) -> str | None:
    """判断该响应是否为「数据导出/下载」，是则返回要落库的 target，否则 None。

    判定条件（同时满足）：
    - GET 且 2xx（失败或被拒的请求不算导出，denied 另有记录）；
    - `Content-Disposition` 含 `attachment`，或路径匹配 `/export`、`/download`。
    """
    if method.upper() not in ("GET", "POST"):
        return None
    if not 200 <= status_code < 300:
        return None

    filename = parse_download_filename(content_disposition)
    is_attachment = bool(content_disposition and "attachment" in content_disposition.lower())
    # GET 允许按路径识别（/export、/download）；POST 只认真正的附件响应，
    # 避免把「POST 拉取 JSON」误记成数据导出。
    is_export_path = method.upper() == "GET" and bool(_DOWNLOAD_PATH_PATTERN.search(path or ""))
    if not (is_attachment or is_export_path):
        return None

    return _clean(filename or path, _TARGET_MAX)


async def is_duplicate_page_view(db: AsyncSession, user_id: uuid.UUID | None, client_route: str | None) -> bool:
    """同用户同路由在 ``PAGE_VIEW_DEDUP_SECONDS`` 内已记录过则视为重复。"""
    if user_id is None or not client_route:
        return False

    cutoff = datetime.now(UTC) - timedelta(seconds=PAGE_VIEW_DEDUP_SECONDS)
    recent_id = (
        await db.execute(
            select(AccessEvent.id)
            .where(
                AccessEvent.user_id == user_id,
                AccessEvent.event_type == EVENT_PAGE_VIEW,
                AccessEvent.client_route == client_route,
                AccessEvent.created_at >= cutoff,
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    return recent_id is not None


async def complete_page_view(
    db: AsyncSession,
    user_id: uuid.UUID,
    client_route: str | None,
    duration_ms: int,
) -> bool:
    """把停留时长回填到最近一条「同用户同路由且尚未填 duration」的记录。

    前端离开页面时补报（keepalive/beacon），不新建记录，避免同一页面出现
    「进入一条 + 离开一条」。返回是否命中并回填。
    """
    if user_id is None or not client_route:
        return False

    cutoff = datetime.now(UTC) - timedelta(minutes=PAGE_VIEW_COMPLETE_WINDOW_MINUTES)
    recent = (
        await db.execute(
            select(AccessEvent)
            .where(
                AccessEvent.user_id == user_id,
                AccessEvent.event_type == EVENT_PAGE_VIEW,
                AccessEvent.client_route == client_route,
                AccessEvent.duration_ms.is_(None),
                AccessEvent.created_at >= cutoff,
            )
            .order_by(AccessEvent.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if recent is None:
        return False

    recent.duration_ms = duration_ms
    await db.flush()
    return True


async def allow_by_rate_limit(user_id: uuid.UUID) -> bool:
    """单用户每分钟上报上限。Redis 异常时降级放行。"""
    key = f"access_event:rate:{user_id}:{int(time.time() // 60)}"
    try:
        count = int(await redis_client.incr(key))
        if count == 1:
            await redis_client.expire(key, _RATE_LIMIT_KEY_TTL)
    except Exception:
        logger.exception("访问记录限流计数失败，降级放行", extra={"biz_module": "audit"})
        return True
    return count <= RATE_LIMIT_PER_MINUTE


def _build_event(
    *,
    event_type: str,
    user_id: uuid.UUID | None,
    client_route: str | None = None,
    page_label: str | None = None,
    module_path: str | None = None,
    referrer_route: str | None = None,
    target: str | None = None,
    method: str | None = None,
    api_path: str | None = None,
    status_code: int | None = None,
    duration_ms: int | None = None,
    ip_address: str | None = None,
) -> AccessEvent:
    if event_type not in ALL_EVENT_TYPES:
        raise ValueError(f"不支持的事件类型：{event_type}")

    return AccessEvent(
        event_type=event_type,
        user_id=user_id,
        client_route=_clean(client_route, _ROUTE_MAX),
        page_label=_clean(page_label, _LABEL_MAX),
        module_path=_clean(module_path, _MODULE_MAX),
        referrer_route=_clean(referrer_route, _ROUTE_MAX),
        target=_clean(target, _TARGET_MAX),
        method=_clean(method, _METHOD_MAX),
        api_path=_clean(api_path, _API_PATH_MAX),
        status_code=status_code,
        duration_ms=duration_ms,
        ip_address=_clean(ip_address, _IP_MAX),
    )


async def record_access_event(
    db: AsyncSession,
    *,
    event_type: str,
    user_id: uuid.UUID | None,
    client_route: str | None = None,
    page_label: str | None = None,
    module_path: str | None = None,
    referrer_route: str | None = None,
    target: str | None = None,
    method: str | None = None,
    api_path: str | None = None,
    status_code: int | None = None,
    duration_ms: int | None = None,
    ip_address: str | None = None,
) -> AccessEvent:
    """在调用方事务内写入一条访问事件（不 commit）。"""
    event = _build_event(
        event_type=event_type,
        user_id=user_id,
        client_route=client_route,
        page_label=page_label,
        module_path=module_path,
        referrer_route=referrer_route,
        target=target,
        method=method,
        api_path=api_path,
        status_code=status_code,
        duration_ms=duration_ms,
        ip_address=ip_address,
    )
    db.add(event)
    await db.flush()
    return event


async def record_access_event_best_effort(
    *,
    event_type: str,
    user_id: uuid.UUID | None,
    client_route: str | None = None,
    page_label: str | None = None,
    module_path: str | None = None,
    referrer_route: str | None = None,
    target: str | None = None,
    method: str | None = None,
    api_path: str | None = None,
    status_code: int | None = None,
    duration_ms: int | None = None,
    ip_address: str | None = None,
) -> None:
    """独立会话写入（中间件 / 权限依赖用）：异常只 warning，绝不影响调用方。

    典型场景：响应已生成、异常即将抛出，用请求 session 写会被回滚，因此必须新开会话。
    """
    from app.shared.module_settings import get_platform_bool_setting

    if not await get_platform_bool_setting("audit", "ACCESS_EVENT_TRACKING_ENABLED", default=True):
        return

    try:
        async with async_session_factory() as session:
            await record_access_event(
                session,
                event_type=event_type,
                user_id=user_id,
                client_route=client_route,
                page_label=page_label,
                module_path=module_path,
                referrer_route=referrer_route,
                target=target,
                method=method,
                api_path=api_path,
                status_code=status_code,
                duration_ms=duration_ms,
                ip_address=ip_address,
            )
            await session.commit()
    except Exception:
        logger.warning(
            "访问记录写入失败（已忽略）",
            exc_info=True,
            extra={"biz_module": "audit", "event_type": event_type},
        )


async def record_denied_access(request: Request) -> None:
    """记录一次「因缺权限被拒绝」的访问（全局 403 异常处理器调用）。

    用独立会话写入：此时请求事务通常已回滚，且 403 必须原样返回给调用方。
    """
    try:
        context = get_audit_context()
        client_route = context.client_route if context else None
        api_path = request.url.path
        await record_access_event_best_effort(
            event_type=EVENT_DENIED,
            user_id=resolve_user_id(request),
            client_route=client_route,
            page_label=context.client_page if context else None,
            module_path=module_path_of(client_route),
            target=api_path,
            method=request.method,
            api_path=api_path,
            status_code=403,
            ip_address=client_ip(request),
        )
    except Exception:
        logger.warning(
            "拒绝访问事件记录失败（已忽略）",
            exc_info=True,
            extra={"biz_module": "audit", "api_path": request.url.path},
        )


__all__ = [
    "EVENT_DENIED",
    "EVENT_DOWNLOAD",
    "EVENT_PAGE_VIEW",
    "PAGE_VIEW_DEDUP_SECONDS",
    "RATE_LIMIT_PER_MINUTE",
    "allow_by_rate_limit",
    "PAGE_VIEW_COMPLETE_WINDOW_MINUTES",
    "classify_download_request",
    "complete_page_view",
    "is_duplicate_page_view",
    "is_reportable_event",
    "parse_download_filename",
    "record_access_event",
    "record_access_event_best_effort",
    "record_denied_access",
]
