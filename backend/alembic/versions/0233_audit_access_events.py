"""create audit access events table

Revision ID: 0233_audit_access_events
Revises: 0232_audit_client_route
Create Date: 2026-12-01

新增「访问记录」表 ``audit.access_events``，与写操作审计 ``audit.logs`` 分开：

- 页面访问（page_view）量级约 4000 条/天，混进 audit.logs 会拖慢操作记录列表；
- 访问记录保留 90 天，写操作审计保留 7 天，清理策略不同。

``event_type`` 白名单：page_view / download / denied / external_link。

只新建 audit schema 下的表；``user_id`` 外键指向 ``identity.users.id``，属
**跨模块外键**，沿用既有 ``audit.logs.user_id`` 的同一模式（审计流水必须保留
操作者账号引用），已由架构负责人批准（PR #256，2026-12-01），并在
``scripts/ci/check_migration_scope.py`` 的 ``ARCHITECTURE_APPROVED_EXCEPTIONS`` 登记。
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0233_audit_access_events"
down_revision: str = "0232_audit_client_route"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "access_events"

COLUMN_COMMENTS = {
    "event_type": "事件类型：page_view / download / denied / external_link",
    "user_id": "操作者",
    "client_route": "事件发生的页面路由（如 /settings/users）",
    "page_label": "页面名称快照（如 系统管理 / 用户管理）",
    "module_path": "所属模块前缀（如 /settings）",
    "referrer_route": "来源页面路由（页面访问的上一跳）",
    "target": "下载文件名 / 外部跳转地址 / 被拒接口路径",
    "method": "请求方法",
    "api_path": "后端接口路径",
    "status_code": "HTTP 状态码",
    "duration_ms": "停留时长（毫秒）",
    "ip_address": "客户端 IP",
}


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("event_type", sa.String(length=32), nullable=False, comment=COLUMN_COMMENTS["event_type"]),
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("identity.users.id"),
            nullable=True,
            comment=COLUMN_COMMENTS["user_id"],
        ),
        sa.Column("client_route", sa.String(length=255), nullable=True, comment=COLUMN_COMMENTS["client_route"]),
        sa.Column("page_label", sa.String(length=255), nullable=True, comment=COLUMN_COMMENTS["page_label"]),
        sa.Column("module_path", sa.String(length=64), nullable=True, comment=COLUMN_COMMENTS["module_path"]),
        sa.Column("referrer_route", sa.String(length=255), nullable=True, comment=COLUMN_COMMENTS["referrer_route"]),
        sa.Column("target", sa.String(length=512), nullable=True, comment=COLUMN_COMMENTS["target"]),
        sa.Column("method", sa.String(length=16), nullable=True, comment=COLUMN_COMMENTS["method"]),
        sa.Column("api_path", sa.String(length=512), nullable=True, comment=COLUMN_COMMENTS["api_path"]),
        sa.Column("status_code", sa.Integer(), nullable=True, comment=COLUMN_COMMENTS["status_code"]),
        sa.Column("duration_ms", sa.Integer(), nullable=True, comment=COLUMN_COMMENTS["duration_ms"]),
        sa.Column("ip_address", sa.String(length=64), nullable=True, comment=COLUMN_COMMENTS["ip_address"]),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        schema="audit",
    )
    op.create_index("idx_access_events_user_time", TABLE, ["user_id", "created_at"], schema="audit")
    op.create_index("idx_access_events_type_time", TABLE, ["event_type", "created_at"], schema="audit")
    op.create_index("idx_access_events_created_at", TABLE, ["created_at"], schema="audit")
    op.create_index("idx_access_events_route_time", TABLE, ["client_route", "created_at"], schema="audit")


def downgrade() -> None:
    op.drop_index("idx_access_events_route_time", table_name=TABLE, schema="audit")
    op.drop_index("idx_access_events_created_at", table_name=TABLE, schema="audit")
    op.drop_index("idx_access_events_type_time", table_name=TABLE, schema="audit")
    op.drop_index("idx_access_events_user_time", table_name=TABLE, schema="audit")
    op.drop_table(TABLE, schema="audit")
