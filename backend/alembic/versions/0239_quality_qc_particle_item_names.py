"""补充不溶性微粒的粒径，避免同名项目无法区分

Revision ID: 0239_quality_qc_particle_item_names
Revises: 0238_quality_qc_cqa_flags_fix
Create Date: 2026-12-03

质量检验结果表里两个「不溶性微粒(50mg/ml)」分别是 ≥10μm 与 ≥25μm 两个粒径，
原来同名，页面上只能靠序号区分。这里把粒径补进项目名，QC 台账与 CPV 都直接可读。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0239_quality_qc_particle_item_names"
down_revision: str = "0238_quality_qc_cqa_flags_fix"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "quality"


def upgrade() -> None:
    op.execute(
        f"""
        UPDATE {SCHEMA}.qc_items AS item
        SET item_name = mapping.new_name,
            updated_at = now()
        FROM (
            VALUES
                ('不溶性微粒(50mg/ml)', 1, '不溶性微粒(50mg/ml；≥10μm)'),
                ('不溶性微粒(50mg/ml)', 2, '不溶性微粒(50mg/ml；≥25μm)')
        ) AS mapping(old_name, seq, new_name)
        WHERE item.item_name = mapping.old_name
          AND item.is_deleted = false
          AND item.sort_order = (
              SELECT MIN(src.sort_order)
              FROM {SCHEMA}.qc_items AS src
              WHERE src.item_name = mapping.old_name
                AND src.product_id = item.product_id
                AND src.is_deleted = false
          ) + mapping.seq - 1
        """
    )


def downgrade() -> None:
    op.execute(
        f"""
        UPDATE {SCHEMA}.qc_items
        SET item_name = '不溶性微粒(50mg/ml)',
            updated_at = now()
        WHERE item_name IN (
            '不溶性微粒(50mg/ml；≥10μm)',
            '不溶性微粒(50mg/ml；≥25μm)'
        )
          AND is_deleted = false
        """
    )
