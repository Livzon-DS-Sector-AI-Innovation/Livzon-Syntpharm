"""allow multiple standards per cpv product

Revision ID: 0252_quality_cpv_allow_multi_standard
Revises: 0251_quality_standard_level_cqa
Create Date: 2026-12-08

一个 CPV 品种可以关联多个质量标准：新建时先绑一个，之后在品种上追加。

0251 加的单条唯一索引 `uq_cpv_product_standards_single` 会阻止追加，这里删除；
改为「同一 CPV 品种 + 同一标准」不重复的唯一索引。

只涉及 quality schema。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0261_quality_cpv_allow_multi_standard"
down_revision: str | None = "0260_quality_standard_level_cqa"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"


def upgrade() -> None:
    op.drop_index("uq_cpv_product_standards_single", table_name="cpv_product_standards", schema=_SCHEMA)
    # 0234 已建过「CPV 品种 + 标准」唯一索引，这里用 IF NOT EXISTS 保持幂等
    op.execute(
        sa.text(
            f"""
            CREATE UNIQUE INDEX IF NOT EXISTS uq_cpv_product_standards_product_standard
            ON {_SCHEMA}.cpv_product_standards (cpv_product_id, qc_standard_id)
            WHERE is_deleted = false
            """
        )
    )
    print("[0261] 已允许一个 CPV 品种关联多个标准")


def downgrade() -> None:
    op.execute(sa.text(f"DROP INDEX IF EXISTS {_SCHEMA}.uq_cpv_product_standards_product_standard"))
    op.create_index(
        "uq_cpv_product_standards_single",
        "cpv_product_standards",
        ["cpv_product_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("is_deleted = false"),
    )
