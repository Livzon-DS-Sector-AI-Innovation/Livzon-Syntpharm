"""add usage_person_id to hplc_reference_usage

为 qms.t_qs_hplc_reference_usage 新增可空 UUID 列 usage_person_id，
以配合前端统一人员选择器 PersonSelect 存储 identity.users.id，
同时保留原 usage_person 字符串列作为姓名快照以兼容历史记录。

Revision ID: 0280_add_usage_person_id_to_hplc_reference_usage
Revises: 0279_add_deviation_production_head_status
Create Date: 2026-12-24
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0280_add_usage_person_id_to_hplc_reference_usage"
down_revision: str | None = "0279_add_deviation_production_head_status"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "t_qs_hplc_reference_usage",
        sa.Column(
            "usage_person_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
            comment="领用人用户UUID",
        ),
        schema="qms",
    )


def downgrade() -> None:
    op.drop_column("t_qs_hplc_reference_usage", "usage_person_id", schema="qms")
