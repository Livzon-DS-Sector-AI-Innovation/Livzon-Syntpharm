"""生产计划主数据接口（M0）。

挂在 ``/api/v1/production`` 下，覆盖车间 / 工序 / 车间可用工序 / 工序链 /
产品档案 / 客户 / 业务员 / 批量与日批上限 8 组 CRUD。
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.modules.production.master_data.schemas import (
    CustomerCatalogResponse,
    CustomerCatalogUpsert,
    PlanStepLinkResponse,
    PlanStepLinkUpsert,
    PlanStepResponse,
    PlanStepUpsert,
    PlanWorkshopResponse,
    PlanWorkshopStepResponse,
    PlanWorkshopStepUpsert,
    PlanWorkshopUpsert,
    ProductCatalogResponse,
    ProductCatalogUpsert,
    SalespersonResponse,
    SalespersonUpsert,
    StepBatchSizeResponse,
    StepBatchSizeUpsert,
)
from app.modules.production.master_data.service import MasterDataService
from app.shared.schemas import DataResponse

router = APIRouter()


def _meta(page: int, page_size: int, total: int) -> dict[str, int]:
    return {"page": page, "page_size": page_size, "total": total}


# ── 车间 ────────────────────────────────────────────────────────────────


@router.get("/plan-workshops", summary="车间列表")
async def list_plan_workshops(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:workshops:read")),
    keyword: str | None = None,
    block: str | None = None,
    is_active: bool | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[PlanWorkshopResponse]]:
    service = MasterDataService(db)
    rows, total = await service.list_workshops(
        keyword=keyword,
        block=block,
        is_active=is_active,
        page=page,
        page_size=page_size,
    )
    data = [PlanWorkshopResponse.model_validate(row) for row in rows]
    return DataResponse[list[PlanWorkshopResponse]](data=data, meta=_meta(page, page_size, total))


@router.get("/plan-workshops/{workshop_id}", summary="车间详情")
async def get_plan_workshop(
    workshop_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:workshops:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanWorkshopResponse]:
    service = MasterDataService(db)
    workshop = await service.get_workshop_or_404(workshop_id)
    return DataResponse[PlanWorkshopResponse](data=PlanWorkshopResponse.model_validate(workshop))


@router.post("/plan-workshops", summary="新增车间")
async def create_plan_workshop(
    payload: PlanWorkshopUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:workshops:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanWorkshopResponse]:
    service = MasterDataService(db)
    workshop = await service.create_workshop(payload)
    return DataResponse[PlanWorkshopResponse](data=PlanWorkshopResponse.model_validate(workshop))


@router.put("/plan-workshops/{workshop_id}", summary="修改车间")
async def update_plan_workshop(
    workshop_id: uuid.UUID,
    payload: PlanWorkshopUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:workshops:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanWorkshopResponse]:
    service = MasterDataService(db)
    workshop = await service.update_workshop(workshop_id, payload)
    return DataResponse[PlanWorkshopResponse](data=PlanWorkshopResponse.model_validate(workshop))


@router.delete("/plan-workshops/{workshop_id}", summary="删除车间（软删除）")
async def delete_plan_workshop(
    workshop_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:workshops:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanWorkshopResponse]:
    service = MasterDataService(db)
    workshop = await service.delete_workshop(workshop_id)
    return DataResponse[PlanWorkshopResponse](data=PlanWorkshopResponse.model_validate(workshop))


# ── 工序 ────────────────────────────────────────────────────────────────


@router.get("/plan-steps", summary="工序列表")
async def list_plan_steps(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-steps:read")),
    keyword: str | None = None,
    product_id: uuid.UUID | None = None,
    step_type: str | None = None,
    is_active: bool | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[PlanStepResponse]]:
    service = MasterDataService(db)
    rows, total = await service.list_steps(
        keyword=keyword,
        product_id=product_id,
        step_type=step_type,
        is_active=is_active,
        page=page,
        page_size=page_size,
    )
    data = [PlanStepResponse.model_validate(row) for row in rows]
    return DataResponse[list[PlanStepResponse]](data=data, meta=_meta(page, page_size, total))


@router.get("/plan-steps/{step_id}", summary="工序详情")
async def get_plan_step(
    step_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-steps:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanStepResponse]:
    service = MasterDataService(db)
    step = await service.get_step_or_404(step_id)
    return DataResponse[PlanStepResponse](data=PlanStepResponse.model_validate(step))


@router.post("/plan-steps", summary="新增工序")
async def create_plan_step(
    payload: PlanStepUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-steps:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanStepResponse]:
    service = MasterDataService(db)
    step = await service.create_step(payload)
    return DataResponse[PlanStepResponse](data=PlanStepResponse.model_validate(step))


@router.put("/plan-steps/{step_id}", summary="修改工序")
async def update_plan_step(
    step_id: uuid.UUID,
    payload: PlanStepUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-steps:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanStepResponse]:
    service = MasterDataService(db)
    step = await service.update_step(step_id, payload)
    return DataResponse[PlanStepResponse](data=PlanStepResponse.model_validate(step))


@router.delete("/plan-steps/{step_id}", summary="删除工序（软删除）")
async def delete_plan_step(
    step_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-steps:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanStepResponse]:
    service = MasterDataService(db)
    step = await service.delete_step(step_id)
    return DataResponse[PlanStepResponse](data=PlanStepResponse.model_validate(step))


# ── 车间可用工序 ────────────────────────────────────────────────────────


@router.get("/plan-workshop-steps", summary="车间可用工序列表")
async def list_plan_workshop_steps(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:workshop-steps:read")),
    workshop_id: uuid.UUID | None = None,
    step_id: uuid.UUID | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[PlanWorkshopStepResponse]]:
    service = MasterDataService(db)
    rows, total = await service.list_workshop_steps(
        workshop_id=workshop_id,
        step_id=step_id,
        page=page,
        page_size=page_size,
    )
    data = [PlanWorkshopStepResponse.model_validate(row) for row in rows]
    return DataResponse[list[PlanWorkshopStepResponse]](data=data, meta=_meta(page, page_size, total))


@router.post("/plan-workshop-steps", summary="新增车间可用工序")
async def create_plan_workshop_step(
    payload: PlanWorkshopStepUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:workshop-steps:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanWorkshopStepResponse]:
    service = MasterDataService(db)
    link = await service.create_workshop_step(payload)
    return DataResponse[PlanWorkshopStepResponse](data=PlanWorkshopStepResponse.model_validate(link))


@router.delete("/plan-workshop-steps/{link_id}", summary="删除车间可用工序（软删除）")
async def delete_plan_workshop_step(
    link_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:workshop-steps:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanWorkshopStepResponse]:
    service = MasterDataService(db)
    link = await service.delete_workshop_step(link_id)
    return DataResponse[PlanWorkshopStepResponse](data=PlanWorkshopStepResponse.model_validate(link))


# ── 工序链 ──────────────────────────────────────────────────────────────


@router.get("/plan-step-links", summary="工序链列表")
async def list_plan_step_links(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:step-links:read")),
    upstream_step_id: uuid.UUID | None = None,
    downstream_step_id: uuid.UUID | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[PlanStepLinkResponse]]:
    service = MasterDataService(db)
    rows, total = await service.list_step_links(
        upstream_step_id=upstream_step_id,
        downstream_step_id=downstream_step_id,
        page=page,
        page_size=page_size,
    )
    data = [PlanStepLinkResponse.model_validate(row) for row in rows]
    return DataResponse[list[PlanStepLinkResponse]](data=data, meta=_meta(page, page_size, total))


@router.post("/plan-step-links", summary="新增工序链")
async def create_plan_step_link(
    payload: PlanStepLinkUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:step-links:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanStepLinkResponse]:
    service = MasterDataService(db)
    link = await service.create_step_link(payload)
    return DataResponse[PlanStepLinkResponse](data=PlanStepLinkResponse.model_validate(link))


@router.put("/plan-step-links/{link_id}", summary="修改工序链")
async def update_plan_step_link(
    link_id: uuid.UUID,
    payload: PlanStepLinkUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:step-links:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanStepLinkResponse]:
    service = MasterDataService(db)
    link = await service.update_step_link(link_id, payload)
    return DataResponse[PlanStepLinkResponse](data=PlanStepLinkResponse.model_validate(link))


@router.delete("/plan-step-links/{link_id}", summary="删除工序链（软删除）")
async def delete_plan_step_link(
    link_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:step-links:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanStepLinkResponse]:
    service = MasterDataService(db)
    link = await service.delete_step_link(link_id)
    return DataResponse[PlanStepLinkResponse](data=PlanStepLinkResponse.model_validate(link))


# ── 产品档案 ────────────────────────────────────────────────────────────


@router.get("/product-catalog", summary="产品档案列表")
async def list_product_catalog(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-catalog:read")),
    keyword: str | None = None,
    standard: str | None = None,
    product_type: str | None = None,
    block: str | None = None,
    is_active: bool | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[ProductCatalogResponse]]:
    service = MasterDataService(db)
    rows, total = await service.list_products(
        keyword=keyword,
        standard=standard,
        product_type=product_type,
        block=block,
        is_active=is_active,
        page=page,
        page_size=page_size,
    )
    data = [ProductCatalogResponse.model_validate(row) for row in rows]
    return DataResponse[list[ProductCatalogResponse]](data=data, meta=_meta(page, page_size, total))


@router.get("/product-catalog/{product_id}", summary="产品档案详情")
async def get_product_catalog(
    product_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-catalog:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ProductCatalogResponse]:
    service = MasterDataService(db)
    product = await service.get_product_or_404(product_id)
    return DataResponse[ProductCatalogResponse](data=ProductCatalogResponse.model_validate(product))


@router.post("/product-catalog", summary="新增产品档案")
async def create_product_catalog(
    payload: ProductCatalogUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-catalog:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ProductCatalogResponse]:
    service = MasterDataService(db)
    product = await service.create_product(payload)
    return DataResponse[ProductCatalogResponse](data=ProductCatalogResponse.model_validate(product))


@router.put("/product-catalog/{product_id}", summary="修改产品档案")
async def update_product_catalog(
    product_id: uuid.UUID,
    payload: ProductCatalogUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-catalog:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ProductCatalogResponse]:
    service = MasterDataService(db)
    product = await service.update_product(product_id, payload)
    return DataResponse[ProductCatalogResponse](data=ProductCatalogResponse.model_validate(product))


@router.delete("/product-catalog/{product_id}", summary="删除产品档案（软删除）")
async def delete_product_catalog(
    product_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-catalog:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ProductCatalogResponse]:
    service = MasterDataService(db)
    product = await service.delete_product(product_id)
    return DataResponse[ProductCatalogResponse](data=ProductCatalogResponse.model_validate(product))


# ── 客户 ────────────────────────────────────────────────────────────────


@router.get("/customers", summary="客户列表")
async def list_customers(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:customers:read")),
    keyword: str | None = None,
    customer_type: str | None = None,
    is_active: bool | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[CustomerCatalogResponse]]:
    service = MasterDataService(db)
    rows, total = await service.list_customers(
        keyword=keyword,
        customer_type=customer_type,
        is_active=is_active,
        page=page,
        page_size=page_size,
    )
    data = [CustomerCatalogResponse.model_validate(row) for row in rows]
    return DataResponse[list[CustomerCatalogResponse]](data=data, meta=_meta(page, page_size, total))


@router.get("/customers/{customer_id}", summary="客户详情")
async def get_customer(
    customer_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:customers:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[CustomerCatalogResponse]:
    service = MasterDataService(db)
    customer = await service.get_customer_or_404(customer_id)
    return DataResponse[CustomerCatalogResponse](data=CustomerCatalogResponse.model_validate(customer))


@router.post("/customers", summary="新增客户")
async def create_customer(
    payload: CustomerCatalogUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:customers:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[CustomerCatalogResponse]:
    service = MasterDataService(db)
    customer = await service.create_customer(payload)
    return DataResponse[CustomerCatalogResponse](data=CustomerCatalogResponse.model_validate(customer))


@router.put("/customers/{customer_id}", summary="修改客户")
async def update_customer(
    customer_id: uuid.UUID,
    payload: CustomerCatalogUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:customers:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[CustomerCatalogResponse]:
    service = MasterDataService(db)
    customer = await service.update_customer(customer_id, payload)
    return DataResponse[CustomerCatalogResponse](data=CustomerCatalogResponse.model_validate(customer))


@router.delete("/customers/{customer_id}", summary="删除客户（软删除）")
async def delete_customer(
    customer_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:customers:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[CustomerCatalogResponse]:
    service = MasterDataService(db)
    customer = await service.delete_customer(customer_id)
    return DataResponse[CustomerCatalogResponse](data=CustomerCatalogResponse.model_validate(customer))


# ── 业务员 ──────────────────────────────────────────────────────────────


@router.get("/salespeople", summary="业务员列表")
async def list_salespeople(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:salespeople:read")),
    keyword: str | None = None,
    is_external: bool | None = None,
    is_active: bool | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[SalespersonResponse]]:
    service = MasterDataService(db)
    rows, total = await service.list_salespeople(
        keyword=keyword,
        is_external=is_external,
        is_active=is_active,
        page=page,
        page_size=page_size,
    )
    data = [SalespersonResponse.model_validate(row) for row in rows]
    return DataResponse[list[SalespersonResponse]](data=data, meta=_meta(page, page_size, total))


@router.get("/salespeople/{salesperson_id}", summary="业务员详情")
async def get_salesperson(
    salesperson_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:salespeople:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalespersonResponse]:
    service = MasterDataService(db)
    salesperson = await service.get_salesperson_or_404(salesperson_id)
    return DataResponse[SalespersonResponse](data=SalespersonResponse.model_validate(salesperson))


@router.post("/salespeople", summary="新增业务员")
async def create_salesperson(
    payload: SalespersonUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:salespeople:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalespersonResponse]:
    service = MasterDataService(db)
    salesperson = await service.create_salesperson(payload)
    return DataResponse[SalespersonResponse](data=SalespersonResponse.model_validate(salesperson))


@router.put("/salespeople/{salesperson_id}", summary="修改业务员")
async def update_salesperson(
    salesperson_id: uuid.UUID,
    payload: SalespersonUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:salespeople:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalespersonResponse]:
    service = MasterDataService(db)
    salesperson = await service.update_salesperson(salesperson_id, payload)
    return DataResponse[SalespersonResponse](data=SalespersonResponse.model_validate(salesperson))


@router.delete("/salespeople/{salesperson_id}", summary="删除业务员（软删除）")
async def delete_salesperson(
    salesperson_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:salespeople:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalespersonResponse]:
    service = MasterDataService(db)
    salesperson = await service.delete_salesperson(salesperson_id)
    return DataResponse[SalespersonResponse](data=SalespersonResponse.model_validate(salesperson))


# ── 批量与日批上限 ──────────────────────────────────────────────────────


@router.get("/batch-sizes", summary="批量与日批上限列表")
async def list_batch_sizes(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:batch-sizes:read")),
    workshop_id: uuid.UUID | None = None,
    step_id: uuid.UUID | None = None,
    status: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[StepBatchSizeResponse]]:
    service = MasterDataService(db)
    rows, total = await service.list_batch_sizes(
        workshop_id=workshop_id,
        step_id=step_id,
        status=status,
        page=page,
        page_size=page_size,
    )
    data = [StepBatchSizeResponse.model_validate(row) for row in rows]
    return DataResponse[list[StepBatchSizeResponse]](data=data, meta=_meta(page, page_size, total))


@router.get("/batch-sizes/{batch_size_id}", summary="批量配置详情")
async def get_batch_size(
    batch_size_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:batch-sizes:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[StepBatchSizeResponse]:
    service = MasterDataService(db)
    item = await service.get_batch_size_or_404(batch_size_id)
    return DataResponse[StepBatchSizeResponse](data=StepBatchSizeResponse.model_validate(item))


@router.post("/batch-sizes", summary="新增批量配置")
async def create_batch_size(
    payload: StepBatchSizeUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:batch-sizes:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[StepBatchSizeResponse]:
    service = MasterDataService(db)
    item = await service.create_batch_size(payload, actor=current_user)
    return DataResponse[StepBatchSizeResponse](data=StepBatchSizeResponse.model_validate(item))


@router.put("/batch-sizes/{batch_size_id}", summary="修改批量配置")
async def update_batch_size(
    batch_size_id: uuid.UUID,
    payload: StepBatchSizeUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:batch-sizes:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[StepBatchSizeResponse]:
    service = MasterDataService(db)
    item = await service.update_batch_size(batch_size_id, payload, actor=current_user)
    return DataResponse[StepBatchSizeResponse](data=StepBatchSizeResponse.model_validate(item))


@router.delete("/batch-sizes/{batch_size_id}", summary="删除批量配置（软删除）")
async def delete_batch_size(
    batch_size_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:batch-sizes:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[StepBatchSizeResponse]:
    service = MasterDataService(db)
    item = await service.delete_batch_size(batch_size_id)
    return DataResponse[StepBatchSizeResponse](data=StepBatchSizeResponse.model_validate(item))
