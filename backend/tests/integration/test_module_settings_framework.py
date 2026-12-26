"""Integration tests for the 13-module settings framework & platform settings ownership boundary."""

from __future__ import annotations

import os
from typing import Any

import pytest
from cryptography.fernet import Fernet
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import ForbiddenException
from app.modules.safety.settings_model import SafetyModuleSetting
from app.platform.permission.registry import (
    ADMIN_ENTRY_CODES,
    BUILTIN_ROLE_PERMISSIONS,
    MODULE_SETTING_PERMISSIONS,
)
from app.shared.module_registry import BUSINESS_MODULES

if not os.environ.get("ENCRYPTION_KEY"):
    os.environ["ENCRYPTION_KEY"] = Fernet.generate_key().decode()
    get_settings.cache_clear()


async def test_all_13_business_modules_settings_endpoints_mounted(auth_client: AsyncClient) -> None:
    """Every business module exposes `/api/v1/{module}/settings` and `/llm-catalog`."""
    assert len(BUSINESS_MODULES) == 13
    for mod in BUSINESS_MODULES:
        list_resp = await auth_client.get(f"/api/v1/{mod.code}/settings")
        assert list_resp.status_code == 200, f"{mod.code}/settings failed: {list_resp.text}"
        assert isinstance(list_resp.json()["data"], list)

        cat_resp = await auth_client.get(f"/api/v1/{mod.code}/settings/llm-catalog")
        assert cat_resp.status_code == 200, f"{mod.code}/llm-catalog failed: {cat_resp.text}"
        for entry in cat_resp.json()["data"]:
            assert set(entry.keys()) == {"id", "config_name", "config_type", "available_models"}
            assert "api_base_url" not in entry
            assert "api_key" not in entry
            assert "api_key_masked" not in entry


async def test_secret_setting_encrypts_masks_and_clears(
    auth_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """Secret settings store Fernet ciphertext, return only masks, and require clear_secret=True to clear."""
    key = "FEISHU_SAFETY_APP_SECRET"
    row = (
        await db_session.execute(
            select(SafetyModuleSetting).where(
                SafetyModuleSetting.key == key,
                SafetyModuleSetting.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if row is None:
        row = SafetyModuleSetting(
            key=key,
            value="",
            value_type="string",
            label="安全飞书应用密钥",
            group_name="飞书配置",
            is_secret=True,
        )
        db_session.add(row)
        await db_session.flush()

    # Save new secret
    upd = await auth_client.put(
        f"/api/v1/safety/settings/{key}",
        json={"value": "sec_super_secret_987654", "clear_secret": False},
    )
    assert upd.status_code == 200, upd.text
    body = upd.json()["data"]
    assert body["value"] == ""
    assert body["has_value"] is True
    assert "sec_super_secret_987654" not in (body["value_masked"] or "")

    await db_session.refresh(row)
    assert row.value.startswith("fernet:v1:")
    encrypted_before = row.value

    # Empty string without clear_secret=True keeps existing encrypted secret intact (safe no-op)
    noop_empty = await auth_client.put(
        f"/api/v1/safety/settings/{key}",
        json={"value": "", "clear_secret": False},
    )
    assert noop_empty.status_code == 200
    assert noop_empty.json()["data"]["has_value"] is True
    await db_session.refresh(row)
    assert row.value == encrypted_before

    # Clear with clear_secret=True succeeds
    cleared = await auth_client.put(
        f"/api/v1/safety/settings/{key}",
        json={"value": "", "clear_secret": True},
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["data"]["has_value"] is False


async def test_platform_settings_only_contains_platform_domains(auth_client: AsyncClient) -> None:
    """`/api/v1/platform-settings` serves platform domains and no migrated business modules."""
    resp = await auth_client.get("/api/v1/platform-settings")
    assert resp.status_code == 200, resp.text
    modules_seen = {item["module"] for item in resp.json()["data"]}
    business_codes = {m.code for m in BUSINESS_MODULES}
    assert modules_seen.isdisjoint(business_codes), f"Leaked business settings: {modules_seen & business_codes}"


def test_module_setting_permissions_only_for_owner_and_delegate() -> None:
    """`{module}:setting:read/update` are admin-entry-only and granted solely to owner & delegate."""
    setting_codes = {p.code for p in MODULE_SETTING_PERMISSIONS}
    assert len(setting_codes) == len(BUSINESS_MODULES) * 2
    assert setting_codes.issubset(ADMIN_ENTRY_CODES)

    for mod in BUSINESS_MODULES:
        owner_perms = set(BUILTIN_ROLE_PERMISSIONS[f"{mod.code}:owner"])
        delegate_perms = set(BUILTIN_ROLE_PERMISSIONS[f"{mod.code}:delegate"])
        assert f"{mod.code}:setting:read" in owner_perms
        assert f"{mod.code}:setting:update" in owner_perms
        assert f"{mod.code}:setting:read" in delegate_perms
        assert f"{mod.code}:setting:update" in delegate_perms


async def test_cross_module_settings_access_returns_403(
    auth_client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A safety owner/delegate cannot access hr module settings."""
    allowed = {"safety:setting:read", "safety:setting:update"}

    async def scoped_check(_db: Any, _user: Any, perm_code: str) -> Any:
        if perm_code not in allowed:
            raise ForbiddenException(f"缺少权限: {perm_code}")
        from app.platform.permission.service.authorization import PermissionContext

        return PermissionContext(user=_user, permission_code=perm_code, is_superuser=False)

    monkeypatch.setattr("app.platform.permission.deps.build_permission_context", scoped_check)

    assert (await auth_client.get("/api/v1/safety/settings")).status_code == 200
    assert (await auth_client.get("/api/v1/hr/settings")).status_code == 403
