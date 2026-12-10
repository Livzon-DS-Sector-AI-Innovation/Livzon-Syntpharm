"""原料入库自动化接口：台账查询与同步触发。

挂在 ``/api/v1/warehouse/inbound`` 下，权限码与 ``registry.py`` 的绑定一一对应。
"""

from __future__ import annotations

from datetime import date
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import NotFoundException
from app.core.jobs import submit_job
from app.core.response import build_response
from app.modules.warehouse.excel_sync import sync_excel_to_feishu
from app.modules.warehouse.inbound_sync import sync_inbound_from_feishu
from app.modules.warehouse.repository import WarehouseRepository
from app.modules.warehouse.schemas import (
    InboundRecordListApiResponse,
    InboundRecordResponse,
    InboundSyncLogApiResponse,
    InboundSyncLogListApiResponse,
    InboundSyncLogResponse,
    InboundSyncTriggerApiResponse,
    InboundSyncTriggerResponse,
    TankerInboundRecordResponse,
    TankerRecordListApiResponse,
)

router = APIRouter(prefix="/inbound", tags=["warehouse-inbound"])


# ── 入库台账 / 槽车溶剂台账 ───────────────────────────────────────────


@router.get(
    "/raw-materials",
    summary="常规原料入库台账",
    response_model=InboundRecordListApiResponse,
)
async def list_inbound_raw_materials(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:inbound:read")),
    keyword: str | None = None,
    batch_no: str | None = None,
    material_name: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    session: AsyncSession = Depends(get_db),
) -> Any:
    records, total = await WarehouseRepository(session).list_inbound_records(
        ctx=ctx,
        keyword=keyword,
        batch_no=batch_no,
        material_name=material_name,
        start_date=start_date,
        end_date=end_date,
        page=page,
        page_size=page_size,
    )
    data = [InboundRecordResponse.model_validate(item).model_dump(mode="json") for item in records]

    return build_response(data=data, meta={"total": total, "page": page, "page_size": page_size})


@router.get(
    "/tankers",
    summary="槽车溶剂台账",
    response_model=TankerRecordListApiResponse,
)
async def list_inbound_tankers(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:tanker:read")),
    keyword: str | None = None,
    batch_no: str | None = None,
    material_name: str | None = None,
    vehicle_no: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    session: AsyncSession = Depends(get_db),
) -> Any:
    records, total = await WarehouseRepository(session).list_tanker_records(
        ctx=ctx,
        keyword=keyword,
        batch_no=batch_no,
        material_name=material_name,
        vehicle_no=vehicle_no,
        start_date=start_date,
        end_date=end_date,
        page=page,
        page_size=page_size,
    )
    data = [TankerInboundRecordResponse.model_validate(item).model_dump(mode="json") for item in records]

    return build_response(data=data, meta={"total": total, "page": page, "page_size": page_size})


# ── 同步触发与日志 ────────────────────────────────────────────────────


@router.post(
    "/sync/excel-to-feishu",
    summary="手动触发请验表同步到飞书",
    response_model=InboundSyncTriggerApiResponse,
)
async def trigger_excel_to_feishu(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:inbound:submit")),
) -> Any:
    async def _runner(_job_id: UUID) -> dict[str, Any]:
        log_id = await sync_excel_to_feishu(trigger_type="manual")
        return {"log_id": str(log_id)}

    job_id = await submit_job("warehouse.excel-to-feishu-sync", _runner)
    data = InboundSyncTriggerResponse(job_id=job_id, direction="excel_to_feishu")

    return build_response(data=data.model_dump(mode="json"))


@router.post(
    "/sync/feishu-to-inbound",
    summary="手动触发飞书多维表同步到入库台账",
    response_model=InboundSyncTriggerApiResponse,
)
async def trigger_feishu_to_inbound(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:inbound:submit")),
) -> Any:
    async def _runner(_job_id: UUID) -> dict[str, Any]:
        log_id = await sync_inbound_from_feishu(trigger_type="manual")
        return {"log_id": str(log_id)}

    job_id = await submit_job("warehouse.feishu-to-inbound-sync", _runner)
    data = InboundSyncTriggerResponse(job_id=job_id, direction="feishu_to_inbound")

    return build_response(data=data.model_dump(mode="json"))


@router.get(
    "/sync/logs",
    summary="入库同步执行日志",
    response_model=InboundSyncLogListApiResponse,
)
async def list_inbound_sync_logs(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:inbound:read")),
    direction: str | None = None,
    limit: int = Query(default=20, ge=1, le=100),
    session: AsyncSession = Depends(get_db),
) -> Any:
    logs = await WarehouseRepository(session).list_sync_logs(direction=direction, limit=limit)
    data = [InboundSyncLogResponse.model_validate(item).model_dump(mode="json") for item in logs]

    return build_response(data=data)


@router.get(
    "/sync/logs/latest",
    summary="最近一次入库同步日志",
    response_model=InboundSyncLogApiResponse,
)
async def get_latest_inbound_sync_log(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:inbound:read")),
    direction: str | None = None,
    session: AsyncSession = Depends(get_db),
) -> Any:
    logs = await WarehouseRepository(session).list_sync_logs(direction=direction, limit=1)
    if not logs:
        raise NotFoundException("入库同步日志", direction or "all")
    data = InboundSyncLogResponse.model_validate(logs[0]).model_dump(mode="json")

    return build_response(data=data)
