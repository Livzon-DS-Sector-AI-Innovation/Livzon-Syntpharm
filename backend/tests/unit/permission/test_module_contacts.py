"""模块联系人查询单测（无权限页「找谁申请」）。

覆盖：按角色分组、同人去重、姓名排序、空姓名跳过、过滤条件（生效授权 / 启用账号 / 未软删）。
"""

import uuid
from typing import Any, cast

from sqlalchemy.ext.asyncio import AsyncSession

from app.platform.permission.constants import ROLE_TYPE_DELEGATE, ROLE_TYPE_OWNER
from app.platform.permission.registry import EXEMPT_ROUTES
from app.platform.permission.service.contacts import list_module_contacts


class _Rows:
    def __init__(self, rows: list[tuple[str, uuid.UUID, str | None]]) -> None:
        self._rows = rows

    def all(self) -> list[tuple[str, uuid.UUID, str | None]]:
        return list(self._rows)


class _FakeSession:
    """记录被执行的语句，返回预置行（SQL 过滤语义由下方 SQL 断言覆盖）。"""

    def __init__(self, rows: list[tuple[str, uuid.UUID, str | None]]) -> None:
        self._rows = rows
        self.stmt: Any = None

    async def execute(self, stmt: Any) -> _Rows:
        self.stmt = stmt
        return _Rows(self._rows)


async def test_groups_by_role_and_sorts_by_name() -> None:
    delegate_a, delegate_b, owner = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    session = _FakeSession(
        [
            (ROLE_TYPE_DELEGATE, delegate_b, "李四"),
            (ROLE_TYPE_DELEGATE, delegate_a, "张三"),
            (ROLE_TYPE_OWNER, owner, "王五"),
        ]
    )

    contacts = await list_module_contacts(cast(AsyncSession, session), "hr")

    assert [item.name for item in contacts.delegates] == ["张三", "李四"]
    assert [item.name for item in contacts.owners] == ["王五"]
    assert contacts.delegates[0].user_id == delegate_a


async def test_dedupes_same_user_with_multiple_grants() -> None:
    user_id = uuid.uuid4()
    session = _FakeSession(
        [
            (ROLE_TYPE_DELEGATE, user_id, "张三"),
            (ROLE_TYPE_DELEGATE, user_id, "张三"),
        ]
    )

    contacts = await list_module_contacts(cast(AsyncSession, session), "hr")

    assert [item.name for item in contacts.delegates] == ["张三"]


async def test_skips_blank_name_and_returns_empty_when_no_rows() -> None:
    blank = _FakeSession([(ROLE_TYPE_DELEGATE, uuid.uuid4(), None)])
    blank_contacts = await list_module_contacts(cast(AsyncSession, blank), "hr")
    assert blank_contacts.delegates == ()
    assert blank_contacts.owners == ()

    empty = _FakeSession([])
    contacts = await list_module_contacts(cast(AsyncSession, empty), "hr")
    assert contacts.delegates == ()
    assert contacts.owners == ()


async def test_query_filters_active_grants_and_active_users() -> None:
    session = _FakeSession([])
    await list_module_contacts(cast(AsyncSession, session), "hr")

    sql = str(session.stmt.compile(compile_kwargs={"literal_binds": True}))
    # 模块 + 两种内置角色
    assert "permission.roles.module_code" in sql
    assert "'delegate'" in sql and "'owner'" in sql
    # 生效授权
    assert "permission.user_role_grants.status = 'active'" in sql
    # 启用账号
    assert "identity.users.status = 'active'" in sql
    # 三张表都不取软删行（roles / user_role_grants / users）
    assert sql.count("is_deleted = false") == 3


def test_route_is_exempt_from_permission_binding() -> None:
    """无权限用户正是调用方，必须走「登录即可」豁免，否则开启强制后必 403。"""
    assert ("GET", "/api/v1/permission/module-contacts/{module_code}") in EXEMPT_ROUTES
