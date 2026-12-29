"""Permission binding and workshop data-scope isolation tests for environment module."""

from __future__ import annotations

from uuid import uuid4

from sqlalchemy import select

from app.modules.environment.models import ActivatedCarbonRecord, HazardousWasteRecord
from app.platform.identity.models import User
from app.platform.permission.models import SCOPE_ALL, SCOPE_DEPARTMENT, UserRoleGrant
from app.platform.permission.registry import ALL_PERMISSIONS, API_BINDINGS
from app.platform.permission.service.authorization import PermissionContext
from app.platform.permission.service.data_scope import apply_scope_filter


def test_environment_permissions_registered():
    env_codes = {p.code for p in ALL_PERMISSIONS if p.module == "environment"}
    expected_subset = {
        "environment:module:read",
        "environment:admin:read",
        "environment:overview:read",
        "environment:gas:read",
        "environment:gas:upload",
        "environment:gas:review",
        "environment:gas:void",
        "environment:gas:export",
        "environment:water:read",
        "environment:ldar:read",
        "environment:hazardous-waste:read",
        "environment:hazardous-waste:export",
        "environment:activated-carbon:read",
        "environment:activated-carbon:export",
        "environment:monitoring-plan:read",
        "environment:monitoring-plan:upload",
        "environment:dictionary:read",
        "environment:dictionary:write",
    }
    assert expected_subset.issubset(env_codes)
    env_bindings = [b for b in API_BINDINGS if b.route_template.startswith("/api/v1/environment")]
    assert len(env_bindings) >= 50


def test_waste_and_carbon_department_scope_filter():
    user = User(id=uuid4(), name="车间负责人")

    dept_grant = UserRoleGrant(scope_type=SCOPE_DEPARTMENT, scope_dept_codes=["WS01"])
    ctx_dept = PermissionContext(user=user, permission_code="environment:hazardous-waste:read", grants=[dept_grant])
    q_dept = apply_scope_filter(
        select(HazardousWasteRecord),
        ctx_dept,
        dept_code_field=HazardousWasteRecord.workshop_code,
    )
    sql_dept = str(q_dept.compile(compile_kwargs={"literal_binds": True}))
    assert "WS01" in sql_dept

    # fail-closed: empty scope_dept_codes must filter out all rows (never return all rows)
    empty_grant = UserRoleGrant(scope_type=SCOPE_DEPARTMENT, scope_dept_codes=[])
    ctx_empty = PermissionContext(user=user, permission_code="environment:activated-carbon:read", grants=[empty_grant])
    q_empty = apply_scope_filter(
        select(ActivatedCarbonRecord),
        ctx_empty,
        dept_code_field=ActivatedCarbonRecord.workshop_code,
    )
    sql_empty = str(q_empty.compile(compile_kwargs={"literal_binds": True}))
    assert "false" in sql_empty.lower()

    # all scope: no workshop filter
    all_grant = UserRoleGrant(scope_type=SCOPE_ALL)
    ctx_all = PermissionContext(user=user, permission_code="environment:hazardous-waste:read", grants=[all_grant])
    q_all = apply_scope_filter(
        select(HazardousWasteRecord),
        ctx_all,
        dept_code_field=HazardousWasteRecord.workshop_code,
    )
    assert "WHERE" not in str(q_all)
