"""Hot-reloading readers for per-module settings and platform settings."""

from __future__ import annotations

import json
import logging
import uuid
from dataclasses import dataclass
from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config_model import PlatformSetting
from app.core.database import async_session_factory
from app.core.llm.config import get_config_by_id
from app.core.llm.exceptions import LLMFeatureConfigError
from app.core.secrets import decrypt_secret, encrypt_secret

from .base import get_module_settings_model

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class ResolvedLLMChoice:
    """Validated `(config_id, model_name)` resolved for an AI feature group."""

    config_id: str
    model_name: str
    feature_name: str
    config_type: str


def _decrypt_row_value(raw_value: str, is_secret: bool, *, scope: str, key: str) -> str:
    if not is_secret or not raw_value:
        return raw_value
    try:
        return decrypt_secret(raw_value)
    except RuntimeError:
        logger.warning("Setting secret decrypt failed", extra={"scope": scope, "setting_key": key})
        return ""


async def _fetch_module_setting_row(
    module_code: str,
    key: str,
    db: AsyncSession | None = None,
) -> tuple[str, bool] | None:
    model_cls = get_module_settings_model(module_code)
    stmt = select(model_cls.value, model_cls.is_secret).where(
        model_cls.key == key,
        model_cls.is_deleted.is_(False),
    )
    if db is not None:
        row = (await db.execute(stmt)).one_or_none()
    else:
        async with async_session_factory() as session:
            row = (await session.execute(stmt)).one_or_none()
    if row is None:
        return None
    return (str(row[0]) if row[0] is not None else "", bool(row[1]))


async def get_setting(
    module_code: str,
    key: str,
    default: str = "",
    *,
    db: AsyncSession | None = None,
) -> str:
    """Read a string setting from `{module_code}.module_settings` (hot DB read)."""
    row = await _fetch_module_setting_row(module_code, key, db=db)
    if row is None:
        return default
    raw_value, is_secret = row
    val = _decrypt_row_value(raw_value, is_secret, scope=module_code, key=key)
    return val if val != "" else default


async def get_secret_setting(
    module_code: str,
    key: str,
    default: str = "",
    *,
    db: AsyncSession | None = None,
) -> str:
    """Read and decrypt a secret setting from `{module_code}.module_settings`."""
    return await get_setting(module_code, key, default, db=db)


async def get_bool_setting(
    module_code: str,
    key: str,
    default: bool = False,
    *,
    db: AsyncSession | None = None,
) -> bool:
    """Read a boolean setting from `{module_code}.module_settings`."""
    raw = await get_setting(module_code, key, "", db=db)
    if not raw:
        return default
    return raw.strip().lower() in ("true", "1", "yes", "on")


async def get_int_setting(
    module_code: str,
    key: str,
    default: int = 0,
    *,
    db: AsyncSession | None = None,
) -> int:
    """Read an integer setting from `{module_code}.module_settings`."""
    raw = await get_setting(module_code, key, "", db=db)
    if not raw:
        return default
    try:
        return int(raw.strip())
    except ValueError:
        return default


async def get_float_setting(
    module_code: str,
    key: str,
    default: float = 0.0,
    *,
    db: AsyncSession | None = None,
) -> float:
    """Read a float setting from `{module_code}.module_settings`."""
    raw = await get_setting(module_code, key, "", db=db)
    if not raw:
        return default
    try:
        return float(raw.strip())
    except ValueError:
        return default


async def get_json_setting(
    module_code: str,
    key: str,
    default: Any = None,
    *,
    db: AsyncSession | None = None,
) -> Any:
    """Read a JSON setting from `{module_code}.module_settings`."""
    raw = await get_setting(module_code, key, "", db=db)
    if not raw:
        return default
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return default


async def upsert_setting(
    db: AsyncSession,
    module_code: str,
    key: str,
    value: str,
    *,
    value_type: str = "string",
    description: str | None = None,
    label: str | None = None,
    group_name: str | None = None,
    is_secret: bool = False,
    value_hint: str | None = None,
    updated_by: uuid.UUID | None = None,
) -> None:
    """Upsert a setting row in `{module_code}.module_settings` without committing."""
    model_cls = get_module_settings_model(module_code)
    result = await db.execute(
        select(model_cls).where(
            model_cls.key == key,
            model_cls.is_deleted.is_(False),
        )
    )
    row = result.scalar_one_or_none()
    stored = encrypt_secret(value) if (is_secret and value) else value
    if row is not None:
        row.value = stored
        if description is not None:
            row.description = description
        if label is not None:
            row.label = label
        if group_name is not None:
            row.group_name = group_name
        if value_hint is not None:
            row.value_hint = value_hint
        if updated_by is not None:
            row.updated_by = updated_by
        return

    db.add(
        model_cls(
            key=key,
            value=stored,
            value_type=value_type,
            description=description,
            label=label,
            group_name=group_name,
            is_secret=is_secret,
            value_hint=value_hint,
            created_by=updated_by,
            updated_by=updated_by,
        )
    )


async def resolve_feature_llm(
    module_code: str,
    key: str,
    *,
    feature_label: str,
    expected_type: Literal["text", "vision"] = "text",
    db: AsyncSession | None = None,
) -> ResolvedLLMChoice:
    """Resolve and validate `{FEATURE}_AI_CONFIG` from `{module_code}.module_settings`.

    Raises `LLMFeatureConfigError` (HTTP 400) for all 3 business failure modes:
    - Text feature not configured (`not_configured`)
    - Vision feature not configured (`vision_not_configured`)
    - Selected config deleted / wrong type / model removed from list (`unavailable`)
    """
    raw = await get_setting(module_code, key, "", db=db)
    raw = raw.strip()
    if not raw:
        if expected_type == "vision":
            raise LLMFeatureConfigError.vision_not_configured(feature_label)
        raise LLMFeatureConfigError.not_configured(feature_label)

    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise LLMFeatureConfigError.unavailable(feature_label) from exc

    if not isinstance(parsed, dict):
        raise LLMFeatureConfigError.unavailable(feature_label)

    config_id = str(parsed.get("config_id") or "").strip()
    model_name = str(parsed.get("model_name") or "").strip()
    if not config_id or not model_name:
        if expected_type == "vision":
            raise LLMFeatureConfigError.vision_not_configured(feature_label)
        raise LLMFeatureConfigError.not_configured(feature_label)

    config = await get_config_by_id(config_id, expected_type)
    if config is None or config.visibility != "system" or model_name not in config.available_models:
        raise LLMFeatureConfigError.unavailable(feature_label)

    return ResolvedLLMChoice(
        config_id=config.id,
        model_name=model_name,
        feature_name=feature_label,
        config_type=expected_type,
    )


# ── Platform Settings Readers (`core.platform_settings`) ──────────────────


async def _fetch_platform_setting_row(
    domain: str,
    key: str,
    db: AsyncSession | None = None,
) -> tuple[str, bool] | None:
    stmt = select(PlatformSetting.value, PlatformSetting.is_secret).where(
        PlatformSetting.module == domain,
        PlatformSetting.key == key,
        PlatformSetting.is_deleted.is_(False),
    )
    if db is not None:
        row = (await db.execute(stmt)).one_or_none()
    else:
        async with async_session_factory() as session:
            row = (await session.execute(stmt)).one_or_none()
    if row is None:
        return None
    return (str(row[0]) if row[0] is not None else "", bool(row[1]))


async def get_platform_setting(
    domain: str,
    key: str,
    default: str = "",
    *,
    db: AsyncSession | None = None,
) -> str:
    """Read a platform runtime setting from `core.platform_settings`."""
    row = await _fetch_platform_setting_row(domain, key, db=db)
    if row is None:
        return default
    raw_value, is_secret = row
    val = _decrypt_row_value(raw_value, is_secret, scope=f"platform:{domain}", key=key)
    return val if val != "" else default


async def get_platform_bool_setting(
    domain: str,
    key: str,
    default: bool = False,
    *,
    db: AsyncSession | None = None,
) -> bool:
    raw = await get_platform_setting(domain, key, "", db=db)
    if not raw:
        return default
    return raw.strip().lower() in ("true", "1", "yes", "on")


async def get_platform_int_setting(
    domain: str,
    key: str,
    default: int = 0,
    *,
    db: AsyncSession | None = None,
) -> int:
    raw = await get_platform_setting(domain, key, "", db=db)
    if not raw:
        return default
    try:
        return int(raw.strip())
    except ValueError:
        return default


async def get_platform_json_setting(
    domain: str,
    key: str,
    default: Any = None,
    *,
    db: AsyncSession | None = None,
) -> Any:
    raw = await get_platform_setting(domain, key, "", db=db)
    if not raw:
        return default
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return default
