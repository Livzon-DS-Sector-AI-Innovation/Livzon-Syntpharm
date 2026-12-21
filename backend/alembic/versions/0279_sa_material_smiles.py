"""add smiles and iupac_name to sa_materials

Revision ID: 0239_sa_material_smiles
Revises: 0238_sa_reaction_process_file
Create Date: 2026-12-11

物料表要支持「结构式缩略图」与 IUPAC 名称两列（对齐原系统物料表）：
- smiles：结构式渲染来源（RDKit 画图），来自结构文件解析或 CAS 查询
- iupac_name：CAS 查询时从 PubChem 带回

两列可空：历史物料没有数据，前端显示分子式兜底。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0239_sa_material_smiles"
down_revision: str | None = "0238_sa_reaction_process_file"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "research"


def upgrade() -> None:
    op.add_column(
        "sa_materials",
        sa.Column("smiles", sa.String(1000), nullable=True, comment="SMILES（结构式渲染用）"),
        schema=_SCHEMA,
    )
    op.add_column(
        "sa_materials",
        sa.Column("iupac_name", sa.String(500), nullable=True, comment="IUPAC 名称"),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_column("sa_materials", "iupac_name", schema=_SCHEMA)
    op.drop_column("sa_materials", "smiles", schema=_SCHEMA)
