"""细菌内毒素独立为一个 CQA 考察项

Revision ID: 0241_quality_qc_split_endotoxin
Revises: 0240_quality_qc_not_detected_zero
Create Date: 2026-12-03

原来「细菌内毒素」与「无菌」合并成同一个 CQA 考察项，页面上只能看到「无菌」一个胶囊。
按业务要求拆成两个独立考察项，顺序排在「无菌」之前，「含量」顺延。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0241_quality_qc_split_endotoxin"
down_revision: str = "0240_quality_qc_not_detected_zero"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "quality"


def upgrade() -> None:
    op.execute(
        f"""
        UPDATE {SCHEMA}.qc_items
        SET cqa_name = '细菌内毒素',
            cqa_order = 9,
            cluster = '细菌内毒素',
            updated_at = now()
        WHERE item_name = '细菌内毒素'
          AND cqa_name = '无菌'
          AND is_deleted = false
        """
    )
    op.execute(
        f"""
        UPDATE {SCHEMA}.qc_items
        SET cqa_order = 10,
            updated_at = now()
        WHERE cqa_name = '无菌'
          AND is_deleted = false
        """
    )
    op.execute(
        f"""
        UPDATE {SCHEMA}.qc_items
        SET cqa_order = 11,
            updated_at = now()
        WHERE cqa_name = '含量'
          AND is_deleted = false
        """
    )


def downgrade() -> None:
    op.execute(
        f"""
        UPDATE {SCHEMA}.qc_items
        SET cqa_name = '无菌',
            cqa_order = 9,
            updated_at = now()
        WHERE cqa_name = '细菌内毒素'
          AND is_deleted = false
        """
    )
    op.execute(
        f"""
        UPDATE {SCHEMA}.qc_items
        SET cqa_order = 10,
            updated_at = now()
        WHERE cqa_name = '含量'
          AND is_deleted = false
        """
    )
