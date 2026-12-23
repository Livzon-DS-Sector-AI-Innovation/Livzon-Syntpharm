"""create sa_report_exports

Revision ID: 0284_sa_report_exports
Revises: 0283_sa_regulatory_list_source
Create Date: 2026-12-15

每次导出都生成一份 docx，但平台此前不留记录：导出完就再也找不到那份文件。
这张表记元数据（对象键/文件名/大小/所用母本），页面据此回看与再次下载。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

from alembic import op

revision: str = "0284_sa_report_exports"
down_revision: str | None = "0283_sa_regulatory_list_source"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "research"


def upgrade() -> None:
    op.create_table(
        "sa_report_exports",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("created_by", UUID(as_uuid=True), nullable=True),
        sa.Column("updated_by", UUID(as_uuid=True), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("scope", sa.String(20), nullable=False, server_default="reaction"),
        sa.Column("project_id", UUID(as_uuid=True), nullable=False),
        sa.Column("reaction_id", UUID(as_uuid=True), nullable=True),
        sa.Column("step_name", sa.String(200), nullable=True),
        sa.Column("file_name", sa.String(500), nullable=False),
        sa.Column("object_key", sa.String(500), nullable=False),
        sa.Column("file_size", sa.Integer(), nullable=True),
        sa.Column("template_name", sa.String(200), nullable=True),
        schema=_SCHEMA,
    )
    op.create_index("ix_sa_report_exports_project", "sa_report_exports", ["project_id"], schema=_SCHEMA)
    op.create_index("ix_sa_report_exports_reaction", "sa_report_exports", ["reaction_id"], schema=_SCHEMA)


def downgrade() -> None:
    op.drop_index("ix_sa_report_exports_reaction", table_name="sa_report_exports", schema=_SCHEMA)
    op.drop_index("ix_sa_report_exports_project", table_name="sa_report_exports", schema=_SCHEMA)
    op.drop_table("sa_report_exports", schema=_SCHEMA)
