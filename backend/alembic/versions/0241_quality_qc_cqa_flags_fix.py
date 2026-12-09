"""quality qc cqa flags fix

Revision ID: 0238_quality_qc_cqa_flags_fix
Revises: 0237_quality_cpv_bind_qc_product
Create Date: 2026-12-03

修正 0235 按关键词回填 CQA 时漏掉的两类项目：
- 「按无水物计算，含头孢曲松（%）」属于含量
- 「细菌内毒素」按无菌检查项覆盖（需求文档未单列该项）

只涉及 quality schema。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0241_quality_qc_cqa_flags_fix"
down_revision: str = "0240_quality_cpv_bind_qc_product"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"


def upgrade() -> None:
    op.execute(
        sa.text(
            """
            UPDATE quality.qc_items
            SET is_cqa = true, cqa_name = '含量', cqa_order = 10, cluster = '含量'
            WHERE is_deleted = false
              AND cqa_name IS NULL
              AND (item_name LIKE '%含头孢曲松%' OR item_name LIKE '%按无水物计算%' OR item_name LIKE '%含量测定%')
            """
        )
    )
    op.execute(
        sa.text(
            """
            UPDATE quality.qc_items
            SET is_cqa = true, cqa_name = '无菌', cqa_order = 9, cluster = '无菌'
            WHERE is_deleted = false
              AND cqa_name IS NULL
              AND item_name LIKE '%内毒素%'
            """
        )
    )


def downgrade() -> None:
    op.execute(
        sa.text(
            """
            UPDATE quality.qc_items
            SET is_cqa = false, cqa_name = NULL, cqa_order = 99, cluster = NULL
            WHERE is_deleted = false
              AND (item_name LIKE '%含头孢曲松%' OR item_name LIKE '%按无水物计算%'
                   OR item_name LIKE '%含量测定%' OR item_name LIKE '%内毒素%')
            """
        )
    )
