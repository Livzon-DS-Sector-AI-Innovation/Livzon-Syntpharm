"""quality standard level cqa flags

Revision ID: 0258_quality_standard_level_cqa
Revises: 0257_quality_cqa_group_rules_pharmacopoeia
Create Date: 2026-12-08

把 CQA 标记从「品种 × 项目」下沉到「标准 × 项目」：

1. `quality.qc_standard_items` 增加 `is_cqa / cqa_name / cqa_order` 三列
2. 按项目把现有 `qc_items` 的 CQA 标记回填到该品种的**每个**标准下
   （标准下缺记录时用项目自带的三层文本补建，保证切换标准不会出现空白）
3. `quality.cpv_product_standards` 增加「一个 CPV 品种只启用一个标准」的唯一索引

`qc_items` 上的同名字段保留不删，作为历史兜底读取来源。

只涉及 quality schema。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0258_quality_standard_level_cqa"
down_revision: str = "0257_quality_cqa_group_rules_pharmacopoeia"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"


def upgrade() -> None:
    bind = op.get_bind()

    # ── 1. 标准 × 项目 增加 CQA 三列 ───────────────────────────
    op.add_column(
        "qc_standard_items",
        sa.Column("is_cqa", sa.Boolean(), nullable=False, server_default="false", comment="该标准下是否纳入 CQA"),
        schema=_SCHEMA,
    )
    op.add_column(
        "qc_standard_items",
        sa.Column("cqa_name", sa.String(64), nullable=True, comment="CQA 考察项名称"),
        schema=_SCHEMA,
    )
    op.add_column(
        "qc_standard_items",
        sa.Column("cqa_order", sa.Integer(), nullable=False, server_default="99", comment="CQA 考察项排序"),
        schema=_SCHEMA,
    )

    # ── 2. 补齐标准下缺失的项目记录 ─────────────────────────────
    created = bind.execute(
        sa.text(
            f"""
            INSERT INTO {_SCHEMA}.qc_standard_items
                (id, standard_id, item_id, legal_text, internal_text, sigma_text,
                 is_applicable, sort_order, is_cqa, cqa_order, created_at, updated_at, is_deleted)
            SELECT gen_random_uuid(), s.id, i.id, i.legal_text, i.internal_text, i.sigma_text,
                   true, i.sort_order, false, 99, now(), now(), false
            FROM {_SCHEMA}.qc_standards s
            JOIN {_SCHEMA}.qc_items i
              ON i.product_id = s.product_id AND i.is_deleted = false
            WHERE s.is_deleted = false
              AND NOT EXISTS (
                  SELECT 1 FROM {_SCHEMA}.qc_standard_items x
                  WHERE x.standard_id = s.id AND x.item_id = i.id AND x.is_deleted = false
              )
            """
        )
    ).rowcount
    print(f"[0258] 补齐标准项目记录: {created} 行")

    # ── 3. 回填 CQA 标记（品种级 → 该品种每个标准）────────────────
    filled = bind.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.qc_standard_items si
            SET is_cqa = i.is_cqa,
                cqa_name = i.cqa_name,
                cqa_order = i.cqa_order,
                updated_at = now()
            FROM {_SCHEMA}.qc_items i
            WHERE si.item_id = i.id
              AND si.is_deleted = false
              AND i.is_deleted = false
              AND i.is_cqa = true
            """
        )
    ).rowcount
    print(f"[0258] 回填标准级 CQA 标记: {filled} 行")

    # ── 4. 清理同一 CPV 品种的多余标准绑定（保留最新一条）────────
    cleaned = bind.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.cpv_product_standards cps
            SET is_deleted = true, updated_at = now()
            WHERE cps.is_deleted = false
              AND EXISTS (
                  SELECT 1 FROM {_SCHEMA}.cpv_product_standards newer
                  WHERE newer.cpv_product_id = cps.cpv_product_id
                    AND newer.is_deleted = false
                    AND newer.created_at > cps.created_at
              )
            """
        )
    ).rowcount
    if cleaned:
        print(f"[0258] 停用多余标准绑定: {cleaned} 行")

    # ── 5. 一个 CPV 品种只启用一个标准 ─────────────────────────
    op.create_index(
        "uq_cpv_product_standards_single",
        "cpv_product_standards",
        ["cpv_product_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("is_deleted = false"),
    )
    print("[0258] 已创建单标准唯一索引")


def downgrade() -> None:
    op.drop_index("uq_cpv_product_standards_single", table_name="cpv_product_standards", schema=_SCHEMA)
    op.drop_column("qc_standard_items", "cqa_order", schema=_SCHEMA)
    op.drop_column("qc_standard_items", "cqa_name", schema=_SCHEMA)
    op.drop_column("qc_standard_items", "is_cqa", schema=_SCHEMA)
