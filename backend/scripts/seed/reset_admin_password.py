"""重置账号密码（应急运维脚本）。

适用场景：管理员忘记密码、账号被误锁或误删，导致无法登录后台。
典型排查顺序见 `docs/` 的运维说明；本脚本只做「让账号重新可登录」这一件事。

用法（在 backend 容器内执行，工作目录 /app）：

    # 1) 只查看状态，不做任何修改（默认即 dry-run）
    python scripts/seed/reset_admin_password.py --username admin

    # 2) 实际重置密码：交互式输入，不回显、不落 shell 历史
    python scripts/seed/reset_admin_password.py --username admin --apply

    # 3) 账号被误删过、或角色丢失导致登录后菜单为空时，顺带恢复超管授权
    python scripts/seed/reset_admin_password.py --username admin --apply --grant-super-admin

改动范围：
- `identity.users` 一行：密码哈希、强制改密标记、失败计数、锁定时间、软删标记、状态；
- 仅在显式传 `--grant-super-admin` 且确实缺授权时，追加一条 `permission.user_role_grants`。

不触碰其他表，不修改 `.env`。
"""

from __future__ import annotations

import argparse
import asyncio
import getpass
import sys
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

# 允许用 `python scripts/seed/reset_admin_password.py` 直接运行：
# 把 backend 根目录放进 sys.path，否则找不到 app 包（容器内工作目录是 /app）
_BACKEND_DIR = Path(__file__).resolve().parents[2]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.core.database import async_session_factory  # noqa: E402
from app.platform.identity.models import User  # noqa: E402
from app.platform.identity.service import hash_password  # noqa: E402
from app.platform.permission.models import SCOPE_ALL, Role, UserRoleGrant  # noqa: E402

#: 密码最短长度（仅提示，不阻断：登录本身不校验策略）
MIN_PASSWORD_LENGTH = 8


def _mask_ts(value: datetime | None) -> str:
    return value.strftime("%Y-%m-%d %H:%M:%S") if value else "—"


def _print_state(user: User) -> None:
    """打印账号关键状态，便于判断到底卡在哪一环。"""
    print("=" * 60)
    print("账号状态")
    print("=" * 60)
    rows = [
        ("用户名", user.username or "—"),
        ("姓名", user.name or "—"),
        ("来源", user.auth_source or "—"),
        ("状态", user.status or "—"),
        ("是否已删除", "是（登录会被拒绝）" if user.is_deleted else "否"),
        ("是否设置密码", "是" if user.password_hash else "否（如飞书账号，无法用密码登录）"),
        ("密码最后修改", _mask_ts(user.password_updated_at)),
        ("连续失败次数", str(user.failed_login_attempts or 0)),
        ("锁定截止", _mask_ts(user.locked_until)),
        ("最近登录", _mask_ts(user.last_login_at)),
    ]
    for label, value in rows:
        print(f"  {label:<12}{value}")

    if user.locked_until and user.locked_until > datetime.now(UTC):
        print(f"\n  ⚠ 账号当前处于锁定中（至 {_mask_ts(user.locked_until)}）→ 登录会直接拒绝")
    if user.is_deleted:
        print("\n  ⚠ 账号已被软删除：登录查询会过滤掉它，表现同样是「账号或密码错误」")
    if not user.password_hash:
        print("\n  ⚠ 该账号没有密码（通常是飞书账号）：用「账号密码登录」永远失败")
    if (user.auth_source or "") == "feishu":
        print("\n  提示：这是飞书来源账号。重置密码后会同时具备本地密码登录能力（管理员通常就该如此）")


async def _print_roles(db: AsyncSession, user: User) -> list[str]:
    """列出用户当前生效的角色编码；登录成功但菜单为空时，问题就在这里。"""
    stmt = (
        select(Role.code)
        .join(UserRoleGrant, UserRoleGrant.role_id == Role.id)
        .where(
            UserRoleGrant.user_id == user.id,
            UserRoleGrant.is_deleted == False,  # noqa: E712 - SQLAlchemy 表达式必须用 ==
            UserRoleGrant.status == "active",
        )
    )
    codes = list((await db.execute(stmt)).scalars().all())
    print("\n" + "=" * 60)
    print("当前角色")
    print("=" * 60)
    if codes:
        for code in codes:
            print(f"  - {code}")
    else:
        print("  （无任何角色 → 能登录，但菜单/接口几乎没有权限）")
    return codes


async def _grant_super_admin(db: AsyncSession, user: User) -> bool:
    """确保用户拥有 super_admin 的有效授权；已存在则返回 False。"""
    role = (await db.execute(select(Role).where(Role.code == "super_admin"))).scalar_one_or_none()
    if role is None:
        print("\n  ✗ 库里没有 super_admin 角色，无法授权（需要先用迁移/种子脚本建角色）")
        return False

    existing = (
        await db.execute(
            select(UserRoleGrant).where(
                UserRoleGrant.user_id == user.id,
                UserRoleGrant.role_id == role.id,
                UserRoleGrant.is_deleted == False,  # noqa: E712
                UserRoleGrant.status == "active",
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        print("\n  · 已存在 super_admin 授权，无需重复授予")
        return False

    db.add(
        UserRoleGrant(
            user_id=user.id,
            role_id=role.id,
            scope_type=SCOPE_ALL,
            status="active",
        )
    )
    await db.flush()
    print("\n  ✓ 已授予 super_admin（数据范围 all）")
    return True


def _read_password() -> str:
    """交互式读取新密码：两次输入一致才接受，且不出现在 shell 历史里。"""
    while True:
        first = getpass.getpass("请输入新密码（输入时不显示）：")
        if len(first) < MIN_PASSWORD_LENGTH:
            print(f"  密码至少 {MIN_PASSWORD_LENGTH} 位，请重新输入")
            continue
        second = getpass.getpass("请再输入一次确认：")
        if first != second:
            print("  两次输入不一致，请重新输入")
            continue
        return first


async def main() -> int:
    parser = argparse.ArgumentParser(description="重置账号密码（默认 dry-run，不修改任何数据）")
    parser.add_argument("--username", default="admin", help="要重置的登录名，默认 admin")
    parser.add_argument("--apply", action="store_true", help="真正写入；不加此参数只查看状态")
    parser.add_argument("--password", default=None, help="新密码；不传则交互式输入（推荐）")
    parser.add_argument(
        "--grant-super-admin",
        action="store_true",
        help="同时确保该账号拥有 super_admin 授权（账号被误删/角色丢失时用）",
    )
    args = parser.parse_args()

    identifier = args.username.strip()
    async with async_session_factory() as db:
        # 登录名支持 用户名/邮箱/手机/工号，这里与登录逻辑保持一致
        user = (
            await db.execute(
                select(User).where(
                    func.lower(User.username) == identifier.lower(),
                )
            )
        ).scalar_one_or_none()

        if user is None:
            print(f"✗ 库里没有用户名为「{identifier}」的账号（已包含软删除行）")
            print("  请确认：")
            print("    1) 服务器 .env 里的 BOOTSTRAP_ADMIN_USERNAME 是不是别的值；")
            print("    2) 账号是否被物理删除（软删除仍能被本脚本找到，物理删除找不到）。")
            return 2

        _print_state(user)
        roles = await _print_roles(db, user)

        if not args.apply:
            print("\n" + "=" * 60)
            print("dry-run：未做任何修改")
            print("=" * 60)
            print("  要执行重置，请加 --apply：")
            print(f"    python scripts/seed/reset_admin_password.py --username {identifier} --apply")
            if not roles:
                print("  该账号当前没有任何角色，建议同时加 --grant-super-admin")
            return 0

        password = args.password or _read_password()
        if len(password) < MIN_PASSWORD_LENGTH:
            print(f"✗ 密码至少 {MIN_PASSWORD_LENGTH} 位")
            return 3

        user.password_hash = hash_password(password)
        user.password_updated_at = datetime.now(UTC)
        user.must_change_password = True  # 登录后强制改密，避免临时密码长期有效
        user.failed_login_attempts = 0
        user.locked_until = None
        user.is_deleted = False
        user.status = "active"
        await db.flush()

        granted = False
        if args.grant_super_admin:
            granted = await _grant_super_admin(db, user)

        await db.commit()

        print("\n" + "=" * 60)
        print("已重置")
        print("=" * 60)
        print(f"  账号      {user.username}")
        print("  新密码    已写入（不回显）")
        print("  强制改密  是（下次登录会要求修改）")
        print(f"  超管授权  {'已补授' if granted else '未变更'}")
        print("\n  请立即用新密码登录并修改密码；若本次是为了救急，建议同时收口公网访问。")
        return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
