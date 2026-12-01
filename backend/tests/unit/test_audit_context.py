"""审计来源上下文单元测试（不连数据库）。

覆盖：无上下文降级、上下文补齐、显式传参优先、超长截断、文本清洗。
"""

from __future__ import annotations

from typing import Any, cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException
from app.platform.audit.api import normalize_page_prefix
from app.platform.audit.context import (
    ROUTE_MAX_LENGTH,
    AuditRequestContext,
    reset_audit_context,
    sanitize_text,
    set_audit_context,
)
from app.platform.audit.service import record_audit_log


class _FakeSession:
    """只实现 record_audit_log 用到的 add / flush。"""

    def __init__(self) -> None:
        self.added: list[Any] = []

    def add(self, obj: Any) -> None:
        self.added.append(obj)

    async def flush(self) -> None:
        return None


def _as_session(session: _FakeSession) -> AsyncSession:
    return cast(AsyncSession, session)


async def test_record_without_context_keeps_origin_null() -> None:
    """无请求上下文（定时任务 / 后台 worker）时来源字段保持 NULL，不抛异常。"""
    session = _FakeSession()

    log = await record_audit_log(_as_session(session), action="user.update")

    assert log.client_route is None
    assert log.client_page_label is None
    assert log.method is None
    assert log.ip_address is None
    assert log.request_id is None
    assert session.added == [log]


async def test_record_fills_origin_from_context() -> None:
    """有请求上下文时自动补齐页面来源、接口与 IP。"""
    session = _FakeSession()
    token = set_audit_context(
        AuditRequestContext(
            client_route="/settings/users",
            client_page="系统管理 / 用户管理",
            method="POST",
            path="/api/v1/identity/users",
            ip="10.20.3.51",
        )
    )
    try:
        log = await record_audit_log(_as_session(session), action="user.create")
    finally:
        reset_audit_context(token)

    assert log.client_route == "/settings/users"
    assert log.client_page_label == "系统管理 / 用户管理"
    assert log.method == "POST"
    assert log.path == "/api/v1/identity/users"
    assert log.ip_address == "10.20.3.51"


async def test_explicit_arguments_override_context() -> None:
    """显式传参优先于上下文，保证既有调用方语义不变。"""
    session = _FakeSession()
    token = set_audit_context(
        AuditRequestContext(client_route="/settings/users", client_page="系统管理 / 用户管理", ip="10.0.0.1")
    )
    try:
        log = await record_audit_log(
            _as_session(session),
            action="user.create",
            client_route="/production/batches",
            client_page_label="生产管理 / 批次管理",
            ip_address="10.0.0.9",
        )
    finally:
        reset_audit_context(token)

    assert log.client_route == "/production/batches"
    assert log.client_page_label == "生产管理 / 批次管理"
    assert log.ip_address == "10.0.0.9"


async def test_oversized_route_is_truncated_to_column_width() -> None:
    """超长路由按列宽截断，避免数据库写入异常。"""
    session = _FakeSession()
    token = set_audit_context(AuditRequestContext(client_route="/" + "a" * 400))
    try:
        log = await record_audit_log(_as_session(session), action="user.create")
    finally:
        reset_audit_context(token)

    assert log.client_route is not None
    assert len(log.client_route) == ROUTE_MAX_LENGTH


def test_sanitize_text_strips_control_characters() -> None:
    """不可信 header 中的控制字符与多余空白被清洗。"""
    assert sanitize_text("系统管理\n/\t用户管理", limit=255) == "系统管理 / 用户管理"
    assert sanitize_text("   ", limit=255) is None
    assert sanitize_text(None, limit=255) is None
    assert sanitize_text("abc", limit=2) == "ab"


def test_normalize_page_prefix_accepts_site_paths() -> None:
    """合法板块前缀：去掉末尾斜杠，空值不筛选。"""
    assert normalize_page_prefix(None) is None
    assert normalize_page_prefix("   ") is None
    assert normalize_page_prefix("/settings") == "/settings"
    assert normalize_page_prefix("/settings/") == "/settings"
    assert normalize_page_prefix("/production/pressure") == "/production/pressure"


@pytest.mark.parametrize("raw", ["/", "//", "settings", "/settings%", "/settings_", "/" + "a" * 120])
def test_normalize_page_prefix_rejects_invalid_input(raw: str) -> None:
    """非法前缀（根路径、相对路径、LIKE 通配符、超长）直接 400，不静默忽略。"""
    with pytest.raises(BadRequestException):
        normalize_page_prefix(raw)
