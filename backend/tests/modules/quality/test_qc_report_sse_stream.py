"""QC 报表导入的 SSE 流协议测试。

两段覆盖：
1. `_sse_response` 的流协议（首帧、心跳、数据帧、终止）；
2. 预览端点的契约（media_type、缓存/缓冲头、done 事件负载、业务错误事件）。

全部用例不依赖数据库、鉴权与真实文件解析。
"""

from __future__ import annotations

import asyncio
import io
import json
import uuid
from collections.abc import AsyncIterator
from types import SimpleNamespace
from typing import Any, cast

import pytest
from fastapi import UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.modules.quality.qc_report.api import products
from app.modules.quality.qc_report.service import import_service


def _make_response(queue: asyncio.Queue[dict[str, object] | None]) -> StreamingResponse:
    return products._sse_response(queue, job_name="preview", job_id=uuid.uuid4())


async def _collect(body: AsyncIterator[bytes]) -> list[bytes]:
    return [chunk async for chunk in body]


async def test_stream_starts_with_connected_frame_then_done() -> None:
    queue: asyncio.Queue[dict[str, object] | None] = asyncio.Queue()
    queue.put_nowait({"stage": "done", "percent": 100, "message": "解析完成", "result": {"batch_count": 1}})
    queue.put_nowait(None)

    chunks = await _collect(_make_response(queue).body_iterator)  # type: ignore[arg-type]

    assert chunks[0] == b": connected\n\n"
    # 中文不转义，保证前端直接可读；事件以空行结尾
    payload = chunks[1].decode()
    assert payload.startswith("data: ")
    assert payload.endswith("\n\n")
    assert json.loads(payload[len("data: ") :])["message"] == "解析完成"
    assert len(chunks) == 2


async def test_stream_emits_ping_while_idle(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(products, "SSE_HEARTBEAT_SECONDS", 0.01)
    queue: asyncio.Queue[dict[str, object] | None] = asyncio.Queue()
    body = _make_response(queue).body_iterator

    assert await body.__anext__() == b": connected\n\n"  # type: ignore[attr-defined]
    # 解析期间队列为空，必须持续输出注释帧保活（否则会被代理按空闲断开）
    assert await body.__anext__() == b": ping\n\n"  # type: ignore[attr-defined]

    await queue.put(None)
    with pytest.raises(StopAsyncIteration):
        await body.__anext__()  # type: ignore[attr-defined]


async def test_stream_stops_on_none_marker() -> None:
    queue: asyncio.Queue[dict[str, object] | None] = asyncio.Queue()
    queue.put_nowait({"stage": "parsing", "percent": 30, "message": "标准表解析完成"})
    queue.put_nowait(None)

    chunks = await _collect(_make_response(queue).body_iterator)  # type: ignore[arg-type]

    assert chunks[0] == b": connected\n\n"
    assert len(chunks) == 2  # 进度帧 + 结束，不会多吐心跳
    assert json.loads(chunks[1].decode()[len("data: ") :])["percent"] == 30


# ── 预览端点契约 ────────────────────────────────────────────


class _StubPreview:
    """预览响应替身：端点只依赖它的 `model_dump`。"""

    def model_dump(self, mode: str = "json") -> dict[str, object]:
        return {"batch_count": 2, "column_count": 3}


def _upload(filename: str) -> UploadFile:
    return UploadFile(file=io.BytesIO(b"stub-bytes"), filename=filename)


async def _call_preview_api(monkeypatch: pytest.MonkeyPatch) -> StreamingResponse:
    """直接调用端点函数，替身掉 submit_job（真实实现在后台跑并吞掉异常）。"""

    async def fake_submit(name: str, runner: Any) -> uuid.UUID:
        job_id = uuid.uuid4()
        try:
            await runner(job_id)
        except Exception:  # noqa: BLE001 — submit_job 真实实现同样记 failed 不外抛
            pass
        return job_id

    monkeypatch.setattr(products, "submit_job", fake_submit)
    return await products.preview_import_api(
        current_user=cast(Any, SimpleNamespace(id=uuid.uuid4(), name="tester")),
        standard_file=_upload("标准表.docx"),
        result_file=_upload("结果表.xlsx"),
        product_id=None,
        manual_mapping=None,
        db=cast(AsyncSession, None),
    )


async def test_preview_api_returns_sse_contract(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(import_service, "preview_import", lambda *args, **kwargs: _StubPreview())

    response = await _call_preview_api(monkeypatch)

    # 端点必须声明为事件流，并禁用中间层缓冲/缓存
    assert response.media_type == "text/event-stream"
    assert response.headers["cache-control"] == "no-cache"
    assert response.headers["x-accel-buffering"] == "no"
    chunks = await _collect(response.body_iterator)  # type: ignore[arg-type]
    assert chunks[0] == b": connected\n\n"
    done = json.loads(chunks[1].decode()[len("data: ") :])
    assert done["stage"] == "done"
    assert done["result"] == {"batch_count": 2, "column_count": 3}


async def test_preview_api_emits_error_event_for_business_error(monkeypatch: pytest.MonkeyPatch) -> None:
    def _boom(*args: object, **kwargs: object) -> None:
        raise AppException(status_code=400, message="结果表解析失败：表头不完整")

    monkeypatch.setattr(import_service, "preview_import", _boom)

    response = await _call_preview_api(monkeypatch)

    chunks = await _collect(response.body_iterator)  # type: ignore[arg-type]
    assert chunks[0] == b": connected\n\n"
    error = json.loads(chunks[1].decode()[len("data: ") :])
    assert error["stage"] == "error"
    # 业务原因原样透传，前端 formatError 才能显示中文原因
    assert error["message"] == "结果表解析失败：表头不完整"
