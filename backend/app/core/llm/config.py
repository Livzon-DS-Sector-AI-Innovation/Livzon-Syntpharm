"""LLM configuration management (database-only model catalog)."""

import json
import logging
import uuid
from dataclasses import dataclass, field

from sqlalchemy import JSON, Float, Index, Integer, String, Text, select, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import async_session_factory
from app.shared.base_model import BaseModel

from .encryption import decrypt_api_key

logger = logging.getLogger(__name__)

__all__ = [
    "LLMConfigData",
    "LLMConfigModel",
    "get_config_by_id",
    "list_system_catalog",
    "list_visible_configs",
    "parse_available_models",
]


def parse_available_models(raw: object, default_model: str | None = None) -> list[str]:
    """把库里的模型清单解析成去重保序的字符串列表。

    - 当 `raw is None`（仅兼容历史未迁的 agent 个人 Key）：回退到 `[default_model]`（若非空）。
    - 当 `raw is not None`（含显式空列表 `[]`）：严格以 `raw` 为准，绝不把旧 `default_model` 插回，
      以支持管理员「先保存空清单 → 再探测模型」及从清单中移除旧模型。
    """
    if raw is None:
        default = (default_model or "").strip()
        return [default] if default else []

    items: list[str] = []
    if isinstance(raw, list):
        items = [str(item).strip() for item in raw if str(item).strip()]
    elif isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
        except ValueError:
            parsed = None
        if isinstance(parsed, list):
            items = [str(item).strip() for item in parsed if str(item).strip()]
        else:
            items = [part.strip() for part in raw.split(",") if part.strip()]

    seen: set[str] = set()
    models: list[str] = []
    for item in items:
        if item not in seen:
            seen.add(item)
            models.append(item)
    return models


@dataclass
class LLMConfigData:
    """Decrypted LLM configuration data."""

    id: str
    config_name: str
    config_type: str  # "text" or "vision"
    api_base_url: str
    api_key: str  # Decrypted API key
    model_name: str
    temperature: float
    timeout_seconds: int
    # system=平台预置（所有模块可选）；personal=个人私有（仅 owner 可见可用，agent 延后项）
    visibility: str = "system"
    owner_user_id: str | None = None
    available_models: list[str] = field(default_factory=list)


class LLMConfigModel(BaseModel):
    """Database model for LLM configuration catalog."""

    __tablename__ = "llm_configs"
    __table_args__ = (
        # 个人配置按 owner 过滤的查询走这条部分索引（0136 迁移用原生 SQL 建立）
        Index(
            "ix_core_llm_configs_owner",
            "owner_user_id",
            "visibility",
            postgresql_where=text("is_deleted = false"),
        ),
        {"schema": "core", "comment": "LLM configuration catalog table"},
    )

    config_name: Mapped[str] = mapped_column(String(128), nullable=False, comment="Configuration name")
    config_type: Mapped[str] = mapped_column(
        String(20),
        default="text",
        server_default="text",
        nullable=False,
        comment="Config type: text (text model) / vision (vision model)",
    )
    api_base_url: Mapped[str] = mapped_column(String(500), nullable=False, comment="API base URL")
    encrypted_api_key: Mapped[str] = mapped_column(String(1000), nullable=False, comment="Encrypted API key")
    model_name: Mapped[str | None] = mapped_column(
        String(128),
        nullable=True,
        default="",
        server_default="",
        comment="Legacy default model name (personal key compatibility)",
    )
    available_models: Mapped[list[str] | None] = mapped_column(
        JSON,
        nullable=True,
        comment="该配置可选的模型清单",
    )
    temperature: Mapped[float] = mapped_column(
        Float, default=0.1, server_default="0.1", nullable=False, comment="Temperature"
    )
    timeout_seconds: Mapped[int] = mapped_column(
        Integer,
        default=120,
        server_default="120",
        nullable=False,
        comment="Timeout seconds",
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True, comment="Notes")
    owner_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True, comment="个人配置归属用户；系统配置为空"
    )
    visibility: Mapped[str] = mapped_column(
        String(16),
        default="system",
        server_default="system",
        nullable=False,
        comment="system=平台预置所有人可选；personal=仅 owner 可见可用",
    )

    def to_config_data(self) -> LLMConfigData:
        """Convert to config data with decrypted API key."""
        return LLMConfigData(
            id=str(self.id),
            config_name=self.config_name,
            config_type=self.config_type,
            api_base_url=self.api_base_url,
            api_key=decrypt_api_key(self.encrypted_api_key),
            model_name=(self.model_name or "").strip(),
            temperature=self.temperature,
            timeout_seconds=self.timeout_seconds,
            visibility=self.visibility,
            owner_user_id=str(self.owner_user_id) if self.owner_user_id else None,
            available_models=parse_available_models(self.available_models, self.model_name),
        )

    @property
    def is_personal(self) -> bool:
        return self.visibility == "personal"


async def get_config_by_id(
    config_id: str,
    config_type: str = "text",
    owner_user_id: str | None = None,
) -> LLMConfigData | None:
    """按 id 取一条可用配置。

    个人私有配置只有 owner 本人能用；系统配置对所有调用方可见。
    仅对非法 UUID / 不存在 / 类型不符 / 越权返回 None；数据库异常与解密异常
    严禁吞噬，必须向上传播以便暴露服务端故障。
    """
    try:
        parsed_id = uuid.UUID(str(config_id))
    except (TypeError, ValueError):
        return None

    async with async_session_factory() as session:
        result = await session.execute(
            select(LLMConfigModel).where(
                LLMConfigModel.id == parsed_id,
                LLMConfigModel.config_type == config_type,
                ~LLMConfigModel.is_deleted,
            )
        )
        config = result.scalar_one_or_none()
        if not config:
            return None
        if config.visibility == "personal" and str(config.owner_user_id) != str(owner_user_id or ""):
            return None
        return config.to_config_data()


async def list_system_catalog(config_type: str | None = None) -> list[dict[str, object]]:
    """列出系统模型目录（仅元数据：id、config_name、config_type、available_models）。

    不解密 API key，不暴露 URL 与密钥，专供业务模块模型选择器使用。
    """
    async with async_session_factory() as session:
        stmt = select(LLMConfigModel).where(
            LLMConfigModel.visibility == "system",
            ~LLMConfigModel.is_deleted,
        )
        if config_type:
            stmt = stmt.where(LLMConfigModel.config_type == config_type)
        stmt = stmt.order_by(LLMConfigModel.config_name.asc(), LLMConfigModel.created_at.asc())
        result = await session.execute(stmt)
        rows = result.scalars().all()
        return [
            {
                "id": str(row.id),
                "config_name": row.config_name,
                "config_type": row.config_type,
                "available_models": parse_available_models(row.available_models, row.model_name),
            }
            for row in rows
        ]


async def list_visible_configs(config_type: str = "text", owner_user_id: str | None = None) -> list[LLMConfigData]:
    """列出该用户可选的全部配置：系统预置 + 本人私有（agent 模块复用）。"""
    async with async_session_factory() as session:
        owner_uuid: uuid.UUID | None = None
        if owner_user_id:
            try:
                owner_uuid = uuid.UUID(str(owner_user_id))
            except (TypeError, ValueError):
                owner_uuid = None
        cond = LLMConfigModel.visibility == "system"
        if owner_uuid is not None:
            cond = cond | ((LLMConfigModel.visibility == "personal") & (LLMConfigModel.owner_user_id == owner_uuid))
        stmt = select(LLMConfigModel).where(
            LLMConfigModel.config_type == config_type,
            ~LLMConfigModel.is_deleted,
            cond,
        )
        result = await session.execute(stmt.order_by(LLMConfigModel.visibility, LLMConfigModel.created_at))
        return [row.to_config_data() for row in result.scalars().all()]
