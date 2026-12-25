"""add operator_id to rd_research_findings

为 research.rd_research_findings 新增可空 UUID 列 operator_id，
以配合前端统一人员选择器 PersonSelect 存储 identity.users.id，
同时保留原 operator 字符串列作为姓名快照以兼容历史记录。

Revision ID: 0281_add_operator_id_to_rd_research_findings
Revises: 0280_add_usage_person_id_to_hplc_reference_usage
Create Date: 2026-12-24
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0281_add_operator_id_to_rd_research_findings"
down_revision: str | None = "0280_add_usage_person_id_to_hplc_reference_usage"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "rd_research_findings",
        sa.Column(
            "operator_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
            comment="操作人用户UUID",
        ),
        schema="research",
    )


def downgrade() -> None:
    op.drop_column("rd_research_findings", "operator_id", schema="research")
