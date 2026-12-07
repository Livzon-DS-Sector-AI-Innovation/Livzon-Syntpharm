"""quality recalc cqa groups for bismuth product

Revision ID: 0246_quality_recalc_bismuth_cqa_groups
Revises: 0245_quality_qc_cqa_group_rules
Create Date: 2026-12-07

旧的关键词白名单把枸橼酸铋钾 26 个检验项目里的 22 个丢弃了（未命中即不入 CQA）。
本迁移按 0245 的大项规则重算该品种：

- 排除「来源」「收样日期」这类没有标准名的非检验项
- 其余项目一律纳入 CQA
- 大项：`standard_item_name` 前缀 → 规则表 → 项目名

按品种名定位，不写死 UUID；头孢曲松钠一行不动。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0246_quality_recalc_bismuth_cqa_groups"
down_revision: str = "0245_quality_qc_cqa_group_rules"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"
_TARGET_NAME = "枸橼酸铋钾"
_SKIP_NAMES = ("来源", "收样日期")


def _resolve_group(
    item_name: str,
    standard_item_name: str | None,
    rules: list[tuple[str, str, int]],
) -> tuple[str, int]:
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

    product_ids = [
        row[0]
        for row in bind.execute(
            sa.text(
                f"""
                SELECT id FROM {_SCHEMA}.qc_products
                WHERE name = :name AND is_deleted = false
                """
            ),
            {"name": _TARGET_NAME},
        ).all()
    ]
    if not product_ids:
        print(f"[0246] 未找到品种「{_TARGET_NAME}」，跳过")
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
    order_by_group = {group: order for _, group, order in rules}

    total = 0
    groups: set[str] = set()
    for product_id in product_ids:
        items = bind.execute(
            sa.text(
                f"""
                SELECT id, item_name, standard_item_name
                FROM {_SCHEMA}.qc_items
                WHERE product_id = :product_id AND is_deleted = false
                ORDER BY sort_order, item_no
                """
            ),
            {"product_id": product_id},
        ).all()

        fallback: dict[str, int] = {}
        rows: list[dict[str, object]] = []
        for item in items:
            item_name = str(item.item_name)
            # 只排除「来源」「收样日期」这类登记信息；其余检验项目一律纳入
            if any(skip in item_name for skip in _SKIP_NAMES):
                rows.append({"id": item.id, "is_cqa": False, "cqa_name": None, "cluster": None, "cqa_order": 99})
                continue
            group_name, order = _resolve_group(item_name, item.standard_item_name, rules)
            if order >= 900 and group_name not in fallback:
                fallback[group_name] = 900 + len(fallback)
            groups.add(group_name)
            rows.append(
                {
                    "id": item.id,
                    "is_cqa": True,
                    "cqa_name": group_name,
                    "cluster": group_name,
                    "cqa_order": (
                        fallback.get(group_name, order)
                        if order >= 900
                        else order_by_group.get(group_name, order)
                    ),
                }
            )

        if rows:
            bind.execute(
                sa.text(
                    f"""
                    UPDATE {_SCHEMA}.qc_items
                    SET is_cqa = :is_cqa, cqa_name = :cqa_name,
                        cluster = :cluster, cqa_order = :cqa_order, updated_at = now()
                    WHERE id = :id
                    """
                ),
                rows,
            )
            total += sum(1 for row in rows if row["is_cqa"])

    print(f"[0246] 重算「{_TARGET_NAME}」：纳入 CQA {total} 项 / {len(groups)} 个大项")


def downgrade() -> None:
    bind = op.get_bind()
    bind.execute(
        sa.text(
            f"""
            UPDATE {_SCHEMA}.qc_items i
            SET is_cqa = false, cqa_name = NULL, cluster = NULL, cqa_order = 99, updated_at = now()
            FROM {_SCHEMA}.qc_products p
            WHERE i.product_id = p.id AND p.name = :name AND i.is_deleted = false
            """
        ),
        {"name": _TARGET_NAME},
    )
