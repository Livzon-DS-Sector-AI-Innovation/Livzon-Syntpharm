"""Integration tests verifying WS credential updates trigger live reconnect hooks."""

from __future__ import annotations

import os

import pytest
from cryptography.fernet import Fernet
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.modules.equipment.settings_model import EquipmentModuleSetting
from app.modules.safety.settings_model import SafetyModuleSetting

if not os.environ.get("ENCRYPTION_KEY"):
    os.environ["ENCRYPTION_KEY"] = Fernet.generate_key().decode()
    get_settings.cache_clear()


async def test_equipment_ws_reconnects_on_credential_update(
    auth_client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Updating equipment Feishu WS credential/toggle triggers restart_equipment_ws."""
    # Import module so its hook is registered
    import app.modules.equipment.feishu.ws_client as eq_ws

    called: list[str] = []

    async def fake_restart() -> None:
        called.append("equipment_restarted")

    monkeypatch.setattr(eq_ws, "restart_equipment_ws", fake_restart)

    key = "FEISHU_EQUIPMENT_APP_ID"
    row = (
        await db_session.execute(
            select(EquipmentModuleSetting).where(
                EquipmentModuleSetting.key == key,
                EquipmentModuleSetting.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if row is None:
        row = EquipmentModuleSetting(
            key=key,
            value="",
            value_type="string",
            label="设备飞书 App ID",
            group_name="飞书配置",
        )
        db_session.add(row)
        await db_session.flush()

    resp = await auth_client.put(
        f"/api/v1/equipment/settings/{key}",
        json={"value": "cli_eq_new_123", "clear_secret": False},
    )
    assert resp.status_code == 200, resp.text
    assert called == ["equipment_restarted"]


async def test_safety_ws_reconnects_on_credential_update(
    auth_client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Updating safety Feishu bot credential triggers restart_safety_ws."""
    import app.modules.safety.feishu.event_client as safety_ws

    called: list[str] = []

    async def fake_restart() -> dict[str, object]:
        called.append("safety_restarted")
        return {"status": "ok"}

    monkeypatch.setattr(safety_ws, "restart_ws", fake_restart)

    key = "FEISHU_SAFETY_APP_ID"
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
            label="安全飞书 App ID",
            group_name="飞书配置",
        )
        db_session.add(row)
        await db_session.flush()

    resp = await auth_client.put(
        f"/api/v1/safety/settings/{key}",
        json={"value": "cli_safe_new_456", "clear_secret": False},
    )
    assert resp.status_code == 200, resp.text
    assert called == ["safety_restarted"]
