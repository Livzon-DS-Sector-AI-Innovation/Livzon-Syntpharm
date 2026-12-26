"""设备模块飞书客户端 — 从 `equipment.module_settings` 热读取独立机器人凭证。"""

import json
import logging

import lark_oapi as lark

from app.shared.module_settings import get_secret_setting, get_setting

logger = logging.getLogger(__name__)


async def _load_equipment_credentials() -> tuple[str, str]:
    app_id = (await get_setting("equipment", "FEISHU_EQUIPMENT_APP_ID", "")).strip()
    app_secret = (await get_secret_setting("equipment", "FEISHU_EQUIPMENT_APP_SECRET", "")).strip()
    return app_id, app_secret


async def get_equipment_feishu_client() -> lark.Client:
    """获取设备模块飞书客户端（热读设备机器人凭证）。"""
    app_id, app_secret = await _load_equipment_credentials()
    if not app_id or not app_secret:
        raise RuntimeError("设备模块飞书机器人未配置：请在设备模块设置页填写 App ID 与 App Secret")
    return (
        lark.Client.builder()
        .app_id(app_id)
        .app_secret(app_secret)
        .domain(lark.FEISHU_DOMAIN)
        .app_type(lark.AppType.SELF)
        .build()
    )


async def get_equipment_tenant_token(client: lark.Client) -> str:
    """获取设备机器人的 tenant_access_token。"""
    from lark_oapi.api.auth.v3 import (
        InternalTenantAccessTokenRequest,
        InternalTenantAccessTokenRequestBody,
    )

    app_id, app_secret = await _load_equipment_credentials()
    if not app_id or not app_secret:
        raise RuntimeError("设备模块飞书机器人未配置：请在设备模块设置页填写 App ID 与 App Secret")

    req = (
        InternalTenantAccessTokenRequest.builder()
        .request_body(
            InternalTenantAccessTokenRequestBody.builder()
            .app_id(app_id)
            .app_secret(app_secret)
            .build()
        )
        .build()
    )
    resp = await client.auth.v3.tenant_access_token.ainternal(req)
    if not resp.success():
        raise RuntimeError(f"设备机器人 token 获取失败: code={resp.code}, msg={resp.msg}")
    if resp.raw and resp.raw.content:
        data = json.loads(resp.raw.content.decode("utf-8"))
        token = data.get("tenant_access_token", "")
        if token:
            return token  # type: ignore[no-any-return]
    raise RuntimeError("设备机器人 token 响应为空")
