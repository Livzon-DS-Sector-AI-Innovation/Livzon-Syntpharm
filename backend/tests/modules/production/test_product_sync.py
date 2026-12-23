"""产品产量飞书同步：异步任务受理、错误透出与重试语义。

修复前的问题：
1. pull/push/sync/preview-* 端点用 ``ProductSyncConfigApiResponse``（data 要求同步配置
   的 8 个字段）包装 ``SyncResult``/``PreviewPullResponse``，必然触发 pydantic 校验失败
   → HTTP 500，前端只看到「拉取失败」。
2. ``ProductBitableClient.list_records`` 遇到飞书返回非 0 只打日志并返回空列表，
   权限不足（91403 Forbidden）被伪装成「新增 0 条、失败 0 条」。
3. 同步动作超过 HTTP 5 秒预算，改为 ``app/core/jobs.py`` 异步任务 + 轮询端点。
"""

from __future__ import annotations

import asyncio
import uuid
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock

import httpx
import pytest

from app.core.exceptions import NotFoundException
from app.core.job_models import BackgroundJob
from app.modules.production.product import sync_config_api
from app.modules.production.product.feishu import bitable as bitable_module
from app.modules.production.product.feishu.bitable import ProductBitableClient, _extract_date, _to_ms_timestamp
from app.modules.production.product.feishu.sync import ProductSyncService
from app.modules.production.product.sync_config_schemas import SyncResult
from app.modules.production.product.sync_config_service import ProductSyncConfigService


def _feishu_response(payload: dict[str, Any]) -> httpx.Response:
    return httpx.Response(
        200,
        json=payload,
        request=httpx.Request("GET", "https://example.invalid"),
    )


def _sync_config() -> SimpleNamespace:
    return SimpleNamespace(id=uuid.uuid4(), app_token="app", table_id="tbl", field_mapping=None)


async def test_pull_submits_async_job(monkeypatch: pytest.MonkeyPatch) -> None:
    """拉取接口改为异步任务：校验配置后提交任务并返回 job_id。"""
    monkeypatch.setattr(ProductSyncConfigService, "get_config", AsyncMock(return_value=_sync_config()))
    fake_job_id = uuid.uuid4()
    submitted: dict[str, Any] = {}

    async def fake_submit_job(name: str, runner: Any) -> uuid.UUID:
        submitted["name"] = name
        return fake_job_id

    monkeypatch.setattr(sync_config_api, "submit_job", fake_submit_job)

    response = await sync_config_api.pull_from_feishu(
        product_id=uuid.uuid4(),
        current_user=object(),  # type: ignore[arg-type]
        ctx=None,  # type: ignore[arg-type]
        db=None,  # type: ignore[arg-type]
    )

    assert response.code == 200
    assert response.data is not None
    assert response.data.job_id == str(fake_job_id)
    assert submitted["name"] == "production.product-sync.pull"


async def test_pull_without_config_raises_404(monkeypatch: pytest.MonkeyPatch) -> None:
    """未配置同步时抛 404（业务异常走 app/core/exceptions.py，不再 HTTP 200 + 业务 code）。"""
    monkeypatch.setattr(ProductSyncConfigService, "get_config", AsyncMock(return_value=None))

    with pytest.raises(NotFoundException):
        await sync_config_api.pull_from_feishu(
            product_id=uuid.uuid4(),
            current_user=object(),  # type: ignore[arg-type]
            ctx=None,  # type: ignore[arg-type]
            db=None,  # type: ignore[arg-type]
        )


async def test_guarded_surfaces_runtime_error_message() -> None:
    """后台任务失败时把可读原因原样抛给任务记录（轮询方能看到）。"""

    async def _action(_session: Any) -> dict[str, Any]:
        raise RuntimeError("飞书多维表格访问被拒绝（Forbidden）")

    with pytest.raises(RuntimeError, match="Forbidden"):
        await sync_config_api._guarded("拉取", uuid.uuid4(), _action)


def test_build_job_state_parses_done_result() -> None:
    """轮询状态从持久化任务行解析出类型化同步结果。"""
    job = BackgroundJob(
        name="production.product-sync.pull",
        state="done",
        result={
            "result": {
                "imported": 2,
                "updated": 1,
                "skipped": 0,
                "errors": [],
                "message": "拉取完成：新增 2 条，更新 1 条，失败 0 条",
            }
        },
        error=None,
    )

    state = sync_config_api._build_job_state(job, SyncResult)

    assert state.status == "done"
    assert state.result is not None
    assert state.result.imported == 2
    assert state.result.message == "拉取完成：新增 2 条，更新 1 条，失败 0 条"


async def test_list_records_raises_on_forbidden(monkeypatch: pytest.MonkeyPatch) -> None:
    """飞书返回非 0 时抛出带原因的错误，不能静默返回空列表。"""

    async def fake_token() -> str:
        return "tenant-token"

    async def fake_request(self: Any, method: str, url: str, **kwargs: Any) -> httpx.Response:
        return _feishu_response({"code": 91403, "msg": "Forbidden", "data": {}})

    monkeypatch.setattr(bitable_module, "get_production_tenant_token", fake_token)
    monkeypatch.setattr(httpx.AsyncClient, "request", fake_request)

    client = ProductBitableClient("app_token", "table_id")

    with pytest.raises(RuntimeError, match="Forbidden"):
        await client.list_records()


async def test_idempotent_request_retries_with_backoff(monkeypatch: pytest.MonkeyPatch) -> None:
    """幂等请求（PUT）传输失败按 3 次重试，随后原样抛出带原因的错误。"""
    calls: list[int] = []

    async def fake_token() -> str:
        return "tenant-token"

    async def fake_request(self: Any, method: str, url: str, **kwargs: Any) -> httpx.Response:
        calls.append(1)
        raise httpx.ConnectError("boom")

    async def fake_sleep(_seconds: float) -> None:
        return None

    monkeypatch.setattr(bitable_module, "get_production_tenant_token", fake_token)
    monkeypatch.setattr(httpx.AsyncClient, "request", fake_request)
    monkeypatch.setattr(asyncio, "sleep", fake_sleep)

    client = ProductBitableClient("app_token", "table_id")

    with pytest.raises(RuntimeError, match="飞书多维表格请求失败"):
        await client.update_record("rec1", {"字段": "值"})
    assert len(calls) == 3


async def test_create_record_does_not_retry_after_send(monkeypatch: pytest.MonkeyPatch) -> None:
    """创建记录非幂等：请求可能已送达服务端（ReadTimeout）时不重试，避免重复写入。"""
    calls: list[int] = []

    async def fake_token() -> str:
        return "tenant-token"

    async def fake_request(self: Any, method: str, url: str, **kwargs: Any) -> httpx.Response:
        calls.append(1)
        raise httpx.ReadTimeout("slow")

    monkeypatch.setattr(bitable_module, "get_production_tenant_token", fake_token)
    monkeypatch.setattr(httpx.AsyncClient, "request", fake_request)

    client = ProductBitableClient("app_token", "table_id")

    with pytest.raises(RuntimeError, match="飞书多维表格请求失败"):
        await client.create_record({"字段": "值"})
    assert len(calls) == 1


def test_default_field_mapping_parses_real_bitable_record() -> None:
    """默认映射必须对上多维表格真实列名（含全角括号），否则整表记录都被跳过。"""
    service = ProductSyncService(
        db=None,  # type: ignore[arg-type]
        app_token="Gw6ibfBOKahEjpsVYzRcRzmvnYa",
        table_id="tblWhHGHYdyNOWtt",
    )
    record_fields = {
        "产品名称（产品）": "头孢他啶盐酸盐",
        "单位（计量单位）": "KG",
        "备注（说明）": None,
        "批号（批次编号）": "TDC12612007",
        "生产日期（生产开始日）": 1796140800000,
        "结束日期（完工日）": 1796227200000,
        "车间（生产车间）": "201车间",
        "重量（产出量）": "161",
    }

    data = service._extract_record_data(record_fields)

    assert data["workshop"] == "201车间"
    assert data["product_name"] == "头孢他啶盐酸盐"
    assert data["batch_no"] == "TDC12612007"
    assert data["production_date"] == "2026-12-02"
    assert data["end_date"] == "2026-12-03"
    assert data["weight"] == 161.0
    assert data["unit"] == "KG"


def test_short_field_mapping_still_works() -> None:
    """旧版/简写映射（车间）也能匹配到 车间（生产车间）。"""
    service = ProductSyncService(
        db=None,  # type: ignore[arg-type]
        app_token="app",
        table_id="tbl",
        field_mapping={"workshop": "车间", "product_name": "产品名称", "batch_no": "批号"},
    )

    data = service._extract_record_data(
        {"车间（生产车间）": "201车间", "产品名称（产品）": "头孢他啶盐酸盐", "批号（批次编号）": "B1"}
    )

    assert data["workshop"] == "201车间"
    assert data["product_name"] == "头孢他啶盐酸盐"
    assert data["batch_no"] == "B1"


def test_date_timestamp_roundtrip_uses_shanghai_timezone() -> None:
    """飞书日期单元格是东八区零点毫秒值，按 UTC 读数会早一天。"""
    assert _extract_date(1796140800000) == "2026-12-02"
    assert _to_ms_timestamp("2026-12-02") == 1796140800000
