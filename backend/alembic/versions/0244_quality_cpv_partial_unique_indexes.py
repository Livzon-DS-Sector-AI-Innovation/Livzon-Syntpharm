"""quality cpv partial unique indexes

Revision ID: 0244_quality_cpv_partial_unique_indexes
Revises: 0243_core_module_settings_backfill
Create Date: 2026-12-02

CPV 原来的唯一约束未排除软删除行，导致「覆盖导入」「删除后重新导入同一批号」
必然触发唯一冲突。改为「仅未软删行唯一」的部分唯一索引：

- quality.cpv_batches: (product_id, batch_no, data_type)
- quality.cpv_values: (batch_id, parameter_id)

升级前先把历史重复的未删除行软删（保留 created_at 最新的一条），否则索引创建失败。
只涉及 quality schema，符合单模块迁移原则。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0244_quality_cpv_partial_unique_indexes"
down_revision: str = "0243_core_module_settings_backfill"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"
_NOT_DELETED = sa.text("is_deleted = false")

_DEDUPE_BATCHES = sa.text(
    """
    UPDATE quality.cpv_batches AS b
    SET is_deleted = true, updated_at = now()
    FROM (
        SELECT id,
               row_number() OVER (
                   PARTITION BY product_id, batch_no, data_type
                   ORDER BY created_at DESC, id DESC
               ) AS rn
        FROM quality.cpv_batches
        WHERE is_deleted = false
    ) AS ranked
    WHERE b.id = ranked.id AND ranked.rn > 1
    """
)

_DEDUPE_VALUES = sa.text(
    """
    UPDATE quality.cpv_values AS v
    SET is_deleted = true, updated_at = now()
    FROM (
        SELECT id,
               row_number() OVER (
                   PARTITION BY batch_id, parameter_id
                   ORDER BY created_at DESC, id DESC
               ) AS rn
        FROM quality.cpv_values
        WHERE is_deleted = false
    ) AS ranked
    WHERE v.id = ranked.id AND ranked.rn > 1
    """
)


def upgrade() -> None:
    op.execute(_DEDUPE_BATCHES)
    op.execute(_DEDUPE_VALUES)

    op.drop_constraint(
        "uq_cpv_batches_product_batch_type",
        "cpv_batches",
        type_="unique",
        schema=_SCHEMA,
    )
    op.create_index(
        "uq_cpv_batches_product_batch_type",
        "cpv_batches",
        ["product_id", "batch_no", "data_type"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )

    op.drop_constraint(
        "uq_cpv_values_batch_parameter",
        "cpv_values",
        type_="unique",
        schema=_SCHEMA,
    )
    op.create_index(
        "uq_cpv_values_batch_parameter",
        "cpv_values",
        ["batch_id", "parameter_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )


def downgrade() -> None:
    op.drop_index(
        "uq_cpv_values_batch_parameter",
        "cpv_values",
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )
    op.create_unique_constraint(
        "uq_cpv_values_batch_parameter",
        "cpv_values",
        ["batch_id", "parameter_id"],
        schema=_SCHEMA,
    )

    op.drop_index(
        "uq_cpv_batches_product_batch_type",
        "cpv_batches",
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )
    op.create_unique_constraint(
        "uq_cpv_batches_product_batch_type",
        "cpv_batches",
        ["product_id", "batch_no", "data_type"],
        schema=_SCHEMA,
    )
