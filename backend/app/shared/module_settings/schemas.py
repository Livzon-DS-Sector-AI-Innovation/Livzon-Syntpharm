"""Pydantic schemas for shared module settings API."""

from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, Field

ModelChoiceStatus = Literal["available", "not_configured", "unavailable"]


class ModuleSettingItemResponse(BaseModel):
    """Single setting item returned by `/api/v1/{module}/settings`."""

    id: str
    module: str
    key: str
    label: str | None = None
    group_name: str | None = None
    value: str
    value_masked: str | None = None
    has_value: bool = False
    value_type: str
    value_hint: str | None = None
    description: str | None = None
    is_secret: bool = False
    updated_by: str | None = None
    updated_by_name: str | None = None
    manually_adjusted: bool = False
    model_status: ModelChoiceStatus | None = None
    created_at: str | None = None
    updated_at: str | None = None


class ModuleSettingUpdateRequest(BaseModel):
    """Request body for updating a single module setting."""

    value: str
    clear_secret: bool = False


class ModuleSettingBatchItem(BaseModel):
    """Single item in a batch module settings update."""

    key: str = Field(..., min_length=1, max_length=100)
    value: str
    clear_secret: bool = False


class ModuleSettingBatchUpdateRequest(BaseModel):
    """Request body for batch updating module settings."""

    items: list[ModuleSettingBatchItem] = Field(..., min_length=1, max_length=100)


class ModuleSettingBatchFailure(BaseModel):
    """Failed entry in a batch update."""

    key: str
    reason: str


class ModuleSettingBatchResult(BaseModel):
    """Batch update summary."""

    updated: int
    failed: list[ModuleSettingBatchFailure]


class LLMCatalogItemResponse(BaseModel):
    """Read-only LLM catalog entry exposed to module settings pages (no URL / key)."""

    id: str
    config_name: str
    config_type: str
    available_models: list[str]


@dataclass(frozen=True)
class LLMConfigReference:
    """Reference to an LLM config found in a module setting or agent project."""

    module_code: str
    module_name: str
    setting_key: str
    feature_label: str
    model_name: str | None = None
