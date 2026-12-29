import logging
import os
import tempfile
from functools import lru_cache
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from pydantic import BaseModel, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent  # dazah-backend/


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
# Feishu Configuration Models
# ============================================================================


class FeishuAppCredentials(BaseModel):
    """Reusable model for a Feishu app's bot credentials."""

    app_id: str = ""
    app_secret: str = ""


class FeishuPlatformConfig(BaseModel):
    """Platform app — SSO, org sync, IM, and shared Bitable access."""

    app_id: str = ""
    app_secret: str = ""
    scopes: str = "contact:contact.base:readonly contact:user.base:readonly"
    ws_enabled: bool = True
    # 飞书客户端内网页应用免登（H5 JSSDK）的开关属运行时配置：
    # core.module_settings → identity.H5_LOGIN_ENABLED（Web UI 可改，缺行默认开启）。
    bot_name: str = ""
    # Org sync
    sync_root_dept_id: str = ""
    sync_member_dept_id: str = ""
    # Department chat targets
    equipment_dept_id: str = ""
    equipment_chat_id: str = "oc_ba1a54a70a0d611315f29581621c50b5"
    safety_chat_id: str = ""

    @property
    def redirect_uri(self) -> str:
        frontend_url = os.environ.get("FRONTEND_URL", "")
        return f"{frontend_url.rstrip('/')}/api/v1/identity/auth/callback"


class FeishuHRConfig(BaseModel):
    """HR module bot — independent credentials, not the platform app."""

    credentials: FeishuAppCredentials = Field(default_factory=FeishuAppCredentials)


class FeishuHRBitableConfig(BaseModel):
    """HR module Bitable tables (uses platform app credentials)."""

    app_token: str = ""
    employee_table_id: str = ""
    department_table_id: str = ""
    offboarding_table_id: str = ""
    approval_table_id: str = ""
    candidate_app_token: str = ""
    candidate_table_id: str = ""
    # 一次性旧/新克隆表迁移（scripts/sync/sync_feishu_to_clone_tables.py）
    employees_old_table_id: str = ""
    employees_new_table_id: str = ""
    onboarding_old_table_id: str = ""
    onboarding_new_table_id: str = ""


class FeishuSafetyConfig(BaseModel):
    """Safety module — independent Feishu app + hazard Bitable."""

    credentials: FeishuAppCredentials = Field(default_factory=FeishuAppCredentials)
    bitable_app_token: str = ""
    hazard_table_id: str = ""


class FeishuEquipmentConfig(BaseModel):
    """Equipment module — independent Feishu app for bot interaction."""

    credentials: FeishuAppCredentials = Field(default_factory=FeishuAppCredentials)
    ws_enabled: bool = True


class FeishuVehicleConfig(BaseModel):
    """Vehicle module — independent Feishu app + vehicle request Bitable."""

    credentials: FeishuAppCredentials = Field(default_factory=FeishuAppCredentials)
    bitable_request_app_token: str = ""
    bitable_request_table_id: str = ""


class FeishuTrainingConfig(BaseModel):
    """Training module — independent Feishu app + training-related Bitables."""

    credentials: FeishuAppCredentials = Field(default_factory=FeishuAppCredentials)
    bitable_material_bom_app_token: str = ""
    bitable_material_bom_table_id: str = ""
    bitable_training_notification_app_token: str = ""
    bitable_training_notification_table_id: str = ""


class FeishuEnergyConfig(BaseModel):
    """Energy module — uses platform app credentials for Bitable access."""

    app_token: str = ""
    workshop_table_id: str = ""
    monthly_table_id: str = ""
    alert_app_token: str = ""
    daily_sync_hour: int = 17


class FeishuProductConfig(BaseModel):
    """Production module — independent Feishu app + product/output Bitables."""

    credentials: FeishuAppCredentials = Field(default_factory=FeishuAppCredentials)
    bitable_app_token: str = ""
    bitable_table_id: str = ""
    bitable_output_app_token: str = ""
    bitable_output_table_id: str = ""


class FeishuEnvironmentConfig(BaseModel):
    """Environment module — independent Feishu app for waste group chat & Bitable sync."""

    credentials: FeishuAppCredentials = Field(default_factory=FeishuAppCredentials)
    waste_chat_id: str = ""
    waste_bitable_app_token: str = ""
    waste_bitable_table_id: str = ""
    ws_enabled: bool = False


class FeishuAIQueryConfig(BaseModel):
    """AI-powered Bitable query settings."""

    tables: str = ""  # JSON: {"别名": {"app_token": "...", "table_id": "...", "filterable_fields": [...]}}
    max_rows: int = 200


class FeishuSettings(BaseModel):
    """Top-level Feishu configuration — all modules grouped."""

    platform: FeishuPlatformConfig = Field(default_factory=FeishuPlatformConfig)
    hr: FeishuHRConfig = Field(default_factory=FeishuHRConfig)
    hr_bitable: FeishuHRBitableConfig = Field(default_factory=FeishuHRBitableConfig)
    safety: FeishuSafetyConfig = Field(default_factory=FeishuSafetyConfig)
    equipment: FeishuEquipmentConfig = Field(default_factory=FeishuEquipmentConfig)
    vehicle: FeishuVehicleConfig = Field(default_factory=FeishuVehicleConfig)
    training: FeishuTrainingConfig = Field(default_factory=FeishuTrainingConfig)
    product: FeishuProductConfig = Field(default_factory=FeishuProductConfig)
    energy: FeishuEnergyConfig = Field(default_factory=FeishuEnergyConfig)
    environment: FeishuEnvironmentConfig = Field(default_factory=FeishuEnvironmentConfig)
    ai_query: FeishuAIQueryConfig = Field(default_factory=FeishuAIQueryConfig)


# ============================================================================
# Main Settings
# ============================================================================


def _coerce_env_bool(value: Any) -> bool:
    """把 .env / compose 注入的字符串布尔归一为 bool（true/1/yes 为真）。

    VS Code 等工具可能注入 `DEBUG=release` 这类非布尔值，统一按「非真即假」处理。
    """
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
        env_nested_delimiter="__",  # Enables nested model env var mapping
        extra="ignore",
    )

    # App
    APP_NAME: str = "dazah-backend"
    APP_ENV: str = "development"
    DEBUG: bool = False
    # 权限：是否强制执行「接口精确绑定兜底」（未登记绑定的受保护接口一律 403）。
    # 默认关闭，待存量业务接口全部接入绑定登记后再开启。
    PERMISSION_ENFORCE_ENABLED: bool = False
    # 权限灰度：逗号分隔的模块码（业务模块码 + 平台域 identity/permission/system/audit）。
    # 空字符串 = 对所有受保护前缀强制（最终态）；非空 = 仅所列模块强制（灰度节奏：接入一个开一个）。
    PERMISSION_ENFORCE_MODULES: str = ""

    @field_validator("DEBUG", "AGENT_TTS_ASSETS_REQUIRED", mode="before")
    @classmethod
    def coerce_env_bool_fields(cls, v) -> Any:  # type: ignore[no-untyped-def]
        """兼容 VS Code / compose 等注入的非布尔值（如 DEBUG=release、AGENT_TTS_ASSETS_REQUIRED=1）。"""
        return _coerce_env_bool(v)

    SECRET_KEY: str = "change-me-in-production"
    ENCRYPTION_KEY: str | None = None
    E2E_AUTH_SECRET: str | None = None

    # Database
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/dazah"

    # Redis
    REDIS_URL: str = "redis://localhost:6379/0"

    # Upload
    UPLOAD_DIR: str = "./uploads"
    # 历史版本附件曾落在系统临时目录下的根目录（读取旧附件时作兜底，可用空串关闭兜底）
    LEGACY_UPLOAD_DIR: str = str(Path(tempfile.gettempdir()) / "dazah_uploads")

    # AI
    AI_API_KEY: str = ""
    AI_BASE_URL: str = "https://api.openai.com/v1"

    # Audit
    AUDIT_RETENTION_DAYS: int = 7
    # 访问记录（页面访问 / 数据导出 / 拒绝访问 / 外部跳转）：保留天数与采集总开关。
    # 量级远高于写操作审计（约 4000 条/天），因此单独保留期；关闭开关后不再采集任何访问事件。
    ACCESS_EVENT_RETENTION_DAYS: int = 90
    ACCESS_EVENT_TRACKING_ENABLED: bool = True
    # 登录失败锁定策略（连续失败达到次数后锁定，默认 5 次 / 15 分钟）
    LOGIN_MAX_FAILURES: int = 5
    LOGIN_LOCKOUT_SECONDS: int = 900
    # 审计日志过期清理任务开关（SchedulerEngine 的 settings_toggle_key 读它）
    AUDIT_CLEANUP_ENABLED: bool = True

    # 化学品 CAS 号查询（PubChem）的外发开关。
    # 默认关：未配置 HTTP_PROXY/HTTPS_PROXY 且未显式开启时，查询直接降级为「未找到」，
    # 不会偷偷连公网；本机/内网环境确认可达后，在 .env 里设为 true。
    CAS_LOOKUP_ALLOW_DIRECT: bool = False

    # Feishu / Lark — all modules grouped
    feishu: FeishuSettings = Field(default_factory=FeishuSettings)

    FRONTEND_URL: str = ""
    # 开发环境额外的 CORS 来源（生产忽略；留空表示不额外放开）
    DEV_FRONTEND_URL: str = ""
    SSO_ADMIN_IDENTIFIERS: str = ""

    # Upload
    MAX_UPLOAD_SIZE_MB: int = 50

    # MinIO / S3-compatible object storage
    MINIO_ENABLED: bool = False
    MINIO_ENDPOINT: str = "localhost:9000"
    MINIO_ACCESS_KEY: str = "minioadmin"
    MINIO_SECRET_KEY: str = "minioadmin"
    MINIO_BUCKET_PREFIX: str = "dazah"
    MINIO_SECURE: bool = False

    # JWT
    JWT_EXPIRE_SECONDS: int = 86400  # 24 hours

    # Bootstrap local users
    BOOTSTRAP_ADMIN_USERNAME: str = ""
    BOOTSTRAP_ADMIN_PASSWORD: str = ""
    BOOTSTRAP_ADMIN_NAME: str = "系统管理员"
    BOOTSTRAP_ADMIN_EMAIL: str = ""
    BOOTSTRAP_USER_USERNAME: str = ""
    BOOTSTRAP_USER_PASSWORD: str = ""
    BOOTSTRAP_USER_NAME: str = "普通用户"
    BOOTSTRAP_USER_EMAIL: str = ""
    # 默认 false：启动时只补建缺失的引导账号，不覆盖已存在账号的密码
    # （用户自行修改过的密码必须活过容器重启）。需要回灌初始密码时显式打开。
    BOOTSTRAP_ADMIN_FORCE_RESET: bool = False
    LIVZON_FEISHU_CARD_CALLBACK_WS_ENABLED: bool = False

    # AI — HR 离职分析
    MOONSHOT_API_KEY: str = ""

    # AI — MiniMax (quality module AI features)
    MINIMAX_API_KEY: str = ""
    MINIMAX_BASE_URL: str = "https://api.minimax.chat/v1"

    # Regulatory Tracker — 定时同步
    CRAWLER_HEADLESS: str = "true"
    CRAWLER_BROWSERS_PATH: str = ""

    # Research — EDBO 服务
    EDBO_SERVICE_URL: str = "http://edbo-service:8000"

    # Storage
    STORAGE_ROOT: str = "./storage"

    # LLM (AI 解析配置)
    LLM_API_KEY: str | None = None
    LLM_BASE_URL: str | None = "https://api.deepseek.com"

    # MCP — AI Agent 认证
    MCP_AGENT_API_KEYS: str = ""

    # Livzon Agent (Hermes)
    HERMES_AGENT_URL: str = ""
    HERMES_AGENT_TOKEN: str = ""

    # PPT 配音视频 worker：启动时 TTS 权重缺失是否直接退出（部署配置，非运行时配置）。
    # 生产/UAT compose 显式置 true（快速失败好过「看着在跑、永远出不了片」）；
    # 本地开发缺省 false = 只告警，避免硬退出破坏 dev 环境。
    AGENT_TTS_ASSETS_REQUIRED: bool = False

    # HR Bitable
    # HR 多维表格配置统一走嵌套键 FEISHU__HR_BITABLE__*（见 FeishuHRBitableConfig），
    # 扁平键已删除（audit #11）。

    # HR 飞书「审批完成」事件回调校验凭据（飞书开放平台 → 事件与回调 → 加密策略）。
    # 回调由飞书服务器发起、没有用户登录态，只能靠这两个凭据鉴权：
    # - ENCRYPT_KEY：配置后必须提供 timestamp/nonce/signature 并通过 HMAC 校验；
    # - VERIFICATION_TOKEN：与 payload.header.token 比对。
    # 两者都为空时回调一律拒绝（fail-closed），避免无鉴权的状态变更接口。
    HR_FEISHU_APPROVAL_ENCRYPT_KEY: str = ""
    HR_FEISHU_APPROVAL_VERIFICATION_TOKEN: str = ""

    # Font
    CJK_FONT_PATH: str = ""
    # 通过环境变量配置（JSON 数组）；默认不内置绝对路径
    CJK_FONT_FALLBACK_PATHS: list[str] = []

    # LibreOffice
    SOFFICE_PATH: str = ""
    SOFFICE_FALLBACK_PATHS: list[str] = []

    # API
    API_V1_PREFIX: str = "/api/v1"

    @property
    def is_production(self) -> bool:
        return self.APP_ENV == "production"

    def check(self) -> None:
        """启动时校验关键配置，避免漏配导致运行时异常。"""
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


def get_llm_env_fallback() -> tuple[str | None, str, str]:
    """本地开发兜底：从环境变量读取 LLM 连接信息。

    只在 `app/core/config.py` 读取环境变量，`app/core/llm/config.py` 通过本函数获取，
    避免业务层直接 `os.getenv()` 读取运行时配置。

    模型名属可在 Web UI 调整的运行时参数，DB 中无 `core/LLM_MODEL` 时才用这里的兜底值。
    """
    return (
        os.getenv("LLM_API_KEY"),
        os.getenv("LLM_BASE_URL", "https://api.deepseek.com/v1"),
        os.getenv("LLM_MODEL", "deepseek-chat"),
    )
