"""quality qc standards and cqa flags

Revision ID: 0235_quality_qc_standards_and_cqa_flags
Revises: 0234_quality_cpv_partial_unique_indexes
Create Date: 2026-12-03

CPV 的 CQA 清单必须「跟着品种档案走」，并且一个品种下要能并存多套质量标准
（ChP / USP / EP）。本次迁移完成三件事：

1. 新增 quality.qc_standards：品种下的标准（code/name/version/is_default）。
2. 新增 quality.qc_standard_items：标准 × 项目的三层限值与是否适用，
   把现有 qc_items 的三层文本复制到该品种的默认标准，保证旧页面与导入不受影响。
3. qc_items 增加 CQA 标记：is_cqa / cqa_name / cqa_order / cluster。
   按需求文档 10 个 CQA 的关键词回填，同名子项共用 cqa_name（前端据此归组）。

只涉及 quality schema。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0238_quality_qc_standards_and_cqa_flags"
down_revision: str = "0237_quality_cpv_partial_unique_indexes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"
_NOT_DELETED = sa.text("is_deleted = false")

_CQA_CASE = """
    CASE
        WHEN item_name LIKE '%残留%' OR item_name LIKE '%溶剂%' OR item_name LIKE '%甲醇%'
             OR item_name LIKE '%乙醇%' OR item_name LIKE '%乙腈%' OR item_name LIKE '%丙酮%'
             OR item_name LIKE '%二氯甲烷%' OR item_name LIKE '%乙酸乙酯%' THEN '残留溶剂'
        WHEN item_name LIKE '%有关物质%' OR item_name LIKE '%杂质%' OR item_name LIKE '%总杂%'
             OR item_name LIKE '%单杂%' THEN '有关物质'
        WHEN item_name LIKE '%水分%' OR item_name LIKE '%干燥失重%' THEN '水分'
        WHEN item_name LIKE '%pH%' OR item_name LIKE '%酸碱%' THEN '酸碱度'
        WHEN item_name LIKE '%溶液颜色%' OR item_name LIKE '%色号%' THEN '溶液颜色'
        WHEN item_name LIKE '%可见异物%' OR item_name LIKE '%不溶性微粒%' THEN '可见异物'
        WHEN item_name LIKE '%无菌%' OR item_name LIKE '%微生物%' THEN '无菌'
        WHEN item_name LIKE '%聚合物%' THEN '头孢曲松聚合物'
        WHEN item_name LIKE '%含量%' THEN '含量'
        WHEN item_name LIKE '%性状%' THEN '性状'
        ELSE NULL
    END
"""

_CQA_ORDER_CASE = """
    CASE
        WHEN {col} = '性状' THEN 1
        WHEN {col} = '溶液颜色' THEN 2
        WHEN {col} = '酸碱度' THEN 3
        WHEN {col} = '有关物质' THEN 4
        WHEN {col} = '水分' THEN 5
        WHEN {col} = '头孢曲松聚合物' THEN 6
        WHEN {col} = '可见异物' THEN 7
        WHEN {col} = '残留溶剂' THEN 8
        WHEN {col} = '无菌' THEN 9
        WHEN {col} = '含量' THEN 10
        ELSE 99
    END
"""


def upgrade() -> None:
    op.create_table(
        "qc_standards",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "product_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey(f"{_SCHEMA}.qc_products.id"),
            nullable=False,
            comment="品种ID",
        ),
        sa.Column("code", sa.String(32), nullable=False, comment="标准代码：ChP/USP/EP/企业标准"),
        sa.Column("name", sa.String(128), nullable=False, comment="标准名称"),
        sa.Column("version", sa.String(64), nullable=True, comment="标准版本，如 2020"),
        sa.Column("is_default", sa.Boolean(), nullable=False, server_default="false", comment="是否该品种默认标准"),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0", comment="展示排序"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("created_by", sa.Uuid(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("updated_by", sa.Uuid(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default="false"),
        schema=_SCHEMA,
        comment="质量检验-品种下的质量标准",
    )
    op.create_index(
        "uq_qc_standards_product_code",
        "qc_standards",
        ["product_id", "code"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )
    op.create_index("ix_qc_standards_product", "qc_standards", ["product_id"], schema=_SCHEMA)

    op.create_table(
        "qc_standard_items",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "standard_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey(f"{_SCHEMA}.qc_standards.id"),
            nullable=False,
            comment="标准ID",
        ),
        sa.Column(
            "item_id", sa.Uuid(as_uuid=True), sa.ForeignKey(f"{_SCHEMA}.qc_items.id"), nullable=False, comment="项目ID"
        ),
        sa.Column("legal_text", sa.Text(), nullable=True, comment="法定标准原文"),
        sa.Column("internal_text", sa.Text(), nullable=True, comment="企业内控标准原文"),
        sa.Column("sigma_text", sa.String(255), nullable=True, comment="3σ 标准原文"),
        sa.Column("is_applicable", sa.Boolean(), nullable=False, server_default="true", comment="该标准是否适用此项目"),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0", comment="展示排序"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("created_by", sa.Uuid(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("updated_by", sa.Uuid(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default="false"),
        schema=_SCHEMA,
        comment="质量检验-标准 × 项目限值",
    )
    op.create_index(
        "uq_qc_standard_items_standard_item",
        "qc_standard_items",
        ["standard_id", "item_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )
    op.create_index("ix_qc_standard_items_standard", "qc_standard_items", ["standard_id"], schema=_SCHEMA)
    op.create_index("ix_qc_standard_items_item", "qc_standard_items", ["item_id"], schema=_SCHEMA)

    # 品种档案上的 CQA 标记（CPV 清单的唯一来源）
    op.add_column(
        "qc_items",
        sa.Column("is_cqa", sa.Boolean(), nullable=False, server_default="false", comment="是否为 CQA 考察项"),
        schema=_SCHEMA,
    )
    op.add_column(
        "qc_items",
        sa.Column("cqa_name", sa.String(200), nullable=True, comment="CQA 考察项显示名（同名子项共用，形成一簇）"),
        schema=_SCHEMA,
    )
    op.add_column(
        "qc_items",
        sa.Column("cqa_order", sa.Integer(), nullable=False, server_default="99", comment="CQA 展示顺序"),
        schema=_SCHEMA,
    )
    op.add_column(
        "qc_items",
        sa.Column("cluster", sa.String(200), nullable=True, comment="同组归簇标识，一般等于 cqa_name"),
        schema=_SCHEMA,
    )

    # 每个品种建一条默认标准（取 quality_standard，缺省 ChP）
    op.execute(
        sa.text(
            """
            INSERT INTO quality.qc_standards
                (id, product_id, code, name, version, is_default, sort_order,
                 created_at, updated_at, is_deleted)
            SELECT gen_random_uuid(),
                   p.id,
                   COALESCE(NULLIF(btrim(p.quality_standard), ''), 'ChP'),
                   COALESCE(NULLIF(btrim(p.quality_standard), ''), 'ChP'),
                   NULL,
                   true,
                   0,
                   now(),
                   now(),
                   false
            FROM quality.qc_products p
            WHERE p.is_deleted = false
            """
        )
    )

    # 把现有三层标准文本复制到默认标准
    op.execute(
        sa.text(
            """
            INSERT INTO quality.qc_standard_items
                (id, standard_id, item_id, legal_text, internal_text, sigma_text,
                 is_applicable, sort_order, created_at, updated_at, is_deleted)
            SELECT gen_random_uuid(),
                   s.id,
                   i.id,
                   i.legal_text,
                   i.internal_text,
                   i.sigma_text,
                   true,
                   i.sort_order,
                   now(),
                   now(),
                   false
            FROM quality.qc_items i
            JOIN quality.qc_standards s
              ON s.product_id = i.product_id
             AND s.is_default = true
             AND s.is_deleted = false
            WHERE i.is_deleted = false
            """
        )
    )

    # 按需求文档 10 个 CQA 回填标记；未命中关键词的项目保持非 CQA
    op.execute(
        sa.text(
            f"""
            UPDATE quality.qc_items
            SET cqa_name = {_CQA_CASE},
                is_cqa = ({_CQA_CASE}) IS NOT NULL,
                cluster = {_CQA_CASE}
            WHERE is_deleted = false
            """
        )
    )
    op.execute(
        sa.text(
            f"""
            UPDATE quality.qc_items
            SET cqa_order = {_CQA_ORDER_CASE.format(col="cqa_name")}
            WHERE is_deleted = false AND is_cqa = true
            """
        )
    )


def downgrade() -> None:
    op.drop_column("qc_items", "cluster", schema=_SCHEMA)
    op.drop_column("qc_items", "cqa_order", schema=_SCHEMA)
    op.drop_column("qc_items", "cqa_name", schema=_SCHEMA)
    op.drop_column("qc_items", "is_cqa", schema=_SCHEMA)
    op.drop_index("ix_qc_standard_items_item", table_name="qc_standard_items", schema=_SCHEMA)
    op.drop_index("ix_qc_standard_items_standard", table_name="qc_standard_items", schema=_SCHEMA)
    op.drop_index("uq_qc_standard_items_standard_item", table_name="qc_standard_items", schema=_SCHEMA)
    op.drop_table("qc_standard_items", schema=_SCHEMA)
    op.drop_index("ix_qc_standards_product", table_name="qc_standards", schema=_SCHEMA)
    op.drop_index("uq_qc_standards_product_code", table_name="qc_standards", schema=_SCHEMA)
    op.drop_table("qc_standards", schema=_SCHEMA)
