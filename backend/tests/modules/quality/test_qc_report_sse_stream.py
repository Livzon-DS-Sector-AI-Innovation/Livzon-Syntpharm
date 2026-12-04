"""QC 报表导入的 SSE 流协议测试。

覆盖 `_sse_response` 的对外行为（首帧、心跳、数据帧、终止），
不依赖数据库、鉴权与真实文件解析。
"""

from __future__ import annotations

import asyncio
import json
import uuid
from collections.abc import AsyncIterator

import pytest
from fastapi.responses import StreamingResponse

from app.modules.quality.qc_report.api import products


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
