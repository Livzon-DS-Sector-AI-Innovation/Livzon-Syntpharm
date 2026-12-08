"""数值型项目的「未检出」按 0 回填 numeric_value

Revision ID: 0240_quality_qc_not_detected_zero
Revises: 0239_quality_qc_particle_item_names
Create Date: 2026-12-03

残留溶剂等项目的未检出记录原来 numeric_value 为空，导致 CPV 无法做趋势与能力分析。
按检验规程，未检出即 0，这里统一回填，让这类定量项目能正常统计。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0243_quality_qc_not_detected_zero"
down_revision: str = "0242_quality_qc_particle_item_names"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "quality"


def upgrade() -> None:
    op.execute(
        f"""
        UPDATE {SCHEMA}.qc_values AS value
        SET numeric_value = 0,
            updated_at = now()
        FROM {SCHEMA}.qc_items AS item
        WHERE value.item_id = item.id
          AND value.is_deleted = false
          AND item.is_deleted = false
          AND item.value_type = 'quant'
          AND value.numeric_value IS NULL
          AND (
              value.actual_value ILIKE '%未检出%'
              OR value.actual_value ILIKE '%未测出%'
              OR value.actual_value ILIKE '%未检测%'
              OR value.actual_value ILIKE '%ND%'
          )
        """
    )


def downgrade() -> None:
    op.execute(
        f"""
        UPDATE {SCHEMA}.qc_values AS value
        SET numeric_value = NULL,
            updated_at = now()
        FROM {SCHEMA}.qc_items AS item
        WHERE value.item_id = item.id
          AND value.numeric_value = 0
          AND (
              value.actual_value ILIKE '%未检出%'
              OR value.actual_value ILIKE '%未测出%'
              OR value.actual_value ILIKE '%未检测%'
              OR value.actual_value ILIKE '%ND%'
          )
        """
    )
