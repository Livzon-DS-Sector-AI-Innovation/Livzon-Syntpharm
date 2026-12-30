"""Service layer for per-module settings tables, change hooks, and LLM reference scans."""

from __future__ import annotations

import json
import logging
import uuid
from collections.abc import Awaitable, Callable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.core.llm.config import LLMConfigModel, parse_available_models
from app.core.secrets import ENCRYPTED_SECRET_PREFIX, decrypt_secret, encrypt_secret
from app.shared.module_registry import MODULES_BY_CODE

from .base import (
    ModuleSettingBase,
    assert_all_module_settings_registered,
    get_module_settings_model,
    get_registered_module_settings_models,
)
from .schemas import (
    LLMCatalogItemResponse,
    LLMConfigReference,
    ModelChoiceStatus,
    ModuleSettingBatchFailure,
    ModuleSettingBatchItem,
    ModuleSettingBatchResult,
    ModuleSettingItemResponse,
)

logger = logging.getLogger(__name__)

_BOOL_TRUE = {"true", "1", "yes", "on"}
_BOOL_FALSE = {"false", "0", "no", "off"}

SettingsChangeHook = Callable[[set[str]], Awaitable[None]]
_CHANGE_HOOKS: dict[str, list[SettingsChangeHook]] = {}

LLMReferenceFinder = Callable[[AsyncSession, str], Awaitable[list[LLMConfigReference]]]
_LLM_REFERENCE_FINDERS: dict[str, LLMReferenceFinder] = {}


def register_llm_reference_finder(name: str, finder: LLMReferenceFinder) -> None:
    """Register an optional module-level LLM config reference finder without importing modules."""
    _LLM_REFERENCE_FINDERS[name] = finder


def register_settings_change_hook(module_code: str, hook: SettingsChangeHook) -> None:
    """Register an async callback fired after settings in `module_code` are updated."""
    hooks = _CHANGE_HOOKS.setdefault(module_code, [])
    if hook not in hooks:
        hooks.append(hook)


async def _fire_change_hooks(module_code: str, changed_keys: set[str]) -> None:
    if not changed_keys:
        return
    for hook in _CHANGE_HOOKS.get(module_code, ()):
        try:
            await hook(changed_keys)
        except Exception:
            logger.exception(
                "Module settings change hook failed",
                extra={"biz_module": module_code, "changed_keys": sorted(changed_keys)},
            )


def ensure_encrypted_secret(value: str) -> str:
    """Idempotently encrypt a secret value (avoids double-encrypting `fernet:v1:` values)."""
    if not value:
        return ""
    if value.startswith(ENCRYPTED_SECRET_PREFIX):
        return value
    return encrypt_secret(value)


def _mask_secret(value: str) -> str:
    if not value:
        return ""
    if len(value) <= 12:
        return "******"
    return f"{value[:6]}****{value[-4:]}"


def _plain_value(setting: ModuleSettingBase, module_code: str) -> str:
    if not setting.is_secret:
        return setting.value
    if not setting.value:
        return ""
    try:
        return decrypt_secret(setting.value)
    except RuntimeError:
        logger.exception(
            "module setting decrypt failed",
            extra={"biz_module": module_code, "setting_key": setting.key},
        )
        return ""


async def _load_system_catalog_map(db: AsyncSession) -> dict[str, tuple[str, list[str]]]:
    """Return `{config_id: (config_type, available_models)}` for all active system LLM configs."""
    result = await db.execute(
        select(
            LLMConfigModel.id,
            LLMConfigModel.config_type,
            LLMConfigModel.available_models,
        ).where(
            LLMConfigModel.visibility == "system",
            LLMConfigModel.is_deleted.is_(False),
        )
    )
    return {str(row[0]): (str(row[1]), parse_available_models(row[2])) for row in result.all()}


def _evaluate_model_status(
    setting: ModuleSettingBase,
    catalog_map: dict[str, tuple[str, list[str]]],
) -> ModelChoiceStatus | None:
    if setting.value_type != "llm_choice":
        return None
    raw = (setting.value or "").strip()
    if not raw:
        return "not_configured"
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        return "unavailable"
    if not isinstance(parsed, dict):
        return "unavailable"
    config_id = str(parsed.get("config_id") or "").strip()
    model_name = str(parsed.get("model_name") or "").strip()
    if not config_id or not model_name:
        return "not_configured"
    entry = catalog_map.get(config_id)
    if entry is None:
        return "unavailable"
    cfg_type, models = entry
    expected_type = (setting.value_hint or "").strip().lower()
    if expected_type in ("text", "vision") and cfg_type != expected_type:
        return "unavailable"
    if model_name not in models:
        return "unavailable"
    return "available"


def _to_response(
    module_code: str,
    setting: ModuleSettingBase,
    *,
    updated_by_name: str | None = None,
    catalog_map: dict[str, tuple[str, list[str]]] | None = None,
) -> ModuleSettingItemResponse:
    secret = bool(setting.is_secret)
    plain = _plain_value(setting, module_code)
    model_status = _evaluate_model_status(setting, catalog_map or {})
    return ModuleSettingItemResponse(
        id=str(setting.id),
        module=module_code,
        key=setting.key,
        label=setting.label,
        group_name=setting.group_name,
        value="" if secret else setting.value,
        value_masked=_mask_secret(plain) if secret else None,
        has_value=bool(plain),
        value_type=setting.value_type,
        value_hint=setting.value_hint,
        description=setting.description,
        is_secret=secret,
        updated_by=str(setting.updated_by) if setting.updated_by else None,
        updated_by_name=updated_by_name,
        manually_adjusted=setting.updated_by is not None,
        model_status=model_status,
        created_at=setting.created_at.isoformat() if setting.created_at else None,
        updated_at=setting.updated_at.isoformat() if setting.updated_at else None,
    )


async def _normalize_and_validate_value(
    db: AsyncSession,
    setting: ModuleSettingBase,
    value: str,
) -> str:
    value_type = setting.value_type
    if value_type == "bool":
        lowered = value.strip().lower()
        if lowered in _BOOL_TRUE:
            return "true"
        if lowered in _BOOL_FALSE:
            return "false"
        raise ValueError("布尔值只能是 true 或 false")
    if value_type == "int":
        try:
            return str(int(value.strip()))
        except ValueError as exc:
            raise ValueError("请输入合法整数") from exc
    if value_type == "float":
        try:
            return str(float(value.strip()))
        except ValueError as exc:
            raise ValueError("请输入合法数字") from exc
    if value_type == "json":
        try:
            json.loads(value)
        except json.JSONDecodeError as exc:
            raise ValueError("请输入合法 JSON 格式") from exc
        return value
    if value_type == "llm_choice":
        trimmed = value.strip()
        if not trimmed:
            return ""
        try:
            parsed = json.loads(trimmed)
        except json.JSONDecodeError as exc:
            raise ValueError("模型选择格式必须为 JSON") from exc
        if not isinstance(parsed, dict):
            raise ValueError("模型选择必须包含 config_id 与 model_name")
        config_id = str(parsed.get("config_id") or "").strip()
        model_name = str(parsed.get("model_name") or "").strip()
        if not config_id and not model_name:
            return ""
        if not config_id or not model_name:
            raise ValueError("请同时选择模型配置和具体模型")
        catalog_map = await _load_system_catalog_map(db)
        entry = catalog_map.get(config_id)
        if entry is None:
            raise ValueError("所选 LLM 配置不存在或已删除")
        cfg_type, models = entry
        expected_type = (setting.value_hint or "").strip().lower()
        if expected_type in ("text", "vision") and cfg_type != expected_type:
            raise ValueError(f"该功能要求 {expected_type} 类型模型配置，不能选择 {cfg_type} 配置")
        if model_name not in models:
            raise ValueError(f"模型 {model_name} 不在所选配置的模型清单内")
        return json.dumps({"config_id": config_id, "model_name": model_name}, ensure_ascii=False)
    return value


async def list_module_settings(db: AsyncSession, module_code: str) -> list[ModuleSettingItemResponse]:
    from app.platform.identity.public_api import resolve_user_names

    model_cls = get_module_settings_model(module_code)
    result = await db.execute(
        select(model_cls)
        .where(model_cls.is_deleted.is_(False))
        .order_by(model_cls.group_name.asc().nulls_last(), model_cls.key.asc())
    )
    rows = list(result.scalars().all())
    user_names = await resolve_user_names(db, {r.updated_by for r in rows if r.updated_by})
    has_llm_choice = any(r.value_type == "llm_choice" for r in rows)
    catalog_map = await _load_system_catalog_map(db) if has_llm_choice else {}
    return [
        _to_response(
            module_code,
            row,
            updated_by_name=user_names.get(row.updated_by) if row.updated_by else None,
            catalog_map=catalog_map,
        )
        for row in rows
    ]


async def update_module_setting(
    db: AsyncSession,
    module_code: str,
    key: str,
    *,
    value: str,
    clear_secret: bool = False,
    updated_by: uuid.UUID,
) -> ModuleSettingItemResponse:
    model_cls = get_module_settings_model(module_code)
    result = await db.execute(
        select(model_cls).where(
            model_cls.key == key,
            model_cls.is_deleted.is_(False),
        )
    )
    setting = result.scalar_one_or_none()
    if setting is None:
        raise AppException(status_code=404, message=f"设置项 {module_code}/{key} 不存在")

    changed = False
    if setting.is_secret:
        if clear_secret:
            setting.value = ""
            setting.updated_by = updated_by
            changed = True
        elif value != "":
            setting.value = encrypt_secret(value)
            setting.updated_by = updated_by
            changed = True
    else:
        try:
            normalized = await _normalize_and_validate_value(db, setting, value)
        except ValueError as exc:
            raise AppException(status_code=400, message=str(exc)) from exc
        setting.value = normalized
        setting.updated_by = updated_by
        changed = True

    await db.commit()
    await db.refresh(setting)

    if changed:
        await _fire_change_hooks(module_code, {key})

    from app.platform.identity.public_api import resolve_user_names

    names = await resolve_user_names(db, [setting.updated_by]) if setting.updated_by else {}
    catalog_map = await _load_system_catalog_map(db) if setting.value_type == "llm_choice" else {}
    return _to_response(
        module_code,
        setting,
        updated_by_name=names.get(setting.updated_by) if setting.updated_by else None,
        catalog_map=catalog_map,
    )


async def batch_update_module_settings(
    db: AsyncSession,
    module_code: str,
    items: list[ModuleSettingBatchItem],
    *,
    updated_by: uuid.UUID,
) -> ModuleSettingBatchResult:
    model_cls = get_module_settings_model(module_code)
    keys = [item.key for item in items]
    result = await db.execute(
        select(model_cls).where(
            model_cls.key.in_(keys),
            model_cls.is_deleted.is_(False),
        )
    )
    by_key = {row.key: row for row in result.scalars().all()}

    updated = 0
    changed_keys: set[str] = set()
    failed: list[ModuleSettingBatchFailure] = []

    for item in items:
        setting = by_key.get(item.key)
        if setting is None:
            failed.append(ModuleSettingBatchFailure(key=item.key, reason="设置项不存在"))
            continue
        if setting.is_secret:
            if item.clear_secret:
                setting.value = ""
                setting.updated_by = updated_by
                updated += 1
                changed_keys.add(item.key)
            elif item.value != "":
                setting.value = encrypt_secret(item.value)
                setting.updated_by = updated_by
                updated += 1
                changed_keys.add(item.key)
            continue

        try:
            normalized = await _normalize_and_validate_value(db, setting, item.value)
        except ValueError as exc:
            failed.append(ModuleSettingBatchFailure(key=item.key, reason=str(exc)))
            continue
        setting.value = normalized
        setting.updated_by = updated_by
        updated += 1
        changed_keys.add(item.key)

    if updated > 0:
        await db.commit()
        await _fire_change_hooks(module_code, changed_keys)

    return ModuleSettingBatchResult(updated=updated, failed=failed)


async def list_llm_catalog_for_module(
    db: AsyncSession,
    config_type: str | None = None,
) -> list[LLMCatalogItemResponse]:
    """Return read-only LLM catalog (config_name + available_models only, no URL/key)."""
    stmt = select(LLMConfigModel).where(
        LLMConfigModel.visibility == "system",
        LLMConfigModel.is_deleted.is_(False),
    )
    if config_type:
        stmt = stmt.where(LLMConfigModel.config_type == config_type)
    stmt = stmt.order_by(LLMConfigModel.config_name.asc(), LLMConfigModel.created_at.asc())
    result = await db.execute(stmt)
    return [
        LLMCatalogItemResponse(
            id=str(row.id),
            config_name=row.config_name,
            config_type=row.config_type,
            available_models=parse_available_models(row.available_models),
        )
        for row in result.scalars().all()
    ]


async def find_llm_config_references(db: AsyncSession, config_id: str) -> list[LLMConfigReference]:
    """Scan all 13 business module settings tables (+ agent public_api) for references to `config_id`."""
    assert_all_module_settings_registered()
    models = get_registered_module_settings_models()
    refs: list[LLMConfigReference] = []

    for module_code, model_cls in sorted(models.items()):
        module_info = MODULES_BY_CODE.get(module_code)
        module_name = module_info.name if module_info else module_code
        result = await db.execute(
            select(model_cls).where(
                model_cls.value_type == "llm_choice",
                model_cls.is_deleted.is_(False),
            )
        )
        for row in result.scalars().all():
            raw = (row.value or "").strip()
            if not raw:
                continue
            try:
                parsed = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if not isinstance(parsed, dict):
                continue
            if str(parsed.get("config_id") or "").strip() == config_id:
                refs.append(
                    LLMConfigReference(
                        module_code=module_code,
                        module_name=module_name,
                        setting_key=row.key,
                        feature_label=row.label or row.description or row.key,
                        model_name=str(parsed.get("model_name") or "").strip() or None,
                    )
                )

    for finder in _LLM_REFERENCE_FINDERS.values():
        refs.extend(await finder(db, config_id))
    return refs
