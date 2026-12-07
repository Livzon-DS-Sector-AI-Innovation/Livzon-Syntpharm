"""quality qc cqa group rules

Revision ID: 0245_quality_qc_cqa_group_rules
Revises: 0244_quality_ensure_real_standards
Create Date: 2026-12-07

把「检验项目 → CQA 考察项（大项）」的映射从代码里的关键词白名单搬到数据表，
以后新品种要加规则只需新增一行，不用改代码。

初始种子为全局规则（product_id 为空），按 priority 从小到大判定，
「内毒素」必须早于「微生物」，避免被微生物限度抢走。

只涉及 quality schema。
"""

import uuid
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0245_quality_qc_cqa_group_rules"
down_revision: str = "0244_quality_ensure_real_standards"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"

# (group_name, priority, sort_order, patterns...)
SEED_RULES: tuple[tuple[str, int, int, tuple[str, ...]], ...] = (
    ("性状", 70, 1, ("性状", "外观")),
    ("溶液颜色", 60, 2, ("溶液颜色", "色号")),
    ("酸碱度", 80, 3, ("酸碱", "pH")),
    ("有关物质", 20, 4, ("有关物质", "杂质", "单杂", "总杂", "硝酸根", "乌头酸")),
    ("水分", 90, 5, ("水分", "干燥失重")),
    ("聚合物", 130, 6, ("聚合物",)),
    ("可见异物", 50, 7, ("可见异物", "不溶性微粒")),
    (
        "残留溶剂",
        30,
        8,
        ("残留溶剂", "残留", "甲醇", "乙醇", "乙腈", "丙酮", "二氯甲烷", "乙酸乙酯"),
    ),
    ("无菌", 110, 9, ("无菌",)),
    ("含量", 100, 10, ("含量", "含铋", "按干燥品", "按无水物")),
    ("粒度", 120, 11, ("粒度",)),
    ("鉴别", 40, 12, ("鉴别",)),
    (
        "微生物",
        10,
        13,
        ("需氧菌", "霉菌", "酵母菌", "控制菌", "金黄色葡萄球", "铜绿假单胞", "大肠埃希", "沙门"),
    ),
    ("内毒素", 5, 14, ("内毒素",)),
)


def upgrade() -> None:
    op.create_table(
        "qc_cqa_group_rules",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "product_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey(f"{_SCHEMA}.qc_products.id"),
            nullable=True,
            comment="生效品种；空表示全局规则",
        ),
        sa.Column("pattern", sa.String(64), nullable=False, comment="项目名匹配关键字"),
        sa.Column("group_name", sa.String(64), nullable=False, comment="考察项（大项）名"),
        sa.Column("priority", sa.Integer(), nullable=False, server_default="50", comment="判定优先级，越小越先匹配"),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0", comment="大项展示顺序"),
        sa.Column("is_enabled", sa.Boolean(), nullable=False, server_default="true", comment="是否启用"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("created_by", sa.Uuid(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("updated_by", sa.Uuid(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default="false"),
        schema=_SCHEMA,
        comment="质量检验-CQA 大项映射规则",
    )
    op.create_index(
        "uq_qc_cqa_group_rules_scope_pattern",
        "qc_cqa_group_rules",
        [sa.text("COALESCE(product_id, '00000000-0000-0000-0000-000000000000'::uuid)"), "pattern"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("is_deleted = false"),
    )
    op.create_index(
        "ix_qc_cqa_group_rules_order",
        "qc_cqa_group_rules",
        ["priority", "sort_order"],
        schema=_SCHEMA,
    )

    rows: list[dict[str, object]] = []
    for group_name, priority, sort_order, patterns in SEED_RULES:
        for pattern in patterns:
            rows.append(
                {
                    "group_name": group_name,
                    "priority": priority,
                    "sort_order": sort_order,
                    "pattern": pattern,
                }
            )
    if rows:
        op.bulk_insert(
            sa.table(
                "qc_cqa_group_rules",
                sa.column("id", sa.Uuid(as_uuid=True)),
                sa.column("product_id", sa.Uuid(as_uuid=True)),
                sa.column("pattern", sa.String),
                sa.column("group_name", sa.String),
                sa.column("priority", sa.Integer),
                sa.column("sort_order", sa.Integer),
                sa.column("is_enabled", sa.Boolean),
                sa.column("is_deleted", sa.Boolean),
                schema=_SCHEMA,
            ),
            [
                {
                    **row,
                    "id": uuid.uuid4(),
                    "product_id": None,
                    "is_enabled": True,
                    "is_deleted": False,
                }
                for row in rows
            ],
        )
    print(f"[0245] 写入全局大项规则: {len(rows)} 条 / {len(SEED_RULES)} 个大项")


def downgrade() -> None:
    op.drop_index("ix_qc_cqa_group_rules_order", table_name="qc_cqa_group_rules", schema=_SCHEMA)
    op.drop_index("uq_qc_cqa_group_rules_scope_pattern", table_name="qc_cqa_group_rules", schema=_SCHEMA)
    op.drop_table("qc_cqa_group_rules", schema=_SCHEMA)
