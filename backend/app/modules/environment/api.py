"""Environment module FastAPI routes (/api/v1/environment)."""

from __future__ import annotations

from datetime import date
from typing import Literal
from urllib.parse import quote
from uuid import UUID

from fastapi import Depends, File, Form, Query, Response, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.exceptions import BadRequestException
from app.core.response import ApiResponse, build_response, paginated_response
from app.modules.environment.schemas import (
    ActionMessageData,
    ActionMessageResponse,
    ActivatedCarbonCreate,
    ActivatedCarbonHistoryListResponse,
    ActivatedCarbonListResponse,
    ActivatedCarbonReplaceRequest,
    ActivatedCarbonResponse,
    ActivatedCarbonUpdate,
    BatchConfirmRequest,
    BatchConfirmResponse,
    CarbonReminderRunResponse,
    DictionaryAliasCreate,
    DictionaryAliasListResponse,
    DictionaryAliasResponse,
    DictionaryAliasUpdate,
    EnvironmentFilterMeta,
    EnvironmentFilterMetaResponse,
    EnvironmentOverviewResponse,
    HazardousWasteCreate,
    HazardousWasteListResponse,
    HazardousWasteResponse,
    HazardousWasteUpdate,
    LdarRecordListResponse,
    LdarRecordResponse,
    LdarRecordUpdate,
    MonitoringPlanMatrixResponse,
    MonitoringPlanUploadResponse,
    MonitoringRecordListResponse,
    MonitoringRecordResponse,
    MonitoringRecordUpdate,
    NmhcSummaryResponse,
    ReportBatchListResponse,
    ReportBatchResponse,
    VoidRequest,
    WasteSyncStatusResponse,
    WasteSyncTriggerResponse,
)
from app.modules.environment.service import EnvironmentService
from app.platform.permission.deps import require_permission
from app.platform.permission.repository import GrantRepository
from app.platform.permission.service.authorization import PermissionContext
from app.platform.permission.service.management import effective_permission_codes
from app.shared.module_api import create_module_router
from app.shared.module_registry import MODULES_BY_CODE
from app.shared.module_settings import get_platform_int_setting

router = create_module_router(MODULES_BY_CODE["environment"])

_EXCEL_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _excel_response(content: bytes, filename: str) -> Response:
    encoded = quote(filename)
    return Response(
        content=content,
        media_type=_EXCEL_MIME,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{encoded}"},
    )


def _pdf_response(content: bytes, filename: str, content_type: str = "application/pdf") -> Response:
    encoded = quote(filename)
    return Response(
        content=content,
        media_type=content_type,
        headers={"Content-Disposition": f"inline; filename*=UTF-8''{encoded}"},
    )


# ── 概览 ──────────────────────────────────────────────────────────────────────


@router.get("/overview", response_model=EnvironmentOverviewResponse)
async def get_environment_overview(
    ctx: PermissionContext = Depends(require_permission("environment:overview:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    perms = await effective_permission_codes(db, ctx.user)
    waste_ctx: PermissionContext | None = ctx if ctx.is_superuser else None
    carbon_ctx: PermissionContext | None = ctx if ctx.is_superuser else None
    if not ctx.is_superuser:
        grant_repo = GrantRepository()
        waste_grants = await grant_repo.get_grants_for_permission(db, ctx.user.id, "environment:hazardous-waste:read")
        carbon_grants = await grant_repo.get_grants_for_permission(db, ctx.user.id, "environment:activated-carbon:read")
        waste_ctx = PermissionContext(
            user=ctx.user,
            permission_code="environment:hazardous-waste:read",
            grants=waste_grants,
            is_superuser=False,
            degraded=ctx.degraded,
        )
        carbon_ctx = PermissionContext(
            user=ctx.user,
            permission_code="environment:activated-carbon:read",
            grants=carbon_grants,
            is_superuser=False,
            degraded=ctx.degraded,
        )
    data = await EnvironmentService(db).get_overview(
        user_perms=perms,
        is_superuser=ctx.is_superuser,
        waste_ctx=waste_ctx,
        carbon_ctx=carbon_ctx,
    )
    return build_response(data=data)


# ── 报告上传批次与原件（废气 / 废水 / LDAR 共用）──────────────────────────────


async def _read_upload_files(files: list[UploadFile]) -> list[tuple[str, str | None, bytes]]:
    max_mb = await get_platform_int_setting("system", "MAX_UPLOAD_SIZE_MB", default=50)
    max_bytes = max_mb * 1024 * 1024
    result: list[tuple[str, str | None, bytes]] = []
    for f in files:
        content = await f.read()
        if len(content) > max_bytes:
            raise BadRequestException(f"文件 {f.filename or '未命名'} 超过 {max_mb}MB 限制")
        result.append((f.filename or "report.pdf", f.content_type, content))
    return result


@router.get("/reports/batches", response_model=ReportBatchListResponse)
async def list_report_batches(
    report_type: Literal["gas", "water", "ldar"] | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _ctx: PermissionContext = Depends(require_permission("environment:overview:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    items, total = await EnvironmentService(db).list_batches(report_type=report_type, page=page, page_size=page_size)
    return paginated_response(items, page=page, page_size=page_size, total=total)


@router.get("/reports/batches/{batch_id}", response_model=ReportBatchResponse)
async def get_report_batch(
    batch_id: UUID,
    _ctx: PermissionContext = Depends(require_permission("environment:overview:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).get_batch_item(batch_id)
    return build_response(data=data)


@router.post("/reports/documents/{doc_id}/retry", response_model=ReportBatchResponse)
async def retry_report_document(
    doc_id: UUID,
    ctx: PermissionContext = Depends(require_permission("environment:gas:upload")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).retry_document_parse(doc_id, operator_id=ctx.user.id)
    return build_response(data=data, message="已重新提交识别任务")


@router.get("/reports/documents/{doc_id}/file")
async def download_report_document_file(
    doc_id: UUID,
    _ctx: PermissionContext = Depends(require_permission("environment:overview:read")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    content, content_type, filename = await EnvironmentService(db).get_document_file(doc_id)
    return _pdf_response(content, filename, content_type)


# ── 废气排放口检测台账 & 非甲烷总烃汇总 ────────────────────────────────────────


@router.post("/gas/upload", response_model=ReportBatchResponse)
async def upload_gas_reports(
    files: list[UploadFile] = File(...),
    ctx: PermissionContext = Depends(require_permission("environment:gas:upload")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    payload = await _read_upload_files(files)
    data = await EnvironmentService(db).create_report_batch(report_type="gas", files=payload, operator_id=ctx.user.id)
    return build_response(data=data, message="已提交废气报告批量识别任务")


@router.get("/gas/records", response_model=MonitoringRecordListResponse)
async def list_gas_records(
    status: str | None = Query(None),
    outlet_name: str | None = Query(None),
    item_name: str | None = Query(None),
    year: int | None = Query(None),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    keyword: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    _ctx: PermissionContext = Depends(require_permission("environment:gas:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    items, total = await EnvironmentService(db).list_monitoring_records(
        "gas",
        status=status,
        outlet_name=outlet_name,
        item_name=item_name,
        year=year,
        start_date=start_date,
        end_date=end_date,
        keyword=keyword,
        page=page,
        page_size=page_size,
    )
    return paginated_response(items, page=page, page_size=page_size, total=total)


@router.get("/gas/filter-meta", response_model=EnvironmentFilterMetaResponse)
async def get_gas_filter_meta(
    _ctx: PermissionContext = Depends(require_permission("environment:gas:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    outlets, items, years = await EnvironmentService(db).repo.get_monitoring_filter_meta("gas")
    return build_response(data=EnvironmentFilterMeta(outlets=outlets, items=items, years=years))


@router.put("/gas/records/{record_id}", response_model=MonitoringRecordResponse)
async def update_gas_record(
    record_id: UUID,
    payload: MonitoringRecordUpdate,
    ctx: PermissionContext = Depends(require_permission("environment:gas:review")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).update_monitoring_record("gas", record_id, payload, operator_id=ctx.user.id)
    return build_response(data=data, message="已保存修改")


@router.post("/gas/records/{record_id}/confirm", response_model=MonitoringRecordResponse)
async def confirm_gas_record(
    record_id: UUID,
    ctx: PermissionContext = Depends(require_permission("environment:gas:review")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).confirm_monitoring_record("gas", record_id, operator_id=ctx.user.id)
    return build_response(data=data, message="已确认入台账")


@router.post("/gas/records/batch-confirm", response_model=BatchConfirmResponse)
async def batch_confirm_gas_records(
    payload: BatchConfirmRequest,
    ctx: PermissionContext = Depends(require_permission("environment:gas:review")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).batch_confirm_monitoring_records("gas", payload.ids, operator_id=ctx.user.id)
    return build_response(data=data, message=f"已入账 {len(data.confirmed_ids)} 条")


@router.post("/gas/records/{record_id}/void", response_model=MonitoringRecordResponse)
async def void_gas_record(
    record_id: UUID,
    payload: VoidRequest,
    ctx: PermissionContext = Depends(require_permission("environment:gas:void")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).void_monitoring_record(
        "gas", record_id, void_reason=payload.void_reason, operator=ctx.user
    )
    return build_response(data=data, message="记录已作废")


@router.get("/gas/export")
async def export_gas_records(
    status: str | None = Query(None),
    outlet_name: str | None = Query(None),
    item_name: str | None = Query(None),
    year: int | None = Query(None),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    keyword: str | None = Query(None),
    _ctx: PermissionContext = Depends(require_permission("environment:gas:export")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    content = await EnvironmentService(db).export_monitoring_excel(
        "gas",
        status=status,
        outlet_name=outlet_name,
        item_name=item_name,
        year=year,
        start_date=start_date,
        end_date=end_date,
        keyword=keyword,
    )
    return _excel_response(content, "废气检测台账.xlsx")


@router.get("/gas/nmhc-summary", response_model=NmhcSummaryResponse)
async def get_nmhc_summary(
    year: int | None = Query(None),
    outlet_name: str | None = Query(None),
    _ctx: PermissionContext = Depends(require_permission("environment:gas:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).get_nmhc_summary(year=year, outlet_name=outlet_name)
    return build_response(data=data)


# ── 废水检测台账 ──────────────────────────────────────────────────────────────


@router.post("/water/upload", response_model=ReportBatchResponse)
async def upload_water_reports(
    files: list[UploadFile] = File(...),
    ctx: PermissionContext = Depends(require_permission("environment:water:upload")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    payload = await _read_upload_files(files)
    data = await EnvironmentService(db).create_report_batch(report_type="water", files=payload, operator_id=ctx.user.id)
    return build_response(data=data, message="已提交废水报告批量识别任务")


@router.get("/water/records", response_model=MonitoringRecordListResponse)
async def list_water_records(
    status: str | None = Query(None),
    outlet_name: str | None = Query(None),
    item_name: str | None = Query(None),
    year: int | None = Query(None),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    keyword: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    _ctx: PermissionContext = Depends(require_permission("environment:water:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    items, total = await EnvironmentService(db).list_monitoring_records(
        "water",
        status=status,
        outlet_name=outlet_name,
        item_name=item_name,
        year=year,
        start_date=start_date,
        end_date=end_date,
        keyword=keyword,
        page=page,
        page_size=page_size,
    )
    return paginated_response(items, page=page, page_size=page_size, total=total)


@router.get("/water/filter-meta", response_model=EnvironmentFilterMetaResponse)
async def get_water_filter_meta(
    _ctx: PermissionContext = Depends(require_permission("environment:water:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    outlets, items, years = await EnvironmentService(db).repo.get_monitoring_filter_meta("water")
    return build_response(data=EnvironmentFilterMeta(outlets=outlets, items=items, years=years))


@router.put("/water/records/{record_id}", response_model=MonitoringRecordResponse)
async def update_water_record(
    record_id: UUID,
    payload: MonitoringRecordUpdate,
    ctx: PermissionContext = Depends(require_permission("environment:water:review")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).update_monitoring_record("water", record_id, payload, operator_id=ctx.user.id)
    return build_response(data=data, message="已保存修改")


@router.post("/water/records/{record_id}/confirm", response_model=MonitoringRecordResponse)
async def confirm_water_record(
    record_id: UUID,
    ctx: PermissionContext = Depends(require_permission("environment:water:review")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).confirm_monitoring_record("water", record_id, operator_id=ctx.user.id)
    return build_response(data=data, message="已确认入台账")


@router.post("/water/records/batch-confirm", response_model=BatchConfirmResponse)
async def batch_confirm_water_records(
    payload: BatchConfirmRequest,
    ctx: PermissionContext = Depends(require_permission("environment:water:review")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).batch_confirm_monitoring_records("water", payload.ids, operator_id=ctx.user.id)
    return build_response(data=data, message=f"已入账 {len(data.confirmed_ids)} 条")


@router.post("/water/records/{record_id}/void", response_model=MonitoringRecordResponse)
async def void_water_record(
    record_id: UUID,
    payload: VoidRequest,
    ctx: PermissionContext = Depends(require_permission("environment:water:void")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).void_monitoring_record(
        "water", record_id, void_reason=payload.void_reason, operator=ctx.user
    )
    return build_response(data=data, message="记录已作废")


@router.get("/water/export")
async def export_water_records(
    status: str | None = Query(None),
    outlet_name: str | None = Query(None),
    item_name: str | None = Query(None),
    year: int | None = Query(None),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    keyword: str | None = Query(None),
    _ctx: PermissionContext = Depends(require_permission("environment:water:export")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    content = await EnvironmentService(db).export_monitoring_excel(
        "water",
        status=status,
        outlet_name=outlet_name,
        item_name=item_name,
        year=year,
        start_date=start_date,
        end_date=end_date,
        keyword=keyword,
    )
    return _excel_response(content, "废水检测台账.xlsx")


# ── LDAR 季度检测台账 ─────────────────────────────────────────────────────────


@router.post("/ldar/upload", response_model=ReportBatchResponse)
async def upload_ldar_reports(
    files: list[UploadFile] = File(...),
    ctx: PermissionContext = Depends(require_permission("environment:ldar:upload")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    payload = await _read_upload_files(files)
    data = await EnvironmentService(db).create_report_batch(report_type="ldar", files=payload, operator_id=ctx.user.id)
    return build_response(data=data, message="已提交 LDAR 报告识别任务")


@router.get("/ldar/records", response_model=LdarRecordListResponse)
async def list_ldar_records(
    year: int | None = Query(None),
    quarter: int | None = Query(None, ge=1, le=4),
    status: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _ctx: PermissionContext = Depends(require_permission("environment:ldar:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    items, total = await EnvironmentService(db).list_ldar_records(
        year=year, quarter=quarter, status=status, page=page, page_size=page_size
    )
    return paginated_response(items, page=page, page_size=page_size, total=total)


@router.put("/ldar/records/{record_id}", response_model=LdarRecordResponse)
async def update_ldar_record(
    record_id: UUID,
    payload: LdarRecordUpdate,
    ctx: PermissionContext = Depends(require_permission("environment:ldar:review")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).update_ldar_record(record_id, payload, operator_id=ctx.user.id)
    return build_response(data=data, message="已保存修改")


@router.post("/ldar/records/{record_id}/confirm", response_model=LdarRecordResponse)
async def confirm_ldar_record(
    record_id: UUID,
    ctx: PermissionContext = Depends(require_permission("environment:ldar:review")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).confirm_ldar_record(record_id, operator_id=ctx.user.id)
    return build_response(data=data, message="已确认入台账")


@router.post("/ldar/records/{record_id}/void", response_model=LdarRecordResponse)
async def void_ldar_record(
    record_id: UUID,
    payload: VoidRequest,
    ctx: PermissionContext = Depends(require_permission("environment:ldar:void")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).void_ldar_record(record_id, void_reason=payload.void_reason, operator=ctx.user)
    return build_response(data=data, message="记录已作废")


@router.get("/ldar/export")
async def export_ldar_records(
    year: int | None = Query(None),
    status: str | None = Query(None),
    _ctx: PermissionContext = Depends(require_permission("environment:ldar:export")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    content = await EnvironmentService(db).export_ldar_excel(year=year, status=status)
    return _excel_response(content, "LDAR季度检测台账.xlsx")


# ── 统一别名标准字典 ──────────────────────────────────────────────────────────


@router.get("/dictionaries", response_model=DictionaryAliasListResponse)
async def list_dictionary_aliases(
    dict_type: Literal["outlet", "test_item", "waste_name", "workshop"] | None = Query(None),
    keyword: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(100, ge=1, le=500),
    _ctx: PermissionContext = Depends(require_permission("environment:dictionary:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    items, total = await EnvironmentService(db).list_aliases(
        dict_type=dict_type, keyword=keyword, page=page, page_size=page_size
    )
    return paginated_response(items, page=page, page_size=page_size, total=total)


@router.post("/dictionaries", response_model=DictionaryAliasResponse)
async def create_dictionary_alias(
    payload: DictionaryAliasCreate,
    ctx: PermissionContext = Depends(require_permission("environment:dictionary:write")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).create_alias(payload, operator_id=ctx.user.id)
    return build_response(data=data, message="已添加别名映射")


@router.put("/dictionaries/{alias_id}", response_model=DictionaryAliasResponse)
async def update_dictionary_alias(
    alias_id: UUID,
    payload: DictionaryAliasUpdate,
    ctx: PermissionContext = Depends(require_permission("environment:dictionary:write")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).update_alias(alias_id, payload, operator_id=ctx.user.id)
    return build_response(data=data, message="已更新别名映射")


@router.delete("/dictionaries/{alias_id}", response_model=ActionMessageResponse)
async def delete_dictionary_alias(
    alias_id: UUID,
    ctx: PermissionContext = Depends(require_permission("environment:dictionary:write")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    await EnvironmentService(db).delete_alias(alias_id, operator_id=ctx.user.id)
    return build_response(data=ActionMessageData(message="已删除字典条目", affected=1))


# ── 危废入库台账（按车间数据范围隔离）──────────────────────────────────────────


@router.get("/hazardous-waste/records", response_model=HazardousWasteListResponse)
async def list_waste_records(
    status: str | None = Query(None),
    sync_status: str | None = Query(None),
    workshop_code: str | None = Query(None),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    keyword: str | None = Query(None),
    possible_duplicate_only: bool = Query(False),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    ctx: PermissionContext = Depends(require_permission("environment:hazardous-waste:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    items, total = await EnvironmentService(db).list_waste_records(
        ctx=ctx,
        status=status,
        sync_status=sync_status,
        workshop_code=workshop_code,
        start_date=start_date,
        end_date=end_date,
        keyword=keyword,
        possible_duplicate_only=possible_duplicate_only,
        page=page,
        page_size=page_size,
    )
    return paginated_response(items, page=page, page_size=page_size, total=total)


@router.post("/hazardous-waste/records", response_model=HazardousWasteResponse)
async def create_waste_record(
    payload: HazardousWasteCreate,
    ctx: PermissionContext = Depends(require_permission("environment:hazardous-waste:write")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).create_waste_record(payload, operator_id=ctx.user.id)
    return build_response(data=data, message="已新增危废入库记录")


@router.put("/hazardous-waste/records/{record_id}", response_model=HazardousWasteResponse)
async def update_waste_record(
    record_id: UUID,
    payload: HazardousWasteUpdate,
    ctx: PermissionContext = Depends(require_permission("environment:hazardous-waste:write")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).update_waste_record(record_id, payload, operator_id=ctx.user.id)
    return build_response(data=data, message="已保存修改")


@router.post("/hazardous-waste/records/{record_id}/confirm", response_model=HazardousWasteResponse)
async def confirm_waste_record(
    record_id: UUID,
    ctx: PermissionContext = Depends(require_permission("environment:hazardous-waste:write")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).confirm_waste_record(record_id, operator_id=ctx.user.id)
    return build_response(data=data, message="已确认入表")


@router.post("/hazardous-waste/records/{record_id}/void", response_model=HazardousWasteResponse)
async def void_waste_record(
    record_id: UUID,
    payload: VoidRequest,
    ctx: PermissionContext = Depends(require_permission("environment:hazardous-waste:void")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).void_waste_record(record_id, void_reason=payload.void_reason, operator=ctx.user)
    return build_response(data=data, message="记录已作废")


@router.get("/hazardous-waste/sync-status", response_model=WasteSyncStatusResponse)
async def get_waste_sync_status(
    _ctx: PermissionContext = Depends(require_permission("environment:hazardous-waste:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).get_waste_sync_status()
    return build_response(data=data)


@router.post("/hazardous-waste/sync-trigger", response_model=WasteSyncTriggerResponse)
async def trigger_waste_sync(
    _ctx: PermissionContext = Depends(require_permission("environment:hazardous-waste:sync")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).run_waste_sync_catchup()
    return build_response(data=data, message="已执行危废群与多维表格对账")


@router.get("/hazardous-waste/export")
async def export_waste_records(
    status: str | None = Query(None),
    workshop_code: str | None = Query(None),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    keyword: str | None = Query(None),
    ctx: PermissionContext = Depends(require_permission("environment:hazardous-waste:export")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    content = await EnvironmentService(db).export_waste_excel(
        ctx=ctx,
        status=status,
        workshop_code=workshop_code,
        start_date=start_date,
        end_date=end_date,
        keyword=keyword,
    )
    return _excel_response(content, "危废入库台账.xlsx")


# ── 活性炭换炭台账（按车间数据范围隔离）───────────────────────────────────────


@router.get("/activated-carbon/records", response_model=ActivatedCarbonListResponse)
async def list_carbon_records(
    status: str | None = Query(None),
    workshop_code: str | None = Query(None),
    keyword: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    ctx: PermissionContext = Depends(require_permission("environment:activated-carbon:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    items, total = await EnvironmentService(db).list_carbon_records(
        ctx=ctx, status=status, workshop_code=workshop_code, keyword=keyword, page=page, page_size=page_size
    )
    return paginated_response(items, page=page, page_size=page_size, total=total)


@router.post("/activated-carbon/records", response_model=ActivatedCarbonResponse)
async def create_carbon_record(
    payload: ActivatedCarbonCreate,
    ctx: PermissionContext = Depends(require_permission("environment:activated-carbon:write")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).create_carbon_record(payload, operator=ctx.user)
    return build_response(data=data, message="已新增活性炭设施记录")


@router.put("/activated-carbon/records/{record_id}", response_model=ActivatedCarbonResponse)
async def update_carbon_record(
    record_id: UUID,
    payload: ActivatedCarbonUpdate,
    ctx: PermissionContext = Depends(require_permission("environment:activated-carbon:write")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).update_carbon_record(record_id, payload, operator=ctx.user)
    return build_response(data=data, message="已保存修改")


@router.post("/activated-carbon/records/{record_id}/replace", response_model=ActivatedCarbonResponse)
async def replace_carbon_record(
    record_id: UUID,
    payload: ActivatedCarbonReplaceRequest,
    ctx: PermissionContext = Depends(require_permission("environment:activated-carbon:write")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).replace_activated_carbon(record_id, payload, operator=ctx.user)
    return build_response(data=data, message="已登记换炭并重算下次期限")


@router.post("/activated-carbon/records/{record_id}/void", response_model=ActivatedCarbonResponse)
async def void_carbon_record(
    record_id: UUID,
    payload: VoidRequest,
    ctx: PermissionContext = Depends(require_permission("environment:activated-carbon:void")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).void_carbon_record(
        record_id, void_reason=payload.void_reason, operator=ctx.user
    )
    return build_response(data=data, message="记录已作废")


@router.get("/activated-carbon/records/{record_id}/histories", response_model=ActivatedCarbonHistoryListResponse)
async def list_carbon_histories(
    record_id: UUID,
    ctx: PermissionContext = Depends(require_permission("environment:activated-carbon:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).list_carbon_histories(record_id, ctx=ctx)
    return build_response(data=data)


@router.post("/activated-carbon/reminders/run", response_model=CarbonReminderRunResponse)
async def run_carbon_reminders(
    _ctx: PermissionContext = Depends(require_permission("environment:activated-carbon:write")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).run_carbon_reminders()
    return build_response(data=data, message="已执行到期提醒扫描")


@router.get("/activated-carbon/export")
async def export_carbon_records(
    status: str | None = Query(None),
    workshop_code: str | None = Query(None),
    keyword: str | None = Query(None),
    ctx: PermissionContext = Depends(require_permission("environment:activated-carbon:export")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    content = await EnvironmentService(db).export_carbon_excel(
        ctx=ctx, status=status, workshop_code=workshop_code, keyword=keyword
    )
    return _excel_response(content, "活性炭换炭台账.xlsx")


# ── 自行监测计划与完成情况 ────────────────────────────────────────────────────


@router.get("/monitoring-plan/template")
async def download_monitoring_plan_template(
    _ctx: PermissionContext = Depends(require_permission("environment:monitoring-plan:read")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    content = EnvironmentService(db).build_monitoring_plan_template_excel()
    return _excel_response(content, "年度自行监测计划模板.xlsx")


@router.post("/monitoring-plan/upload", response_model=MonitoringPlanUploadResponse)
async def upload_monitoring_plan(
    year: int = Form(..., ge=2000, le=2100),
    confirm_overwrite: bool = Form(False),
    file: UploadFile = File(...),
    ctx: PermissionContext = Depends(require_permission("environment:monitoring-plan:upload")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    content = await file.read()
    if not content:
        raise BadRequestException("上传的计划表为空")
    data = await EnvironmentService(db).upload_monitoring_plan(
        year=year,
        file_name=file.filename or f"monitoring_plan_{year}.xlsx",
        content=content,
        confirm_overwrite=confirm_overwrite,
        operator=ctx.user,
    )
    return build_response(data=data, message=f"{year} 年度自行监测计划已导入")


@router.get("/monitoring-plan/matrix", response_model=MonitoringPlanMatrixResponse)
async def get_monitoring_plan_matrix(
    year: int | None = Query(None),
    monitoring_type: Literal["gas", "water"] | None = Query(None),
    outlet_name: str | None = Query(None),
    month: int | None = Query(None, ge=1, le=12),
    pending_only: bool = Query(False),
    _ctx: PermissionContext = Depends(require_permission("environment:monitoring-plan:read")),
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    data = await EnvironmentService(db).get_monitoring_plan_matrix(
        year=year,
        monitoring_type=monitoring_type,
        outlet_name=outlet_name,
        month=month,
        pending_only=pending_only,
    )
    return build_response(data=data)


@router.get("/monitoring-plan/export-pending")
async def export_monitoring_plan_pending(
    year: int | None = Query(None),
    monitoring_type: Literal["gas", "water"] | None = Query(None),
    outlet_name: str | None = Query(None),
    month: int | None = Query(None, ge=1, le=12),
    _ctx: PermissionContext = Depends(require_permission("environment:monitoring-plan:export")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    content = await EnvironmentService(db).export_monitoring_plan_pending_excel(
        year=year, monitoring_type=monitoring_type, outlet_name=outlet_name, month=month
    )
    return _excel_response(content, "自行监测未检项目清单.xlsx")
