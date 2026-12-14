"""qc item standard scope

Revision ID: 0257_quality_qc_item_standard_scope
Revises: 0256_quality_qc_batch_standard_required
Create Date: 2026-12-09

让每个标准拥有自己独立的一套检验项目。

背景：
- 项目原本只挂在品种下（qc_items.product_id），标准通过 qc_standard_items 复用同一批项目
- 新增标准时用名字去匹配已有项目，对不上的（该标准独有项目）无法建档
- 结果就是「EP 独有的项目进不来」或「不同标准的项目串显」

本迁移：
1. qc_items 增加 standard_id：项目可直接归属某个标准
2. 唯一索引拆成两条，避免不同标准的列号互相冲突：
   - 标准专属项目：唯一键 (product_id, standard_id, sort_order)
   - 历史品种级项目：唯一键 (product_id, sort_order)
3. 历史行 standard_id 保持 NULL（品种级通用），不回填：
   回填会把历史项目绑死到某一个标准，破坏现有多标准兼容性
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0266_quality_qc_item_standard_scope"
down_revision: str | None = "0265_quality_qc_batch_standard_required"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"


def upgrade() -> None:
    op.add_column(
        "qc_items",
        sa.Column(
            "standard_id",
            sa.Uuid(),
            nullable=True,
            comment="所属标准；NULL 表示品种级通用项目（历史数据）",
        ),
        schema=_SCHEMA,
    )
    op.create_foreign_key(
        "qc_items_standard_id_fkey",
        "qc_items",
        "qc_standards",
        ["standard_id"],
        ["id"],
        source_schema=_SCHEMA,
        referent_schema=_SCHEMA,
    )
    op.execute(
        sa.text(
            f"""
            CREATE INDEX IF NOT EXISTS ix_qc_items_standard
                ON {_SCHEMA}.qc_items (standard_id)
             WHERE is_deleted = false
            """
        )
    )

    # 唯一性拆分：标准专属项目按 (品种, 标准, 列号)，历史通用项目按 (品种, 列号)
    op.execute(sa.text(f"DROP INDEX IF EXISTS {_SCHEMA}.uq_qc_items_product_order"))
    op.execute(
        sa.text(
            f"""
            CREATE UNIQUE INDEX uq_qc_items_product_order
                ON {_SCHEMA}.qc_items (product_id, sort_order)
             WHERE is_deleted = false AND standard_id IS NULL
            """
        )
    )
    op.execute(
        sa.text(
            f"""
            CREATE UNIQUE INDEX uq_qc_items_product_std_order
                ON {_SCHEMA}.qc_items (product_id, standard_id, sort_order)
             WHERE is_deleted = false AND standard_id IS NOT NULL
            """
        )
    )

    rows = op.get_bind().execute(
        sa.text(
            f"""
            SELECT count(*) FILTER (WHERE standard_id IS NULL) AS generic,
                   count(*) FILTER (WHERE standard_id IS NOT NULL) AS scoped
              FROM {_SCHEMA}.qc_items
             WHERE is_deleted = false
            """
        )
    ).one()
    print(f"[0266] 品种级通用项目 {rows[0]} 条，标准专属项目 {rows[1]} 条")


def downgrade() -> None:
    # 标准专属项目在回退后无法与品种级项目共存，先软删它们，避免旧唯一索引冲突
    op.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.qc_items
               SET is_deleted = true, updated_at = now()
             WHERE standard_id IS NOT NULL
               AND is_deleted = false
            """
        )
    )
    op.execute(sa.text(f"DROP INDEX IF EXISTS {_SCHEMA}.uq_qc_items_product_std_order"))
    op.execute(sa.text(f"DROP INDEX IF EXISTS {_SCHEMA}.uq_qc_items_product_order"))
    op.execute(
        sa.text(
            f"""
            CREATE UNIQUE INDEX uq_qc_items_product_order
                ON {_SCHEMA}.qc_items (product_id, sort_order)
             WHERE is_deleted = false
            """
        )
    )
    op.execute(sa.text(f"DROP INDEX IF EXISTS {_SCHEMA}.ix_qc_items_standard"))
    op.drop_constraint("qc_items_standard_id_fkey", "qc_items", schema=_SCHEMA, type_="foreignkey")
    op.drop_column("qc_items", "standard_id", schema=_SCHEMA)
