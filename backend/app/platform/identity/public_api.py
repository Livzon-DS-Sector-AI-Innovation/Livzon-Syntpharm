"""Identity 模块对外公开的 API。

其他模块只能通过本文件调用 identity 的内部实现，不得直接 import
`app.platform.identity.service`（AGENTS.md 模块所有权规则）。
"""

import logging
from collections.abc import Iterable
from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.platform.identity.models import User
from app.platform.identity.service import _verify_feishu_callback_signature
from app.platform.identity.service import ensure_identity_user as _ensure_identity_user
from app.shared.sql_utils import LIKE_ESCAPE, contains_pattern

logger = logging.getLogger(__name__)

# 按关键词反查用户 id 的上限：模糊搜索只用于缩小审计/联系人范围，超出即视为过宽
_KEYWORD_USER_LIMIT = 2000

__all__ = [
    "DisableUserResult",
    "UserBrief",
    "UserDirectoryEntry",
    "UserHandle",
    "disable_user_by_open_id",
    "ensure_identity_user",
    "find_user_ids_by_keyword",
    "list_grantable_user_ids",
    "list_user_departments",
    "resolve_person_user_id",
    "resolve_user_briefs",
    "resolve_user_handles",
    "resolve_user_names",
    "search_user_directory",
    "user_exists",
    "verify_feishu_callback_signature",
]


@dataclass(frozen=True)
class UserBrief:
    """人员展示用最小信息集（其他模块做姓名/账号/头像回显）。"""

    id: UUID
    name: str
    username: str | None
    avatar_url: str | None
    status: str
    is_deleted: bool


def verify_feishu_callback_signature(
    *,
    encrypt_key: str | None,
    raw_body: bytes,
    timestamp: str | None,
    nonce: str | None,
    signature: str | None,
) -> bool:
    """校验飞书回调签名（HMAC-SHA256）。

    未配置 `encrypt_key` 时返回 `True`，由调用方的 verification token 校验兜底。
    """
    return _verify_feishu_callback_signature(
        encrypt_key=encrypt_key,
        raw_body=raw_body,
        timestamp=timestamp,
        nonce=nonce,
        signature=signature,
    )


async def resolve_user_names(db: AsyncSession, user_ids: Iterable[UUID]) -> dict[UUID, str]:
    """批量把用户 ID 解析为姓名，供其他模块回显「操作人」等场景使用。

    其他模块需要显示人员姓名时调用本函数，不要直接查询 identity 的 ORM 模型。
    """
    ids = set(user_ids)
    if not ids:
        return {}
    result = await db.execute(select(User).where(User.id.in_(ids)))
    return {user.id: user.name for user in result.scalars().all()}


async def resolve_user_briefs(db: AsyncSession, user_ids: Iterable[UUID]) -> dict[UUID, UserBrief]:
    """批量取人员展示信息（姓名 / 账号 / 头像 / 状态）。

    其他模块需要回显操作者信息时调用本函数，不要直接查询 identity 的 ORM 模型。
    这里不过滤停用/软删账号：历史流水仍需显示当时的人名，由调用方决定过滤口径。
    """
    ids = set(user_ids)
    if not ids:
        return {}
    rows = (
        await db.execute(
            select(
                User.id,
                User.name,
                User.username,
                User.avatar_thumb,
                User.avatar_url,
                User.status,
                User.is_deleted,
            ).where(User.id.in_(ids))
        )
    ).all()
    return {
        user_id: UserBrief(
            id=user_id,
            name=name,
            username=username,
            avatar_url=avatar_thumb or avatar_url,
            status=status,
            is_deleted=is_deleted,
        )
        for user_id, name, username, avatar_thumb, avatar_url, status, is_deleted in rows
    }


async def find_user_ids_by_keyword(db: AsyncSession, keyword: str) -> list[UUID]:
    """按姓名/账号模糊搜索用户 id（LIKE 元字符已转义，供其他模块做关键词过滤）。"""
    value = keyword.strip()
    if not value:
        return []
    pattern = contains_pattern(value)
    result = await db.execute(
        select(User.id)
        .where(
            or_(
                User.name.ilike(pattern, escape=LIKE_ESCAPE),
                User.username.ilike(pattern, escape=LIKE_ESCAPE),
            )
        )
        .limit(_KEYWORD_USER_LIMIT)
    )
    return list(result.scalars().all())


async def list_grantable_user_ids(
    session: AsyncSession,
    *,
    exclude_user_ids: list[UUID] | None = None,
) -> list[UUID]:
    """「全员授权」目标人群：启用账号 + HR 在册，与选人下拉完全同口径。

    只返回 ``identity.users.id``；未建号的 HR 员工、离职/调出档案、停用账号
    都不参与，避免一次全员操作隐式产生大量账号。
    """
    from app.platform.identity.repository import UserRepository

    return await UserRepository().list_active_user_ids(session, exclude_user_ids=exclude_user_ids)


async def ensure_identity_user(session: AsyncSession, employee_profile_id: UUID) -> UUID:
    """按 HR 员工档案幂等地确保存在平台账号，返回 ``identity.users.id``。

    权限授予仍以 ``identity.users.id`` 为键；被授权人可能尚未登录，授权前先
    通过本函数物化账号行（#219 预授权接缝）。
    """
    user = await _ensure_identity_user(session, employee_profile_id)
    return user.id


async def resolve_person_user_id(session: AsyncSession, person_id: UUID) -> UUID | None:
    """把人员引用归一化成 ``identity.users.id``（#219 迁移期兼容接缝）。

    前端选择器返回的是 ``hr.employee_profiles.id``，而旧业务列的外键仍是
    ``identity.users.id``。这里先按账号 id 查；查不到就把入参当作 HR 档案 id，
    按需建号（幂等）后返回账号 id；两者都不存在时返回 ``None``。

    待业务列全部改指 ``employee_profiles.id`` 后可删除本函数。
    """
    user = await session.get(User, person_id)
    if user is not None and not user.is_deleted:
        return user.id
    try:
        return await ensure_identity_user(session, person_id)
    except AppException:
        return None


async def user_exists(session: AsyncSession, user_id: UUID) -> bool:
    """账号是否存在且未软删（跨模块校验人员引用时使用，不要直接查 ORM 模型）。"""
    stmt = select(User.id).where(User.id == user_id, User.is_deleted == False)  # noqa: E712
    return await session.scalar(stmt) is not None


async def list_user_departments(session: AsyncSession) -> list[str]:
    """用户档案里出现过的部门名（去重，排除停用/软删账号与空值）。

    供其他模块的「发生部门」等筛选项在 HR 部门表无数据时回落使用。
    """
    stmt = (
        select(User.department)
        .where(
            User.is_deleted == False,  # noqa: E712
            User.department.isnot(None),
            User.department != "",
        )
        .distinct()
    )
    rows = await session.execute(stmt)
    return [str(value) for value in rows.scalars().all() if value]


@dataclass(frozen=True)
class UserDirectoryEntry:
    """人员候选（姓名 + 部门），用于业务侧选人下拉。"""

    id: UUID
    name: str
    department: str | None


async def search_user_directory(
    session: AsyncSession,
    keyword: str | None = None,
    limit: int = 50,
) -> list[UserDirectoryEntry]:
    """按姓名模糊搜索可选人员（LIKE 元字符已转义），只返回启用账号。"""
    stmt = select(User.id, User.name, User.department).where(User.is_deleted == False)  # noqa: E712
    value = (keyword or "").strip()
    if value:
        stmt = stmt.where(User.name.ilike(contains_pattern(value), escape=LIKE_ESCAPE))
    stmt = stmt.order_by(User.name.asc()).limit(max(1, limit))
    rows = (await session.execute(stmt)).all()
    return [UserDirectoryEntry(id=row.id, name=row.name or "-", department=row.department) for row in rows]


@dataclass(frozen=True)
class UserHandle:
    """处理人解析结果：账号信息 + 飞书标识（历史数据可能只有 open_id 或 user_id）。"""

    id: UUID
    name: str
    feishu_open_id: str | None
    feishu_user_id: str | None
    avatar_url: str | None


async def resolve_user_handles(
    session: AsyncSession,
    *,
    user_ids: Iterable[UUID] = (),
    feishu_tokens: Iterable[str] = (),
) -> list[UserHandle]:
    """按账号 ID 或飞书标识（open_id / 历史 user_id）批量解析处理人。

    只返回启用账号；两个集合都为空时不查库。供流程类模块回显节点处理人、
    发送飞书通知时使用，替代直接查询 identity ORM 模型。
    """
    ids = {value for value in user_ids if value is not None}
    tokens = {str(value).strip() for value in feishu_tokens if str(value or "").strip()}
    if not ids and not tokens:
        return []
    conditions = []
    if ids:
        conditions.append(User.id.in_(ids))
    if tokens:
        conditions.append(User.feishu_open_id.in_(tokens))
        conditions.append(User.feishu_user_id.in_(tokens))
    rows = (
        await session.execute(
            select(
                User.id,
                User.name,
                User.feishu_open_id,
                User.feishu_user_id,
                User.avatar_thumb,
                User.avatar_url,
            ).where(
                User.is_deleted == False,  # noqa: E712
                or_(*conditions),
            )
        )
    ).all()
    return [
        UserHandle(
            id=row.id,
            name=row.name or "-",
            feishu_open_id=row.feishu_open_id,
            feishu_user_id=row.feishu_user_id,
            avatar_url=row.avatar_thumb or row.avatar_url,
        )
        for row in rows
    ]


@dataclass(frozen=True)
class DisableUserResult:
    """按飞书 open_id 停用平台账号的结果。"""

    found: bool
    user_id: UUID | None
    already_disabled: bool
    revoked_sessions: int


async def disable_user_by_open_id(
    session: AsyncSession,
    open_id: str,
    *,
    operator_id: UUID,
    reason: str = "员工离职清退",
) -> DisableUserResult:
    """按飞书 ``open_id`` 幂等停用平台账号，并吊销会话与权限缓存。"""
    target_open_id = (open_id or "").strip()
    if not target_open_id:
        return DisableUserResult(found=False, user_id=None, already_disabled=False, revoked_sessions=0)

    user = (
        await session.execute(
            select(User).where(
                User.feishu_open_id == target_open_id,
                User.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if user is None:
        return DisableUserResult(found=False, user_id=None, already_disabled=False, revoked_sessions=0)

    if user.status == "disabled":
        return DisableUserResult(found=True, user_id=user.id, already_disabled=True, revoked_sessions=0)

    from app.platform.identity.session import revoke_all_user_sessions
    from app.platform.permission.public_api import (
        assert_superadmin_disable_allowed,
        evict_user_permission_cache,
    )

    await assert_superadmin_disable_allowed(session, user.id)
    user.status = "disabled"
    user.updated_by = operator_id
    await session.flush()

    revoked = 0
    try:
        revoked = await revoke_all_user_sessions(user.id)
    except Exception:
        logger.warning(
            "failed to revoke sessions after disabling user",
            extra={"target_user_id": str(user.id), "reason": reason},
            exc_info=True,
        )

    try:
        await evict_user_permission_cache(user.id)
    except Exception:
        logger.warning(
            "failed to evict permission cache after disabling user",
            extra={"target_user_id": str(user.id), "reason": reason},
            exc_info=True,
        )

    logger.info(
        "user disabled by open_id",
        extra={
            "target_user_id": str(user.id),
            "operator_id": str(operator_id),
            "revoked_sessions": revoked,
            "reason": reason,
        },
    )
    return DisableUserResult(found=True, user_id=user.id, already_disabled=False, revoked_sessions=revoked)
