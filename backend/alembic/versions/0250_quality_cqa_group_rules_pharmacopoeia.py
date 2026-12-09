"""quality cqa group rules align with pharmacopoeia

Revision ID: 0247_quality_cqa_group_rules_pharmacopoeia
Revises: 0246_quality_recalc_bismuth_cqa_groups
Create Date: 2026-12-07

按中国药典四部口径校正「检验项目 → CQA 大项」的分组规则：

1. 拆开两条误合并（药典里都是独立检查项/通则）：
   - 干燥失重（0831）与 水分（0832）
   - 不溶性微粒（0903）与 可见异物（0904）
2. 补齐「性状」项下的分项：臭 / 味 / 溶解度 / 引湿性（与既有「外观」同组）

然后只重算枸橼酸铋钾的分组，**不改变纳入范围**：
只读取该品种当前 is_cqa = true 的项目，不新增、不剔除任何项目。
头孢曲松钠不参与本次重算。

只涉及 quality schema。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0250_quality_cqa_group_rules_pharmacopoeia"
down_revision: str = "0249_quality_recalc_bismuth_cqa_groups"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"
_TARGET_PRODUCT = "枸橼酸铋钾"

# 药典中相互独立的检查项，规则表里不该合并
_SPLIT_RULES: tuple[tuple[str, str], ...] = (
    ("干燥失重", "水分"),
    ("不溶性微粒", "可见异物"),
)

# 药典「性状」项下的分项
_CHARACTER_PATTERNS: tuple[str, ...] = ("臭", "味", "溶解度", "引湿性")
_CHARACTER_GROUP = "性状"
_CHARACTER_PRIORITY = 70
_CHARACTER_SORT = 1


def _resolve_group(
    item_name: str,
    standard_item_name: str | None,
    rules: list[tuple[str, str, int]],
) -> tuple[str, int]:
    """前缀 → 规则 → 项目名；与 public_api.resolve_cqa_group 同口径。"""
    order_by_group = {group: order for _, group, order in rules}
    if standard_item_name and "-" in standard_item_name:
        prefix = standard_item_name.split("-", 1)[0].strip()
        if prefix:
            return prefix, order_by_group.get(prefix, 900)
    for pattern, group, order in rules:
        if pattern in item_name:
            return group, order
    return item_name, order_by_group.get(item_name, 900)


def upgrade() -> None:
    bind = op.get_bind()

    # ── 1. 拆开误合并的两条规则 ────────────────────────────────
    removed = bind.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.qc_cqa_group_rules
            SET is_deleted = true, updated_at = now()
            WHERE product_id IS NULL
              AND is_deleted = false
              AND (
                    (pattern = :p1 AND group_name = :g1)
                 OR (pattern = :p2 AND group_name = :g2)
              )
            """
        ),
        {
            "p1": _SPLIT_RULES[0][0],
            "g1": _SPLIT_RULES[0][1],
            "p2": _SPLIT_RULES[1][0],
            "g2": _SPLIT_RULES[1][1],
        },
    ).rowcount
    print(f"[0247] 停用误合并规则: {removed} 条")

    # ── 2. 补齐性状项下的分项 ─────────────────────────────────
    added = bind.execute(
        sa.text(
            f"""
            INSERT INTO {_SCHEMA}.qc_cqa_group_rules
                (id, product_id, pattern, group_name, priority, sort_order,
                 is_enabled, created_at, updated_at, is_deleted)
            SELECT gen_random_uuid(), NULL, :pattern, :group_name, :priority, :sort_order,
                   true, now(), now(), false
            WHERE NOT EXISTS (
                SELECT 1 FROM {_SCHEMA}.qc_cqa_group_rules
                WHERE product_id IS NULL AND pattern = :pattern AND is_deleted = false
            )
            """
        ),
        [
            {
                "pattern": pattern,
                "group_name": _CHARACTER_GROUP,
                "priority": _CHARACTER_PRIORITY,
                "sort_order": _CHARACTER_SORT,
            }
            for pattern in _CHARACTER_PATTERNS
        ],
    ).rowcount
    print(f"[0247] 新增性状分项规则: {added} 条")

    # ── 3. 只重算枸橼酸铋钾的分组，不动纳入范围 ────────────────
    product_ids = [
        row[0]
        for row in bind.execute(
            sa.text(
                f"""
                SELECT id FROM {_SCHEMA}.qc_products
                WHERE name = :name AND is_deleted = false
                """
            ),
            {"name": _TARGET_PRODUCT},
        ).all()
    ]
    if not product_ids:
        print(f"[0247] 未找到品种「{_TARGET_PRODUCT}」，跳过重算")
        return

    rules = [
        (row.pattern, row.group_name, row.sort_order)
        for row in bind.execute(
            sa.text(
                f"""
                SELECT pattern, group_name, sort_order
                FROM {_SCHEMA}.qc_cqa_group_rules
                WHERE product_id IS NULL AND is_deleted = false AND is_enabled = true
                ORDER BY priority, sort_order
                """
            )
        ).all()
    ]

    total = 0
    groups: set[str] = set()
    for product_id in product_ids:
        # 只取已纳入 CQA 的项目：不新增、不剔除
        items = bind.execute(
            sa.text(
                f"""
                SELECT id, item_name, standard_item_name
                FROM {_SCHEMA}.qc_items
                WHERE product_id = :product_id AND is_deleted = false AND is_cqa = true
                ORDER BY sort_order, item_no
                """
            ),
            {"product_id": product_id},
        ).all()

        fallback: dict[str, int] = {}
        rows: list[dict[str, object]] = []
        for item in items:
            group_name, order = _resolve_group(str(item.item_name), item.standard_item_name, rules)
            if order >= 900 and group_name not in fallback:
                fallback[group_name] = 900 + len(fallback)
            groups.add(group_name)
            rows.append(
                {
                    "id": item.id,
                    "cqa_name": group_name,
                    "cluster": group_name,
                    "cqa_order": fallback.get(group_name, order) if order >= 900 else order,
                }
            )

        if rows:
            bind.execute(
                sa.text(
                    f"""
                    UPDATE {_SCHEMA}.qc_items
                    SET cqa_name = :cqa_name, cluster = :cluster,
                        cqa_order = :cqa_order, updated_at = now()
                    WHERE id = :id
                    """
                ),
                rows,
            )
            total += len(rows)

    print(f"[0247] 重算「{_TARGET_PRODUCT}」：{total} 项 / {len(groups)} 个大项（纳入范围未变）")


def downgrade() -> None:
    bind = op.get_bind()
    bind.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.qc_cqa_group_rules
            SET is_deleted = false, updated_at = now()
            WHERE product_id IS NULL
              AND is_deleted = true
              AND (
                    (pattern = :p1 AND group_name = :g1)
                 OR (pattern = :p2 AND group_name = :g2)
              )
            """
        ),
        {
            "p1": _SPLIT_RULES[0][0],
            "g1": _SPLIT_RULES[0][1],
            "p2": _SPLIT_RULES[1][0],
            "g2": _SPLIT_RULES[1][1],
        },
    )
    bind.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.qc_cqa_group_rules
            SET is_deleted = true, updated_at = now()
            WHERE product_id IS NULL AND pattern = ANY(:patterns) AND is_deleted = false
            """
        ),
        {"patterns": list(_CHARACTER_PATTERNS)},
    )
