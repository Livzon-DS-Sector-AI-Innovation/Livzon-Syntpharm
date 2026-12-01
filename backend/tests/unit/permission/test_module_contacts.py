"""模块联系人查询单测（无权限页「找谁申请」）。

覆盖：按角色分组、同人去重、姓名排序、停用/软删账号与空姓名跳过、
查询只触碰 permission 自己的表（人员信息经 identity 公共出口补齐）。
"""

import uuid
from typing import Any, cast

from sqlalchemy.ext.asyncio import AsyncSession

from app.platform.identity.public_api import UserBrief
from app.platform.permission.constants import ROLE_TYPE_DELEGATE, ROLE_TYPE_OWNER
from app.platform.permission.registry import EXEMPT_ROUTES
from app.platform.permission.service import contacts as contacts_module
from app.platform.permission.service.contacts import list_module_contacts


class _Rows:
    def __init__(self, rows: list[tuple[str, uuid.UUID]]) -> None:
        self._rows = rows

    def all(self) -> list[tuple[str, uuid.UUID]]:
        return list(self._rows)


class _FakeSession:
    """记录被执行的语句，返回预置的 (角色类型, 用户 id)。"""

    def __init__(self, rows: list[tuple[str, uuid.UUID]]) -> None:
        self._rows = rows
        self.stmt: Any = None

    async def execute(self, stmt: Any) -> _Rows:
        self.stmt = stmt
        return _Rows(self._rows)


def _brief(user_id: uuid.UUID, name: str | None, *, status: str = "active", is_deleted: bool = False) -> UserBrief:
    return UserBrief(
        id=user_id,
        name=name or "",
        username=None,
        avatar_url=None,
        status=status,
        is_deleted=is_deleted,
    )


def _patch_briefs(monkeypatch: Any, briefs: dict[uuid.UUID, UserBrief]) -> None:
    async def _fake_resolve(db: AsyncSession, user_ids: Any) -> dict[uuid.UUID, UserBrief]:
        return {user_id: briefs[user_id] for user_id in user_ids if user_id in briefs}

    monkeypatch.setattr(contacts_module, "resolve_user_briefs", _fake_resolve)


async def test_groups_by_role_and_sorts_by_name(monkeypatch: Any) -> None:
    delegate_a, delegate_b, owner = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    session = _FakeSession(
        [
            (ROLE_TYPE_DELEGATE, delegate_b),
            (ROLE_TYPE_DELEGATE, delegate_a),
            (ROLE_TYPE_OWNER, owner),
        ]
    )
    _patch_briefs(
        monkeypatch,
        {
            delegate_a: _brief(delegate_a, "张三"),
            delegate_b: _brief(delegate_b, "李四"),
            owner: _brief(owner, "王五"),
        },
    )

    contacts = await list_module_contacts(cast(AsyncSession, session), "hr")

    assert [item.name for item in contacts.delegates] == ["张三", "李四"]
    assert [item.name for item in contacts.owners] == ["王五"]
    assert contacts.delegates[0].user_id == delegate_a


async def test_dedupes_same_user_with_multiple_grants(monkeypatch: Any) -> None:
    user_id = uuid.uuid4()
    session = _FakeSession([(ROLE_TYPE_DELEGATE, user_id), (ROLE_TYPE_DELEGATE, user_id)])
    _patch_briefs(monkeypatch, {user_id: _brief(user_id, "张三")})

    contacts = await list_module_contacts(cast(AsyncSession, session), "hr")

    assert [item.name for item in contacts.delegates] == ["张三"]


async def test_skips_disabled_deleted_and_blank(monkeypatch: Any) -> None:
    disabled, deleted, blank = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    session = _FakeSession(
        [
            (ROLE_TYPE_DELEGATE, disabled),
            (ROLE_TYPE_OWNER, deleted),
            (ROLE_TYPE_OWNER, blank),
        ]
    )
    _patch_briefs(
        monkeypatch,
        {
            disabled: _brief(disabled, "停用", status="disabled"),
            deleted: _brief(deleted, "已删", is_deleted=True),
            blank: _brief(blank, None),
        },
    )

    contacts = await list_module_contacts(cast(AsyncSession, session), "hr")

    assert contacts.delegates == ()
    assert contacts.owners == ()


async def test_returns_empty_when_no_rows(monkeypatch: Any) -> None:
    _patch_briefs(monkeypatch, {})

    contacts = await list_module_contacts(cast(AsyncSession, _FakeSession([])), "hr")

    assert contacts.delegates == ()
    assert contacts.owners == ()


async def test_query_only_touches_permission_tables() -> None:
    """人员姓名经 identity 公共出口补齐，查询本身不得 join identity 的表。"""
    session = _FakeSession([])
    await list_module_contacts(cast(AsyncSession, session), "hr")

    sql = str(session.stmt.compile(compile_kwargs={"literal_binds": True}))
    assert "permission.roles.module_code" in sql
    assert "'delegate'" in sql and "'owner'" in sql
    assert "permission.user_role_grants.status = 'active'" in sql
    assert "is_deleted = false" in sql
    assert "identity.users" not in sql


def test_route_is_exempt_from_permission_binding() -> None:
    """无权限用户正是调用方，必须走「登录即可」豁免，否则开启强制后必 403。"""
    assert ("GET", "/api/v1/permission/module-contacts/{module_code}") in EXEMPT_ROUTES
