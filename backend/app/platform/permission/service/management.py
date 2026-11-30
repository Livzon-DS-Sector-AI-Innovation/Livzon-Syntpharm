"""权限服务：注册表同步 + 初始超管挂载 + 授权/角色业务规则。

sync_registry 是「代码注册表为唯一权威、DB 只读镜像」的落地：
启动时幂等同步，不物理删除、不复活已退役项。
"""

import logging
import uuid

from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import async_session_factory
from app.core.exceptions import ForbiddenException
from app.platform.identity.models import User
from app.platform.permission.cache import evict_user_permission_cache
from app.platform.permission.constants import MIN_ACTIVE_SUPERADMINS, RETIRED_ROLE_TYPES
from app.platform.permission.models import (
    GRANT_ACTIVE,
    GRANT_DISABLED,
    PERMISSION_ACTIVE,
    SCOPE_ALL,
    SCOPE_SELF,
    ApiBinding,
    Permission,
    Role,
    RolePermission,
    UserRoleGrant,
)
from app.platform.permission.registry import (
    ALL_BUILTIN_ROLES,
    ALL_PERMISSIONS,
    API_BINDINGS,
    BUILTIN_ROLE_PERMISSIONS,
    RETIRED_MODULE_CODES,
)
from app.platform.permission.repository import GrantRepository, RoleRepository

logger = logging.getLogger(__name__)


async def _get_permission_by_code(db: AsyncSession, code: str) -> Permission | None:
    result = await db.execute(
        select(Permission).where(
            Permission.code == code,
            Permission.is_deleted == False,  # noqa: E712
        )
    )
    return result.scalar_one_or_none()


async def _get_role_by_code(db: AsyncSession, code: str) -> Role | None:
    result = await db.execute(
        select(Role).where(
            Role.code == code,
            Role.is_deleted == False,  # noqa: E712
        )
    )
    return result.scalar_one_or_none()


async def _get_role_by_code_with_deleted(db: AsyncSession, code: str) -> Role | None:
    """同步专用：含软删除行按 code 查询。

    `permission.roles.code` 上有全局唯一约束，若历史内置角色被软删除，
    同步时按「未删除」查询查不到就会重复插入并触发唯一冲突，导致整个
    权限目录（含新增权限码与接口绑定）同步失败。同步只更新展示字段，
    已删除行保持删除状态即可，不应被复活。
    """
    result = await db.execute(select(Role).where(Role.code == code))
    return result.scalars().first()


async def _get_permission_by_code_with_deleted(db: AsyncSession, code: str) -> Permission | None:
    """同步专用：含软删除行按 code 查询，原因同 `_get_role_by_code_with_deleted`。"""
    result = await db.execute(select(Permission).where(Permission.code == code))
    return result.scalars().first()


async def sync_registry() -> None:
    """幂等同步 registry 声明到 DB（权限码 / 角色 / 角色权限 / 接口绑定）。"""
    async with async_session_factory() as db:
        await _sync_permissions(db)
        await _sync_roles(db)
        await _sync_role_permissions(db)
        await _sync_api_bindings(db)
        await db.commit()
    logger.info("Permission registry synced")


async def _sync_permissions(db: AsyncSession) -> None:
    # 注意：遍历 ALL_PERMISSIONS（= 平台码 + 业务模块访问码）。
    # 历史上这里写死 PLATFORM_PERMISSIONS，导致往 ALL_PERMISSIONS 里加的业务码
    # 无法同步进 permission 表（权限目录里看不到、无法授权）。
    for p in ALL_PERMISSIONS:
        existing = await _get_permission_by_code_with_deleted(db, p.code)
        if existing is None:
            db.add(
                Permission(
                    code=p.code,
                    name=p.name,
                    module=p.module,
                    resource=p.resource,
                    action=p.action,
                    description=p.description or None,
                    status=PERMISSION_ACTIVE,
                    is_builtin=True,
                )
            )
            continue
        if existing.is_deleted:
            # 历史软删除的权限码：保持删除状态，不复活也不重复插入（code 唯一）
            continue
        # 只更新描述性字段，不改 status（退役不可复活）
        existing.name = p.name
        existing.module = p.module
        existing.resource = p.resource
        existing.action = p.action
        if p.description:
            existing.description = p.description


async def _sync_roles(db: AsyncSession) -> None:
    for r in ALL_BUILTIN_ROLES:
        existing = await _get_role_by_code_with_deleted(db, r.code)
        if existing is None:
            db.add(
                Role(
                    code=r.code,
                    name=r.name,
                    category=r.category,
                    role_type=r.role_type,
                    module_code=r.module_code,
                    description=r.description,
                    is_builtin=True,
                    is_superuser=r.is_superuser,
                    status=GRANT_ACTIVE,
                )
            )
            continue
        if existing.is_deleted:
            # 历史软删除的内置角色：保持删除状态，不复活也不重复插入（code 唯一）
            continue
        existing.name = r.name
        existing.category = r.category
        existing.role_type = r.role_type
        existing.module_code = r.module_code
        existing.description = r.description
        existing.is_superuser = r.is_superuser
        existing.is_builtin = True

    await _retire_legacy_role_types(db)
    await _retire_orphan_builtin_roles(db)


async def _retire_legacy_role_types(db: AsyncSession) -> int:
    """退役历史 role_type（head / manager）的内置角色，并驱逐受影响用户的权限缓存。

    判据与迁移 0203 保持一致：`is_builtin` + 未删除 + active，且
    `role_type IN RETIRED_ROLE_TYPES` 或 code 以 `:head` / `:manager` 结尾
    （code 并集只兜底历史脏数据；`is_builtin` 防止误伤人工建的同名岗位角色）。

    与 `_retire_orphan_builtin_roles` 的差异：后者按「模块下线」判据且不做缓存驱逐，
    本次不扩大范围，仅记录。
    """
    result = await db.execute(
        select(Role).where(
            Role.is_builtin.is_(True),
            Role.is_deleted.is_(False),
            Role.status == GRANT_ACTIVE,
            or_(
                Role.role_type.in_(RETIRED_ROLE_TYPES),
                Role.code.like("%:head"),
                Role.code.like("%:manager"),
            ),
        )
    )
    roles = list(result.scalars().all())

    grant_repo = GrantRepository()
    for role in roles:
        # 必须先取 user_ids：授权停用后再查会得到空集，缓存将无法驱逐。
        user_ids = await grant_repo.list_active_user_ids_by_role(db, role.id)
        role.status = GRANT_DISABLED
        await db.execute(
            update(UserRoleGrant)
            .where(
                UserRoleGrant.role_id == role.id,
                UserRoleGrant.status == GRANT_ACTIVE,
                UserRoleGrant.is_deleted.is_(False),
            )
            .values(status=GRANT_DISABLED)
        )
        for user_id in user_ids:
            await evict_user_permission_cache(user_id)
        logger.warning(
            "停用历史角色类型的内置角色",
            extra={
                "role_code": role.code,
                "module_code": role.module_code or "",
                "role_type": role.role_type,
                "affected_user_count": len(user_ids),
                "biz_module": "permission",
            },
        )
    return len(roles)


async def _retire_orphan_builtin_roles(db: AsyncSession) -> int:
    """停用已下线模块的内置角色及其授权（TC-010：agent 残留角色）。

    只处理 `RETIRED_MODULE_CODES` 显式登记的下线模块，原因见注册表注释：
    不能把「本分支注册表里没有」当成下线判据，否则多分支并行时会误伤。

    不物理删除：角色行保留可追溯，生效权限计算本身已过滤 `Role.status`，
    置 disabled 即断权。

    本函数不做权限缓存驱逐（与 `_retire_legacy_role_types` 的已知差异，本次不扩大范围）。
    """
    if not RETIRED_MODULE_CODES:
        return 0

    result = await db.execute(
        select(Role).where(
            Role.is_builtin == True,  # noqa: E712
            Role.is_deleted == False,  # noqa: E712
            Role.status == GRANT_ACTIVE,
            Role.module_code.in_(RETIRED_MODULE_CODES),
        )
    )
    orphans = list(result.scalars().all())
    for role in orphans:
        role.status = GRANT_DISABLED
        await db.execute(
            update(UserRoleGrant)
            .where(
                UserRoleGrant.role_id == role.id,
                UserRoleGrant.status == GRANT_ACTIVE,
                UserRoleGrant.is_deleted == False,  # noqa: E712
            )
            .values(status=GRANT_DISABLED)
        )
        logger.warning(
            "停用已下线模块的内置角色",
            extra={"role_code": role.code, "module_code": role.module_code or "", "biz_module": "permission"},
        )
    return len(orphans)


async def _sync_role_permissions(db: AsyncSession) -> None:
    for role_code, codes in BUILTIN_ROLE_PERMISSIONS.items():
        role = await _get_role_by_code(db, role_code)
        if role is None:
            continue
        # 手工接管：系统管理员改过这个内置角色的权限后，同步不再覆盖（可「恢复默认」解除）
        if role.sync_locked:
            logger.info("内置角色已被手工接管，跳过自动扩量", extra={"role_code": role_code})
            continue
        for code in codes:
            result = await db.execute(
                select(RolePermission.id).where(
                    RolePermission.role_id == role.id,
                    RolePermission.permission_code == code,
                    RolePermission.is_deleted == False,  # noqa: E712
                )
            )
            if result.scalar_one_or_none() is None:
                db.add(RolePermission(role_id=role.id, permission_code=code))


async def reset_role_to_default(db: AsyncSession, role: Role) -> int:
    """把内置角色的权限恢复为注册表装配值，并重新纳入自动扩量。

    返回恢复后的权限码数量。非内置角色或注册表里没有该角色时抛 ForbiddenException。
    """
    codes = BUILTIN_ROLE_PERMISSIONS.get(role.code)
    if not role.is_builtin or codes is None:
        raise ForbiddenException("只能对内置角色执行「恢复默认」")

    # 复用 repository 的全量覆盖逻辑（会复活历史行，避免撞 (role_id, code) 唯一约束）
    await RoleRepository().set_role_permissions(db, role.id, list(codes))
    role.sync_locked = False
    logger.info(
        "内置角色已恢复默认权限",
        extra={"role_code": role.code, "permission_count": len(codes)},
    )
    return len(codes)


async def _sync_api_bindings(db: AsyncSession) -> None:
    for b in API_BINDINGS:
        result = await db.execute(
            select(ApiBinding.id).where(
                ApiBinding.method == b.method,
                ApiBinding.route_template == b.route_template,
                ApiBinding.is_deleted == False,  # noqa: E712
            )
        )
        if result.scalar_one_or_none() is None:
            db.add(
                ApiBinding(
                    permission_code=b.permission_code,
                    method=b.method,
                    route_template=b.route_template,
                    scope_required=b.scope_required,
                    status=PERMISSION_ACTIVE,
                )
            )
            continue


async def ensure_superadmin(db: AsyncSession, username: str) -> None:
    """给指定用户名挂 super_admin 角色（幂等，无则创建授权）。"""
    from app.platform.identity.repository import UserRepository

    if not username:
        return

    user_repo = UserRepository()
    user = await user_repo.get_by_username(db, username)
    if user is None:
        return

    super_role = await _get_role_by_code(db, "super_admin")
    if super_role is None:
        logger.warning("super_admin role missing, skip bootstrap")
        return

    result = await db.execute(
        select(UserRoleGrant.id).where(
            UserRoleGrant.user_id == user.id,
            UserRoleGrant.role_id == super_role.id,
            UserRoleGrant.is_deleted == False,  # noqa: E712
        )
    )
    if result.scalar_one_or_none() is not None:
        return

    db.add(
        UserRoleGrant(
            user_id=user.id,
            role_id=super_role.id,
            scope_type=SCOPE_ALL,
            status=GRANT_ACTIVE,
            version=1,
        )
    )
    logger.info("Granted super_admin to %s", username)


async def bootstrap_initial_superadmin() -> None:
    """给初始管理员（BOOTSTRAP_ADMIN_USERNAME）挂 super_admin 角色（幂等）。"""
    settings = get_settings()
    async with async_session_factory() as db:
        await ensure_superadmin(db, settings.BOOTSTRAP_ADMIN_USERNAME)
        await db.commit()


# ── 防自我提权 guard ─────────────────────────────────────────────


async def get_role(db: AsyncSession, role_id: uuid.UUID) -> Role | None:
    result = await db.execute(
        select(Role).where(
            Role.id == role_id,
            Role.is_deleted == False,  # noqa: E712
        )
    )
    return result.scalar_one_or_none()


async def count_active_superadmins(db: AsyncSession) -> int:
    """生效超管数量：委托仓储实现，口径与 identity 删除守卫完全一致。

    包含「账号未删除且未停用」过滤，避免停用/删除的超管占位，
    让守卫以为还有足够名额。
    """
    return await GrantRepository().count_active_superusers(db)


def guard_self_escalation(actor_id: uuid.UUID | None, grant: UserRoleGrant) -> None:
    """禁止修改 / 删除自己的授权。"""
    if grant.user_id == actor_id:
        raise ForbiddenException("不能修改自己的授权")


async def guard_last_superadmin(db: AsyncSession, grant: UserRoleGrant) -> None:
    """移除/停用系统管理员授权前，确保移除后仍有至少 2 名活跃系统管理员。

    阈值从「最后一名」提到「最后两名」：只有系统管理员能授出系统管理员角色，
    唯一超管账号一旦丢失（离职/锁定），守卫本身会挡住恢复路径，只能改库。
    """
    role = await get_role(db, grant.role_id)
    if role is None or not role.is_superuser:
        return
    if grant.status != GRANT_ACTIVE or grant.is_deleted:
        return
    # 当前活跃超管数 - 1（本次被移除的这条）必须仍 >= MIN_ACTIVE_SUPERADMINS
    if await count_active_superadmins(db) <= MIN_ACTIVE_SUPERADMINS:
        raise ForbiddenException(f"系统管理员至少保留 {MIN_ACTIVE_SUPERADMINS} 名，无法移除或停用")


# ── 管理员分级：防越级提权 + 超管账号保护 ─────────────────────────────


async def effective_permission_codes(db: AsyncSession, user: User) -> set[str]:
    """用户当前有效权限码集合；超级管理员返回全部已登记权限码。

    用于「管理员分级」判定：下级管理员只能管理权限严格低于自己的账号。
    结果会缓存到 Redis（默认 60 秒），减少每次请求都重查授权表的开销。
    """
    from app.platform.permission.cache import (
        get_cached_is_superuser,
        get_cached_permission_codes,
        set_cached_is_superuser,
        set_cached_permission_codes,
    )

    cached_super = await get_cached_is_superuser(user.id)
    if cached_super is None:
        cached_super = await GrantRepository().is_superuser(db, user)
        await set_cached_is_superuser(user.id, cached_super)

    if cached_super:
        result = await db.execute(
            select(Permission.code).where(Permission.is_deleted == False)  # noqa: E712
        )
        return set(result.scalars().all())

    cached_codes = await get_cached_permission_codes(user.id)
    if cached_codes is not None:
        return cached_codes

    result = await db.execute(
        select(RolePermission.permission_code)
        .join(Role, Role.id == RolePermission.role_id)
        .join(UserRoleGrant, UserRoleGrant.role_id == Role.id)
        .where(
            UserRoleGrant.user_id == user.id,
            UserRoleGrant.status == GRANT_ACTIVE,
            UserRoleGrant.is_deleted == False,  # noqa: E712
            Role.status == GRANT_ACTIVE,
            Role.is_deleted == False,  # noqa: E712
            RolePermission.is_deleted == False,  # noqa: E712
        )
        .distinct()
    )
    codes = set(result.scalars().all())
    await set_cached_permission_codes(user.id, codes)
    return codes


async def guard_manage_target(
    db: AsyncSession,
    actor: User,
    target: User,
    *,
    resource_label: str = "账号",
) -> None:
    """管理目标账号前的分级校验（用户管理 / 授权管理通用）。

    - 目标是超级管理员 → 仅允许超级管理员操作（超管平级可互管）；
    - 非超级管理员操作者 → 目标权限码必须是操作者权限码的**真子集**（只能向下管理，
      平级 / 上级 / 权限不重叠的账号一律不允许）。
    """
    if await GrantRepository().is_superuser(db, target):
        if not await GrantRepository().is_superuser(db, actor):
            raise ForbiddenException(f"不能操作超级管理员的{resource_label}")
        return

    if await GrantRepository().is_superuser(db, actor):
        return

    actor_perms = await effective_permission_codes(db, actor)
    target_perms = await effective_permission_codes(db, target)
    if not (target_perms < actor_perms):
        raise ForbiddenException(f"不能操作权限不低于你的{resource_label}")


async def assert_actor_can_grant_role(db: AsyncSession, actor: User, role: Role) -> None:
    """授角色前的防越权校验。

    - 授予超级管理员角色 → 操作者本人必须是超级管理员；
    - 其余角色 → 该角色所含权限码必须 ⊆ 操作者权限码（否则授出自己都没有的权限）。
    """
    if role.is_superuser:
        if not await GrantRepository().is_superuser(db, actor):
            raise ForbiddenException("只有超级管理员能授予超级管理员角色")
        return

    if await GrantRepository().is_superuser(db, actor):
        return

    actor_perms = await effective_permission_codes(db, actor)
    role_perms = set(await RoleRepository().list_role_permission_codes(db, role.id))
    if not (role_perms <= actor_perms):
        raise ForbiddenException("不能授予超出你权限范围的角色")


def _scope_covers(
    actor_scope: str,
    actor_codes: list[str] | None,
    target_scope: str,
    target_codes: list[str],
) -> bool:
    """操作者的数据范围是否覆盖目标范围。

    all 覆盖一切；部门档要求目标部门码 ⊆ 操作者部门码；self 只能覆盖 self。
    """
    if actor_scope == SCOPE_ALL:
        return True
    if target_scope == SCOPE_ALL:
        return False
    if target_scope == SCOPE_SELF:
        return True
    if actor_scope == SCOPE_SELF:
        return False
    # 剩余都是部门档：目标部门码必须落在操作者部门码内
    target_set = set(target_codes or [])
    if not target_set:
        return False
    return target_set <= set(actor_codes or [])


async def assert_actor_can_grant_scope(
    db: AsyncSession,
    actor: User,
    *,
    scope_type: str,
    scope_dept_codes: list[str] | None,
) -> None:
    """数据范围上限：非超管授出的范围不能超过自己「授予 grant:manage」那条授权的范围。"""
    if await GrantRepository().is_superuser(db, actor):
        return

    grants = await GrantRepository().get_grants_for_permission(db, actor.id, "platform:grant:manage")
    if not grants:
        raise ForbiddenException("无法确定你的数据范围，拒绝授权")

    for grant in grants:
        if _scope_covers(
            grant.scope_type,
            grant.scope_dept_codes,
            scope_type,
            scope_dept_codes or [],
        ):
            return
    raise ForbiddenException("不能授予超出你数据范围的范围")
