"""qc batch standard isolation

Revision ID: 0254_quality_qc_batch_standard
Revises: 0253_quality_qc_item_aliases
Create Date: 2026-12-09

批次按标准隔离：qc_batches 增加 standard_id。

背景：
- 并非所有批次都同时做了多个标准；出口批可能只有 USP，内销批可能只有 ChP
- 同一批号在两个标准下的实测值也可能不同（检测方法参数有调整）
- 隔离前所有标准共用一份批次与实测值，切标准只是换限值重判

做法：
- 批次表加 standard_id，唯一键由 (product_id, batch_no) 改为
  (product_id, standard_id, batch_no)，同一批号可跨标准各存一条
- qc_values 不动：值挂在批次上，批次隔离后值自然隔离
- 存量批次全部归入所属品种的默认标准（is_default 优先，其次 sort_order 最小）
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0263_quality_qc_batch_standard"
down_revision: str | None = "0262_quality_qc_item_aliases"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"


def upgrade() -> None:
    # 1) 先加可空列，避免存量行违反 NOT NULL
    op.add_column(
        "qc_batches",
        sa.Column("standard_id", sa.Uuid(), nullable=True, comment="所属质量标准；批次按标准隔离"),
        schema=_SCHEMA,
    )

    # 2) 回填：只处理未删批次（历史软删的 8000+ 条不参与，避免给已删品种凭空造归属）
    op.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.qc_batches AS b
               SET standard_id = picked.standard_id
              FROM (
                    SELECT DISTINCT ON (s.product_id)
                           s.product_id,
                           s.id AS standard_id
                      FROM {_SCHEMA}.qc_standards AS s
                     WHERE s.is_deleted = false
                     ORDER BY s.product_id, s.is_default DESC, s.sort_order, s.created_at
                   ) AS picked
             WHERE b.product_id = picked.product_id
               AND b.is_deleted = false
               AND b.standard_id IS NULL
            """
        )
    )

    # 3) 未删批次仍无标准可归 → 说明该品种一条标准都没有，必须先建标准
    missing = op.get_bind().execute(
        sa.text(
            f"SELECT count(*) FROM {_SCHEMA}.qc_batches "
            f"WHERE is_deleted = false AND standard_id IS NULL"
        )
    ).scalar_one()
    if missing:
        raise RuntimeError(
            f"[0263] 有 {missing} 条未删批次找不到归属标准；请先为对应品种建立默认标准后重跑迁移"
        )

    # 4) 外键：列保持可空（已删批次不回填），新数据由服务层保证必填
    op.create_foreign_key(
        "qc_batches_standard_id_fkey",
        "qc_batches",
        "qc_standards",
        ["standard_id"],
        ["id"],
        source_schema=_SCHEMA,
        referent_schema=_SCHEMA,
    )

    # 5) 唯一键：同一批号可跨标准各存一条
    op.execute(sa.text(f"DROP INDEX IF EXISTS {_SCHEMA}.uq_qc_batches_product_batch"))
    op.execute(
        sa.text(
            f"""
            CREATE UNIQUE INDEX IF NOT EXISTS uq_qc_batches_product_standard_batch
                ON {_SCHEMA}.qc_batches (product_id, standard_id, batch_no)
             WHERE is_deleted = false
            """
        )
    )
    op.execute(
        sa.text(
            f"CREATE INDEX IF NOT EXISTS ix_qc_batches_standard "
            f"ON {_SCHEMA}.qc_batches (standard_id) WHERE is_deleted = false"
        )
    )
    op.execute(
        sa.text(
            f"""
            CREATE INDEX IF NOT EXISTS ix_qc_batches_standard_date
                ON {_SCHEMA}.qc_batches (standard_id, production_date)
             WHERE is_deleted = false
            """
        )
    )

    # 6) 打印回填结果，便于核对
    rows = op.get_bind().execute(
        sa.text(
            f"""
            SELECT p.name, s.code, count(b.id) AS batches
              FROM {_SCHEMA}.qc_standards AS s
              JOIN {_SCHEMA}.qc_products AS p ON p.id = s.product_id
              LEFT JOIN {_SCHEMA}.qc_batches AS b
                     ON b.standard_id = s.id AND b.is_deleted = false
             WHERE s.is_deleted = false AND p.is_deleted = false
             GROUP BY p.name, s.code
             ORDER BY p.name, s.code
            """
        )
    ).all()
    for name, code, batches in rows:
        print(f"[0263] {name} · {code}: {batches} 批")


def downgrade() -> None:
    # 回退前先合并同批号的跨标准重复行，否则旧唯一键会冲突
    op.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.qc_batches AS b
               SET is_deleted = true
              FROM (
                    SELECT id,
                           row_number() OVER (
                               PARTITION BY product_id, batch_no
                               ORDER BY created_at, id
                           ) AS rn
                      FROM {_SCHEMA}.qc_batches
                     WHERE is_deleted = false
                   ) AS ranked
             WHERE b.id = ranked.id AND ranked.rn > 1
            """
        )
    )
    op.execute(sa.text(f"DROP INDEX IF EXISTS {_SCHEMA}.ix_qc_batches_standard_date"))
    op.execute(sa.text(f"DROP INDEX IF EXISTS {_SCHEMA}.ix_qc_batches_standard"))
    op.execute(sa.text(f"DROP INDEX IF EXISTS {_SCHEMA}.uq_qc_batches_product_standard_batch"))
    op.create_index(
        "uq_qc_batches_product_batch",
        "qc_batches",
        ["product_id", "batch_no"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("is_deleted = false"),
    )
    op.drop_constraint("qc_batches_standard_id_fkey", "qc_batches", schema=_SCHEMA, type_="foreignkey")
    op.drop_column("qc_batches", "standard_id", schema=_SCHEMA)
