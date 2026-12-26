"""安全模块专属飞书客户端 — 从 `safety.module_settings` 热读取独立机器人凭证。"""

import json as _json
import logging

import lark_oapi as lark

from app.shared.module_settings import get_secret_setting, get_setting

logger = logging.getLogger(__name__)


async def get_safety_feishu_credentials() -> tuple[str, str]:
    app_id = (await get_setting("safety", "FEISHU_SAFETY_APP_ID", "")).strip()
    app_secret = (await get_secret_setting("safety", "FEISHU_SAFETY_APP_SECRET", "")).strip()
    return app_id, app_secret


async def get_safety_feishu_client() -> lark.Client:
    """获取安全模块专属的飞书客户端。"""
    app_id, app_secret = await get_safety_feishu_credentials()
    if not app_id or not app_secret:
        raise RuntimeError("安全模块飞书机器人未配置：请在安全模块设置页填写 App ID 与 App Secret")
    return (
        lark.Client.builder()
        .app_id(app_id)
        .app_secret(app_secret)
        .domain(lark.FEISHU_DOMAIN)
        .app_type(lark.AppType.SELF)
        .build()
    )


async def get_safety_tenant_token(client: lark.Client | None = None) -> str:
    """获取安全模块飞书应用的 tenant_access_token。"""
    from lark_oapi.api.auth.v3 import (
        InternalTenantAccessTokenRequest,
        InternalTenantAccessTokenRequestBody,
    )

    if client is None:
        client = await get_safety_feishu_client()

    app_id, app_secret = await get_safety_feishu_credentials()
    req = (
        InternalTenantAccessTokenRequest.builder()
        .request_body(InternalTenantAccessTokenRequestBody.builder().app_id(app_id).app_secret(app_secret).build())
        .build()
    )
    resp = await client.auth.v3.tenant_access_token.ainternal(req)
    if not resp.success():
        raise RuntimeError(f"获取安全模块飞书 tenant token 失败: code={resp.code}, msg={resp.msg}")
    if resp.raw and resp.raw.content:
        data = _json.loads(resp.raw.content.decode("utf-8"))
        token = data.get("tenant_access_token", "")
        logger.debug("安全模块飞书 tenant token 获取成功")
        return token  # type: ignore[no-any-return]
    raise RuntimeError("安全模块飞书 tenant token 响应为空")
