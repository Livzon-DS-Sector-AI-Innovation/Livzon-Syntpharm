import json
import logging
import time
import uuid
from urllib.parse import unquote

from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.responses import Response

from app.core.logging_config import request_id_var
from app.platform.audit.access_models import EVENT_DOWNLOAD
from app.platform.audit.access_service import classify_download_request, record_access_event_best_effort
from app.platform.audit.context import (
    METHOD_MAX_LENGTH,
    PAGE_MAX_LENGTH,
    PATH_MAX_LENGTH,
    ROUTE_MAX_LENGTH,
    AuditRequestContext,
    reset_audit_context,
    sanitize_text,
    set_audit_context,
)
from app.platform.audit.request_meta import client_ip, module_path_of, resolve_user_id

logger = logging.getLogger(__name__)

CLIENT_ROUTE_HEADER = "x-client-route"
CLIENT_PAGE_HEADER = "x-client-page"


def _decode_client_header(request: Request, name: str, *, limit: int) -> str | None:
    """读取前端透传的来源头（可能经过 URL 编码，中文需 unquote 后入库）。"""
    raw = request.headers.get(name)
    if not raw:
        return None
    return sanitize_text(unquote(raw), limit=limit)


class AuditMiddleware(BaseHTTPMiddleware):
    """Attach request IDs and emit request audit records.

    Phase 1 writes structured logs. Phase 2 additionally publishes the request
    origin (frontend route / menu label / interface / ip) through a ContextVar so
    service-level audit records can carry "which page did this happen on".
    """

    async def dispatch(
        self,
        request: Request,
        call_next: RequestResponseEndpoint,
    ) -> Response:
        request_id = str(uuid.uuid4())
        start_time = time.monotonic()
        request.state.request_id = request_id
        request_id_var.set(request_id)  # 注入 ContextVar，所有日志自动携带

        client_route = _decode_client_header(request, CLIENT_ROUTE_HEADER, limit=ROUTE_MAX_LENGTH)
        # 只接受站内前端路由；伪造的绝对 URL 一律丢弃，仅用于展示与筛选，不参与鉴权
        if client_route and not client_route.startswith("/"):
            client_route = None

        client_page = _decode_client_header(request, CLIENT_PAGE_HEADER, limit=PAGE_MAX_LENGTH)
        context_token = set_audit_context(
            AuditRequestContext(
                client_route=client_route,
                client_page=client_page,
                method=sanitize_text(request.method, limit=METHOD_MAX_LENGTH),
                path=sanitize_text(request.url.path, limit=PATH_MAX_LENGTH),
                ip=client_ip(request),
            )
        )
        try:
            response = await call_next(request)
        finally:
            reset_audit_context(context_token)

        duration_ms = round((time.monotonic() - start_time) * 1000)

        audit_entry = {
            "request_id": request_id,
            "method": request.method,
            "path": request.url.path,
            "query": str(request.query_params),
            "status_code": response.status_code,
            "duration_ms": duration_ms,
            "ip": client_ip(request),
            "user_agent": request.headers.get("user-agent"),
            "client_route": client_route,
            "client_page": client_page,
        }
        logger.info("audit_request: %s", json.dumps(audit_entry, ensure_ascii=False))
        response.headers["X-Request-ID"] = request_id
        await self._record_download_event(request, response, client_route=client_route, client_page=client_page)
        return response

    async def _record_download_event(
        self,
        request: Request,
        response: Response,
        *,
        client_route: str | None,
        client_page: str | None,
    ) -> None:
        """导出/下载留痕（P1）：前端 40+ 处下载入口全部经后端，这里一次收口。

        任何异常只 warning —— 留痕失败绝不能让下载失败。
        """
        try:
            target = classify_download_request(
                method=request.method,
                path=request.url.path,
                status_code=response.status_code,
                content_disposition=response.headers.get("content-disposition"),
            )
            if target is None:
                return

            await record_access_event_best_effort(
                event_type=EVENT_DOWNLOAD,
                user_id=resolve_user_id(request),
                client_route=client_route,
                page_label=client_page,
                module_path=module_path_of(client_route),
                target=target,
                method=request.method,
                api_path=request.url.path,
                status_code=response.status_code,
                ip_address=client_ip(request),
            )
        except Exception:
            logger.warning(
                "下载事件记录失败（已忽略）",
                exc_info=True,
                extra={"biz_module": "audit", "api_path": request.url.path},
            )
