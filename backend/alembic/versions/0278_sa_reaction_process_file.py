"""add process description file key to sa_reactions

Revision ID: 0278_sa_reaction_process_file
Revises: 0277_research_sa_hazop
Create Date: 2026-12-10

工艺描述上传后只把正文写进了 `process_description`，原文件键没留，
导致「文件」页签里工艺描述没有「下载原文件」可点。新增两列保存对象键与文件名：

- process_object_key：MinIO 对象键，供下载代理使用
- process_file_name：原文件名，下载时作 Content-Disposition

两列均可空：历史上传的记录没有键，前端据此隐藏下载按钮。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0278_sa_reaction_process_file"
down_revision: str | None = "0277_research_sa_hazop"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "research"


def upgrade() -> None:
    op.add_column(
        "sa_reactions",
        sa.Column("process_object_key", sa.String(500), nullable=True, comment="工艺描述 .docx 的 MinIO 对象键"),
        schema=_SCHEMA,
    )
    op.add_column(
        "sa_reactions",
        sa.Column("process_file_name", sa.String(500), nullable=True, comment="工艺描述原文件名"),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_column("sa_reactions", "process_file_name", schema=_SCHEMA)
    op.drop_column("sa_reactions", "process_object_key", schema=_SCHEMA)