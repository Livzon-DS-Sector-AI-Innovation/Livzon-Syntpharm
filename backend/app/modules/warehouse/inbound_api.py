"""原料入库自动化接口：报告单识别、请验表写入、台账查询与同步触发。

挂在 ``/api/v1/warehouse/inbound`` 下，权限码与 ``registry.py`` 的绑定一一对应。
"""

from __future__ import annotations

import asyncio
from datetime import date
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import storage
from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import AppException, NotFoundException
from app.core.jobs import submit_job
from app.core.response import build_response
from app.modules.warehouse import excel_adapter, report_extraction
from app.modules.warehouse.excel_sync import sync_excel_to_feishu
from app.modules.warehouse.inbound_config import load_excel_config
from app.modules.warehouse.inbound_sync import sync_inbound_from_feishu
from app.modules.warehouse.repository import WarehouseRepository
from app.modules.warehouse.schemas import (
    ExcelWriteApiResponse,
    ExcelWriteRequest,
    ExcelWriteResultResponse,
    InboundRecordListApiResponse,
    InboundRecordResponse,
    InboundSyncLogApiResponse,
    InboundSyncLogListApiResponse,
    InboundSyncLogResponse,
    InboundSyncTriggerApiResponse,
    InboundSyncTriggerResponse,
    SupplierReportConfirmPayload,
    SupplierReportExtractionApiResponse,
    SupplierReportExtractionListApiResponse,
    SupplierReportExtractionResponse,
    TankerInboundRecordResponse,
    TankerRecordListApiResponse,
)

router = APIRouter(prefix="/inbound", tags=["warehouse-inbound"])


# ── 供应商报告单识别 ──────────────────────────────────────────────────


@router.post(
    "/reports/upload",
    summary="上传供应商报告单并启动识别",
    response_model=SupplierReportExtractionApiResponse,
)
async def upload_supplier_report(
    current_user: RequiredUser,
    file: UploadFile = File(..., description="供应商报告单（PDF/JPG/PNG/WEBP）"),
    ctx: PermissionContext = Depends(require_permission("warehouse:report-extract:create")),
    session: AsyncSession = Depends(get_db),
) -> Any:
    max_mb, _ = await report_extraction.load_report_limits()
    data = await file.read(max_mb * 1024 * 1024 + 1)
    record = await report_extraction.create_extraction(
        session,
        file_name=file.filename or "",
        data=data,
        content_type=file.content_type,
        created_by=current_user.id,
    )
    await session.commit()
    payload = SupplierReportExtractionResponse.model_validate(record).model_dump(mode="json")

    return build_response(data=payload)


@router.get(
    "/reports",
    summary="供应商报告单识别记录列表",
    response_model=SupplierReportExtractionListApiResponse,
)
async def list_supplier_reports(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:report-extract:read")),
    status: str | None = None,
    keyword: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    session: AsyncSession = Depends(get_db),
) -> Any:
    records, total = await report_extraction.list_extractions(
        session,
        status=status,
        keyword=keyword,
        page=page,
        page_size=page_size,
    )
    data = [SupplierReportExtractionResponse.model_validate(item).model_dump(mode="json") for item in records]

    return build_response(data=data, meta={"total": total, "page": page, "page_size": page_size})


@router.get(
    "/reports/{report_id}",
    summary="供应商报告单识别详情",
    response_model=SupplierReportExtractionApiResponse,
)
async def get_supplier_report(
    current_user: RequiredUser,
    report_id: UUID,
    ctx: PermissionContext = Depends(require_permission("warehouse:report-extract:read")),
    session: AsyncSession = Depends(get_db),
) -> Any:
    record = await report_extraction.get_extraction(session, report_id)
    data = SupplierReportExtractionResponse.model_validate(record).model_dump(mode="json")

    return build_response(data=data)


@router.get("/reports/{report_id}/file", summary="下载/预览供应商报告单原件")
async def download_supplier_report(
    current_user: RequiredUser,
    report_id: UUID,
    ctx: PermissionContext = Depends(require_permission("warehouse:report-extract:read")),
    session: AsyncSession = Depends(get_db),
) -> Response:
    record = await report_extraction.get_extraction(session, report_id)
    result = storage.get_object(report_extraction.MODULE, record.file_object_key)
    if result is None:
        raise NotFoundException("报告单原件", str(report_id))
    payload, content_type = result
    media_type = record.file_mime_type or content_type or "application/octet-stream"

    return Response(
        content=payload,
        media_type=media_type,
        headers={"Content-Disposition": f'inline; filename="{record.file_name}"'},
    )


@router.put(
    "/reports/{report_id}",
    summary="保存报告单人工校对结果",
    response_model=SupplierReportExtractionApiResponse,
)
async def confirm_supplier_report(
    current_user: RequiredUser,
    report_id: UUID,
    payload: SupplierReportConfirmPayload,
    ctx: PermissionContext = Depends(require_permission("warehouse:report-extract:update")),
    session: AsyncSession = Depends(get_db),
) -> Any:
    extraction_payload = report_extraction.SupplierReportExtractionPayload.model_validate(
        payload.model_dump(exclude_none=True)
    )
    record = await report_extraction.confirm_extraction(session, report_id, extraction_payload)
    await session.commit()
    data = SupplierReportExtractionResponse.model_validate(record).model_dump(mode="json")

    return build_response(data=data)


@router.post(
    "/reports/{report_id}/write-excel",
    summary="将校对结果写入内网 Excel 请验表",
    response_model=ExcelWriteApiResponse,
)
async def write_supplier_report_to_excel(
    current_user: RequiredUser,
    report_id: UUID,
    ctx: PermissionContext = Depends(require_permission("warehouse:report-extract:submit")),
    payload: ExcelWriteRequest | None = None,
    session: AsyncSession = Depends(get_db),
) -> Any:
    record = await report_extraction.get_extraction(session, report_id)
    if record.status not in (report_extraction.STATUS_CONFIRMED, report_extraction.STATUS_WRITTEN):
        raise AppException(message="请先完成人工校对再写入请验表")

    row_key = (payload.row_key if payload else None) or record.excel_row_ref
    if record.status == report_extraction.STATUS_WRITTEN and not row_key:
        raise AppException(message="该报告单已写入请验表，如需重写请提供行定位键")

    values = report_extraction.confirmed_values(record)
    values.setdefault("inbound_date", date.today())
    config = await load_excel_config()
    result = await asyncio.to_thread(
        excel_adapter.write_confirmed_values,
        config,
        values,
        row_key_value=row_key,
    )
    record = await report_extraction.mark_written_to_excel(session, report_id, row_ref=str(result.row_number))
    await session.commit()

    data = ExcelWriteResultResponse(
        row_number=result.row_number,
        updated_fields=result.updated_fields,
        skipped_fields=result.skipped_fields,
        backup_path=result.backup_path,
        extraction=SupplierReportExtractionResponse.model_validate(record),
    ).model_dump(mode="json")

    return build_response(data=data)


# ── 入库台账 / 槽车专用表 ─────────────────────────────────────────────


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
    summary="槽车专用管理表",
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
