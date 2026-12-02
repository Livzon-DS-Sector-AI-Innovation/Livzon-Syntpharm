import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging_config import request_id_var
from app.platform.audit.context import (
    IP_MAX_LENGTH,
    METHOD_MAX_LENGTH,
    PAGE_MAX_LENGTH,
    PATH_MAX_LENGTH,
    ROUTE_MAX_LENGTH,
    get_audit_context,
    sanitize_text,
)
from app.platform.audit.models import AuditLog


async def record_audit_log(
    db: AsyncSession,
    *,
    action: str,
    user: Any = None,
    user_id: uuid.UUID | None = None,
    request_id: str | None = None,
    resource_type: str | None = None,
    resource_id: uuid.UUID | None = None,
    old_value: dict[str, Any] | None = None,
    new_value: dict[str, Any] | None = None,
    extra: dict[str, Any] | None = None,
    impersonated_by: uuid.UUID | None = None,
    client_route: str | None = None,
    client_page_label: str | None = None,
    method: str | None = None,
    path: str | None = None,
    ip_address: str | None = None,
) -> AuditLog:
    """记录审计日志。

    传入 user 对象时自动提取 user_id 和 _impersonated_by（代理模式）。
    也可直接传 user_id 兼容现有调用方。

    来源信息（页面路由 / 菜单名 / 接口 / IP）默认从当前请求上下文补齐，
    显式传参优先；无请求上下文（定时任务、后台 worker）时对应字段为 NULL。
    """
    if user is not None:
        user_id = user.id
        impersonated_by = getattr(user, "_impersonated_by", None)

    if impersonated_by:
        if extra is None:
            extra = {}
        extra["impersonated_by"] = str(impersonated_by)

    ctx = get_audit_context()
    if ctx is not None:
        client_route = client_route or ctx.client_route
        client_page_label = client_page_label or ctx.client_page
        method = method or ctx.method
        path = path or ctx.path
        ip_address = ip_address or ctx.ip

    if request_id is None:
        # 与请求日志的 request_id 对齐，便于按时间线联查；无请求上下文时该值为 "-"
        current_request_id = request_id_var.get()
        request_id = current_request_id if current_request_id and current_request_id != "-" else None

    audit_log = AuditLog(
        request_id=request_id,
        user_id=user_id,
        method=sanitize_text(method, limit=METHOD_MAX_LENGTH),
        path=sanitize_text(path, limit=PATH_MAX_LENGTH),
        resource_type=resource_type,
        resource_id=resource_id,
        action=action,
        old_value=old_value,
        new_value=new_value,
        ip_address=sanitize_text(ip_address, limit=IP_MAX_LENGTH),
        client_route=sanitize_text(client_route, limit=ROUTE_MAX_LENGTH),
        client_page_label=sanitize_text(client_page_label, limit=PAGE_MAX_LENGTH),
        extra=extra,
    )
    db.add(audit_log)
    await db.flush()
    return audit_log
