# mypy: ignore-errors
"""全员授权（全部启用账号）：入口收敛、角色护栏、幂等与汇总审计。

产品口径（2026-12-01）：
- 目标人群由后端取：启用账号 + HR 在册（与选人下拉同口径），不接受前端传人；
- 只允许系统管理员或模块负责人发起，模块内只接受本模块岗位角色；
- 系统管理员角色、模块负责人、模块代表一律不接受全员授予；
- 操作者本人与超管账号跳过并计数，已存在组合幂等跳过；
- `dry_run=true` 只做校验与计数，不写库、不写审计。
"""

import uuid
from typing import Any

import pytest

from app.core.exceptions import ForbiddenException
from app.platform.permission import api as permission_api
from app.platform.permission.api import batch_create_grants_all
from app.platform.permission.models import Role
from app.platform.permission.public_api import PermissionContext
from app.platform.permission.service.delegation import ModuleScope


class StubResult:
    def __init__(self, rows: list[Any] | None = None) -> None:
        self._rows = rows or []

    def all(self) -> list[Any]:
        return self._rows


class StubSession:
    """只承接端点里的两类操作：已有授权 IN 查询、批量插入与提交。"""

    def __init__(self, existing_rows: list[Any] | None = None) -> None:
        self._existing = existing_rows or []
        self.added: list[Any] = []
        self.flushes = 0
        self.commits = 0

    async def execute(self, stmt: Any) -> StubResult:
        return StubResult(self._existing)

    def add_all(self, rows: list[Any]) -> None:
        self.added.extend(rows)

    async def flush(self) -> None:
        self.flushes += 1

    async def commit(self) -> None:
        self.commits += 1


class StubGrantRepo:
    def __init__(self, super_ids: list[Any] | None = None) -> None:
        self._super_ids = super_ids or []

    async def list_superuser_user_ids(self, db: Any) -> list[Any]:
        return list(self._super_ids)


def _user(*, name: str = "张三") -> Any:
    user = type("U", (), {})()
    user.id = uuid.uuid4()
    user.name = name
    user.is_deleted = False
    return user


def _role(
    *,
    name: str = "质检员",
    role_type: str = "job",
    module_code: str | None = "quality",
    is_superuser: bool = False,
    is_builtin: bool = False,
) -> Role:
    role = Role(
        code=f"{module_code or 'platform'}:{uuid.uuid4().hex[:6]}",
        name=name,
        status="active",
        role_type=role_type,
        module_code=module_code,
        is_builtin=is_builtin,
    )
    role.id = uuid.uuid4()
    role.is_superuser = is_superuser
    return role


def _ctx(operator: Any) -> PermissionContext:
    return PermissionContext(user=operator, permission_code="platform:grant:manage", is_superuser=True)


def _scope(operator: Any, *, system_admin: bool = True, modules: set[str] | None = None) -> ModuleScope:
    module_set = frozenset(modules or [])
    return ModuleScope(
        user_id=operator.id,
        is_system_admin=system_admin,
        modules=module_set,
        owner_modules=module_set,
    )


def _patch(
    monkeypatch: pytest.MonkeyPatch,
    *,
    roles: list[Role],
    target_ids: list[Any],
    scope: ModuleScope,
    super_ids: list[Any] | None = None,
    forbidden_roles: set[Any] | None = None,
):
    audits: list[dict[str, Any]] = []
    evicted: list[Any] = []
    role_map = {role.id: role for role in roles}
    forbidden = forbidden_roles or set()

    async def fake_get_role(db: Any, role_id: Any) -> Role | None:
        return role_map.get(role_id)

    async def fake_resolve_scope(db: Any, user: Any) -> ModuleScope:
        return scope

    async def fake_guard_role(db: Any, *, actor: Any, role: Role) -> None:
        if role.id in forbidden:
            raise ForbiddenException("无权授予该角色")

    async def allow_scope(*args: Any, **kwargs: Any) -> None:
        return None

    async def fake_grantable(db: Any, *, exclude_user_ids: Any = None) -> list[Any]:
        return list(target_ids)

    async def fake_audit(db: Any, **kwargs: Any) -> None:
        audits.append(kwargs)

    async def fake_evict(user_id: Any) -> None:
        evicted.append(user_id)

    monkeypatch.setattr(permission_api, "get_role", fake_get_role)
    monkeypatch.setattr(permission_api, "resolve_module_scope", fake_resolve_scope)
    monkeypatch.setattr(permission_api, "assert_actor_can_grant_role", fake_guard_role)
    monkeypatch.setattr(permission_api, "assert_actor_can_grant_scope", allow_scope)
    monkeypatch.setattr(permission_api, "_validate_department_codes", allow_scope)
    monkeypatch.setattr(permission_api, "record_audit_log", fake_audit)
    monkeypatch.setattr(permission_api, "_evict_user_cache", fake_evict)
    monkeypatch.setattr(permission_api, "GrantRepository", lambda: StubGrantRepo(super_ids))
    monkeypatch.setattr("app.platform.identity.public_api.list_grantable_user_ids", fake_grantable)

    return {"audits": audits, "evicted": evicted}


# ── dry_run 与正常写入 ────────────────────────────────────────────────


async def test_grant_all_dry_run_counts_without_writing(monkeypatch: pytest.MonkeyPatch) -> None:
    operator, u1, admin = _user(name="root"), _user(name="张三"), _user(name="超管")
    role = _role()
    holder = _patch(
        monkeypatch,
        roles=[role],
        target_ids=[operator.id, u1.id, admin.id],
        super_ids=[admin.id],
        scope=_scope(operator),
    )
    session = StubSession()

    resp = await batch_create_grants_all(
        permission_api.GrantAllCreate(role_ids=[role.id], dry_run=True),
        ctx=_ctx(operator),
        db=session,
    )

    data = resp.data
    assert data["target_total"] == 3
    assert data["created"] == 1  # 预计新建：只给 u1
    assert data["existing"] == 0
    assert data["skipped_self"] == 1
    assert data["skipped_superadmin"] == 1
    assert data["dry_run"] is True
    assert session.added == []
    assert session.commits == 0
    assert holder["audits"] == []


async def test_grant_all_creates_rows_and_single_summary_audit(monkeypatch: pytest.MonkeyPatch) -> None:
    operator, u1, u2 = _user(name="root"), _user(name="张三"), _user(name="李四")
    role = _role()
    holder = _patch(
        monkeypatch,
        roles=[role],
        target_ids=[operator.id, u1.id, u2.id],
        scope=_scope(operator),
    )
    session = StubSession()

    resp = await batch_create_grants_all(
        permission_api.GrantAllCreate(role_ids=[role.id]),
        ctx=_ctx(operator),
        db=session,
    )

    data = resp.data
    assert data["created"] == 2
    assert data["existing"] == 0
    assert data["skipped_self"] == 1
    assert {row.user_id for row in session.added} == {u1.id, u2.id}
    assert all(row.role_id == role.id and row.status == "active" for row in session.added)
    assert session.commits == 1
    assert set(holder["evicted"]) == {u1.id, u2.id}
    assert len(holder["audits"]) == 1
    assert holder["audits"][0]["action"] == "grant.batch_all"
    assert holder["audits"][0]["new_value"]["created"] == 2
    assert holder["audits"][0]["new_value"]["all_users"] is True


async def test_grant_all_skips_existing_combinations(monkeypatch: pytest.MonkeyPatch) -> None:
    operator, u1, u2 = _user(name="root"), _user(name="张三"), _user(name="李四")
    role = _role()
    holder = _patch(
        monkeypatch,
        roles=[role],
        target_ids=[u1.id, u2.id],
        scope=_scope(operator),
    )
    session = StubSession(existing_rows=[(uuid.uuid4(), u1.id, role.id)])

    resp = await batch_create_grants_all(
        permission_api.GrantAllCreate(role_ids=[role.id]),
        ctx=_ctx(operator),
        db=session,
    )

    assert resp.data["created"] == 1
    assert resp.data["existing"] == 1
    assert [row.user_id for row in session.added] == [u2.id]
    assert len(holder["audits"]) == 1


async def test_grant_all_does_not_audit_when_nothing_created(monkeypatch: pytest.MonkeyPatch) -> None:
    operator, u1 = _user(name="root"), _user(name="张三")
    role = _role()
    holder = _patch(
        monkeypatch,
        roles=[role],
        target_ids=[u1.id],
        scope=_scope(operator),
    )
    session = StubSession(existing_rows=[(uuid.uuid4(), u1.id, role.id)])

    resp = await batch_create_grants_all(
        permission_api.GrantAllCreate(role_ids=[role.id]),
        ctx=_ctx(operator),
        db=session,
    )

    assert resp.data["created"] == 0
    assert resp.data["existing"] == 1
    assert session.added == []
    assert session.commits == 0
    assert holder["audits"] == []


# ── 角色护栏 ──────────────────────────────────────────────────────────


async def test_grant_all_rejects_superuser_role(monkeypatch: pytest.MonkeyPatch) -> None:
    operator, target = _user(name="root"), _user(name="张三")
    role = _role(name="系统管理员", role_type="system", module_code=None, is_superuser=True)
    holder = _patch(monkeypatch, roles=[role], target_ids=[target.id], scope=_scope(operator))
    session = StubSession()

    resp = await batch_create_grants_all(
        permission_api.GrantAllCreate(role_ids=[role.id]),
        ctx=_ctx(operator),
        db=session,
    )

    assert resp.data["created"] == 0
    assert "系统管理员角色不支持全员授权" in resp.data["failed"][0]["reason"]
    assert session.added == []
    assert holder["audits"] == []


@pytest.mark.parametrize("role_type", ["owner", "delegate"])
async def test_grant_all_rejects_owner_and_delegate_roles(
    monkeypatch: pytest.MonkeyPatch, role_type: str
) -> None:
    operator, target = _user(name="root"), _user(name="张三")
    role = _role(role_type=role_type, is_builtin=True)
    _patch(monkeypatch, roles=[role], target_ids=[target.id], scope=_scope(operator))
    session = StubSession()

    resp = await batch_create_grants_all(
        permission_api.GrantAllCreate(role_ids=[role.id]),
        ctx=_ctx(operator),
        db=session,
    )

    assert resp.data["created"] == 0
    assert "不支持全员授权" in resp.data["failed"][0]["reason"]
    assert session.added == []


async def test_grant_all_rejects_module_mismatch(monkeypatch: pytest.MonkeyPatch) -> None:
    operator, target = _user(name="root"), _user(name="张三")
    role = _role(module_code="safety")
    _patch(monkeypatch, roles=[role], target_ids=[target.id], scope=_scope(operator))
    session = StubSession()

    resp = await batch_create_grants_all(
        permission_api.GrantAllCreate(role_ids=[role.id], module_code="quality"),
        ctx=_ctx(operator),
        db=session,
    )

    assert resp.data["created"] == 0
    assert resp.data["failed"][0]["reason"] == "角色不属于该模块"
    assert session.added == []


async def test_grant_all_rejects_role_outside_owner_module(monkeypatch: pytest.MonkeyPatch) -> None:
    operator, target = _user(name="quality-owner"), _user(name="张三")
    role = _role(module_code="safety")
    _patch(
        monkeypatch,
        roles=[role],
        target_ids=[target.id],
        scope=_scope(operator, system_admin=False, modules={"quality"}),
    )
    session = StubSession()

    resp = await batch_create_grants_all(
        permission_api.GrantAllCreate(role_ids=[role.id]),
        ctx=_ctx(operator),
        db=session,
    )

    assert resp.data["created"] == 0
    assert "无权管理该模块的权限" in resp.data["failed"][0]["reason"]


async def test_grant_all_rejects_forbidden_role(monkeypatch: pytest.MonkeyPatch) -> None:
    operator, target = _user(name="root"), _user(name="张三")
    role = _role()
    _patch(
        monkeypatch,
        roles=[role],
        target_ids=[target.id],
        scope=_scope(operator),
        forbidden_roles={role.id},
    )
    session = StubSession()

    resp = await batch_create_grants_all(
        permission_api.GrantAllCreate(role_ids=[role.id]),
        ctx=_ctx(operator),
        db=session,
    )

    assert resp.data["created"] == 0
    assert resp.data["failed"][0]["reason"] == "无权授予该角色"


# ── 入口与数据范围 ────────────────────────────────────────────────────


async def test_grant_all_rejects_platform_admin_without_owner_module(monkeypatch: pytest.MonkeyPatch) -> None:
    operator, target = _user(name="platform-admin"), _user(name="张三")
    role = _role()
    _patch(
        monkeypatch,
        roles=[role],
        target_ids=[target.id],
        scope=_scope(operator, system_admin=False),
    )

    with pytest.raises(ForbiddenException):
        await batch_create_grants_all(
            permission_api.GrantAllCreate(role_ids=[role.id]),
            ctx=_ctx(operator),
            db=StubSession(),
        )


async def test_grant_all_rejects_custom_scope_for_module_owner(monkeypatch: pytest.MonkeyPatch) -> None:
    operator, target = _user(name="quality-owner"), _user(name="张三")
    role = _role()
    _patch(
        monkeypatch,
        roles=[role],
        target_ids=[target.id],
        scope=_scope(operator, system_admin=False, modules={"quality"}),
    )

    with pytest.raises(ForbiddenException):
        await batch_create_grants_all(
            permission_api.GrantAllCreate(role_ids=[role.id], scope_type="department", scope_dept_codes=["QC"]),
            ctx=_ctx(operator),
            db=StubSession(),
        )


async def test_grant_all_works_for_module_owner(monkeypatch: pytest.MonkeyPatch) -> None:
    operator, u1 = _user(name="quality-owner"), _user(name="张三")
    role = _role()
    holder = _patch(
        monkeypatch,
        roles=[role],
        target_ids=[u1.id],
        scope=_scope(operator, system_admin=False, modules={"quality"}),
    )
    session = StubSession()

    resp = await batch_create_grants_all(
        permission_api.GrantAllCreate(role_ids=[role.id], module_code="quality"),
        ctx=_ctx(operator),
        db=session,
    )

    assert resp.data["created"] == 1
    assert resp.data["role_codes"] == [role.code]
    assert [row.user_id for row in session.added] == [u1.id]
    assert len(holder["audits"]) == 1


# ── 请求模型 ──────────────────────────────────────────────────────────


async def test_grant_all_rejects_too_many_roles() -> None:
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        permission_api.GrantAllCreate(role_ids=[uuid.uuid4() for _ in range(21)])
