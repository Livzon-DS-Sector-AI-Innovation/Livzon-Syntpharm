"""平台配置与模块设置读取/写入/删除接口的状态码契约。

目标配置项不存在时，必须返回真实 HTTP 404（含响应体 code: 404），
不能返回 HTTP 200 把错误码塞在响应体里。
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient

PLATFORM_BASE = "/api/v1/platform-settings"


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", f"{PLATFORM_BASE}/not_a_module/not_a_key"),
        ("DELETE", f"{PLATFORM_BASE}/not_a_module/not_a_key"),
    ],
)
async def test_missing_platform_setting_returns_404(auth_client: AsyncClient, method: str, path: str) -> None:
    """读取或删除不存在的平台配置项返回 HTTP 404。"""
    response = await auth_client.request(method, path)

    assert response.status_code == 404, f"{method} {path} expected 404, got {response.status_code}: {response.text}"
    body = response.json()
    assert body.get("code") == 404
    assert "不存在" in body.get("message", "")


async def test_update_missing_platform_setting_returns_404(auth_client: AsyncClient) -> None:
    """更新不存在的平台配置项返回 HTTP 404。"""
    response = await auth_client.put(f"{PLATFORM_BASE}/not_a_module/not_a_key", json={"value": "x"})

    assert response.status_code == 404, f"PUT expected 404, got {response.status_code}: {response.text}"
    assert response.json().get("code") == 404


async def test_update_missing_module_setting_returns_404(auth_client: AsyncClient) -> None:
    """更新不存在的业务模块配置项返回 HTTP 404。"""
    response = await auth_client.put("/api/v1/safety/settings/NOT_A_KEY", json={"value": "x"})

    assert response.status_code == 404, f"PUT expected 404, got {response.status_code}: {response.text}"
    assert response.json().get("code") == 404
