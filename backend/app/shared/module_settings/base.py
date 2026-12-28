"""Shared base model and registry for per-module settings tables.

机制共享、数据归属模块：每个业务模块在自有 schema 内建 `{schema}.module_settings` 表，
通过继承 `ModuleSettingBase` 保持统一结构，并通过 `register_module_settings_model` 登记。
"""

from __future__ import annotations

import importlib

from sqlalchemy import Boolean, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.base_model import BaseModel
from app.shared.module_registry import BUSINESS_MODULES


class ModuleSettingBase(BaseModel):
    """Abstract ORM base for `{module_schema}.module_settings`.

    直接继承 `BaseModel` 的 `id`、`created_at`、`updated_at`、`created_by(UUID)`、
    `updated_by(UUID)`、`is_deleted`，绝不覆写审计列。
    """

    __abstract__ = True

    key: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
        unique=True,
        index=True,
        comment="Setting key (e.g., PPT_GEN_AI_CONFIG)",
    )
    value: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="",
        server_default="",
        comment="Setting value (string / JSON / encrypted secret)",
    )
    value_type: Mapped[str] = mapped_column(
        String(20),
        default="string",
        server_default="string",
        nullable=False,
        comment="Type hint: string, int, float, bool, json, llm_choice",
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
        comment="功能域分组名（如 AI 模型选择 / 飞书配置 / 运行参数）",
    )
    is_secret: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
        comment="是否密钥类配置（加密落库、列表仅返回掩码）",
    )
    value_hint: Mapped[str | None] = mapped_column(
        String(200),
        nullable=True,
        comment="取值提示 / 取值范围（对 llm_choice 可存 text 或 vision）",
    )


_MODULE_SETTINGS_MODELS: dict[str, type[ModuleSettingBase]] = {}

_MODULE_SETTINGS_IMPORTS: tuple[str, ...] = (
    "app.modules.production.settings_model",
    "app.modules.equipment.settings_model",
    "app.modules.safety.settings_model",
    "app.modules.environment.settings_model",
    "app.modules.energy.settings_model",
    "app.modules.warehouse.settings_model",
    "app.modules.procurement.settings_model",
    "app.modules.administration.settings_model",
    "app.modules.hr.settings_model",
    "app.modules.research.settings_model",
    "app.modules.registration.settings_model",
    "app.modules.quality.settings_model",
    "app.modules.agent.settings_model",
)


def register_module_settings_model(module_code: str, model_cls: type[ModuleSettingBase]) -> type[ModuleSettingBase]:
    """Register a business module's `{schema}.module_settings` ORM model."""
    _MODULE_SETTINGS_MODELS[module_code] = model_cls
    return model_cls


def ensure_module_settings_loaded() -> None:
    """Import all 13 business modules' settings models so the registry is complete."""
    expected = {m.code for m in BUSINESS_MODULES}
    if expected.issubset(_MODULE_SETTINGS_MODELS.keys()):
        return
    for mod_path in _MODULE_SETTINGS_IMPORTS:
        importlib.import_module(mod_path)


def assert_all_module_settings_registered() -> None:
    """Assert that every module in `BUSINESS_MODULES` has a registered settings model."""
    ensure_module_settings_loaded()
    expected = {m.code for m in BUSINESS_MODULES}
    registered = set(_MODULE_SETTINGS_MODELS.keys())
    missing = sorted(expected - registered)
    if missing:
        raise RuntimeError(f"Missing module_settings model registrations for modules: {missing}")


def get_module_settings_model(module_code: str) -> type[ModuleSettingBase]:
    """Return the registered ORM model class for `module_code`."""
    if module_code not in _MODULE_SETTINGS_MODELS:
        ensure_module_settings_loaded()
    model_cls = _MODULE_SETTINGS_MODELS.get(module_code)
    if model_cls is None:
        raise KeyError(f"Unknown module_settings module_code: {module_code}")
    return model_cls


def get_registered_module_settings_models() -> dict[str, type[ModuleSettingBase]]:
    """Return a copy of all registered module settings models."""
    assert_all_module_settings_registered()
    return dict(_MODULE_SETTINGS_MODELS)
