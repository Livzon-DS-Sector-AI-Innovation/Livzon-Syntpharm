"""deprecate production retired permission codes

Revision ID: 0293_deprecate_production_retired_permissions
Revises: 0292_production_product_output_sync_retry_count
Create Date: 2026-12-23

工艺规程 / 生产记录 / 物料平衡板块下线（0273 删除 production 表）后，registry 中移除的
13 个权限码及其接口绑定在权限镜像表中置为 deprecated（按 registry 约定权限码不物理删除，
保留档案行以便历史授权与操作日志追溯）。

按单模块原则拆分：本迁移仅动 permission schema（platform 层），0273 仅动 production schema。

downgrade 将上述权限码与绑定恢复为 active。
"""

import sqlalchemy as sa

from alembic import op

revision: str = "0293_deprecate_production_retired_permissions"
down_revision: str | None = "0292_production_product_output_sync_retry_count"
branch_labels: str | None = None
depends_on: str | None = None

_REMOVED_PERMISSION_CODES: tuple[str, ...] = (
    "production:parameters:create",
    "production:parameters:delete",
    "production:process-specs:create",
    "production:process-specs:delete",
    "production:process-specs:read",
    "production:process-specs:update",
    "production:records:create",
    "production:records:delete",
    "production:records:update",
    "production:steps:create",
    "production:steps:delete",
    "production:steps:read",
    "production:steps:update",
)

_UPDATE_PERMISSIONS = sa.text("UPDATE permission.permissions SET status = :status WHERE code IN :codes").bindparams(
    sa.bindparam("codes", value=[], expanding=True)
)
_UPDATE_API_BINDINGS = sa.text(
    "UPDATE permission.api_bindings SET status = :status WHERE permission_code IN :codes"
).bindparams(sa.bindparam("codes", value=[], expanding=True))


def _set_status(statement: sa.TextClause, status: str) -> None:
    """按权限码批量更新状态（参数化，禁止字符串拼接）。"""
    op.execute(statement.bindparams(status=status, codes=list(_REMOVED_PERMISSION_CODES)))


def upgrade() -> None:
    _set_status(_UPDATE_PERMISSIONS, "deprecated")
    _set_status(_UPDATE_API_BINDINGS, "deprecated")


def downgrade() -> None:
    _set_status(_UPDATE_PERMISSIONS, "active")
    _set_status(_UPDATE_API_BINDINGS, "active")
