"""Factory generating uniform `/api/v1/{module}/settings*` routers for all 13 business modules."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.response import DataResponse
from app.shared.module_registry import MODULES_BY_CODE

from .schemas import (
    LLMCatalogItemResponse,
    ModuleSettingBatchResult,
    ModuleSettingBatchUpdateRequest,
    ModuleSettingItemResponse,
    ModuleSettingUpdateRequest,
)
from .service import (
    batch_update_module_settings,
    list_llm_catalog_for_module,
    list_module_settings,
    update_module_setting,
)


def create_module_settings_router(module_code: str) -> APIRouter:
    """Create the standard module settings router for `module_code`.

    Routes are mounted under `/api/v1/{module_code}` → `/api/v1/{module_code}/settings*`.
    Static paths (`/llm-catalog`, `/batch`) are registered BEFORE `/{key}` to avoid
    dynamic path shadowing.
    """
    module_info = MODULES_BY_CODE.get(module_code)
    module_name = module_info.name if module_info else module_code
    read_perm = f"{module_code}:setting:read"
    update_perm = f"{module_code}:setting:update"

    router = APIRouter(prefix="/settings", tags=[f"{module_name} - 模块设置"])

    @router.get(
        "",
        response_model=DataResponse[list[ModuleSettingItemResponse]],
        summary=f"获取{module_name}模块设置列表",
    )
    async def get_settings_list(
        current_user: RequiredUser,
        ctx: PermissionContext = Depends(require_permission(read_perm)),
        db: AsyncSession = Depends(get_db),
    ) -> DataResponse[list[ModuleSettingItemResponse]]:
        items = await list_module_settings(db, module_code)
        return DataResponse[list[ModuleSettingItemResponse]](data=items)

    @router.get(
        "/llm-catalog",
        response_model=DataResponse[list[LLMCatalogItemResponse]],
        summary=f"获取{module_name}可选 LLM 模型目录（只读，不含 URL/密钥）",
    )
    async def get_llm_catalog(
        current_user: RequiredUser,
        ctx: PermissionContext = Depends(require_permission(read_perm)),
        config_type: str | None = Query(None, pattern="^(text|vision)$"),
        db: AsyncSession = Depends(get_db),
    ) -> DataResponse[list[LLMCatalogItemResponse]]:
        items = await list_llm_catalog_for_module(db, config_type=config_type)
        return DataResponse[list[LLMCatalogItemResponse]](data=items)

    @router.put(
        "/batch",
        response_model=DataResponse[ModuleSettingBatchResult],
        summary=f"批量更新{module_name}模块设置",
    )
    async def put_settings_batch(
        body: ModuleSettingBatchUpdateRequest,
        current_user: RequiredUser,
        ctx: PermissionContext = Depends(require_permission(update_perm)),
        db: AsyncSession = Depends(get_db),
    ) -> DataResponse[ModuleSettingBatchResult]:
        result = await batch_update_module_settings(
            db,
            module_code,
            body.items,
            updated_by=current_user.id,
        )
        return DataResponse[ModuleSettingBatchResult](data=result)

    @router.put(
        "/{key}",
        response_model=DataResponse[ModuleSettingItemResponse],
        summary=f"更新{module_name}单条模块设置",
    )
    async def put_setting_item(
        key: str,
        body: ModuleSettingUpdateRequest,
        current_user: RequiredUser,
        ctx: PermissionContext = Depends(require_permission(update_perm)),
        db: AsyncSession = Depends(get_db),
    ) -> DataResponse[ModuleSettingItemResponse]:
        item = await update_module_setting(
            db,
            module_code,
            key,
            value=body.value,
            clear_secret=body.clear_secret,
            updated_by=current_user.id,
        )
        return DataResponse[ModuleSettingItemResponse](data=item)

    return router
