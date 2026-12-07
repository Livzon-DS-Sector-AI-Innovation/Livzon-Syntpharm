from typing import Any
from uuid import UUID

from fastapi import Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.response import build_response
from app.modules.warehouse.inbound_api import router as inbound_router
from app.modules.warehouse.material_api import router as material_router
from app.modules.warehouse.schemas import (
    PackagingMaterialListResponse,
    PackagingMaterialResponse,
    ProductInventoryListResponse,
    ProductInventoryResponse,
    RawMaterialListResponse,
    RawMaterialResponse,
    TankerMaterialRuleApiResponse,
    TankerMaterialRuleListApiResponse,
    TankerMaterialRuleResponse,
    TankerMaterialRuleUpsert,
    WarehouseFeishuConfigApiResponse,
    WarehouseFeishuConfigUpsert,
    WarehouseFeishuConnectivityApiResponse,
    WarehouseFeishuRawRecordApiResponse,
    WarehouseFeishuTableBatchEnableApiResponse,
    WarehouseFeishuTableBatchEnablePayload,
    WarehouseFeishuTableEnableApiResponse,
    WarehouseFeishuTableEnablePayload,
    WarehouseFeishuTableListApiResponse,
    WarehouseFeishuTableResponse,
    WarehouseFeishuTableSyncApiResponse,
    WarehouseFeishuWsStatusApiResponse,
)
from app.modules.warehouse.service import WarehouseService
from app.modules.warehouse.tanker_rules import TankerRuleService
from app.shared.module_api import create_module_router
from app.shared.module_registry import MODULES_BY_CODE

router = create_module_router(MODULES_BY_CODE["warehouse"])
router.include_router(inbound_router)
router.include_router(material_router)


def get_warehouse_service(
    session: AsyncSession = Depends(get_db),
) -> WarehouseService:
    return WarehouseService(session)


@router.get(
    "/raw-materials",
    summary="原辅料库存列表",
    response_model=RawMaterialListResponse,
)
async def handler(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:raw-material:read")),
    service: WarehouseService = Depends(get_warehouse_service),
) -> Any:
    items = await service.list_raw_materials()

    data = [RawMaterialResponse.model_validate(item).model_dump(mode="json") for item in items]

    return build_response(data=data)


@router.get(  # type: ignore[no-redef]
    "/packaging-materials",
    summary="包材库存列表",
    response_model=PackagingMaterialListResponse,
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:packaging-material:read")),
    service: WarehouseService = Depends(get_warehouse_service),
) -> Any:
    items = await service.list_packaging_materials()

    data = [PackagingMaterialResponse.model_validate(item).model_dump(mode="json") for item in items]

    return build_response(data=data)


@router.get(  # type: ignore[no-redef]
    "/products",
    summary="成品库存列表",
    response_model=ProductInventoryListResponse,
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:product:read")),
    service: WarehouseService = Depends(get_warehouse_service),
) -> Any:
    items = await service.list_products()

    data = [ProductInventoryResponse.model_validate(item).model_dump(mode="json") for item in items]

    return build_response(data=data)


@router.get(  # type: ignore[no-redef]
    "/feishu-config",
    summary="获取仓储飞书配置",
    response_model=WarehouseFeishuConfigApiResponse,
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:feishu-config:read")),
    service: WarehouseService = Depends(get_warehouse_service),
) -> Any:
    data = await service.get_feishu_config_response()

    return build_response(data=data.model_dump(mode="json"))


@router.put(  # type: ignore[no-redef]
    "/feishu-config",
    summary="保存仓储飞书配置",
    response_model=WarehouseFeishuConfigApiResponse,
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    payload: WarehouseFeishuConfigUpsert,
    ctx: PermissionContext = Depends(require_permission("warehouse:feishu-config:update")),
    service: WarehouseService = Depends(get_warehouse_service),
) -> Any:
    data = await service.save_feishu_config(payload)

    return build_response(data=data.model_dump(mode="json"))


@router.post(  # type: ignore[no-redef]
    "/feishu-config/test",
    summary="测试仓储飞书连通性",
    response_model=WarehouseFeishuConnectivityApiResponse,
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:feishu-config:create")),
    payload: WarehouseFeishuConfigUpsert | None = None,
    service: WarehouseService = Depends(get_warehouse_service),
) -> Any:
    data = await service.test_feishu_connectivity(payload)

    return build_response(data=data.model_dump(mode="json"))


@router.get(  # type: ignore[no-redef]
    "/feishu/tables",
    summary="获取仓储飞书数据表目录",
    response_model=WarehouseFeishuTableListApiResponse,
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:feishu-table:read")),
    business_domain: str | None = None,
    keyword: str | None = None,
    enabled: bool | None = None,
    service: WarehouseService = Depends(get_warehouse_service),
) -> Any:
    items = await service.list_feishu_tables(
        business_domain=business_domain,
        keyword=keyword,
        enabled=enabled,
    )

    data = [WarehouseFeishuTableResponse.model_validate(item).model_dump(mode="json") for item in items]

    return build_response(data=data)


@router.post(  # type: ignore[no-redef]
    "/feishu/tables/refresh",
    summary="刷新仓储飞书数据表目录",
    response_model=WarehouseFeishuTableListApiResponse,
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:feishu-table:create")),
    service: WarehouseService = Depends(get_warehouse_service),
) -> Any:
    items = await service.refresh_feishu_tables()

    data = [WarehouseFeishuTableResponse.model_validate(item).model_dump(mode="json") for item in items]

    return build_response(data=data)


@router.post(  # type: ignore[no-redef]
    "/feishu/tables/enabled/batch",
    summary="批量启用或停用仓储飞书数据表同步",
    response_model=WarehouseFeishuTableBatchEnableApiResponse,
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    payload: WarehouseFeishuTableBatchEnablePayload,
    ctx: PermissionContext = Depends(require_permission("warehouse:feishu-table:update")),
    service: WarehouseService = Depends(get_warehouse_service),
) -> Any:
    items = await service.set_feishu_tables_enabled(
        payload.table_ids,
        payload.is_enabled,
    )

    data = [WarehouseFeishuTableResponse.model_validate(item).model_dump(mode="json") for item in items]

    return build_response(data=data)


@router.patch(  # type: ignore[no-redef]
    "/feishu/tables/{table_id}/enabled",
    summary="启用或停用仓储飞书数据表同步",
    response_model=WarehouseFeishuTableEnableApiResponse,
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    table_id: UUID,
    payload: WarehouseFeishuTableEnablePayload,
    ctx: PermissionContext = Depends(require_permission("warehouse:feishu-table:update")),
    service: WarehouseService = Depends(get_warehouse_service),
) -> Any:
    table = await service.set_feishu_table_enabled(table_id, payload.is_enabled)

    data = WarehouseFeishuTableResponse.model_validate(table).model_dump(mode="json")

    return build_response(data=data)


@router.post(  # type: ignore[no-redef]
    "/feishu/tables/{table_id}/sync",
    summary="同步仓储飞书数据表记录快照",
    response_model=WarehouseFeishuTableSyncApiResponse,
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    table_id: UUID,
    ctx: PermissionContext = Depends(require_permission("warehouse:feishu-table:submit")),
    service: WarehouseService = Depends(get_warehouse_service),
) -> Any:
    data = await service.sync_feishu_table(table_id)

    return build_response(data=data.model_dump(mode="json"))


@router.get(  # type: ignore[no-redef]
    "/feishu/tables/{table_id}/records",
    summary="读取仓储飞书数据表本地记录快照",
    response_model=WarehouseFeishuRawRecordApiResponse,
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    table_id: UUID,
    ctx: PermissionContext = Depends(require_permission("warehouse:feishu-record:read")),
    keyword: str | None = None,
    field: str | None = None,
    field_operator: str | None = Query(
        default=None,
        description="字段筛选条件：contains/eq/ne/gt/gte/lt/lte",
    ),
    field_value: str | None = Query(default=None, description="字段筛选值"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    service: WarehouseService = Depends(get_warehouse_service),
) -> Any:
    data = await service.get_feishu_table_records(
        table_id,
        keyword=keyword,
        field=field,
        field_operator=field_operator,
        field_value=field_value,
        page=page,
        page_size=page_size,
    )

    return build_response(data=data.model_dump(mode="json"))


@router.get(  # type: ignore[no-redef]
    "/feishu/domains/{business_domain}/records",
    summary="读取仓储业务域启用表本地记录快照",
    response_model=WarehouseFeishuRawRecordApiResponse,
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    business_domain: str,
    ctx: PermissionContext = Depends(require_permission("warehouse:feishu-record:read")),
    table_id: UUID | None = None,
    keyword: str | None = None,
    field: str | None = None,
    field_operator: str | None = Query(
        default=None,
        description="字段筛选条件：contains/eq/ne/gt/gte/lt/lte",
    ),
    field_value: str | None = Query(default=None, description="字段筛选值"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    service: WarehouseService = Depends(get_warehouse_service),
) -> Any:
    data = await service.get_feishu_domain_records(
        business_domain,
        table_id=table_id,
        keyword=keyword,
        field=field,
        field_operator=field_operator,
        field_value=field_value,
        page=page,
        page_size=page_size,
    )

    return build_response(data=data.model_dump(mode="json"))


@router.get(
    "/feishu/ws/status",
    summary="查询仓储飞书 WebSocket 状态",
    response_model=WarehouseFeishuWsStatusApiResponse,
)
async def get_feishu_ws_status(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:feishu-ws:read")),
) -> Any:

    from app.modules.warehouse.ws_client import get_ws_status

    return build_response(data=(await get_ws_status()).model_dump(mode="json"))


@router.post(
    "/feishu/ws/restart",
    summary="重启仓储飞书 WebSocket 长连接",
    response_model=WarehouseFeishuWsStatusApiResponse,
)
async def restart_feishu_ws(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:feishu-ws:submit")),
) -> Any:

    from app.modules.warehouse.ws_client import restart_ws_from_db

    return build_response(data=(await restart_ws_from_db()).model_dump(mode="json"))


def get_tanker_rule_service(
    session: AsyncSession = Depends(get_db),
) -> TankerRuleService:
    return TankerRuleService(session)


@router.get(
    "/inbound/tanker-rules",
    summary="槽车物料规则列表",
    response_model=TankerMaterialRuleListApiResponse,
)
async def list_tanker_rules(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:tanker-rule:read")),
    active_only: bool = Query(default=False, description="仅返回启用规则"),
    service: TankerRuleService = Depends(get_tanker_rule_service),
) -> Any:
    rules = await service.list_rules(active_only=active_only)
    data = [TankerMaterialRuleResponse.model_validate(rule).model_dump(mode="json") for rule in rules]

    return build_response(data=data)


@router.post(
    "/inbound/tanker-rules",
    summary="新增槽车物料规则",
    response_model=TankerMaterialRuleApiResponse,
)
async def create_tanker_rule(
    current_user: RequiredUser,
    payload: TankerMaterialRuleUpsert,
    ctx: PermissionContext = Depends(require_permission("warehouse:tanker-rule:create")),
    service: TankerRuleService = Depends(get_tanker_rule_service),
) -> Any:
    rule = await service.create_rule(payload)
    data = TankerMaterialRuleResponse.model_validate(rule).model_dump(mode="json")

    return build_response(data=data)


@router.put(
    "/inbound/tanker-rules/{rule_id}",
    summary="修改槽车物料规则",
    response_model=TankerMaterialRuleApiResponse,
)
async def update_tanker_rule(
    current_user: RequiredUser,
    rule_id: UUID,
    payload: TankerMaterialRuleUpsert,
    ctx: PermissionContext = Depends(require_permission("warehouse:tanker-rule:update")),
    service: TankerRuleService = Depends(get_tanker_rule_service),
) -> Any:
    rule = await service.update_rule(rule_id, payload)
    data = TankerMaterialRuleResponse.model_validate(rule).model_dump(mode="json")

    return build_response(data=data)


@router.delete(
    "/inbound/tanker-rules/{rule_id}",
    summary="删除槽车物料规则",
    response_model=TankerMaterialRuleApiResponse,
)
async def delete_tanker_rule(
    current_user: RequiredUser,
    rule_id: UUID,
    ctx: PermissionContext = Depends(require_permission("warehouse:tanker-rule:delete")),
    service: TankerRuleService = Depends(get_tanker_rule_service),
) -> Any:
    rule = await service.delete_rule(rule_id)
    data = TankerMaterialRuleResponse.model_validate(rule).model_dump(mode="json")

    return build_response(data=data)
