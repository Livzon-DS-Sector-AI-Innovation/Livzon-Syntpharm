"""deprecate training permission mirror rows

培训管理板块下线（2026-12 需求文档《取消人事管理-培训管理板块》）跟进：0237 只软删了
存量授权，DB 镜像表（permission.permissions / permission.api_bindings）的 status 未同步
标记，权限目录页仍把这些码显示为「启用」。按 0224/0109 先例把 status 置 deprecated，
目录页随之显示「已退役」（TC-03「原已勾选的角色显示失效」的目录侧落点）。

权限码仍按注册表铁律保留在 registry.py（一经发布不可删除、不可复用），角色保存的
未知码校验走注册表、不受本迁移影响。downgrade 对称恢复 active：本迁移只改 status 列，
不存在 0237 那种「无法区分历史软删行」的回滚歧义。

Revision ID: 0252_deprecate_training_permission_mirror
Revises: 0251_retire_training_permission_grants
Create Date: 2026-12-09
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0252_deprecate_training_permission_mirror"
down_revision: str | None = "0251_retire_training_permission_grants"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# 与 0237 / registry.DEPRECATED_PERMISSION_CODES 同口径：hr 模块下的培训资源权限码。
_PATTERNS = (
    "hr:training-%",
    "hr:annual-training-plans:%",
    "hr:prejob-training-templates:%",
    "hr:ai-exam:%",
)

# permissions 表的码列叫 code，api_bindings 叫 permission_code
_WHERE_CODE = " OR ".join(f"code LIKE :p{i}" for i in range(len(_PATTERNS)))
_WHERE_BINDING = " OR ".join(f"permission_code LIKE :p{i}" for i in range(len(_PATTERNS)))

_UPDATE_PERMISSIONS = sa.text(
    f"UPDATE permission.permissions SET status = :status, updated_at = now() WHERE {_WHERE_CODE}"
)
_UPDATE_API_BINDINGS = sa.text(
    f"UPDATE permission.api_bindings SET status = :status, updated_at = now() WHERE {_WHERE_BINDING}"
)


def _set_status(status: str) -> None:
    """按权限码模式批量更新状态（参数化，禁止字符串拼接值）。"""
    params = {f"p{i}": pattern for i, pattern in enumerate(_PATTERNS)}
    op.execute(_UPDATE_PERMISSIONS.bindparams(status=status, **params))
    op.execute(_UPDATE_API_BINDINGS.bindparams(status=status, **params))


def upgrade() -> None:
    _set_status("deprecated")


def downgrade() -> None:
    _set_status("active")
