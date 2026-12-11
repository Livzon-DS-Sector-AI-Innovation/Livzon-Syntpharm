"""add equation_smiles to sa_reactions

Revision ID: 0240_sa_reaction_equation_smiles
Revises: 0239_sa_material_smiles
Create Date: 2026-12-11

概览页要把方程式画成「反应物 → 产物」的结构图（对齐原系统的图形化方程式）。
`equation_text` 存的是分子式（如 H2O2 + C4H5ClN4 -> ...），不是 SMILES，画不出来；
所以解析结构文件时把每种物质的 SMILES 一并存下来：

    {"reactants": ["OO", "..."], "products": ["...", "O"]}

可空：手工录入的方程式、或通用 MDL 解析（给不出 SMILES）时为空，前端回落到文字。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0240_sa_reaction_equation_smiles"
down_revision: str | None = "0239_sa_material_smiles"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "research"


def upgrade() -> None:
    op.add_column(
        "sa_reactions",
        sa.Column(
            "equation_smiles",
            sa.JSON(),
            nullable=True,
            comment='反应物/产物 SMILES：{"reactants": [], "products": []}',
        ),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_column("sa_reactions", "equation_smiles", schema=_SCHEMA)
