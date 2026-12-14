"""backfill and enforce qc batch standard

Revision ID: 0256_quality_qc_batch_standard_required
Revises: 0255_quality_cleanup_cpv_standard_binding
Create Date: 2026-12-09

修补「新建品种导入」漏写批次标准归属的缺陷。

背景：
- 0254 给 qc_batches 加了 standard_id，只回填了当时已存在的批次
- 新建品种走 import_service 的批量插入，写批次时没填 standard_id
- 该列可空 + 无任何约束 → 静默产生「看得见品种、看不见批次」的脏数据
  （质检台账按标准过滤，standard_id 为 NULL 的批次全部被滤掉）

本迁移：
1. 把未删且无标准归属的批次，回填到所属品种的默认标准
2. 加 CHECK 约束：未删批次必须有标准归属（软删行仍允许为空，兼容历史）
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0265_quality_qc_batch_standard_required"
down_revision: str | None = "0264_quality_cleanup_cpv_standard_binding"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"


def upgrade() -> None:
    bind = op.get_bind()

    # ① 回填：未删批次挂到该品种的默认标准（is_default 优先，其次 sort_order）
    pending = bind.execute(
        sa.text(
            f"""
            SELECT count(*)
              FROM {_SCHEMA}.qc_batches
             WHERE is_deleted = false
               AND standard_id IS NULL
            """
        )
    ).scalar_one()
    print(f"[0265] 待回填的无标准批次: {pending}")

    if pending:
        bind.execute(
            sa.text(
                f"""
                UPDATE {_SCHEMA}.qc_batches AS b
                   SET standard_id = picked.standard_id,
                       updated_at  = now()
                  FROM (
                        SELECT DISTINCT ON (s.product_id)
                               s.product_id,
                               s.id AS standard_id
                          FROM {_SCHEMA}.qc_standards AS s
                          JOIN {_SCHEMA}.qc_products AS p
                            ON p.id = s.product_id AND p.is_deleted = false
                         WHERE s.is_deleted = false
                         ORDER BY s.product_id, s.is_default DESC, s.sort_order, s.created_at
                       ) AS picked
                 WHERE b.product_id  = picked.product_id
                   AND b.is_deleted  = false
                   AND b.standard_id IS NULL
                """
            )
        )
        print(f"[0265] 已回填 {pending} 条批次的标准归属")

    # ② 回填后仍有空值 → 说明某些品种一条标准都没有，必须人工处理
    leftover = bind.execute(
        sa.text(
            f"""
            SELECT p.name, count(*) AS batches
              FROM {_SCHEMA}.qc_batches AS b
              JOIN {_SCHEMA}.qc_products AS p ON p.id = b.product_id
             WHERE b.is_deleted = false
               AND b.standard_id IS NULL
             GROUP BY p.name
             ORDER BY 2 DESC
            """
        )
    ).all()
    if leftover:
        detail = "、".join(f"{name}({count} 批)" for name, count in leftover[:5])
        raise RuntimeError(
            f"[0265] 仍有批次找不到归属标准：{detail}；请先为这些品种建立质量标准后重跑迁移"
        )

    # ③ 兜底约束：未删批次必须有标准归属；软删行保持可空以兼容历史
    op.execute(
        sa.text(
            f"""
            ALTER TABLE {_SCHEMA}.qc_batches
              DROP CONSTRAINT IF EXISTS ck_qc_batches_standard_required
            """
        )
    )
    op.execute(
        sa.text(
            f"""
            ALTER TABLE {_SCHEMA}.qc_batches
              ADD CONSTRAINT ck_qc_batches_standard_required
              CHECK (is_deleted = true OR standard_id IS NOT NULL)
            """
        )
    )
    print("[0265] 已添加约束 ck_qc_batches_standard_required")


def downgrade() -> None:
    # 只回退约束；回填是修正数据，回滚会重新引入「批次看不见」的问题
    op.execute(
        sa.text(
            f"ALTER TABLE {_SCHEMA}.qc_batches DROP CONSTRAINT IF EXISTS ck_qc_batches_standard_required"
        )
    )
    print("[0265] 已移除约束（批次标准归属的回填数据保留）")
