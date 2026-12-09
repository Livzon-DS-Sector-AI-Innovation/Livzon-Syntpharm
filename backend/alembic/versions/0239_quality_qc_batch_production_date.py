"""quality qc batch production date

Revision ID: 0236_quality_qc_batch_production_date
Revises: 0235_quality_qc_standards_and_cqa_flags
Create Date: 2026-12-03

质量检验结果表会带「生产日期」，CPV 需要按生产时间筛选；
但质量检验台账页面不展示该字段，只入库供 CPV 引用。

只涉及 quality schema。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0239_quality_qc_batch_production_date"
down_revision: str = "0238_quality_qc_standards_and_cqa_flags"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"


def upgrade() -> None:
    op.add_column(
        "qc_batches",
        sa.Column(
            "production_date",
            sa.Date(),
            nullable=True,
            comment="生产日期（仅 CPV 筛选使用，质量检验台账不展示）",
        ),
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_qc_batches_product_production_date",
        "qc_batches",
        ["product_id", "production_date"],
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_index("ix_qc_batches_product_production_date", table_name="qc_batches", schema=_SCHEMA)
    op.drop_column("qc_batches", "production_date", schema=_SCHEMA)
