"""模块联系人查询（无权限页「该找谁申请」的数据源）。

设计要点：
- 只返回姓名与用户 id，不返回账号、手机、邮箱、部门：联系人姓名属内部协作信息，
  联系方式属个人信息，不在无权限页下发；
- 一次 SQL 取「模块代表 + 模块负责人」两类内置角色的授权，再用
  ``identity.public_api.resolve_user_briefs`` 批量补姓名，避免按角色各查一次，
  也不直接查询 identity 的 ORM 模型；
- 只算生效授权与启用账号：停用授权、软删角色、停用/删除账号都不应再被当作联系人。

本模块只做查询，不写 HTTP、不提交事务。
"""

import logging
import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.platform.identity.public_api import resolve_user_briefs
from app.platform.permission.constants import ROLE_TYPE_DELEGATE, ROLE_TYPE_OWNER
from app.platform.permission.models import GRANT_ACTIVE, Role, UserRoleGrant

logger = logging.getLogger(__name__)

# identity.users.status 的启用值（与 identity 模块默认值一致，无导出常量）
USER_STATUS_ACTIVE = "active"


@dataclass(frozen=True)
class ModuleContact:
    """模块联系人（仅姓名）。"""

    user_id: uuid.UUID
    name: str


@dataclass(frozen=True)
class ModuleContacts:
    """某模块的代表与负责人名单，均按姓名排序、已去重。"""

    delegates: tuple[ModuleContact, ...] = ()
    owners: tuple[ModuleContact, ...] = ()


def _to_items(bucket: dict[uuid.UUID, str]) -> tuple[ModuleContact, ...]:
    return tuple(
        ModuleContact(user_id=user_id, name=name)
        for user_id, name in sorted(bucket.items(), key=lambda item: (item[1], str(item[0])))
    )


async def list_module_contacts(db: AsyncSession, module_code: str) -> ModuleContacts:
    """列出模块代表与模块负责人（生效授权 + 启用账号）。"""
    stmt = (
        select(Role.role_type, UserRoleGrant.user_id)
        .join(Role, Role.id == UserRoleGrant.role_id)
        .where(
            Role.module_code == module_code,
            Role.role_type.in_((ROLE_TYPE_DELEGATE, ROLE_TYPE_OWNER)),
            Role.is_deleted == False,  # noqa: E712
            UserRoleGrant.status == GRANT_ACTIVE,
            UserRoleGrant.is_deleted == False,  # noqa: E712
        )
    )
    rows = (await db.execute(stmt)).all()

    briefs = await resolve_user_briefs(db, {user_id for _, user_id in rows})

    delegates: dict[uuid.UUID, str] = {}
    owners: dict[uuid.UUID, str] = {}
    for role_type, user_id in rows:
        brief = briefs.get(user_id)
        if brief is None or brief.is_deleted or brief.status != USER_STATUS_ACTIVE or not brief.name:
            continue
        bucket = delegates if role_type == ROLE_TYPE_DELEGATE else owners
        bucket.setdefault(user_id, brief.name)

    return ModuleContacts(delegates=_to_items(delegates), owners=_to_items(owners))


__all__ = ["ModuleContact", "ModuleContacts", "list_module_contacts"]
