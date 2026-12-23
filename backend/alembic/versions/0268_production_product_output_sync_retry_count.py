"""production product_outputs add sync_retry_count for failed push retries

Revision ID: 0268_production_product_output_sync_retry_count
Revises: 0267_drugs_registration_number_partial_unique
Create Date: 2026-12-23

飞书推送失败记录需要自动后台重试（backend/AGENTS.md「降级策略」）：
新增 sync_retry_count 记录已自动重试次数，达到上限后不再自动重推，避免无限重试。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0268_production_product_output_sync_retry_count"
down_revision: str | None = "0267_drugs_registration_number_partial_unique"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "product_outputs",
        sa.Column(
            "sync_retry_count",
            sa.Integer(),
            nullable=False,
            server_default="0",
            comment="同步失败自动重试次数（上限 3）",
        ),
        schema="production",
    )


def downgrade() -> None:
    op.drop_column("product_outputs", "sync_retry_count", schema="production")
