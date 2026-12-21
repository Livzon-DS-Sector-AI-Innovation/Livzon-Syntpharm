"""sa_materials.alias

Revision ID: 0286_sa_material_alias
Revises: 0285_sa_run_attempt
Create Date: 2026-12-17

物料名要用规范中文名（6-氯嘧啶-2,4-二胺），但工艺描述里写的是内部代号
（MN-SMA DM002 B）或另一种命名顺序（2,4-二氨基-6-氯嘧啶）。
改名后「提取投料量」按名称匹配会失配，所以单独存一列别名：匹配时一起匹配，
报告表1 只用规范名显示。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0286_sa_material_alias"
down_revision: str | None = "0285_sa_run_attempt"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "research"


def upgrade() -> None:
    op.add_column(
        "sa_materials",
        sa.Column("alias", sa.String(length=300), nullable=True, comment="别名（代号等，多个用 / 分隔）"),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_column("sa_materials", "alias", schema=_SCHEMA)
