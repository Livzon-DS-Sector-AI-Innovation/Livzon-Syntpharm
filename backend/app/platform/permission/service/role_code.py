"""角色编码自动生成。

用户建角色只填名称与权限，编码由系统生成：

- 模块角色：`{module}:role-001`、`{module}:role-002` …（模块内递增）
- 平台 / 全局角色：`platform:role-001` …（全局递增）

编码仍是「模块:名称」两段式，因此天然满足 `assert_role_code_valid` 的格式与保留字规则；
并发创建靠 `permission.roles.code` 的唯一约束兜底（调用方捕获 IntegrityError 后重算重试）。

注意：`permission.roles.code` 的唯一约束不区分 `is_deleted`，因此序号计算必须把软删行
也算进去，否则软删占位会导致新编码永远撞唯一键。
"""

import re

from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.platform.permission.models import Role

PLATFORM_SCOPE = "platform"
_SEQ_WIDTH = 3


def role_code_prefix(module_code: str | None) -> str:
    """编码前缀：模块角色用模块码，平台角色统一用 `platform`。"""
    return f"{module_code or PLATFORM_SCOPE}:role-"


def _parse_sequence(code: str, prefix: str) -> int:
    suffix = code[len(prefix) :]
    match = re.fullmatch(r"(\d+)", suffix)
    return int(match.group(1)) if match else 0


def _role_codes_stmt(prefix: str) -> Select[tuple[str]]:
    """同前缀全部角色编码查询（**不过滤 is_deleted**）。

    `permission.roles.code` 的唯一约束不区分 `is_deleted`，因此序号必须把软删行
    算进去，否则软删占位会导致新编码永远撞唯一键。
    """
    return select(Role.code).where(Role.code.startswith(prefix))


async def next_role_code(db: AsyncSession, module_code: str | None) -> str:
    """按同前缀已有编码取最大序号 +1，返回三位补零的新编码。

    序号包含已软删角色：`permission.roles.code` 的唯一约束不区分 `is_deleted`，
    因此序号必须把软删行算进去，否则软删占位会导致新编码永远撞唯一键。
    只做「读 + 计算」，不落库；真正并发安全由唯一约束 + 调用方重试保证。
    """
    prefix = role_code_prefix(module_code)
    result = await db.execute(_role_codes_stmt(prefix))
    max_seq = max((_parse_sequence(code, prefix) for code in result.scalars().all()), default=0)
    return f"{prefix}{max_seq + 1:0{_SEQ_WIDTH}d}"


__all__ = ["PLATFORM_SCOPE", "next_role_code", "role_code_prefix"]
