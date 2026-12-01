"""Identity 模块对外公开的 API。

其他模块只能通过本文件调用 identity 的内部实现，不得直接 import
`app.platform.identity.service`（AGENTS.md 模块所有权规则）。
"""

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

# 按关键词反查用户 id 的上限：模糊搜索只用于缩小审计/联系人范围，超出即视为过宽
_KEYWORD_USER_LIMIT = 2000

__all__ = [
    "UserBrief",
    "ensure_identity_user",
    "find_user_ids_by_keyword",
    "list_grantable_user_ids",
    "resolve_person_user_id",
    "resolve_user_briefs",
    "resolve_user_names",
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
