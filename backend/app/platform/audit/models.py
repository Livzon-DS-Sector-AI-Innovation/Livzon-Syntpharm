import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    Uuid,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.base_model import Base


class AuditLog(Base):
    """审计日志模型。

    注意：继承自 Base 而非 BaseModel，因为审计日志是 append-only 的，
    不需要 updated_at、created_by/updated_by、is_deleted 等字段。
    这是对 AGENTS.md 中"业务模型继承 BaseModel"规则的有意例外。
    """

    __tablename__ = "logs"
    __table_args__ = (
        Index("idx_audit_logs_request_id", "request_id"),
        Index("idx_audit_logs_user_id", "user_id"),
        Index("idx_audit_logs_resource", "resource_type", "resource_id"),
        Index("idx_audit_logs_created_at", "created_at"),
        Index("idx_audit_logs_client_route", "client_route"),
        {"schema": "audit"},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    request_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("identity.users.id"),
        nullable=True,
    )
    method: Mapped[str | None] = mapped_column(String(16), nullable=True)
    path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    status_code: Mapped[int | None] = mapped_column(Integer, nullable=True)
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    resource_type: Mapped[str | None] = mapped_column(String(100), nullable=True)
    resource_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        nullable=True,
    )
    action: Mapped[str] = mapped_column(String(50))
    old_value: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    new_value: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    ip_address: Mapped[str | None] = mapped_column(String(64), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 来源页面：原始前端路由（硬事实，用于筛选与回溯）
    client_route: Mapped[str | None] = mapped_column(
        String(255), nullable=True, comment="来源前端页面路由（如 /settings/users）"
    )
    # 来源页面名称快照（如「系统管理 / 用户管理」），保留操作发生时的显示名
    client_page_label: Mapped[str | None] = mapped_column(
        String(255), nullable=True, comment="来源页面名称快照（如 系统管理 / 用户管理）"
    )
    extra: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )
