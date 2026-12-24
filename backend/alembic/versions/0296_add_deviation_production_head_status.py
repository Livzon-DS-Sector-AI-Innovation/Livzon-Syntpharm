"""add deviation production head review status

偏差台账新增「待生产负责人审核」状态（``pending_production_head_review``），
位于 QA 负责人审核之后、质量负责人审核之前，仅指定发生部门触发。
扩展 ``quality.deviation_ledger`` 的 ``ck_deviation_ledger_status`` CHECK 约束。

Revision ID: 0296_add_deviation_production_head_status
Revises: 0295_add_deviation_ledger_source
Create Date: 2026-12-24
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0296_add_deviation_production_head_status"
down_revision: str | None = "0295_add_deviation_ledger_source"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"
_TABLE = "deviation_ledger"
_CONSTRAINT = "ck_deviation_ledger_status"

_OLD_STATUSES: tuple[str, ...] = (
    "draft",
    "pending_ai_analysis",
    "pending_investigation",
    "pending_dept_head_review",
    "pending_cross_dept_head_review",
    "pending_qa_review",
    "pending_qa_head_review",
    "pending_quality_head_review",
    "pending_final_code",
    "returned",
    "closed",
    "cancelled",
)
_NEW_STATUSES: tuple[str, ...] = (
    "draft",
    "pending_ai_analysis",
    "pending_investigation",
    "pending_dept_head_review",
    "pending_cross_dept_head_review",
    "pending_qa_review",
    "pending_qa_head_review",
    "pending_production_head_review",
    "pending_quality_head_review",
    "pending_final_code",
    "returned",
    "closed",
    "cancelled",
)


def _status_in(values: Sequence[str]) -> str:
    return ", ".join(f"'{value}'" for value in values)


def upgrade() -> None:
    op.drop_constraint(_CONSTRAINT, _TABLE, schema=_SCHEMA, type_="check")
    op.create_check_constraint(
        _CONSTRAINT,
        _TABLE,
        f"status IN ({_status_in(_NEW_STATUSES)})",
        schema=_SCHEMA,
    )


def downgrade() -> None:
    # 停留在新状态的单据回落到质量负责人审核，避免重建旧约束时校验失败
    op.execute(
        sa.text(
            f"UPDATE {_SCHEMA}.{_TABLE} SET status = 'pending_quality_head_review' "
            "WHERE status = 'pending_production_head_review'"
        )
    )
    op.drop_constraint(_CONSTRAINT, _TABLE, schema=_SCHEMA, type_="check")
    op.create_check_constraint(
        _CONSTRAINT,
        _TABLE,
        f"status IN ({_status_in(_OLD_STATUSES)})",
        schema=_SCHEMA,
    )
