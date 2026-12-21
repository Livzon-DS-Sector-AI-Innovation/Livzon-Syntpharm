"""safety: 删除执行层级列注释

执行层级选项文案会随需求调整，列注释容易过期并与 model 产生漂移。
本迁移删除两张台账 ``execution_level`` 的列注释，改为不维护该描述。

Revision ID: 0237
Revises: 0236
Create Date: 2026-12-08
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0237_safety_drop_execution_level_comments"
down_revision: str | None = "0236_auto_close_pending_final_code_ledgers"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(sa.text('COMMENT ON COLUMN safety.work_activity_hazards."execution_level" IS NULL'))
    op.execute(sa.text('COMMENT ON COLUMN safety.equipment_facility_hazards."execution_level" IS NULL'))


def downgrade() -> None:
    op.execute(
        sa.text(
            'COMMENT ON COLUMN safety.work_activity_hazards."execution_level" '
            "IS '执行层级 key（车间/班组长）'"
        )
    )
    op.execute(
        sa.text(
            'COMMENT ON COLUMN safety.equipment_facility_hazards."execution_level" '
            "IS '执行层级 key（车间/班组长）'"
        )
    )
