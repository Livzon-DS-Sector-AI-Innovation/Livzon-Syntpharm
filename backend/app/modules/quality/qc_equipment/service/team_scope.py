"""本班组数据范围判定（fail-closed，通过 hr.public_api 解析真实部门树）."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import PermissionContext
from app.core.exceptions import ForbiddenException
from app.modules.hr import public_api as hr_public_api
from app.modules.quality.qc_equipment.models import QcEquipment
from app.platform.permission.service.authorization import is_superuser_with_cache
from app.platform.permission.service.management import effective_permission_codes


@dataclass(frozen=True)
class TeamEditScope:
    is_admin: bool
    has_active_profile: bool
    hr_department_ids: frozenset[uuid.UUID]
    department_names: frozenset[str]
    has_update_permission: bool = False

    def can_edit_team(self, team_dept_id: uuid.UUID | None, team_name: str | None) -> bool:
        if self.is_admin:
            return True
        if not self.has_active_profile or not self.hr_department_ids:
            return False
        if team_dept_id is not None:
            return team_dept_id in self.hr_department_ids
        # 历史未匹配树节点的纯文本行：仅精确命中本班组名称时可编辑
        cleaned = (team_name or "").strip()
        return bool(cleaned and cleaned in self.department_names)

    def can_edit_equipment(self, eq: QcEquipment) -> bool:
        return self.can_edit_team(eq.team_dept_id, eq.team_name)


async def resolve_team_edit_scope(
    db: AsyncSession,
    *,
    user: Any,
    ctx: PermissionContext,
) -> TeamEditScope:
    """解析当前用户的班组编辑范围与权限标志（非管理员 fail-closed）."""
    is_super = bool(
        getattr(ctx, "is_superuser", False)
        or getattr(user, "is_superuser", False)
        or await is_superuser_with_cache(db, user)
    )
    if is_super:
        return TeamEditScope(
            is_admin=True,
            has_active_profile=True,
            hr_department_ids=frozenset(),
            department_names=frozenset(),
            has_update_permission=True,
        )

    codes = await effective_permission_codes(db, user)
    is_admin = ("quality:admin:read" in codes) or ("quality:qc-equipment:approve" in codes)
    has_update = "quality:qc-equipment:update" in codes

    if is_admin:
        return TeamEditScope(
            is_admin=True,
            has_active_profile=True,
            hr_department_ids=frozenset(),
            department_names=frozenset(),
            has_update_permission=has_update,
        )

    open_id = getattr(user, "feishu_open_id", None) or ""
    raw_scope = await hr_public_api.get_user_department_scope(db, feishu_open_id=open_id)
    return TeamEditScope(
        is_admin=False,
        has_active_profile=bool(raw_scope["has_active_profile"]),
        hr_department_ids=frozenset(raw_scope["hr_department_ids"]),
        department_names=frozenset(raw_scope["department_names"]),
        has_update_permission=has_update,
    )


def assert_can_edit_target_team(
    scope: TeamEditScope,
    *,
    team_dept_id: uuid.UUID | None,
    team_name: str | None,
    action_label: str = "操作",
) -> None:
    """校验用户是否有权对目标班组执行写操作，无权一律抛出 403."""
    if scope.is_admin:
        return
    if not scope.has_active_profile or not scope.hr_department_ids:
        raise ForbiddenException("您的账号未关联有效的班组组织档案，无法执行写操作，请联系管理员配置")
    if not scope.can_edit_team(team_dept_id, team_name):
        raise ForbiddenException(f"仅可{action_label}本班组及下级设备，跨班组调整请联系管理员")


def assert_can_edit_equipment(
    scope: TeamEditScope,
    eq: QcEquipment,
    *,
    target_team_dept_id: uuid.UUID | None = None,
    target_team_name: str | None = None,
    team_changed: bool = False,
) -> None:
    """编辑设备时同时校验修改前与修改后归属班组，防止越权篡改归属."""
    assert_can_edit_target_team(
        scope,
        team_dept_id=eq.team_dept_id,
        team_name=eq.team_name,
        action_label="编辑",
    )
    if team_changed:
        assert_can_edit_target_team(
            scope,
            team_dept_id=target_team_dept_id,
            team_name=target_team_name,
            action_label="转入",
        )
