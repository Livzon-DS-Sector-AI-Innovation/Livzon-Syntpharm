"""Platform settings API — CRUD for platform-level runtime configuration (`core.platform_settings`)."""

import json
import logging
import time
from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config_model import PlatformSetting
from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import BadRequestException, DuplicateException, NotFoundException
from app.core.response import DataResponse
from app.core.secrets import decrypt_secret, encrypt_secret
from app.platform.identity.public_api import resolve_user_names

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/platform-settings", tags=["Platform Settings"])

_BATCH_LIMIT = 100

_BOOL_TRUE = {"true", "1", "yes", "on", "启用"}
_BOOL_FALSE = {"false", "0", "no", "off", "禁用"}


# ── Pydantic schemas ──────────────────────────────────────────


class PlatformSettingResponse(BaseModel):
    """Response schema for a platform runtime setting."""

    id: str
    module: str
    key: str
    label: str | None = None
    group_name: str | None = None
    value: str
    value_masked: str | None = None
    has_value: bool = True
    value_type: str
    value_hint: str | None = None
    description: str | None = None
    is_secret: bool = False
    updated_by: str | None = None
    updated_by_name: str | None = None
    manually_adjusted: bool = False
    created_at: str | None = None
    updated_at: str | None = None


class PlatformSettingUpdate(BaseModel):
    """Request schema for updating a platform setting value."""

    value: str = Field(..., description="New value (as string)")
    clear_secret: bool = Field(default=False, description="Clear a secret setting when true")


class PlatformSettingCreate(BaseModel):
    """Request schema for creating a new platform setting."""

    module: str = Field(..., max_length=50, description="Platform domain (identity/audit/system/menu)")
    key: str = Field(..., max_length=100, description="Setting key")
    value: str = Field(..., description="Setting value")
    value_type: str = Field(default="string", pattern="^(string|int|float|bool|json)$")
    description: str | None = None
    label: str | None = Field(default=None, max_length=100, description="配置项中文名")
    group_name: str | None = Field(default=None, max_length=50, description="功能域分组名")
    is_secret: bool = Field(default=False, description="是否密钥类配置")
    value_hint: str | None = Field(default=None, max_length=200, description="取值提示")


class PlatformSettingBatchItem(BaseModel):
    """Single item in a batch platform settings update."""

    module: str = Field(..., max_length=50)
    key: str = Field(..., max_length=100)
    value: str
    clear_secret: bool = False


class PlatformSettingBatchUpdate(BaseModel):
    """Batch update request for platform settings."""

    items: list[PlatformSettingBatchItem] = Field(..., min_length=1, max_length=_BATCH_LIMIT)


class PlatformSettingBatchFailure(BaseModel):
    """Failed entry in a batch update."""

    module: str
    key: str
    label: str | None = None
    reason: str


class PlatformSettingBatchResult(BaseModel):
    """Batch update summary."""

    succeeded: list[str]
    failed: list[PlatformSettingBatchFailure]


# Compatibility aliases for existing unit tests / platform callers
ModuleSettingResponse = PlatformSettingResponse
ModuleSettingUpdate = PlatformSettingUpdate
ModuleSettingCreate = PlatformSettingCreate
ModuleSettingBatchItem = PlatformSettingBatchItem
ModuleSettingBatchUpdate = PlatformSettingBatchUpdate
ModuleSettingBatchFailure = PlatformSettingBatchFailure
ModuleSettingBatchResult = PlatformSettingBatchResult


# ── Helpers ───────────────────────────────────────────────────


def _mask_secret(value: str) -> str:
    """密钥掩码：长度 > 12 保留前 6 后 4，否则整体打码。"""
    if not value:
        return ""
    if len(value) > 12:
        return f"{value[:6]}****{value[-4:]}"
    return "******"


def _normalize_value(value_type: str, value: str) -> str:
    """按 value_type 校验并归一化配置值。"""
    if value_type == "bool":
        raw = value.strip().lower()
        if raw in _BOOL_TRUE:
            return "true"
        if raw in _BOOL_FALSE:
            return "false"
        raise BadRequestException("布尔型配置只接受 启用 / 停用（true / false）")
    if value_type == "int":
        raw = value.strip()
        try:
            return str(int(raw))
        except (TypeError, ValueError) as exc:
            raise BadRequestException(f"该配置项要求整数，当前值「{value}」无法解析") from exc
    if value_type == "float":
        raw = value.strip()
        try:
            return str(float(raw))
        except (TypeError, ValueError) as exc:
            raise BadRequestException(f"该配置项要求数字，当前值「{value}」无法解析") from exc
    if value_type == "json":
        try:
            json.loads(value)
        except json.JSONDecodeError as exc:
            raise BadRequestException(f"JSON 格式不正确：第 {exc.lineno} 行第 {exc.colno} 列 {exc.msg}") from exc
        return value
    return value


def _stored_value(is_secret: bool, value_type: str, value: str) -> str:
    """校验后落库的字符串；密钥类配置必须加密存储。"""
    normalized = _normalize_value(value_type, value)
    return encrypt_secret(normalized) if is_secret else normalized


def _plain_value(setting: PlatformSetting) -> str:
    """取配置明文值；密钥类解密失败时降级为空，避免整个列表 500。"""
    if not setting.is_secret:
        return setting.value
    try:
        return decrypt_secret(setting.value)
    except RuntimeError:
        logger.warning(
            "platform setting decrypt failed",
            extra={"biz_module": "core", "setting_key": setting.key},
        )
        return ""


def _to_response(setting: PlatformSetting, updated_by_name: str | None = None) -> PlatformSettingResponse:
    """ORM → 响应模型；密钥类只回掩码，不回明文。"""
    secret = bool(setting.is_secret)
    plain = _plain_value(setting)
    return PlatformSettingResponse(
        id=str(setting.id),
        module=setting.module,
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
        created_at=setting.created_at.isoformat() if setting.created_at else None,
        updated_at=setting.updated_at.isoformat() if setting.updated_at else None,
    )


async def _resolve_user_name(db: AsyncSession, user_id: Any) -> str | None:
    if user_id is None:
        return None
    names = await resolve_user_names(db, [user_id])
    return names.get(user_id)


# ── Endpoints ─────────────────────────────────────────────────


@router.get("", response_model=DataResponse[list[PlatformSettingResponse]])
async def get(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("platform:config:read")),
    module: str | None = Query(None, description="Filter by platform domain (identity/audit/system/menu)"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[PlatformSettingResponse]]:
    """List platform runtime settings, optionally filtered by domain."""
    query = select(PlatformSetting).where(~PlatformSetting.is_deleted)

    if module:
        query = query.where(PlatformSetting.module == module)

    query = query.order_by(PlatformSetting.module, PlatformSetting.key)

    result = await db.execute(query)
    rows = list(result.scalars().all())
    user_names = await resolve_user_names(db, {row.updated_by for row in rows if row.updated_by})

    return DataResponse[list[PlatformSettingResponse]](
        data=[_to_response(row, user_names.get(row.updated_by) if row.updated_by else None) for row in rows]
    )


@router.put("/batch", response_model=DataResponse[PlatformSettingBatchResult])
async def put_batch(
    data: PlatformSettingBatchUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("platform:config:manage")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlatformSettingBatchResult]:
    """Batch update platform settings."""
    started = time.perf_counter()
    succeeded: list[str] = []
    failed: list[PlatformSettingBatchFailure] = []

    for item in data.items:
        row_result = await db.execute(
            select(PlatformSetting).where(
                PlatformSetting.module == item.module,
                PlatformSetting.key == item.key,
                ~PlatformSetting.is_deleted,
            )
        )
        setting = row_result.scalar_one_or_none()
        if not setting:
            failed.append(
                PlatformSettingBatchFailure(
                    module=item.module,
                    key=item.key,
                    reason="配置项不存在",
                )
            )
            continue

        if setting.is_secret:
            if item.clear_secret:
                setting.value = ""
                setting.updated_by = current_user.id
                succeeded.append(f"{item.module}:{item.key}")
            elif item.value != "":
                setting.value = encrypt_secret(item.value)
                setting.updated_by = current_user.id
                succeeded.append(f"{item.module}:{item.key}")
            else:
                failed.append(
                    PlatformSettingBatchFailure(
                        module=item.module,
                        key=item.key,
                        label=setting.label,
                        reason="密钥类配置不能为空；如需清空请显式开启 clear_secret",
                    )
                )
            continue

        try:
            setting.value = _stored_value(False, setting.value_type, item.value)
        except BadRequestException as exc:
            failed.append(
                PlatformSettingBatchFailure(
                    module=item.module,
                    key=item.key,
                    label=setting.label,
                    reason=exc.message,
                )
            )
            continue

        setting.updated_by = current_user.id
        succeeded.append(f"{item.module}:{item.key}")

    if succeeded:
        await db.commit()

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    logger.info(
        "batch update platform settings",
        extra={
            "biz_module": "core",
            "actor_id": str(current_user.id),
            "succeeded": len(succeeded),
            "failed": len(failed),
            "elapsed_ms": elapsed_ms,
        },
    )
    return DataResponse[PlatformSettingBatchResult](
        data=PlatformSettingBatchResult(succeeded=succeeded, failed=failed)
    )


@router.get("/{module}/{key}", response_model=DataResponse[PlatformSettingResponse])
async def get_one(
    module: str,
    key: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("platform:config:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlatformSettingResponse]:
    """Get a specific platform setting."""
    result = await db.execute(
        select(PlatformSetting).where(
            PlatformSetting.module == module,
            PlatformSetting.key == key,
            ~PlatformSetting.is_deleted,
        )
    )
    setting = result.scalar_one_or_none()
    if not setting:
        raise NotFoundException(f"平台配置项 {module}/{key} 不存在")
    return DataResponse[PlatformSettingResponse](
        data=_to_response(setting, await _resolve_user_name(db, setting.updated_by))
    )


@router.put("/{module}/{key}", response_model=DataResponse[PlatformSettingResponse])
async def put(
    module: str,
    key: str,
    data: PlatformSettingUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("platform:config:manage")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlatformSettingResponse]:
    """Update a platform setting value."""
    result = await db.execute(
        select(PlatformSetting).where(
            PlatformSetting.module == module,
            PlatformSetting.key == key,
            ~PlatformSetting.is_deleted,
        )
    )
    setting = result.scalar_one_or_none()
    if not setting:
        raise NotFoundException(f"平台配置项 {module}/{key} 不存在")

    if setting.is_secret:
        if data.clear_secret:
            setting.value = ""
            setting.updated_by = current_user.id
        elif data.value != "":
            setting.value = encrypt_secret(data.value)
            setting.updated_by = current_user.id
    else:
        setting.value = _stored_value(False, setting.value_type, data.value)
        setting.updated_by = current_user.id

    await db.commit()
    await db.refresh(setting)

    return DataResponse[PlatformSettingResponse](
        data=_to_response(setting, await _resolve_user_name(db, setting.updated_by))
    )


@router.post("", response_model=DataResponse[PlatformSettingResponse], status_code=201)
async def post(
    data: PlatformSettingCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("platform:config:manage")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlatformSettingResponse]:
    """Create a new platform setting."""
    existing = await db.execute(
        select(PlatformSetting).where(
            PlatformSetting.module == data.module,
            PlatformSetting.key == data.key,
            ~PlatformSetting.is_deleted,
        )
    )
    if existing.scalar_one_or_none():
        raise DuplicateException("平台配置项", f"{data.module}/{data.key}")

    setting = PlatformSetting(
        module=data.module,
        key=data.key,
        value=_stored_value(data.is_secret, data.value_type, data.value),
        value_type=data.value_type,
        description=data.description,
        label=data.label,
        group_name=data.group_name,
        is_secret=data.is_secret,
        value_hint=data.value_hint,
        created_by=current_user.id,
        updated_by=current_user.id,
    )
    db.add(setting)
    await db.commit()
    await db.refresh(setting)

    return DataResponse[PlatformSettingResponse](
        data=_to_response(setting, await _resolve_user_name(db, setting.updated_by))
    )


@router.delete("/{module}/{key}", status_code=204)
async def delete(
    module: str,
    key: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("platform:config:manage")),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Soft delete a platform setting."""
    result = await db.execute(
        select(PlatformSetting).where(
            PlatformSetting.module == module,
            PlatformSetting.key == key,
            ~PlatformSetting.is_deleted,
        )
    )
    setting = result.scalar_one_or_none()
    if not setting:
        raise NotFoundException(f"平台配置项 {module}/{key} 不存在")

    setting.is_deleted = True
    setting.updated_by = current_user.id
    await db.commit()
