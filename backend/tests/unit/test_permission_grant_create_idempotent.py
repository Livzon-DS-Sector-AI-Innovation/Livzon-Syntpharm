"""单条授权（POST /permission/grants）的 #279 口径：

- 重复授予同一角色按幂等返回已有授权，不再抛 403「该用户已持有此角色」；
- 模块负责人/代表不持有 platform:grant:manage，平台级层级 / 子集 / 数据范围
  校验不适用；作用域守卫仍在（跨模块仍拒绝）。
"""

import uuid
from typing import Any, cast

import pytest

from app.platform.permission import api as permission_api
from app.platform.permission.api import create_grant
from app.platform.permission.models import Role
from app.platform.permission.public_api import PermissionContext
from app.platform.permission.schemas import GrantCreate
from app.platform.permission.service.delegation import ModuleScope


class _Row:
    def __init__(self, value: Any) -> None:
        self._value = value

    def scalar_one(self) -> Any:
        return self._value

    def scalar_one_or_none(self) -> Any:
        return self._value


class StubSession:
    def __init__(self, *, target: Any = None) -> None:
        self._target = target
        self.commits = 0

    async def execute(self, stmt: Any) -> _Row:
        return _Row(self._target)

    async def commit(self) -> None:
        self.commits += 1


class StubGrantRepo:
    def __init__(self) -> None:
        self.created: list[tuple[Any, Any]] = []

    async def create_grant(
        self,
        db: Any,
        *,
        user_id: Any,
        role_id: Any,
        scope_type: str,
        scope_dept_codes: list[str] | None,
        granted_by: Any,
    ) -> Any:
        self.created.append((user_id, role_id))
        grant = type("G", (), {})()
        grant.id = uuid.uuid4()
        grant.user_id = user_id
        grant.role_id = role_id
        grant.scope_type = scope_type
        grant.scope_dept_codes = scope_dept_codes
        grant.status = "active"
        grant.granted_by = granted_by
        grant.version = 1
        grant.created_at = None
        return grant


def _user(*, name: str = "张三") -> Any:
    user = type("U", (), {})()
    user.id = uuid.uuid4()
    user.name = name
    user.username = name
    user.is_deleted = False
    return user


def _job_role(module_code: str = "quality") -> Role:
    role = Role(
        code=f"{module_code}:deviation-viewer",
        name="偏差查看员",
        status="active",
        role_type="job",
        module_code=module_code,
        is_builtin=False,
    )
    role.id = uuid.uuid4()
    role.is_superuser = False
    return role


def _existing_grant(user_id: Any, role_id: Any) -> Any:
    grant = type("G", (), {})()
    grant.id = uuid.uuid4()
    grant.user_id = user_id
    grant.role_id = role_id
    grant.scope_type = "all"
    grant.scope_dept_codes = None
    grant.status = "active"
    grant.granted_by = uuid.uuid4()
    grant.version = 1
    grant.created_at = None
    return grant


def _ctx(operator: Any) -> PermissionContext:
    return PermissionContext(user=operator, permission_code="platform:grant:manage", is_superuser=True)


def _patch(
    monkeypatch: pytest.MonkeyPatch,
    *,
    role: Role,
    existing: Any = None,
    platform_admin: bool = True,
    scope: ModuleScope | None = None,
):
    audits: list[dict[str, Any]] = []
    evicted: list[Any] = []
    repo = StubGrantRepo()
    platform_guard_calls: list[str] = []

    async def fake_get_role(db: Any, role_id: Any) -> Role | None:
        return role

    async def fake_resolve_scope(db: Any, user: Any) -> ModuleScope:
        return scope or ModuleScope(
            user_id=user.id,
            is_system_admin=True,
            modules=frozenset(),
            owner_modules=frozenset(),
        )

    async def fake_is_platform_admin(db: Any, user: Any) -> bool:
        return platform_admin

    async def fake_guard_target(db: Any, *, actor: Any, target: Any, resource_label: str = "") -> None:
        platform_guard_calls.append("target")

    async def fake_guard_role(db: Any, *, actor: Any, role: Role) -> None:
        platform_guard_calls.append("role")

    async def allow(*args: Any, **kwargs: Any) -> None:
        return None

    async def fake_audit(db: Any, **kwargs: Any) -> None:
        audits.append(kwargs)

    async def fake_evict(user_id: Any) -> None:
        evicted.append(user_id)

    async def fake_resolve_person(db: Any, person_id: Any) -> Any:
        return person_id

    async def fake_get_active_grant(db: Any, user_id: Any, role_id: Any) -> Any:
        return existing

    monkeypatch.setattr(permission_api, "get_role", fake_get_role)
    monkeypatch.setattr(permission_api, "GrantRepository", lambda: repo)
    monkeypatch.setattr(permission_api, "resolve_module_scope", fake_resolve_scope)
    monkeypatch.setattr(permission_api, "is_platform_admin", fake_is_platform_admin)
    monkeypatch.setattr(permission_api, "guard_manage_target", fake_guard_target)
    monkeypatch.setattr(permission_api, "assert_actor_can_grant_role", fake_guard_role)
    monkeypatch.setattr(permission_api, "assert_actor_can_grant_scope", allow)
    monkeypatch.setattr(permission_api, "get_active_grant", fake_get_active_grant)
    monkeypatch.setattr(permission_api, "_validate_department_codes", allow)
    monkeypatch.setattr(permission_api, "record_audit_log", fake_audit)
    monkeypatch.setattr(permission_api, "_evict_user_cache", fake_evict)
    monkeypatch.setattr("app.platform.identity.public_api.resolve_person_user_id", fake_resolve_person)

    return {"audits": audits, "evicted": evicted, "repo": repo, "platform_guard_calls": platform_guard_calls}


async def test_duplicate_grant_returns_existing_without_insert(monkeypatch: pytest.MonkeyPatch) -> None:
    """已持有该角色时按幂等返回原授权：不新增、不写审计、不失效缓存。"""
    operator = _user(name="root")
    target = _user()
    role = _job_role("quality")
    existing = _existing_grant(target.id, role.id)
    holder = _patch(monkeypatch, role=role, existing=existing)

    resp = await create_grant(
        GrantCreate(user_id=target.id, role_id=role.id),
        ctx=_ctx(operator),
        db=cast(Any, StubSession(target=target)),
    )

    assert resp.data.id == existing.id
    assert holder["repo"].created == []
    assert holder["audits"] == []
    assert holder["evicted"] == []


async def test_module_owner_skips_platform_guards(monkeypatch: pytest.MonkeyPatch) -> None:
    """模块负责人不持有平台码：层级 / 子集校验不执行，仍按作用域授出本模块角色。"""
    operator = _user(name="quality-owner")
    target = _user()
    role = _job_role("quality")
    scope = ModuleScope(
        user_id=operator.id,
        is_system_admin=False,
        modules=frozenset({"quality"}),
        owner_modules=frozenset({"quality"}),
    )
    holder = _patch(monkeypatch, role=role, platform_admin=False, scope=scope)

    resp = await create_grant(
        GrantCreate(user_id=target.id, role_id=role.id),
        ctx=_ctx(operator),
        db=cast(Any, StubSession(target=target)),
    )

    assert holder["platform_guard_calls"] == []
    assert holder["repo"].created == [(target.id, role.id)]
    assert len(holder["audits"]) == 1
    assert resp.data.role_id == role.id


async def test_platform_admin_still_runs_platform_guards(monkeypatch: pytest.MonkeyPatch) -> None:
    """平台管理员维持原有分级校验（不能被 #279 的放开顺带绕过）。"""
    operator = _user(name="root")
    target = _user()
    role = _job_role("quality")
    holder = _patch(monkeypatch, role=role, platform_admin=True)

    await create_grant(
        GrantCreate(user_id=target.id, role_id=role.id),
        ctx=_ctx(operator),
        db=cast(Any, StubSession(target=target)),
    )

    assert holder["platform_guard_calls"] == ["target", "role"]
