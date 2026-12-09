"""retire training permission grants

培训管理板块下线（2026-12 需求文档《取消人事管理-培训管理板块》）：权限码按注册表铁律
保留在 ``registry.py`` 里不删除，仅在权限目录树中隐藏；本迁移把存量角色上已勾选的培训
权限授权软删（``is_deleted = true``），避免「有权限但入口已停用」的中间状态，也避免后续
真删权限码时这些孤儿行触发角色保存的「未知权限码」校验。

不物理删除，与 ``_retire_orphan_builtin_roles`` 的处置风格一致。
``downgrade`` 故意不回滚授权状态，原因见函数内注释。

Revision ID: 0251_retire_training_permission_grants
Revises: 0236_auto_close_pending_final_code_ledgers
Create Date: 2026-12-07
"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0251_retire_training_permission_grants"
down_revision: str | None = "0250_quality_cqa_group_rules_pharmacopoeia"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# 与 registry.DEPRECATED_PERMISSION_CODES 同口径：hr 模块下的培训资源权限码。
_TRAINING_CODE_PATTERN = "hr:training-%"
_ANNUAL_PLAN_CODE_PATTERN = "hr:annual-training-plans:%"
_PREJOB_CODE_PATTERN = "hr:prejob-training-templates:%"
_AI_EXAM_CODE_PATTERN = "hr:ai-exam:%"


def upgrade() -> None:
    op.execute(
        f"""
        UPDATE permission.role_permissions
           SET is_deleted = true, updated_at = now()
         WHERE is_deleted = false
           AND (permission_code LIKE '{_TRAINING_CODE_PATTERN}'
             OR permission_code LIKE '{_ANNUAL_PLAN_CODE_PATTERN}'
             OR permission_code LIKE '{_PREJOB_CODE_PATTERN}'
             OR permission_code LIKE '{_AI_EXAM_CODE_PATTERN}')
        """
    )


def downgrade() -> None:
    """故意不回滚授权状态。

    upgrade 把培训权限授权行置 ``is_deleted = true``，但 downgrade 无法区分某一行是
    本迁移删的，还是此前编辑角色时就已经软删的——按「pattern + is_deleted = true」
    反查会把那些历史软删行错误复活，在 UAT/生产上等于凭空多出失效已久的授权。
    因此这里保持空操作：需要恢复培训授权时，按留档台账在角色权限页面重新勾选。
    """
    pass
