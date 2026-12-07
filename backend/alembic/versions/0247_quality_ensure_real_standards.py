"""quality ensure real standards for products without one

Revision ID: 0244_quality_ensure_real_standards
Revises: 0243_quality_restore_cqa_after_reimport
Create Date: 2026-12-04

质量标准在业务代码里长期没有创建入口，只有 0235 迁移给当时已有品种灌过一次。
凡是后来导入生成的品种都没有标准，接口只能用随机虚拟标准兜底，导致
chips → analysis 的标准 id 对不上。

本迁移按通用规则补齐（不写死任何品种 UUID）：

1. 给「有未删除检验项目、但没有任何未删除标准」的品种补标准：
   优先沿用同名历史品种的标准代码/名称，没有历史则按品质标准代码（缺省 ChP）建一条默认标准。
2. 给新标准补限值：优先按同名项目复制同名历史标准的限值文本，
   没有历史则直接用检验项目自身的法定/内控/3σ 三列。
3. 修正 CPV 品种的标准绑定：先停用指向其它品种标准的记录，再给没有有效绑定的
   CPV 品种绑定其检验品种的默认标准。

只涉及 quality schema。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0247_quality_ensure_real_standards"
down_revision: str = "0246_quality_restore_cqa_after_reimport"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"


def upgrade() -> None:
    bind = op.get_bind()

    # ── 1. 补标准 ──────────────────────────────────────────────
    created_standards = bind.execute(
        sa.text(
            f"""
            INSERT INTO {_SCHEMA}.qc_standards
                (id, product_id, code, name, version, is_default, sort_order,
                 created_at, updated_at, is_deleted)
            SELECT gen_random_uuid(),
                   t.id,
                   COALESCE(h.code, t.code),
                   COALESCE(h.name, t.code),
                   h.version,
                   COALESCE(h.is_default, true),
                   COALESCE(h.sort_order, 0),
                   now(), now(), false
            FROM (
                SELECT p.id,
                       COALESCE(NULLIF(btrim(p.quality_standard), ''), 'ChP') AS code,
                       p.name
                FROM {_SCHEMA}.qc_products p
                WHERE p.is_deleted = false
                  AND EXISTS (
                      SELECT 1 FROM {_SCHEMA}.qc_items i
                      WHERE i.product_id = p.id AND i.is_deleted = false
                  )
                  AND NOT EXISTS (
                      SELECT 1 FROM {_SCHEMA}.qc_standards s
                      WHERE s.product_id = p.id AND s.is_deleted = false
                  )
            ) t
            LEFT JOIN LATERAL (
                SELECT s.code, s.name, s.version, s.is_default, s.sort_order
                FROM {_SCHEMA}.qc_standards s
                JOIN {_SCHEMA}.qc_products hp ON hp.id = s.product_id
                WHERE hp.name = t.name
                  AND hp.id <> t.id
                  AND s.is_deleted = false
                ORDER BY hp.created_at DESC, s.sort_order
                LIMIT 1
            ) h ON true
            """
        )
    ).rowcount
    print(f"[0244] 新增标准行数: {created_standards}")

    # ── 2. 补限值 ──────────────────────────────────────────────
    created_items = bind.execute(
        sa.text(
            f"""
            INSERT INTO {_SCHEMA}.qc_standard_items
                (id, standard_id, item_id, legal_text, internal_text, sigma_text,
                 is_applicable, sort_order, created_at, updated_at, is_deleted)
            SELECT gen_random_uuid(),
                   s.id,
                   i.id,
                   COALESCE(old.legal_text, i.legal_text),
                   COALESCE(old.internal_text, i.internal_text),
                   COALESCE(old.sigma_text, i.sigma_text),
                   COALESCE(old.is_applicable, true),
                   COALESCE(old.sort_order, i.sort_order),
                   now(), now(), false
            FROM {_SCHEMA}.qc_standards s
            JOIN {_SCHEMA}.qc_products p ON p.id = s.product_id AND p.is_deleted = false
            JOIN {_SCHEMA}.qc_items i ON i.product_id = s.product_id AND i.is_deleted = false
            LEFT JOIN LATERAL (
                SELECT oi.legal_text, oi.internal_text, oi.sigma_text,
                       oi.is_applicable, oi.sort_order
                FROM {_SCHEMA}.qc_standard_items oi
                JOIN {_SCHEMA}.qc_standards os ON os.id = oi.standard_id AND os.is_deleted = false
                JOIN {_SCHEMA}.qc_products hp ON hp.id = os.product_id
                JOIN {_SCHEMA}.qc_items oitem ON oitem.id = oi.item_id AND oitem.is_deleted = false
                WHERE s.is_deleted = false
                  AND hp.name = p.name
                  AND hp.id <> p.id
                  AND os.code = s.code
                  AND oi.is_deleted = false
                  AND oitem.item_name = i.item_name
                ORDER BY hp.created_at DESC
                LIMIT 1
            ) old ON true
            WHERE s.is_deleted = false
              AND NOT EXISTS (
                  SELECT 1 FROM {_SCHEMA}.qc_standard_items x
                  WHERE x.standard_id = s.id AND x.item_id = i.id AND x.is_deleted = false
              )
            """
        )
    ).rowcount
    print(f"[0244] 新增标准限值行数: {created_items}")

    # ── 3. 修正 CPV 品种的标准绑定 ──────────────────────────────
    dropped_links = bind.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.cpv_product_standards cps
            SET is_deleted = true, updated_at = now()
            FROM {_SCHEMA}.qc_standards s, {_SCHEMA}.cpv_products cp
            WHERE cps.qc_standard_id = s.id
              AND cp.id = cps.cpv_product_id
              AND cps.is_deleted = false
              AND s.product_id <> cp.qc_product_id
            """
        )
    ).rowcount
    print(f"[0244] 停用失效标准绑定行数: {dropped_links}")

    created_links = bind.execute(
        sa.text(
            f"""
            INSERT INTO {_SCHEMA}.cpv_product_standards
                (id, cpv_product_id, qc_standard_id, sort_order,
                 created_at, updated_at, is_deleted)
            SELECT gen_random_uuid(), cp.id, s.id, 0, now(), now(), false
            FROM {_SCHEMA}.cpv_products cp
            JOIN {_SCHEMA}.qc_standards s
              ON s.product_id = cp.qc_product_id
             AND s.is_deleted = false
             AND s.is_default = true
            WHERE cp.is_deleted = false
              AND NOT EXISTS (
                  SELECT 1 FROM {_SCHEMA}.cpv_product_standards x
                  WHERE x.cpv_product_id = cp.id AND x.is_deleted = false
              )
            """
        )
    ).rowcount
    print(f"[0244] 新增 CPV 标准绑定行数: {created_links}")


def downgrade() -> None:
    bind = op.get_bind()
    bind.execute(
        sa.text(
            f"""
            DELETE FROM {_SCHEMA}.cpv_product_standards
            WHERE is_deleted = false
              AND id IN (
                  SELECT cps.id FROM {_SCHEMA}.cpv_product_standards cps
                  JOIN {_SCHEMA}.qc_standards s ON s.id = cps.qc_standard_id
                  WHERE s.created_at > now() - interval '1 hour'
              )
            """
        )
    )
