"""Regression tests for real bugs exposed by removing `# mypy: ignore-errors` from bitable_handler."""

from __future__ import annotations

from typing import Any

import pytest

from app.modules.safety.feishu.bitable_handler import _resolve_person
from app.modules.safety.feishu.identity_resolver import IdentityResolver


async def test_resolve_person_reads_hr_profile_dict_by_user_id(monkeypatch: pytest.MonkeyPatch) -> None:
    """IdentityResolver._find_user_by_user_id returns a dict, not an ORM object."""

    async def _fake_find_by_id(self: IdentityResolver, user_id: str) -> dict[str, Any] | None:
        assert user_id == "ou_12345"
        return {"id": "user-uuid-1", "open_id": "ou_global_999", "name": "张三"}

    monkeypatch.setattr(IdentityResolver, "_find_user_by_user_id", _fake_find_by_id)

    uid, open_id, display_name = await _resolve_person(
        None,
        [{"id": "ou_12345", "name": "ou_12345", "email": ""}],
        bt_field_label="inspector",
    )

    assert uid == "user-uuid-1"
    assert open_id == "ou_global_999"
    assert display_name == "张三"


async def test_resolve_person_reads_hr_profile_dict_by_email_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    """Email fallback also returns a dict and must not raise AttributeError."""

    async def _none_by_id(self: IdentityResolver, _user_id: str) -> dict[str, Any] | None:
        return None

    async def _fake_find_by_email(self: IdentityResolver, email: str) -> dict[str, Any] | None:
        assert email == "li@example.com"
        return {"id": "user-uuid-2", "open_id": None, "name": "李四"}

    monkeypatch.setattr(IdentityResolver, "_find_user_by_user_id", _none_by_id)
    monkeypatch.setattr(IdentityResolver, "_find_user_by_email", _fake_find_by_email)

    uid, open_id, display_name = await _resolve_person(
        None,
        [{"id": "u_fallback", "name": "", "email": "li@example.com"}],
        bt_field_label="responsible",
    )

    assert uid == "user-uuid-2"
    assert open_id == "u_fallback"
    assert display_name == "李四"
