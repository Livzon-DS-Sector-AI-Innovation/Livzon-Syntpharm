"""访问记录模型（页面访问 / 数据导出 / 拒绝访问 / 外部跳转）。

与 ``AuditLog``（写操作审计）分表存放：
- 访问记录量级比写操作高 1~2 个数量级（约 4000 条/天），混表会拖慢写操作列表；
- 两者保留期不同（写审计 7 天、访问记录 90 天），清理任务需要分别处理。

与 ``AuditLog`` 一致，append-only：继承 ``Base``（不加 BaseModel 的
updated_at / is_deleted 等列），这是对 AGENTS.md 的有意例外。
"""

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.base_model import Base

# 事件类型白名单：前端上报只允许前两个，后两个由后端产生
EVENT_PAGE_VIEW = "page_view"
EVENT_DOWNLOAD = "download"
EVENT_DENIED = "denied"
EVENT_EXTERNAL_LINK = "external_link"

CLIENT_REPORTED_EVENTS = (EVENT_PAGE_VIEW, EVENT_EXTERNAL_LINK)
ALL_EVENT_TYPES = (EVENT_PAGE_VIEW, EVENT_DOWNLOAD, EVENT_DENIED, EVENT_EXTERNAL_LINK)


class AccessEvent(Base):
    """一条访问事件。"""

    __tablename__ = "access_events"
    __table_args__ = (
        Index("idx_access_events_user_time", "user_id", "created_at"),
        Index("idx_access_events_type_time", "event_type", "created_at"),
        Index("idx_access_events_created_at", "created_at"),
        Index("idx_access_events_route_time", "client_route", "created_at"),
        {"schema": "audit"},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    event_type: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        comment="事件类型：page_view / download / denied / external_link",
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("identity.users.id"),
        nullable=True,
        comment="操作者",
    )
    # 事件发生的页面（前端路由）与当时的「模块 / 功能栏」名称快照
    client_route: Mapped[str | None] = mapped_column(
        String(255), nullable=True, comment="事件发生的页面路由（如 /settings/users）"
    )
    page_label: Mapped[str | None] = mapped_column(
        String(255), nullable=True, comment="页面名称快照（如 系统管理 / 用户管理）"
    )
    module_path: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="所属模块前缀（如 /settings）")
    # 页面访问的来源页面（上一跳）
    referrer_route: Mapped[str | None] = mapped_column(
        String(255), nullable=True, comment="来源页面路由（页面访问的上一跳）"
    )
    # 下载文件名 / 外部跳转地址 / 被拒接口路径
    target: Mapped[str | None] = mapped_column(
        String(512), nullable=True, comment="下载文件名 / 外部跳转地址 / 被拒接口路径"
    )
    method: Mapped[str | None] = mapped_column(String(16), nullable=True, comment="请求方法")
    api_path: Mapped[str | None] = mapped_column(String(512), nullable=True, comment="后端接口路径")
    status_code: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="HTTP 状态码")
    # 停留时长（毫秒），前端离开页面时补报
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="停留时长（毫秒）")
    ip_address: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="客户端 IP")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
