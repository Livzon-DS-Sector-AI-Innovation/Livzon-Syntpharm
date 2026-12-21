"""sa_assessment_runs.attempt

Revision ID: 0245_sa_run_attempt
Revises: 0244_sa_report_exports
Create Date: 2026-12-17

评估失败此前只能整跑重来：进程重启、任务被打断时运行停在 running，
轮询后被收敛成 failed，用户得手动再点一次。
这张字段记录已尝试次数，配合进程内自动重试：同一次运行最多跑 2 遍，
失败原因与尝试次数都留在同一条记录里（历史里不会出现两条 run）。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0245_sa_run_attempt"
down_revision: str | None = "0244_sa_report_exports"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "research"


def upgrade() -> None:
    op.add_column(
        "sa_assessment_runs",
        sa.Column("attempt", sa.Integer(), nullable=False, server_default=sa.text("0")),
        schema=_SCHEMA,
    )
    op.alter_column("sa_assessment_runs", "attempt", server_default=None, schema=_SCHEMA)


def downgrade() -> None:
    op.drop_column("sa_assessment_runs", "attempt", schema=_SCHEMA)
