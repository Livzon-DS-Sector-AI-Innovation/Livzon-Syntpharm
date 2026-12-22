# mypy: ignore-errors
"""菜单隐藏总开关（hide_enabled）单元测试。"""

from __future__ import annotations

import json
from unittest.mock import AsyncMock, MagicMock, patch

from app.platform.system import menu_service
from app.platform.system.menu_schemas import MenuConfigData, MenuConfigSaveRequest


def _session_factory(session: AsyncMock) -> MagicMock:
    cm = AsyncMock()
    cm.__aenter__.return_value = session
    return MagicMock(return_value=cm)


def _row(value: str) -> MagicMock:
    row = MagicMock()
    row.value = value
    return row


async def test_schema_defaults_enable_hide():
    """缺省 hide_enabled=True，保持既有行为。"""
    assert MenuConfigData().hide_enabled is True
    assert MenuConfigSaveRequest().hide_enabled is True


async def test_load_returns_enabled_when_no_config():
    session = AsyncMock()
    result = MagicMock()
    result.scalar_one_or_none.return_value = None
    session.execute.return_value = result

    with patch.object(menu_service, "async_session_factory", _session_factory(session)):
        data = await menu_service.load_menu_config()

    assert data == {"items": {}, "custom": [], "hide_enabled": True}


async def test_load_legacy_config_defaults_enabled():
    """旧配置没有 hide_enabled 字段 → 默认启用隐藏。"""
    session = AsyncMock()
    result = MagicMock()
    result.scalar_one_or_none.return_value = _row(json.dumps({"items": {"quality": {"visible": False}}, "custom": []}))
    session.execute.return_value = result

    with patch.object(menu_service, "async_session_factory", _session_factory(session)):
        data = await menu_service.load_menu_config()

    assert data["hide_enabled"] is True
    assert data["items"] == {"quality": {"visible": False}}


async def test_load_respects_false():
    session = AsyncMock()
    result = MagicMock()
    result.scalar_one_or_none.return_value = _row(json.dumps({"items": {}, "custom": [], "hide_enabled": False}))
    session.execute.return_value = result

    with patch.object(menu_service, "async_session_factory", _session_factory(session)):
        data = await menu_service.load_menu_config()

    assert data["hide_enabled"] is False


async def test_save_persists_hide_enabled():
    session = AsyncMock()
    session.add = MagicMock()
    result = MagicMock()
    result.scalars.return_value.all.return_value = []
    session.execute.return_value = result

    with patch.object(menu_service, "async_session_factory", _session_factory(session)):
        payload = await menu_service.save_menu_config(items={}, custom=[], hide_enabled=False)

    assert payload["hide_enabled"] is False
    added = session.add.call_args.args[0]
    assert json.loads(added.value)["hide_enabled"] is False
    assert session.commit.await_count == 1
