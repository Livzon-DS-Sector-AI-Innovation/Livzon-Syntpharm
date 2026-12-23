"""merge production plan chain and reaction safety assessment chain

Revision ID: 0290_merge_production_plan_and_sa_heads
Revises: 0273_production_sales_plan_gaps, 0289_sa_comment_align_report_export_fk
Create Date: 2026-12-23

uat 分支上生产计划改动引入的 0268~0273 链，与反应安全评估（#255）的 0276~0289 链
各自接在 main 的旧链尾上，合入 uat 后 `alembic heads` 会出现两个 head，
CI 的 multi-head 门禁会直接失败。本迁移无 DDL，仅把两条链收敛为单一 head。
"""

from collections.abc import Sequence

revision: str = "0290_merge_production_plan_and_sa_heads"
down_revision: tuple[str, str] | None = (
    "0273_production_sales_plan_gaps",
    "0289_sa_comment_align_report_export_fk",
)
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
