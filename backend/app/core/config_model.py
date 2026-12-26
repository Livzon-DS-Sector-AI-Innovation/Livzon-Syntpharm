"""Platform runtime configuration settings — database-backed (`core.platform_settings`).

`core.module_settings` 迁出全部业务模块行后同表更名为 `core.platform_settings`，
仅存放平台级运行时设置（identity / audit / system / menu 等）。
"""

import sqlalchemy as sa
from sqlalchemy import Boolean, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.base_model import BaseModel


class PlatformSetting(BaseModel):
    """Platform-level runtime configuration setting (`core.platform_settings`)."""

    __tablename__ = "platform_settings"
    __table_args__ = (
        sa.UniqueConstraint("module", "key", name="uq_platform_setting"),
        {"schema": "core", "comment": "Platform-level runtime configuration settings"},
    )

    module: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        index=True,
        comment="Platform domain (identity, audit, system, menu)",
    )
    key: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
        index=True,
        comment="Setting key (e.g., LOGIN_MAX_FAILURES)",
    )
    value: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        comment="Setting value (stored as string, parsed based on value_type)",
    )
    value_type: Mapped[str] = mapped_column(
        String(20),
        default="string",
        server_default="string",
        nullable=False,
        comment="Type hint: string, int, float, bool, json",
    )
    description: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
        comment="Human-readable description for UI display",
    )
    label: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
        comment="配置项中文名（未回填时界面回退显示 key）",
    )
    group_name: Mapped[str | None] = mapped_column(
        String(50),
        nullable=True,
        comment="功能域分组名（未回填时归入「其他」）",
    )
    is_secret: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
        comment="是否密钥类配置（列表只返回掩码，导出不含明文）",
    )
    value_hint: Mapped[str | None] = mapped_column(
        String(200),
        nullable=True,
        comment="取值提示 / 取值范围（界面在编辑框中提示）",
    )


# 兼容别名（仅限平台层过渡引用，业务模块严禁使用）
ModuleSetting = PlatformSetting
