"""细菌内毒素不属于 CQA 考察项，恢复为普通检验项目

Revision ID: 0242_quality_qc_endotoxin_not_cqa
Revises: 0241_quality_qc_split_endotoxin
Create Date: 2026-12-03

需求文档的 10 个 CQA 是：性状、溶液颜色、酸碱度、有关物质、水分、头孢曲松聚合物、
可见异物、残留溶剂、无菌、含量。细菌内毒素只是质量检验台账里的普通检验项目，
之前被关键词回填误标成 CQA（并入「无菌」），0241 又误拆为独立考察项。
这里把它从 CQA 标记中移除，CQA 恢复为文档口径的 10 项。
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0245_quality_qc_endotoxin_not_cqa"
down_revision: str = "0244_quality_qc_split_endotoxin"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "quality"


def upgrade() -> None:
    op.execute(
        f"""
        UPDATE {SCHEMA}.qc_items
        SET is_cqa = false,
            cqa_name = NULL,
            cqa_order = 99,
            cluster = NULL,
            updated_at = now()
        WHERE item_name = '细菌内毒素'
          AND is_deleted = false
        """
    )
    op.execute(
        f"""
        UPDATE {SCHEMA}.qc_items
        SET cqa_order = 9,
            updated_at = now()
        WHERE cqa_name = '无菌'
          AND is_deleted = false
        """
    )
    op.execute(
        f"""
        UPDATE {SCHEMA}.qc_items
        SET cqa_order = 10,
            updated_at = now()
        WHERE cqa_name = '含量'
          AND is_deleted = false
        """
    )


def downgrade() -> None:
    op.execute(
        f"""
        UPDATE {SCHEMA}.qc_items
        SET is_cqa = true,
            cqa_name = '无菌',
            cqa_order = 9,
            cluster = '无菌',
            updated_at = now()
        WHERE item_name = '细菌内毒素'
          AND is_deleted = false
        """
    )
