"""请求态审计上下文。

中间件在请求进入时把「来源页面 / 接口 / IP」写入 ContextVar，业务层的
``record_audit_log()`` 直接读取并落库，因此 37 处既有审计调用点无需改动。

设计说明：
- 独立模块存放 ContextVar，避免 ``middleware`` 与 ``service`` 相互 import；
- 所有值在写入前统一清洗（剥离控制字符、压缩空白、按列宽截断），
  因为 ``X-Client-Route`` / ``X-Client-Page`` 由前端提供，属于不可信输入；
- 无请求上下文（定时任务、后台 worker、单元测试）时读取结果为 ``None``，
  审计记录对应字段保持 NULL，不抛异常。
"""

from __future__ import annotations

from contextvars import ContextVar, Token
from dataclasses import dataclass

# 与 audit.logs 列宽保持一致，避免超长值触发数据库异常
ROUTE_MAX_LENGTH = 255
PAGE_MAX_LENGTH = 255
PATH_MAX_LENGTH = 512
METHOD_MAX_LENGTH = 16
IP_MAX_LENGTH = 64


@dataclass(frozen=True)
class AuditRequestContext:
    """单次请求的审计来源上下文（全部为可空，缺失即 NULL）。"""

    client_route: str | None = None
    client_page: str | None = None
    method: str | None = None
    path: str | None = None
    ip: str | None = None


_context_var: ContextVar[AuditRequestContext | None] = ContextVar("audit_request_context", default=None)


def sanitize_text(value: str | None, *, limit: int) -> str | None:
    """清洗外部传入的展示文本：剥离控制字符、压缩空白、按列宽截断。"""
    if not value:
        return None
    cleaned = "".join(ch if ch.isprintable() else " " for ch in value)
    cleaned = " ".join(cleaned.split())
    if not cleaned:
        return None
    return cleaned[:limit]


def set_audit_context(ctx: AuditRequestContext) -> Token[AuditRequestContext | None]:
    """写入当前请求上下文，返回 token 供 ``reset_audit_context`` 复位。"""
    return _context_var.set(ctx)


def get_audit_context() -> AuditRequestContext | None:
    """读取当前请求上下文；无请求上下文时返回 None。"""
    return _context_var.get()


def reset_audit_context(token: Token[AuditRequestContext | None]) -> None:
    """复位上下文，防止协程复用时串请求。"""
    _context_var.reset(token)
