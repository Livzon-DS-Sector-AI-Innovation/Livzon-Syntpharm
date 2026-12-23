"""产品产量飞书同步：接口响应契约与错误透出。

修复前的问题：
1. pull/push/sync/preview-* 端点用 ``ProductSyncConfigApiResponse``（data 要求同步配置
   的 8 个字段）包装 ``SyncResult``/``PreviewPullResponse``，必然触发 pydantic 校验失败
   → HTTP 500，前端只看到「拉取失败」。
2. ``ProductBitableClient.list_records`` 遇到飞书返回非 0 只打日志并返回空列表，
   权限不足（91403 Forbidden）被伪装成「新增 0 条、失败 0 条」。
"""

from __future__ import annotations

import uuid
from typing import Any
from unittest.mock import AsyncMock

import httpx
import pytest

from app.core.exceptions import AppException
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


async def test_pull_returns_sync_result_envelope(monkeypatch: pytest.MonkeyPatch) -> None:
    """拉取接口按 SyncResult 形状返回，而不是同步配置模型。"""
    result = SyncResult(
        imported=2,
        updated=1,
        skipped=0,
        errors=[],
        message="拉取完成：新增 2 条，更新 1 条，失败 0 条",
    )
    monkeypatch.setattr(
        ProductSyncConfigService,
        "sync_pull",
        AsyncMock(return_value=result),
    )

    response = await sync_config_api.pull_from_feishu(
        product_id=uuid.uuid4(),
        current_user=object(),  # type: ignore[arg-type]
        ctx=None,  # type: ignore[arg-type]
        db=None,  # type: ignore[arg-type]
    )

    assert response.code == 200
    assert response.data is not None
    assert response.data.imported == 2
    assert response.data.message == result.message


async def test_pull_surfaces_feishu_error_as_400(monkeypatch: pytest.MonkeyPatch) -> None:
    """飞书侧错误转成可上屏的 400 提示，而不是 500 服务内部错误。"""
    error_message = "飞书多维表格访问被拒绝（Forbidden）：请确认飞书应用已被添加为该多维表格的协作者，并拥有可编辑权限"

    async def _boom(self: Any, product_id: Any) -> SyncResult:
        raise RuntimeError(error_message)

    monkeypatch.setattr(ProductSyncConfigService, "sync_pull", _boom)

    with pytest.raises(AppException) as exc_info:
        await sync_config_api.pull_from_feishu(
            product_id=uuid.uuid4(),
            current_user=object(),  # type: ignore[arg-type]
            ctx=None,  # type: ignore[arg-type]
            db=None,  # type: ignore[arg-type]
        )

    assert exc_info.value.status_code == 400
    assert exc_info.value.message == error_message


async def test_list_records_raises_on_forbidden(monkeypatch: pytest.MonkeyPatch) -> None:
    """飞书返回非 0 时抛出带原因的错误，不能静默返回空列表。"""

    async def fake_token() -> str:
        return "tenant-token"

    async def fake_get(self: Any, url: str, **kwargs: Any) -> httpx.Response:
        return _feishu_response({"code": 91403, "msg": "Forbidden", "data": {}})

    monkeypatch.setattr(bitable_module, "get_production_tenant_token", fake_token)
    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)

    client = ProductBitableClient("app_token", "table_id")

    with pytest.raises(RuntimeError, match="Forbidden"):
        await client.list_records()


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
