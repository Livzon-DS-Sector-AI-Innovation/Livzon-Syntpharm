"""请求元信息提取（中间件 / 访问记录服务 / 接口层共用）。

单独成模块是为了打破循环依赖：middleware 与 access_service 都需要
「取真实 IP / 解析当前用户 / 推导板块前缀」，但两者互相不能 import。
"""

import uuid

import jwt
from fastapi import Request

from app.core.config import get_settings
from app.platform.audit.context import IP_MAX_LENGTH, sanitize_text


def client_ip(request: Request) -> str | None:
    """取真实客户端 IP。

    浏览器请求先到 Next.js（`src/proxy.ts` 转发 `/api/v1/*`），后端看到的
    `request.client.host` 往往是前端容器地址，因此优先取代理透传的
    X-Forwarded-For 第一跳，其次 X-Real-IP，最后退回直连地址。
    """
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first = forwarded.split(",")[0].strip()
        if first:
            return sanitize_text(first, limit=IP_MAX_LENGTH)
    real_ip = request.headers.get("x-real-ip")
    if real_ip and real_ip.strip():
        return sanitize_text(real_ip, limit=IP_MAX_LENGTH)
    if request.client:
        return sanitize_text(request.client.host, limit=IP_MAX_LENGTH)
    return None


def resolve_user_id(request: Request) -> uuid.UUID | None:
    """从 Bearer / auth_token cookie 解析当前用户。

    中间件与异常处理器拿不到依赖注入的 User（`request.state` 未保存），
    这里只做一次轻量 JWT 解析；解析失败一律返回 None，不影响响应。
    """
    token = None
    auth = request.headers.get("authorization", "")
    if auth.startswith("Bearer "):
        token = auth.removeprefix("Bearer ").strip()
    if not token:
        token = request.cookies.get("auth_token")
    if not token:
        return None

    try:
        payload = jwt.decode(token, get_settings().SECRET_KEY, algorithms=["HS256"])
    except jwt.InvalidTokenError:
        return None

    try:
        return uuid.UUID(str(payload.get("sub")))
    except (TypeError, ValueError):
        return None


def module_path_of(client_route: str | None) -> str | None:
    """从页面路由推导板块前缀：/production/batches → /production。"""
    if not client_route:
        return None
    segments = [part for part in client_route.split("/") if part]
    if not segments:
        return None
    return f"/{segments[0]}"
