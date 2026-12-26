"""访问记录单元测试（不连数据库 / 不连 Redis）。

覆盖：事件类型白名单、下载判定（附件 / export 路径 / 非 GET / 非 2xx）、
CSV 表头列数、5 秒去重、限流与降级放行、字段截断、403 记录不影响调用方。
"""

from __future__ import annotations

import uuid
from typing import Any, cast

from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import Request

from app.platform.audit import access_service
from app.platform.audit.access_api import export_access_events
from app.platform.audit.access_service import (
    PAGE_VIEW_DEDUP_SECONDS,
    RATE_LIMIT_PER_MINUTE,
    allow_by_rate_limit,
    classify_download_request,
    is_duplicate_page_view,
    is_reportable_event,
    parse_download_filename,
    record_access_event,
)


class _FakeSession:
    def __init__(self) -> None:
        self.added: list[Any] = []

    def add(self, obj: Any) -> None:
        self.added.append(obj)

    async def flush(self) -> None:
        return None


def _as_session(session: _FakeSession) -> AsyncSession:
    return cast(AsyncSession, session)


class _FakeScalars:
    def __init__(self, rows: list[Any]) -> None:
        self._rows = rows

    def all(self) -> list[Any]:
        return list(self._rows)


class _FakeResult:
    def __init__(self, value: Any, rows: list[Any] | None = None) -> None:
        self._value = value
        self._rows = rows or []

    def scalar_one_or_none(self) -> Any:
        return self._value

    def all(self) -> list[Any]:
        return self._rows

    def scalars(self) -> _FakeScalars:
        return _FakeScalars(self._rows)


class _FakeDb:
    def __init__(self, value: Any = None, rows: list[Any] | None = None) -> None:
        self._value = value
        self._rows = rows

    async def execute(self, stmt: Any) -> _FakeResult:
        return _FakeResult(self._value, self._rows)


class _FakeRedis:
    def __init__(self, fail: bool = False) -> None:
        self.fail = fail
        self.counts: dict[str, int] = {}

    async def incr(self, key: str) -> int:
        if self.fail:
            raise RuntimeError("redis down")
        self.counts[key] = self.counts.get(key, 0) + 1
        return self.counts[key]

    async def expire(self, key: str, ttl: int) -> bool:
        return True


def _make_request(path: str = "/api/v1/quality/deviation", method: str = "GET") -> Request:
    scope: dict[str, Any] = {
        "type": "http",
        "method": method,
        "path": path,
        "query_string": b"",
        "headers": [],
        "client": ("10.20.3.51", 12345),
        "scheme": "http",
        "server": ("testserver", 80),
        "root_path": "",
    }
    return Request(scope)


def test_reportable_event_types() -> None:
    """前端只能上报页面访问与外部跳转；下载与拒绝由后端产生。"""
    assert is_reportable_event("page_view")
    assert is_reportable_event("external_link")
    assert not is_reportable_event("download")
    assert not is_reportable_event("denied")


def test_parse_download_filename() -> None:
    assert parse_download_filename("attachment; filename=report.xlsx") == "report.xlsx"
    assert parse_download_filename("attachment; filename*=utf-8''%E6%8A%A5%E8%A1%A8.xlsx") == "报表.xlsx"
    assert parse_download_filename(None) is None


def test_classify_download_by_attachment() -> None:
    """附件响应即使路径无 export 关键字也判定为下载。"""
    target = classify_download_request(
        method="GET",
        path="/api/v1/research/deliverables/9/file",
        status_code=200,
        content_disposition='attachment; filename="deliverable.docx"',
    )
    assert target == "deliverable.docx"


def test_classify_download_by_path() -> None:
    """导出接口没有 Content-Disposition 时按路径判定。"""
    target = classify_download_request(
        method="GET",
        path="/api/v1/research/export/projects",
        status_code=200,
        content_disposition=None,
    )
    assert target == "/api/v1/research/export/projects"


def test_classify_download_ignores_non_downloads() -> None:
    """非 GET、非 2xx、普通路径都不算下载。"""
    assert (
        classify_download_request(method="POST", path="/api/v1/x/export", status_code=200, content_disposition=None)
        is None
    )
    assert (
        classify_download_request(method="GET", path="/api/v1/x/export", status_code=302, content_disposition=None)
        is None
    )
    assert (
        classify_download_request(method="GET", path="/api/v1/batches", status_code=200, content_disposition=None)
        is None
    )


def test_classify_download_post_requires_attachment() -> None:
    """POST 导出接口只有真正返回附件时才记；POST 拉 JSON 不算导出。"""
    assert (
        classify_download_request(
            method="POST",
            path="/api/v1/hr/ai-exam/export",
            status_code=200,
            content_disposition='attachment; filename="exam.xlsx"',
        )
        == "exam.xlsx"
    )
    assert (
        classify_download_request(
            method="POST",
            path="/api/v1/hr/ai-exam/export",
            status_code=200,
            content_disposition=None,
        )
        is None
    )


async def test_best_effort_skips_when_switch_off(monkeypatch: Any) -> None:
    """采集总开关关闭时不打开数据库会话（一键停采集）。"""

    async def _disabled(*_args: Any, **_kwargs: Any) -> bool:
        return False

    def _boom() -> None:
        raise AssertionError("开关关闭时不应创建数据库会话")

    monkeypatch.setattr("app.shared.module_settings.get_platform_bool_setting", _disabled)
    monkeypatch.setattr(access_service, "async_session_factory", cast(Any, _boom))

    await access_service.record_access_event_best_effort(event_type="download", user_id=uuid.uuid4())


async def test_duplicate_page_view_within_window() -> None:
    """去重窗口内同用户同路由已存在记录 → 判为重复（窗口须小于前端 1.5s 去重之外的正常切换间隔）。"""
    db = _FakeDb(value=uuid.uuid4())
    assert await is_duplicate_page_view(cast(AsyncSession, db), uuid.uuid4(), "/production/batches")
    assert PAGE_VIEW_DEDUP_SECONDS == 2


async def test_duplicate_check_skips_without_route() -> None:
    db = _FakeDb(value=uuid.uuid4())
    assert not await is_duplicate_page_view(cast(AsyncSession, db), uuid.uuid4(), None)
    assert not await is_duplicate_page_view(cast(AsyncSession, db), None, "/production/batches")


async def test_rate_limit_allows_then_blocks(monkeypatch: Any) -> None:
    fake = _FakeRedis()
    monkeypatch.setattr(access_service, "redis_client", fake)
    user_id = uuid.uuid4()

    for _ in range(RATE_LIMIT_PER_MINUTE):
        assert await allow_by_rate_limit(user_id)
    assert not await allow_by_rate_limit(user_id)


async def test_rate_limit_degrades_when_redis_down(monkeypatch: Any) -> None:
    """Redis 不可用时放行（宁可多记，不可漏记）。"""
    monkeypatch.setattr(access_service, "redis_client", _FakeRedis(fail=True))
    assert await allow_by_rate_limit(uuid.uuid4())


async def test_record_truncates_long_fields() -> None:
    session = _FakeSession()
    event = await record_access_event(
        _as_session(session),
        event_type="page_view",
        user_id=uuid.uuid4(),
        client_route="/" + "a" * 400,
        target="x" * 900,
    )
    assert event.client_route is not None and len(event.client_route) == 255
    assert event.target is not None and len(event.target) == 512


async def test_record_denied_access_never_raises(monkeypatch: Any) -> None:
    """403 记录失败不得影响异常返回。"""

    async def _boom(**kwargs: Any) -> None:
        raise RuntimeError("db down")

    monkeypatch.setattr(access_service, "record_access_event_best_effort", _boom)
    await access_service.record_denied_access(_make_request())
    assert True


async def test_export_csv_header_has_twelve_columns() -> None:
    """导出表头固定 12 列。"""
    response = await export_access_events(
        ctx=cast(Any, None),
        db=cast(AsyncSession, _FakeDb(rows=[])),
        user_id=None,
        event_type=None,
        page_prefix=None,
        keyword=None,
        start_time=None,
        end_time=None,
    )
    iterator = cast(Any, response).body_iterator
    body = b"".join([chunk async for chunk in iterator])
    header = body.decode("utf-8-sig").strip().split(",")
    assert len(header) == 12
    assert header[0] == "时间"
    assert header[11] == "IP"
