"""LLM configuration catalog API endpoints."""

import logging
import uuid

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import AppException
from app.core.response import DataResponse
from app.platform.identity.public_api import resolve_user_names

from .client import llm_client
from .config import LLMConfigModel, parse_available_models
from .encryption import decrypt_api_key, encrypt_api_key, mask_api_key
from .exceptions import LLMConfigError

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/llm/configs", tags=["LLM Configuration"])

_CORRUPT_KEY_MASK = "****(密钥异常)"


def _normalize_models(models: list[str] | None, fallback_model: str | None = None) -> list[str]:
    """去重、去空、保序清理模型清单；显式传列表时不回插 fallback_model。"""
    if models is None:
        fallback = (fallback_model or "").strip()
        return [fallback] if fallback else []
    cleaned: list[str] = []
    seen: set[str] = set()
    for raw in models:
        item = str(raw).strip()
        if item and item not in seen:
            seen.add(item)
            cleaned.append(item)
    return cleaned


def _parse_uuid(config_id: str) -> uuid.UUID:
    try:
        return uuid.UUID(config_id)
    except ValueError as exc:
        raise AppException(status_code=404, message="LLM 配置不存在") from exc


class LLMConfigCreate(BaseModel):
    """Request body for creating LLM config."""

    config_name: str = Field(..., min_length=1, max_length=128)
    config_type: str = Field(default="text", pattern="^(text|vision)$")
    api_base_url: str = Field(..., min_length=1, max_length=500)
    api_key: str = Field(..., min_length=1, max_length=500)
    available_models: list[str] = Field(default_factory=list)
    model_name: str | None = Field(default="", max_length=128)
    temperature: float = Field(default=0.1, ge=0, le=2)
    timeout_seconds: int = Field(default=120, ge=10, le=600)
    notes: str | None = None


class LLMConfigUpdate(BaseModel):
    """Request body for updating LLM config."""

    config_name: str | None = Field(None, min_length=1, max_length=128)
    config_type: str | None = Field(None, pattern="^(text|vision)$")
    api_base_url: str | None = Field(None, min_length=1, max_length=500)
    api_key: str | None = Field(None, max_length=500)
    available_models: list[str] | None = None
    model_name: str | None = Field(None, max_length=128)
    temperature: float | None = Field(None, ge=0, le=2)
    timeout_seconds: int | None = Field(None, ge=10, le=600)
    notes: str | None = None


class LLMConfigResponse(BaseModel):
    """Response body for LLM config (never returns raw API key)."""

    id: str
    config_name: str
    config_type: str
    api_base_url: str
    api_key_masked: str
    available_models: list[str]
    temperature: float
    timeout_seconds: int
    notes: str | None
    updated_by: str | None = None
    updated_by_name: str | None = None
    created_at: str
    updated_at: str


class LLMProbeModelsResponse(BaseModel):
    """Response body for probing available models of a saved LLM config."""

    config_id: str
    models: list[str]


class LLMConfigReferenceItem(BaseModel):
    """A module feature or project currently referencing an LLM config."""

    module_code: str
    module_name: str
    setting_key: str
    feature_label: str
    model_name: str | None = None


class LLMConfigReferencesResponse(BaseModel):
    """Impact list returned before deleting an LLM config."""

    config_id: str
    config_name: str
    references: list[LLMConfigReferenceItem]


def _safe_mask_encrypted_key(config: LLMConfigModel) -> str:
    """Decrypt API key before masking; degrade per-row on corrupt ciphertext."""
    try:
        plain = decrypt_api_key(config.encrypted_api_key)
    except LLMConfigError:
        logger.warning(
            "LLM config API key decryption failed during listing",
            extra={"config_id": str(config.id)},
        )
        return _CORRUPT_KEY_MASK
    return mask_api_key(plain)


def _to_response(config: LLMConfigModel, updated_by_name: str | None = None) -> LLMConfigResponse:
    """把 ORM 行转成响应模型（API key 只返回脱敏值）。"""
    return LLMConfigResponse(
        id=str(config.id),
        config_name=config.config_name,
        config_type=config.config_type,
        api_base_url=config.api_base_url,
        api_key_masked=_safe_mask_encrypted_key(config),
        available_models=parse_available_models(config.available_models, config.model_name),
        temperature=config.temperature,
        timeout_seconds=config.timeout_seconds,
        notes=config.notes,
        updated_by=str(config.updated_by) if config.updated_by else None,
        updated_by_name=updated_by_name,
        created_at=config.created_at.isoformat(),
        updated_at=config.updated_at.isoformat(),
    )


async def _get_system_config_or_404(db: AsyncSession, config_id: str) -> LLMConfigModel:
    parsed_id = _parse_uuid(config_id)
    result = await db.execute(
        select(LLMConfigModel).where(
            LLMConfigModel.id == parsed_id,
            LLMConfigModel.visibility == "system",
            LLMConfigModel.is_deleted.is_(False),
        )
    )
    config = result.scalar_one_or_none()
    if not config:
        raise AppException(status_code=404, message="LLM 配置不存在")
    return config


@router.get("", response_model=DataResponse[list[LLMConfigResponse]])
async def list_configs(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("platform:llm-config:read")),
    config_type: str | None = Query(None, pattern="^(text|vision)$"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[LLMConfigResponse]]:
    """List all system LLM configurations."""
    query = select(LLMConfigModel).where(
        LLMConfigModel.is_deleted.is_(False),
        LLMConfigModel.visibility == "system",
    )

    if config_type:
        query = query.where(LLMConfigModel.config_type == config_type)

    query = query.order_by(LLMConfigModel.created_at.desc())

    result = await db.execute(query)
    configs = list(result.scalars().all())
    user_names = await resolve_user_names(db, {c.updated_by for c in configs if c.updated_by})

    return DataResponse[list[LLMConfigResponse]](
        data=[_to_response(c, user_names.get(c.updated_by) if c.updated_by else None) for c in configs]
    )


@router.post("", response_model=DataResponse[LLMConfigResponse], status_code=201)
async def post(
    data: LLMConfigCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("platform:llm-config:manage")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[LLMConfigResponse]:
    """Create a new LLM configuration (admin only)."""
    models = _normalize_models(data.available_models)
    if not models and (data.model_name or "").strip():
        models = [(data.model_name or "").strip()]

    config = LLMConfigModel(
        config_name=data.config_name.strip(),
        config_type=data.config_type,
        api_base_url=data.api_base_url.strip(),
        encrypted_api_key=encrypt_api_key(data.api_key.strip()),
        model_name=models[0] if models else "",
        available_models=models,
        temperature=data.temperature,
        timeout_seconds=data.timeout_seconds,
        notes=data.notes,
        visibility="system",
        created_by=current_user.id,
        updated_by=current_user.id,
    )

    db.add(config)
    await db.commit()
    await db.refresh(config)

    names = await resolve_user_names(db, [current_user.id])
    return DataResponse[LLMConfigResponse](data=_to_response(config, names.get(current_user.id)))


@router.get("/{config_id}", response_model=DataResponse[LLMConfigResponse])
async def get(
    config_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("platform:llm-config:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[LLMConfigResponse]:
    """Get a specific system LLM configuration."""
    config = await _get_system_config_or_404(db, config_id)
    names = await resolve_user_names(db, [config.updated_by]) if config.updated_by else {}
    return DataResponse[LLMConfigResponse](
        data=_to_response(config, names.get(config.updated_by) if config.updated_by else None)
    )


@router.put("/{config_id}", response_model=DataResponse[LLMConfigResponse])
async def put(
    config_id: str,
    data: LLMConfigUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("platform:llm-config:manage")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[LLMConfigResponse]:
    """Update a system LLM configuration (admin only)."""
    config = await _get_system_config_or_404(db, config_id)
    update_data = data.model_dump(exclude_unset=True)

    if "config_name" in update_data and update_data["config_name"] is not None:
        config.config_name = str(update_data["config_name"]).strip()
    if "config_type" in update_data and update_data["config_type"] is not None:
        config.config_type = str(update_data["config_type"])
    if "api_base_url" in update_data and update_data["api_base_url"] is not None:
        config.api_base_url = str(update_data["api_base_url"]).strip()
    if "api_key" in update_data:
        raw_key = (update_data["api_key"] or "").strip()
        if raw_key:
            config.encrypted_api_key = encrypt_api_key(raw_key)
    if "available_models" in update_data and update_data["available_models"] is not None:
        models = _normalize_models(update_data["available_models"])
        config.available_models = models
        config.model_name = models[0] if models else ""
    elif "model_name" in update_data and update_data["model_name"] is not None:
        model = str(update_data["model_name"]).strip()
        config.model_name = model
    if "temperature" in update_data and update_data["temperature"] is not None:
        config.temperature = float(update_data["temperature"])
    if "timeout_seconds" in update_data and update_data["timeout_seconds"] is not None:
        config.timeout_seconds = int(update_data["timeout_seconds"])
    if "notes" in update_data:
        config.notes = update_data["notes"]

    config.updated_by = current_user.id

    await db.commit()
    await db.refresh(config)

    names = await resolve_user_names(db, [current_user.id])
    return DataResponse[LLMConfigResponse](data=_to_response(config, names.get(current_user.id)))


@router.delete("/{config_id}", status_code=204)
async def delete(
    config_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("platform:llm-config:manage")),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Soft delete a system LLM configuration (admin only)."""
    config = await _get_system_config_or_404(db, config_id)
    config.is_deleted = True
    config.updated_by = current_user.id
    await db.commit()


@router.post(
    "/{config_id}/probe-models",
    response_model=DataResponse[LLMProbeModelsResponse],
    summary="探测已保存配置可用的模型清单",
)
async def probe_models(
    config_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("platform:llm-config:manage")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[LLMProbeModelsResponse]:
    """Probe available models from provider using a saved config (never accepts raw keys)."""
    config = await _get_system_config_or_404(db, config_id)
    api_key = decrypt_api_key(config.encrypted_api_key)
    models = await llm_client.probe_models(config.api_base_url, api_key)
    return DataResponse[LLMProbeModelsResponse](
        data=LLMProbeModelsResponse(config_id=str(config.id), models=models)
    )


@router.get(
    "/{config_id}/references",
    response_model=DataResponse[LLMConfigReferencesResponse],
    summary="查询删除该 LLM 配置会影响的功能清单",
)
async def get_references(
    config_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("platform:llm-config:manage")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[LLMConfigReferencesResponse]:
    """Return all business module features and agent projects referencing this LLM config."""
    from app.shared.module_settings.service import find_llm_config_references

    config = await _get_system_config_or_404(db, config_id)
    refs = await find_llm_config_references(db, str(config.id))
    return DataResponse[LLMConfigReferencesResponse](
        data=LLMConfigReferencesResponse(
            config_id=str(config.id),
            config_name=config.config_name,
            references=[
                LLMConfigReferenceItem(
                    module_code=r.module_code,
                    module_name=r.module_name,
                    setting_key=r.setting_key,
                    feature_label=r.feature_label,
                    model_name=r.model_name,
                )
                for r in refs
            ],
        )
    )
