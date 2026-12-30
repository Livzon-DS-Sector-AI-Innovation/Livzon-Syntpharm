"""Production module Feishu client — reads encrypted credentials from `production.module_settings`."""

import logging

import httpx

from app.shared.module_settings import get_secret_setting, get_setting

logger = logging.getLogger(__name__)


async def get_production_tenant_token() -> str:
    """Get tenant_access_token for the production module Feishu app (hot DB read)."""
    app_id = (await get_setting("production", "FEISHU_PRODUCT_APP_ID", "")).strip()
    app_secret = (await get_secret_setting("production", "FEISHU_PRODUCT_APP_SECRET", "")).strip()
    if not app_id or not app_secret:
        raise RuntimeError("生产模块飞书机器人未配置：请在生产模块设置页填写 App ID 与 App Secret")
    async with httpx.AsyncClient() as client:
        resp = await client.post(
            "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal",
            json={"app_id": app_id, "app_secret": app_secret},
            timeout=10.0,
        )
        resp.raise_for_status()
        data = resp.json()
        if data.get("code") != 0:
            raise RuntimeError(f"Production module Feishu token failed: {data}")
        return data["tenant_access_token"]  # type: ignore[no-any-return]
