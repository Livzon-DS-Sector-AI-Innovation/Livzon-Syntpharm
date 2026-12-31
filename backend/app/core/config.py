"""Application bootstrap configuration (deployment `.env` layer only).

三层配置边界（详见 docs/adr/0010, 0011, 0012）：
- `.env`（本文件）：仅保留启动前必需的引导配置（DB/Redis/MinIO/密钥/路径/引导账号）
  与**登录飞书平台应用凭证**。
- 全局数据库表：`core.llm_configs`（LLM 模型目录）与 `core.platform_settings`（平台运行时参数）。
- 模块设置表：各业务模块自有 schema 内的 `{module}.module_settings`。
"""

import logging
import os
import secrets
import tempfile
from functools import lru_cache
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from pydantic import AliasChoices, BaseModel, Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent  # backend/
_EPHEMERAL_NON_PROD_SECRET_KEY: str | None = None


def _get_env_file() -> str:
    """根据 APP_ENV 选择 .env 文件；缺省环境文件不存在时回退到 .env。"""
    app_env = os.getenv("APP_ENV", "development")
    env_path = _PROJECT_ROOT / f".env.{app_env}"
    if not env_path.exists():
        env_path = _PROJECT_ROOT / ".env"
    env_file = str(env_path)
    logging.getLogger(__name__).debug("Loading environment variables from: %s", env_file)
    return env_file


_ENV_FILE = _get_env_file()
load_dotenv(_ENV_FILE, override=False)


# ============================================================================
# Feishu Platform Login Configuration (the ONLY Feishu config kept in .env)
# ============================================================================


class FeishuPlatformConfig(BaseModel):
    """Platform login app — SSO, H5 login, and shared platform event channel.

    非登录机器人凭证、Bitable 表 ID 与群聊/部门 ID 均已迁入各自业务模块设置表；
    组织同步根部门等运行时参数已迁入 `core.platform_settings`。
    """

    app_id: str = ""
    app_secret: str = ""
    scopes: str = "contact:contact.base:readonly contact:user.base:readonly"
    ws_enabled: bool = True

    @property
    def redirect_uri(self) -> str:
        frontend_url = os.environ.get("FRONTEND_URL", "")
        return f"{frontend_url.rstrip('/')}/api/v1/identity/auth/callback"


class FeishuAppCredentials(BaseModel):
    """Credentials for an independent Feishu app."""

    app_id: str = ""
    app_secret: str = ""


class FeishuEnvironmentConfig(BaseModel):
    """Environment module — independent Feishu app for waste group chat & Bitable sync."""

    credentials: FeishuAppCredentials = Field(default_factory=FeishuAppCredentials)
    waste_chat_id: str = ""
    waste_bitable_app_token: str = ""
    waste_bitable_table_id: str = ""
    ws_enabled: bool = False


class FeishuSettings(BaseModel):
    """Top-level Feishu deployment configuration (platform login credentials only)."""

    platform: FeishuPlatformConfig = Field(default_factory=FeishuPlatformConfig)
    environment: FeishuEnvironmentConfig = Field(default_factory=FeishuEnvironmentConfig)


# ============================================================================
# Main Bootstrap Settings
# ============================================================================


def _coerce_env_bool(value: Any) -> bool:
    """把 .env / compose 注入的字符串布尔归一为 bool（true/1/yes 为真）。"""
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in ("true", "1", "yes")
    return bool(value)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=_ENV_FILE,
        env_file_encoding="utf-8",
        case_sensitive=False,
        env_nested_delimiter="__",
        extra="ignore",
    )

    # App
    APP_NAME: str = "dazah-backend"
    APP_ENV: str = "development"
    DEBUG: bool = False
    PERMISSION_ENFORCE_ENABLED: bool = False
    PERMISSION_ENFORCE_MODULES: str = ""

    @field_validator("DEBUG", "AGENT_TTS_ASSETS_REQUIRED", mode="before")
    @classmethod
    def coerce_env_bool_fields(cls, v: Any) -> Any:
        return _coerce_env_bool(v)

    SECRET_KEY: str = ""
    ENCRYPTION_KEY: str | None = None
    E2E_AUTH_SECRET: str | None = None

    # Database & Redis (must be supplied via environment; no hardcoded localhost/credentials)
    DATABASE_URL: str = ""
    REDIS_URL: str = ""

    # Storage paths
    UPLOAD_DIR: str = "./uploads"
    LEGACY_UPLOAD_DIR: str = str(Path(tempfile.gettempdir()) / "dazah_uploads")
    STORAGE_ROOT: str = "./storage"

    # 化学品 CAS 号查询（PubChem）的外发开关。
    # 默认关：未配置 HTTP_PROXY/HTTPS_PROXY 且未显式开启时，查询直接降级为「未找到」，
    # 不会偷偷连公网；本机/内网环境确认可达后，在 .env 里设为 true。
    CAS_LOOKUP_ALLOW_DIRECT: bool = False

    # Feishu / Lark — platform login credentials + environment WS credentials
    feishu: FeishuSettings = Field(default_factory=FeishuSettings)

    FRONTEND_URL: str = ""
    DEV_FRONTEND_URL: str = ""
    SSO_ADMIN_IDENTIFIERS: str = ""

    # MinIO / S3-compatible object storage (credentials supplied via environment)
    MINIO_ENABLED: bool = False
    MINIO_ENDPOINT: str = ""
    MINIO_ACCESS_KEY: str = ""
    MINIO_SECRET_KEY: str = ""
    MINIO_BUCKET_PREFIX: str = "dazah"
    MINIO_SECURE: bool = False

    # Bootstrap local users
    BOOTSTRAP_ADMIN_USERNAME: str = ""
    BOOTSTRAP_ADMIN_PASSWORD: str = ""
    BOOTSTRAP_ADMIN_NAME: str = "系统管理员"
    BOOTSTRAP_ADMIN_EMAIL: str = ""
    BOOTSTRAP_USER_USERNAME: str = ""
    BOOTSTRAP_USER_PASSWORD: str = ""
    BOOTSTRAP_USER_NAME: str = "普通用户"
    BOOTSTRAP_USER_EMAIL: str = ""
    BOOTSTRAP_ADMIN_FORCE_RESET: bool = False
    LIVZON_FEISHU_CARD_CALLBACK_WS_ENABLED: bool = False

    # Research — EDBO service discovery (module-prefixed, accepts legacy EDBO_SERVICE_URL alias)
    RESEARCH_EDBO_SERVICE_URL: str = Field(
        default="http://edbo-service:8000",
        validation_alias=AliasChoices("RESEARCH_EDBO_SERVICE_URL", "EDBO_SERVICE_URL"),
    )

    # MCP — AI Agent server auth keys (deployment credential)
    MCP_AGENT_API_KEYS: str = ""

    # PPT video worker startup preflight
    AGENT_TTS_ASSETS_REQUIRED: bool = False

    # Font & LibreOffice paths
    CJK_FONT_PATH: str = ""
    CJK_FONT_FALLBACK_PATHS: list[str] = []
    SOFFICE_PATH: str = ""
    SOFFICE_FALLBACK_PATHS: list[str] = []

    # API prefix
    API_V1_PREFIX: str = "/api/v1"

    @model_validator(mode="after")
    def _ensure_non_prod_secret_key(self) -> "Settings":
        """非生产环境未显式注入 SECRET_KEY 时生成进程内随机临时密钥，避免硬编码默认凭据。"""
        global _EPHEMERAL_NON_PROD_SECRET_KEY
        if not self.SECRET_KEY and not self.is_production:
            if _EPHEMERAL_NON_PROD_SECRET_KEY is None:
                _EPHEMERAL_NON_PROD_SECRET_KEY = secrets.token_urlsafe(32)
            self.SECRET_KEY = _EPHEMERAL_NON_PROD_SECRET_KEY
        return self

    @property
    def is_production(self) -> bool:
        return self.APP_ENV == "production"

    def check(self) -> None:
        """启动时校验关键部署配置，避免漏配导致运行时异常。"""
        missing: list[str] = []
        if not self.SECRET_KEY:
            missing.append("SECRET_KEY")
        if not self.feishu.platform.app_id:
            missing.append("FEISHU__PLATFORM__APP_ID")
        if not self.feishu.platform.app_secret:
            missing.append("FEISHU__PLATFORM__APP_SECRET")
        if not self.FRONTEND_URL:
            missing.append("FRONTEND_URL")
        if missing:
            raise RuntimeError(
                "以下 .env 配置项缺失或无效，请检查:\n  " + "\n  ".join(missing),
            )


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.check()
    return settings
