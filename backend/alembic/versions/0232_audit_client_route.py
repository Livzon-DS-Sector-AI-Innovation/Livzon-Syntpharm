"""add client page origin to audit logs

Revision ID: 0232_audit_client_route
Revises: 0231_qc_items_standard_source
Create Date: 2026-12-01

操作记录原先只有「谁、对什么资源做了什么」，管理员无法判断该操作发生在
哪个板块的哪个功能栏。本迁移给 audit.logs 增加来源页面字段：

- client_route：前端页面路由（如 /settings/users），硬事实，用于筛选与回溯；
- client_page_label：操作发生时的「模块 / 功能栏」名称快照，用于展示与导出。

两列均可空，历史记录与无来源请求（定时任务、飞书回调、内部调用）保持 NULL。
仅涉及 audit schema。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0232_audit_client_route"
down_revision: str = "0231_qc_items_standard_source"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "audit"
TABLE = "logs"

ROUTE_COMMENT = "来源前端页面路由（如 /settings/users）"
PAGE_LABEL_COMMENT = "来源页面名称快照（如 系统管理 / 用户管理）"


def upgrade() -> None:
    op.add_column(
        TABLE,
        sa.Column("client_route", sa.String(length=255), nullable=True, comment=ROUTE_COMMENT),
        schema=SCHEMA,
    )
    op.add_column(
        TABLE,
        sa.Column("client_page_label", sa.String(length=255), nullable=True, comment=PAGE_LABEL_COMMENT),
        schema=SCHEMA,
    )
    op.create_index("idx_audit_logs_client_route", TABLE, ["client_route"], schema=SCHEMA)


def downgrade() -> None:
    op.drop_index("idx_audit_logs_client_route", table_name=TABLE, schema=SCHEMA)
    op.drop_column(TABLE, "client_page_label", schema=SCHEMA)
    op.drop_column(TABLE, "client_route", schema=SCHEMA)
