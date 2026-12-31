"""Integration tests for centralized LLM configuration catalog API (`/api/v1/llm/configs`)."""

from __future__ import annotations

import json
import os
import uuid
from typing import Any

import pytest
from cryptography.fernet import Fernet
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import ForbiddenException
from app.core.llm.config import LLMConfigModel
from app.modules.safety.settings_model import SafetyModuleSetting

if not os.environ.get("ENCRYPTION_KEY"):
    os.environ["ENCRYPTION_KEY"] = Fernet.generate_key().decode()
    get_settings.cache_clear()


async def test_llm_config_crud_and_empty_models(auth_client: AsyncClient) -> None:
    """Create config with empty available_models, update with models, verify no is_active."""
    create_resp = await auth_client.post(
        "/api/v1/llm/configs",
        json={
            "config_name": "Test Multi-Model Provider",
            "config_type": "text",
            "api_base_url": "https://api.example.com/v1",
            "api_key": "sk-test-secret-9999",
            "available_models": [],
            "temperature": 0.2,
            "timeout_seconds": 90,
            "notes": "integration test",
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    created = create_resp.json()["data"]
    assert created["config_name"] == "Test Multi-Model Provider"
    assert created["available_models"] == []
    assert "is_active" not in created
    assert "sk-test-secret-9999" not in created["api_key_masked"]
    config_id = created["id"]

    # Update available_models
    upd_resp = await auth_client.put(
        f"/api/v1/llm/configs/{config_id}",
        json={"available_models": ["gpt-4o", "deepseek-chat"]},
    )
    assert upd_resp.status_code == 200, upd_resp.text
    updated = upd_resp.json()["data"]
    assert updated["available_models"] == ["gpt-4o", "deepseek-chat"]
    assert updated["updated_by_name"] == "Test User"

    # Delete returns 204
    del_resp = await auth_client.delete(f"/api/v1/llm/configs/{config_id}")
    assert del_resp.status_code == 204


async def test_llm_config_list_survives_corrupt_ciphertext(
    auth_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """A single row with undecryptable ciphertext degrades to '****(密钥异常)' instead of 500."""
    bad = LLMConfigModel(
        id=uuid.uuid4(),
        config_name="Corrupt Key Row",
        config_type="text",
        api_base_url="https://bad.example.com/v1",
        encrypted_api_key="fernet:v1:not-valid-ciphertext",
        model_name="m1",
        available_models=["m1"],
        visibility="system",
    )
    db_session.add(bad)
    await db_session.flush()

    resp = await auth_client.get("/api/v1/llm/configs")
    assert resp.status_code == 200, resp.text
    rows = {row["id"]: row for row in resp.json()["data"]}
    assert str(bad.id) in rows
    assert rows[str(bad.id)]["api_key_masked"] == "****(密钥异常)"


async def test_llm_config_probe_models_saved_only(
    auth_client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """POST /{config_id}/probe-models probes saved config via mocked client."""
    create_resp = await auth_client.post(
        "/api/v1/llm/configs",
        json={
            "config_name": "Probe Provider",
            "config_type": "text",
            "api_base_url": "https://probe.example.com/v1",
            "api_key": "sk-probe-123456",
            "available_models": [],
        },
    )
    config_id = create_resp.json()["data"]["id"]

    async def fake_probe(api_base_url: str, api_key: str) -> list[str]:
        assert api_base_url == "https://probe.example.com/v1"
        assert api_key == "sk-probe-123456"
        return ["deepseek-chat", "gpt-4o"]

    monkeypatch.setattr("app.core.llm.api.llm_client.probe_models", fake_probe)

    probe_resp = await auth_client.post(f"/api/v1/llm/configs/{config_id}/probe-models")
    assert probe_resp.status_code == 200, probe_resp.text
    assert probe_resp.json()["data"] == {"config_id": config_id, "models": ["deepseek-chat", "gpt-4o"]}

    missing_resp = await auth_client.post(f"/api/v1/llm/configs/{uuid.uuid4()}/probe-models")
    assert missing_resp.status_code == 404


async def test_llm_config_references_and_delete_impact(
    auth_client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    """GET /{config_id}/references lists referencing module features; deletion marks them unavailable."""
    create_resp = await auth_client.post(
        "/api/v1/llm/configs",
        json={
            "config_name": "Safety Provider",
            "config_type": "text",
            "api_base_url": "https://safety.example.com/v1",
            "api_key": "sk-safety-123456",
            "available_models": ["deepseek-chat"],
        },
    )
    config_id = create_resp.json()["data"]["id"]

    # Ensure a safety llm_choice setting exists and points to this config
    setting_key = "HAZARD_TEXT_AI_CONFIG"
    row = (
        await db_session.execute(
            select(SafetyModuleSetting).where(
                SafetyModuleSetting.key == setting_key,
                SafetyModuleSetting.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if row is None:
        row = SafetyModuleSetting(
            key=setting_key,
            value="",
            value_type="llm_choice",
            label="隐患文本识别模型",
            group_name="AI 模型选择",
            value_hint="text",
        )
        db_session.add(row)
        await db_session.flush()

    put_resp = await auth_client.put(
        f"/api/v1/safety/settings/{setting_key}",
        json={"value": json.dumps({"config_id": config_id, "model_name": "deepseek-chat"})},
    )
    assert put_resp.status_code == 200, put_resp.text
    assert put_resp.json()["data"]["model_status"] == "available"

    ref_resp = await auth_client.get(f"/api/v1/llm/configs/{config_id}/references")
    assert ref_resp.status_code == 200, ref_resp.text
    refs = ref_resp.json()["data"]["references"]
    assert any(r["module_code"] == "safety" and r["setting_key"] == setting_key for r in refs)

    # Delete config -> safety setting must immediately show model_status == unavailable
    assert (await auth_client.delete(f"/api/v1/llm/configs/{config_id}")).status_code == 204
    list_resp = await auth_client.get("/api/v1/safety/settings")
    assert list_resp.status_code == 200
    items = {item["key"]: item for item in list_resp.json()["data"]}
    assert items[setting_key]["model_status"] == "unavailable"


async def test_llm_config_write_requires_manage_permission(
    auth_client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """User lacking platform:llm-config:manage receives HTTP 403 on write operations."""

    async def deny_manage(_db: Any, _user: Any, perm_code: str) -> Any:
        if perm_code == "platform:llm-config:manage":
            raise ForbiddenException("需要平台模型配置管理权限")
        from app.platform.permission.service.authorization import PermissionContext

        return PermissionContext(user=_user, permission_code=perm_code, is_superuser=False)

    monkeypatch.setattr("app.platform.permission.deps.build_permission_context", deny_manage)

    read_resp = await auth_client.get("/api/v1/llm/configs")
    assert read_resp.status_code == 200

    write_resp = await auth_client.post(
        "/api/v1/llm/configs",
        json={
            "config_name": "Unauthorized",
            "config_type": "text",
            "api_base_url": "https://unauth.example.com/v1",
            "api_key": "sk-unauth",
            "available_models": ["gpt-4o"],
        },
    )
    assert write_resp.status_code == 403
