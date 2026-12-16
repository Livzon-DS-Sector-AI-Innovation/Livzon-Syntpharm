# mypy: ignore-errors
"""Production API routes."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.modules.production.schemas import (
    BatchApiResponse,
    BatchCreate,
    BatchListApiResponse,
    BatchMaterialApiResponse,
    BatchMaterialCreate,
    BatchMaterialListApiResponse,
    BatchMaterialResponse,
    BatchMaterialUpdate,
    BatchResponse,
    BatchStatusUpdate,
    BatchUpdate,
    MessageApiResponse,
)
from app.modules.production.service import ProductionService

router = APIRouter()


# ============ Batch Routes ============


@router.get("/batches", response_model=BatchListApiResponse, summary="获取批次列表")
async def get(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:batches:read")),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    status: str | None = None,
    product_code: str | None = None,
    batch_no: str | None = None,
    exclude_cancelled: str | None = Query(None, description="是否排除已取消的批次，传入 'true' 或 'false'"),
    db: AsyncSession = Depends(get_db),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """获取批次列表"""

    service = ProductionService(db)

    skip = (page - 1) * page_size

    # 将字符串参数转换为布尔值

    exclude_cancelled_bool = exclude_cancelled is not None and exclude_cancelled.lower() == "true"

    batches, total = await service.get_batches(skip, page_size, status, product_code, batch_no, exclude_cancelled_bool)

    return BatchListApiResponse(
        data=[BatchResponse.model_validate(b) for b in batches],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@router.get("/batches/{batch_id}", response_model=BatchApiResponse, summary="获取批次详情")  # type: ignore[no-redef]
async def get(  # noqa: F811
    batch_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:batches:read")),
    db: AsyncSession = Depends(get_db),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """获取批次详情"""

    service = ProductionService(db)

    batch = await service.get_batch(batch_id)

    if not batch:
        return BatchApiResponse(code=404, message="批次不存在")

    return BatchApiResponse(data=BatchResponse.model_validate(batch))


@router.post("/batches", response_model=BatchApiResponse, summary="创建批次")
async def post(
    data: BatchCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:batches:create")),
    db: AsyncSession = Depends(get_db),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """创建批次"""

    service = ProductionService(db)

    batch = await service.create_batch(data)

    await db.commit()

    return BatchApiResponse(data=BatchResponse.model_validate(batch))


@router.put("/batches/{batch_id}", response_model=BatchApiResponse, summary="更新批次")
async def put(
    batch_id: uuid.UUID,
    data: BatchUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:batches:update")),
    db: AsyncSession = Depends(get_db),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """更新批次"""

    service = ProductionService(db)

    batch = await service.update_batch(batch_id, data)

    if not batch:
        return BatchApiResponse(code=404, message="批次不存在")

    await db.commit()

    return BatchApiResponse(data=BatchResponse.model_validate(batch))


@router.put("/batches/{batch_id}/status", response_model=BatchApiResponse, summary="更新批次状态")
async def handler(
    batch_id: uuid.UUID,
    data: BatchStatusUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:batches:update")),
    db: AsyncSession = Depends(get_db),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """更新批次状态"""

    service = ProductionService(db)

    try:
        batch = await service.update_batch_status(batch_id, data)

        if not batch:
            return BatchApiResponse(code=404, message="批次不存在")

        await db.commit()

        return BatchApiResponse(data=BatchResponse.model_validate(batch))

    except ValueError as e:
        return BatchApiResponse(code=400, message=str(e))


@router.delete("/batches/{batch_id}", response_model=MessageApiResponse, summary="删除批次")
async def delete(
    batch_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:batches:delete")),
    db: AsyncSession = Depends(get_db),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """删除批次"""

    service = ProductionService(db)

    result = await service.delete_batch(batch_id)

    if not result:
        return BatchApiResponse(code=404, message="批次不存在")

    await db.commit()

    return BatchApiResponse(message="删除成功")


# ============ BatchMaterial Routes ============


@router.get(  # type: ignore[no-redef]
    "/batches/{batch_id}/materials",
    response_model=BatchMaterialListApiResponse,
    summary="获取批次物料列表",
)
async def handler(  # noqa: F811
    batch_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:batches:read")),
    db: AsyncSession = Depends(get_db),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """获取批次物料列表"""

    service = ProductionService(db)

    materials = await service.get_batch_materials(batch_id)

    return BatchMaterialListApiResponse(data=[BatchMaterialResponse.model_validate(m) for m in materials])


@router.post(  # type: ignore[no-redef]
    "/batches/{batch_id}/materials", response_model=BatchMaterialApiResponse, summary="添加批次物料"
)
async def handler(  # noqa: F811
    batch_id: uuid.UUID,
    data: BatchMaterialCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:batches:create")),
    db: AsyncSession = Depends(get_db),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """添加批次物料"""

    service = ProductionService(db)

    material = await service.add_batch_material(batch_id, data.model_dump())

    await db.commit()

    return BatchMaterialApiResponse(data=BatchMaterialResponse.model_validate(material))


@router.put(  # type: ignore[no-redef]
    "/materials/{material_id}", response_model=BatchMaterialApiResponse, summary="更新批次物料"
)
async def handler(  # noqa: F811
    material_id: uuid.UUID,
    data: BatchMaterialUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:materials:update")),
    db: AsyncSession = Depends(get_db),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """更新批次物料"""

    service = ProductionService(db)

    update_data = {k: v for k, v in data.model_dump().items() if v is not None}

    material = await service.update_batch_material(material_id, update_data)

    if not material:
        return BatchMaterialApiResponse(code=404, message="物料不存在")

    await db.commit()

    return BatchMaterialApiResponse(data=BatchMaterialResponse.model_validate(material))


@router.delete(  # type: ignore[no-redef]
    "/materials/{material_id}", response_model=MessageApiResponse, summary="删除批次物料"
)
async def handler(  # noqa: F811
    material_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:materials:delete")),
    db: AsyncSession = Depends(get_db),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """删除批次物料"""

    service = ProductionService(db)

    result = await service.delete_batch_material(material_id)

    if not result:
        return BatchMaterialApiResponse(code=404, message="物料不存在")

    await db.commit()

    return BatchMaterialApiResponse(message="删除成功")


# ============ 压差统计路由 ============

from app.modules.production.pressure import router as pressure_router  # noqa: E402

router.include_router(pressure_router, tags=["压差统计"])
