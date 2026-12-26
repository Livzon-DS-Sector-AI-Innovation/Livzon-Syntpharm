"""Compatibility reader dispatching platform vs per-module settings tables."""

from typing import Any

from app.shared.module_registry import MODULES_BY_CODE
from app.shared.module_settings.reader import (
    get_bool_setting,
    get_int_setting,
    get_json_setting,
    get_platform_bool_setting,
    get_platform_int_setting,
    get_platform_json_setting,
    get_platform_setting,
    get_setting,
)

_PLATFORM_DOMAINS: frozenset[str] = frozenset({"identity", "audit", "system", "menu", "permission", "core"})

_MODULE_ALIASES: dict[str, str] = {
    "regulatory_tracker": "registration",
    "docx_translator": "registration",
    "dossier_writer": "registration",
    "quality-deviation": "quality",
}


def _resolve_target(module: str) -> tuple[bool, str]:
    """Return `(is_platform, target_name)` for a setting namespace."""
    if module in _PLATFORM_DOMAINS:
        return True, module
    mapped = _MODULE_ALIASES.get(module, module)
    if mapped in MODULES_BY_CODE:
        return False, mapped
    return True, module


async def get_module_setting(module: str, key: str, default: str = "") -> str:
    """Read a runtime setting from its owning table (`{module}.module_settings` or `core.platform_settings`)."""
    is_platform, target = _resolve_target(module)
    if is_platform:
        return await get_platform_setting(target, key, default)
    return await get_setting(target, key, default)


async def get_module_setting_bool(module: str, key: str, default: bool = False) -> bool:
    """Read a boolean runtime setting from its owning table."""
    is_platform, target = _resolve_target(module)
    if is_platform:
        return await get_platform_bool_setting(target, key, default)
    return await get_bool_setting(target, key, default)


async def get_module_setting_int(module: str, key: str, default: int = 0) -> int:
    """Read an integer runtime setting from its owning table."""
    is_platform, target = _resolve_target(module)
    if is_platform:
        return await get_platform_int_setting(target, key, default)
    return await get_int_setting(target, key, default)


async def _func_l72(module: str, key: str, default: dict[str, Any] | list[Any] | None = None) -> Any:
    """Read a JSON runtime setting from its owning table."""
    is_platform, target = _resolve_target(module)
    if is_platform:
        return await get_platform_json_setting(target, key, default)
    return await get_json_setting(target, key, default)
