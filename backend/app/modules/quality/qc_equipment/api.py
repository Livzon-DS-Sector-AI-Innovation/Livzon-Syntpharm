"""QC 设备台账 API 路由（全路由 require_permission 强制登录 + 具体 Pydantic response_model）."""

from __future__ import annotations

import io
import uuid
from datetime import date
from typing import Any, Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.response import build_response, paginated_response
from app.modules.equipment import public_api as equipment_public_api
from app.modules.quality.qc_equipment import repository as repo
from app.modules.quality.qc_equipment.schemas import (
    CalibrationType,
    QcAuditLogItem,
    QcAuditLogListResponse,
    QcCalibrationDashboardResponse,
    QcEquipmentActionPayload,
    QcEquipmentActionResponse,
    QcEquipmentBatchDeleteRequest,
    QcEquipmentBatchDeleteResponse,
    QcEquipmentCalibrationRecordRequest,
    QcEquipmentCreate,
    QcEquipmentDetailResponse,
    QcEquipmentListResponse,
    QcEquipmentReactivateRequest,
    QcEquipmentScheduleRequest,
    QcEquipmentSettingsResponse,
    QcEquipmentSettingsUpdate,
    QcEquipmentUpdate,
    QcExportCreateRequest,
    QcExportTaskCreateResponse,
    QcExportTaskStatusResponse,
    QcImportBatchCreateResponse,
    QcImportBatchStatusResponse,
    QcImportConfirmRequest,
    QcImportRowItem,
    QcImportRowListResponse,
    QcLocationNode,
    QcLocationTreeResponse,
    QcReminderLogItem,
    QcReminderLogListResponse,
    QcReminderPushRequest,
    QcReminderPushResponse,
    QcReminderRecipientBatchCreate,
    QcReminderRecipientCreate,
    QcReminderRecipientListResponse,
    QcReminderRecipientResponse,
    QcReminderRecipientUpdate,
    QcUserViewResponse,
    QcUserViewUpdate,
)
from app.modules.quality.qc_equipment.service import dashboard as dashboard_service
from app.modules.quality.qc_equipment.service import import_export as io_service
from app.modules.quality.qc_equipment.service import ledger as ledger_service
from app.modules.quality.qc_equipment.service import reminder as reminder_service
from app.modules.quality.qc_equipment.service import settings as settings_service
from app.modules.quality.qc_equipment.service import view as view_service
from app.modules.quality.qc_equipment.service.team_scope import resolve_team_edit_scope

router = APIRouter()

_XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _xlsx_stream(content: bytes, filename: str) -> StreamingResponse:
    encoded = quote(filename)
    return StreamingResponse(
        io.BytesIO(content),
        media_type=_XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{encoded}"},
    )


def _actor_name(user: Any) -> str:
    return str(getattr(user, "name", None) or getattr(user, "full_name", None) or getattr(user, "username", "用户"))


# ── 台账主数据 CRUD / 生命周期 ────────────────────────────────────────


@router.get("/equipments", response_model=QcEquipmentListResponse, summary="分页查询 QC 设备台账")
async def list_equipments(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:read")),
    keyword: str | None = Query(None, description="关键字全局搜索"),
    include_retired: bool = Query(False, description="是否显示退役设备"),
    statuses: list[str] | None = Query(None, description="设备状态多选"),
    equipment_code: str | None = Query(None),
    name: str | None = Query(None),
    manufacturer: str | None = Query(None),
    model_spec: str | None = Query(None),
    serial_no: str | None = Query(None),
    asset_no: str | None = Query(None),
    ext_cal_agency: str | None = Query(None),
    ext_cal_basis: str | None = Query(None),
    ext_cal_params: str | None = Query(None),
    int_cal_basis: str | None = Query(None),
    int_cal_params: str | None = Query(None),
    remarks: str | None = Query(None),
    team_dept_id: uuid.UUID | None = Query(None),
    location_id: uuid.UUID | None = Query(None),
    owner_user_id: uuid.UUID | None = Query(None),
    need_ext_calibration: bool | None = Query(None),
    is_ext_physical_send: bool | None = Query(None),
    need_int_calibration: bool | None = Query(None),
    ext_cal_cycle_months: int | None = Query(None, ge=1, le=240),
    int_cal_cycle_months: int | None = Query(None, ge=1, le=240),
    ext_due_state: str | None = Query(None),
    ext_due_states: list[str] | None = Query(None, description="外校到期状态多选"),
    int_due_state: str | None = Query(None),
    int_due_states: list[str] | None = Query(None, description="内校到期状态多选"),
    commissioning_from: date | None = Query(None),
    commissioning_to: date | None = Query(None),
    last_ext_from: date | None = Query(None),
    last_ext_to: date | None = Query(None),
    ext_next_from: date | None = Query(None),
    ext_next_to: date | None = Query(None),
    ext_planned_from: date | None = Query(None),
    ext_planned_to: date | None = Query(None),
    last_int_from: date | None = Query(None),
    last_int_to: date | None = Query(None),
    int_next_from: date | None = Query(None),
    int_next_to: date | None = Query(None),
    int_planned_from: date | None = Query(None),
    int_planned_to: date | None = Query(None),
    sort_by: str | None = Query(None),
    sort_order: Literal["asc", "desc"] = Query("asc"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> Any:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    filters = repo.EquipmentListFilters(
        keyword=keyword,
        include_retired=include_retired,
        statuses=statuses or [],
        equipment_code=equipment_code,
        name=name,
        manufacturer=manufacturer,
        model_spec=model_spec,
        serial_no=serial_no,
        asset_no=asset_no,
        ext_cal_agency=ext_cal_agency,
        ext_cal_basis=ext_cal_basis,
        ext_cal_params=ext_cal_params,
        int_cal_basis=int_cal_basis,
        int_cal_params=int_cal_params,
        remarks=remarks,
        team_dept_id=team_dept_id,
        location_id=location_id,
        owner_user_id=owner_user_id,
        need_ext_calibration=need_ext_calibration,
        is_ext_physical_send=is_ext_physical_send,
        need_int_calibration=need_int_calibration,
        ext_cal_cycle_months=ext_cal_cycle_months,
        int_cal_cycle_months=int_cal_cycle_months,
        ext_due_state=ext_due_state,
        ext_due_states=ext_due_states or [],
        int_due_state=int_due_state,
        int_due_states=int_due_states or [],
        commissioning_from=commissioning_from,
        commissioning_to=commissioning_to,
        last_ext_from=last_ext_from,
        last_ext_to=last_ext_to,
        ext_next_from=ext_next_from,
        ext_next_to=ext_next_to,
        ext_planned_from=ext_planned_from,
        ext_planned_to=ext_planned_to,
        last_int_from=last_int_from,
        last_int_to=last_int_to,
        int_next_from=int_next_from,
        int_next_to=int_next_to,
        int_planned_from=int_planned_from,
        int_planned_to=int_planned_to,
    )
    payload, total = await ledger_service.list_equipments_service(
        db,
        filters=filters,
        scope=scope,
        page=page,
        page_size=page_size,
        sort_by=sort_by,
        sort_order=sort_order,
    )
    return build_response(
        data=payload.model_dump(mode="json"),
        meta={"page": page, "page_size": page_size, "total": total},
    )


@router.post(
    "/equipments/batch-delete",
    response_model=QcEquipmentBatchDeleteResponse,
    summary="管理员批量软删除误录设备",
)
async def batch_delete_equipments(
    payload: QcEquipmentBatchDeleteRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:delete")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    result = await ledger_service.batch_soft_delete_equipments(
        db,
        equipment_ids=payload.equipment_ids,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
    )
    await db.commit()
    return build_response(data=result.model_dump(mode="json"), message=result.message)


@router.get("/equipments/{equipment_id}", response_model=QcEquipmentDetailResponse, summary="获取单台 QC 设备详情")
async def get_equipment(
    equipment_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:read")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    item = await ledger_service.get_equipment_detail(db, equipment_id=equipment_id, scope=scope)
    return build_response(data=item.model_dump(mode="json"))


@router.post("/equipments", response_model=QcEquipmentDetailResponse, summary="单条新增 QC 设备")
async def create_equipment(
    payload: QcEquipmentCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:create")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    item = await ledger_service.create_equipment(
        db,
        payload=payload,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
        scope=scope,
    )
    await db.commit()
    return build_response(data=item.model_dump(mode="json"), message="新增成功")


@router.put("/equipments/{equipment_id}", response_model=QcEquipmentDetailResponse, summary="单条编辑 QC 设备")
async def update_equipment(
    equipment_id: uuid.UUID,
    payload: QcEquipmentUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:update")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    item = await ledger_service.update_equipment(
        db,
        equipment_id=equipment_id,
        payload=payload,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
        scope=scope,
    )
    await db.commit()
    return build_response(data=item.model_dump(mode="json"), message="更新成功")


@router.post(
    "/equipments/{equipment_id}/reactivate",
    response_model=QcEquipmentDetailResponse,
    summary="管理员重新启用退役设备",
)
async def reactivate_equipment(
    equipment_id: uuid.UUID,
    payload: QcEquipmentReactivateRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:approve")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    item = await ledger_service.reactivate_equipment(
        db,
        equipment_id=equipment_id,
        payload=payload,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
        scope=scope,
    )
    await db.commit()
    return build_response(data=item.model_dump(mode="json"), message="已重新启用")


@router.delete("/equipments/{equipment_id}", response_model=QcEquipmentActionResponse, summary="管理员软删除误录设备")
async def delete_equipment(
    equipment_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:delete")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    await ledger_service.soft_delete_equipment(
        db,
        equipment_id=equipment_id,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
    )
    await db.commit()
    return build_response(data=QcEquipmentActionPayload(message="已软删除，设备编号已释放").model_dump())


@router.post(
    "/equipments/{equipment_id}/schedule",
    response_model=QcEquipmentDetailResponse,
    summary="Web 端标记已安排校准并填写计划日期",
)
async def schedule_calibration(
    equipment_id: uuid.UUID,
    payload: QcEquipmentScheduleRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:read")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    item = await ledger_service.schedule_calibration_web(
        db,
        equipment_id=equipment_id,
        payload=payload,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
        scope=scope,
    )
    await db.commit()
    return build_response(data=item.model_dump(mode="json"), message="已标记安排校准")


@router.post(
    "/equipments/{equipment_id}/calibration-record",
    response_model=QcEquipmentDetailResponse,
    summary="受限校准结果回填（支持设备工程部提醒接收人跨班组仅更新校准字段）",
)
async def record_calibration_completion(
    equipment_id: uuid.UUID,
    payload: QcEquipmentCalibrationRecordRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:read")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    item = await ledger_service.record_calibration_completion_web(
        db,
        equipment_id=equipment_id,
        payload=payload,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
        scope=scope,
    )
    await db.commit()
    return build_response(data=item.model_dump(mode="json"), message="校准记录已更新")


# ── 校准到期汇总看板 ──────────────────────────────────────────────────


@router.get("/dashboard", response_model=QcCalibrationDashboardResponse, summary="校准到期汇总看板（外/内双页签）")
async def get_dashboard(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:read")),
    cal_type: CalibrationType = Query("external"),
    due_state: str | None = Query(None, description="alert/overdue/due_soon/normal/unset"),
    planned_state: Literal["scheduled", "plan_overdue"] | None = Query(None, description="scheduled/plan_overdue"),
    keyword: str | None = Query(None),
    team_dept_id: uuid.UUID | None = Query(None),
    is_ext_physical_send: bool | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> Any:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    payload, total = await dashboard_service.get_calibration_dashboard(
        db,
        scope=scope,
        current_user_id=current_user.id,
        cal_type=cal_type,
        due_state=due_state,
        planned_state=planned_state,
        keyword=keyword,
        team_dept_id=team_dept_id,
        is_ext_physical_send=is_ext_physical_send,
        page=page,
        page_size=page_size,
    )
    return build_response(
        data=payload.model_dump(mode="json"),
        meta={"page": page, "page_size": page_size, "total": total},
    )


# ── 导入模板与两阶段异步批量导入 ──────────────────────────────────────


@router.get("/template", summary="下载标准 QC 设备导入模板 (.xlsx)")
async def download_template(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:read")),
) -> StreamingResponse:
    content = io_service.generate_import_template()
    return _xlsx_stream(content, "QC设备台账导入模板.xlsx")


@router.post("/imports/upload", response_model=QcImportBatchCreateResponse, summary="阶段一：上传 Excel 提交异步校验")
async def upload_import_file(
    current_user: RequiredUser,
    file: UploadFile = File(...),
    default_team_dept_id: uuid.UUID | None = Form(default=None),
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:import")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    data = await file.read()
    status_item = await io_service.create_import_batch_and_schedule_parse(
        db,
        file_name=file.filename or "upload.xlsx",
        file_bytes=data,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
        scope=scope,
        default_team_dept_id=default_team_dept_id,
    )
    return build_response(data=status_item.model_dump(mode="json"), message="已提交解析校验任务")


@router.get("/imports/{batch_id}", response_model=QcImportBatchStatusResponse, summary="查询批量导入批次状态")
async def get_import_batch(
    batch_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:import")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    status_item = await io_service.get_import_batch_status(
        db, batch_id=batch_id, operator_id=current_user.id, scope=scope
    )
    return build_response(data=status_item.model_dump(mode="json"))


@router.get("/imports/{batch_id}/rows", response_model=QcImportRowListResponse, summary="分页查询导入校验明细行")
async def list_import_rows(
    batch_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:import")),
    status: str | None = Query(None, description="valid/warning/error/imported"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> Any:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    await io_service.get_import_batch_status(db, batch_id=batch_id, operator_id=current_user.id, scope=scope)
    rows, total = await repo.list_import_rows(db, batch_id, status=status, page=page, page_size=page_size)
    return paginated_response(
        data=[QcImportRowItem.model_validate(r).model_dump(mode="json") for r in rows],
        page=page,
        page_size=page_size,
        total=total,
    )


@router.get("/imports/{batch_id}/failed-export", summary="导出导入失败行 Excel 供修正补导")
async def export_failed_import_rows(
    batch_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:import")),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    content, filename = await io_service.generate_failed_rows_xlsx(
        db, batch_id=batch_id, operator_id=current_user.id, scope=scope
    )
    return _xlsx_stream(content, filename)


@router.post(
    "/imports/{batch_id}/confirm",
    response_model=QcImportBatchStatusResponse,
    summary="阶段二：二次确认并异步导入通过行",
)
async def confirm_import_batch(
    batch_id: uuid.UUID,
    payload: QcImportConfirmRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:import")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    status_item = await io_service.confirm_import_batch(
        db,
        batch_id=batch_id,
        include_warnings=payload.include_warnings,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
        scope=scope,
    )
    return build_response(data=status_item.model_dump(mode="json"), message="已提交后台入库任务")


# ── 异步流式导出 ──────────────────────────────────────────────────────


@router.post("/exports", response_model=QcExportTaskCreateResponse, summary="提交异步导出任务（自定义列+ALCOA+留痕）")
async def create_export(
    payload: QcExportCreateRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:export")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    status_item = await io_service.create_export_task(
        db,
        payload=payload,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
    )
    return build_response(data=status_item.model_dump(mode="json"), message="导出任务已提交")


@router.get("/exports/{export_id}", response_model=QcExportTaskStatusResponse, summary="查询异步导出任务状态")
async def get_export_status(
    export_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:export")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    status_item = await io_service.get_export_task_status(
        db, export_id=export_id, operator_id=current_user.id, scope=scope
    )
    return build_response(data=status_item.model_dump(mode="json"))


@router.get("/exports/{export_id}/download", summary="下载异步生成的导出 Excel")
async def download_export(
    export_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:export")),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    scope = await resolve_team_edit_scope(db, user=current_user, ctx=ctx)
    content, filename = await io_service.download_export_file(
        db, export_id=export_id, operator_id=current_user.id, scope=scope
    )
    return _xlsx_stream(content, filename)


# ── 飞书校准提醒推送与留痕 ────────────────────────────────────────────


@router.post("/reminders/push", response_model=QcReminderPushResponse, summary="手动推送单个/批量校准提醒")
async def push_reminders(
    payload: QcReminderPushRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:submit")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    res = await reminder_service.push_manual_reminders(
        db,
        payload=payload,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
    )
    await db.commit()
    return build_response(data=res.model_dump(mode="json"), message=res.message)


@router.get("/reminders/logs", response_model=QcReminderLogListResponse, summary="分页查询校准提醒推送记录")
async def list_reminder_logs(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:read")),
    equipment_id: uuid.UUID | None = Query(None),
    cal_type: str | None = Query(None),
    trigger_type: str | None = Query(None),
    status: str | None = Query(None),
    keyword: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> Any:
    rows, total = await repo.list_reminder_logs(
        db,
        equipment_id=equipment_id,
        cal_type=cal_type,
        trigger_type=trigger_type,
        status=status,
        keyword=keyword,
        page=page,
        page_size=page_size,
    )
    return paginated_response(
        data=[QcReminderLogItem.model_validate(r).model_dump(mode="json") for r in rows],
        page=page,
        page_size=page_size,
        total=total,
    )


# ── ALCOA+ 永久审计日志 ───────────────────────────────────────────────


@router.get("/audit-logs", response_model=QcAuditLogListResponse, summary="分页查询 ALCOA+ 永久审计日志")
async def list_audit_logs(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:read")),
    equipment_id: uuid.UUID | None = Query(None),
    action: str | None = Query(None),
    keyword: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> Any:
    rows, total = await repo.list_audit_logs(
        db,
        equipment_id=equipment_id,
        action=action,
        keyword=keyword,
        page=page,
        page_size=page_size,
    )
    return paginated_response(
        data=[QcAuditLogItem.model_validate(r).model_dump(mode="json") for r in rows],
        page=page,
        page_size=page_size,
        total=total,
    )


# ── 个人自定义显示列视图 ──────────────────────────────────────────────


@router.get("/view", response_model=QcUserViewResponse, summary="获取当前用户自定义列视图")
async def get_my_view(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:read")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    item = await view_service.get_user_view(db, current_user.id)
    return build_response(data=item.model_dump(mode="json"))


@router.put("/view", response_model=QcUserViewResponse, summary="保存当前用户自定义列视图")
async def save_my_view(
    payload: QcUserViewUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:read")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    item = await view_service.save_user_view(db, current_user.id, payload)
    await db.commit()
    return build_response(data=item.model_dump(mode="json"), message="个人视图已保存")


@router.delete("/view", response_model=QcEquipmentActionResponse, summary="恢复默认全列显示")
async def reset_my_view(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:read")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    await view_service.reset_user_view(db, current_user.id)
    await db.commit()
    return build_response(data=QcEquipmentActionPayload(message="已恢复默认全列显示").model_dump())


# ── 设备管理位置树只读透传（跨模块经 public_api） ─────────────────────


@router.get("/locations", response_model=QcLocationTreeResponse, summary="获取设备管理位置树（只读）")
async def get_locations(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:read")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    raw_tree = await equipment_public_api.get_location_tree(db)
    nodes = [QcLocationNode.model_validate(n).model_dump(mode="json") for n in raw_tree]
    return build_response(data=nodes)


# ── 提醒接收人映射配置（管理员维护） ──────────────────────────────────


@router.get("/recipients", response_model=QcReminderRecipientListResponse, summary="查询校准提醒接收人映射列表")
async def list_recipients(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:read")),
    scope_type: str | None = Query(None),
    team_dept_id: uuid.UUID | None = Query(None),
    db: AsyncSession = Depends(get_db),
) -> Any:
    items = await reminder_service.list_reminder_recipients(db, scope_type=scope_type, team_dept_id=team_dept_id)
    return build_response(data=[i.model_dump(mode="json") for i in items])


@router.post("/recipients", response_model=QcReminderRecipientResponse, summary="管理员新增校准提醒接收人配置")
async def create_recipient(
    payload: QcReminderRecipientCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:approve")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    item = await reminder_service.create_reminder_recipient(
        db,
        payload=payload,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
    )
    await db.commit()
    return build_response(data=item.model_dump(mode="json"), message="新增接收人配置成功")


@router.post(
    "/recipients/batch",
    response_model=QcReminderRecipientListResponse,
    summary="管理员批量新增校准提醒接收人配置",
)
async def batch_create_recipients(
    payload: QcReminderRecipientBatchCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:approve")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    items = await reminder_service.batch_create_reminder_recipients(
        db,
        payload=payload,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
    )
    await db.commit()
    return build_response(data=[i.model_dump(mode="json") for i in items], message="批量新增接收人配置成功")


@router.put(
    "/recipients/{recipient_id}",
    response_model=QcReminderRecipientResponse,
    summary="管理员更新校准提醒接收人配置",
)
async def update_recipient(
    recipient_id: uuid.UUID,
    payload: QcReminderRecipientUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:approve")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    item = await reminder_service.update_reminder_recipient(
        db,
        recipient_id=recipient_id,
        payload=payload,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
    )
    await db.commit()
    return build_response(data=item.model_dump(mode="json"), message="更新成功")


@router.delete(
    "/recipients/{recipient_id}",
    response_model=QcEquipmentActionResponse,
    summary="管理员删除校准提醒接收人配置",
)
async def delete_recipient(
    recipient_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:approve")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    await reminder_service.delete_reminder_recipient(
        db,
        recipient_id=recipient_id,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
    )
    await db.commit()
    return build_response(data=QcEquipmentActionPayload(message="已删除").model_dump())


# ── QC 校准提醒规则受控配置（严格枚举校验 + ALCOA+ 留痕） ────────────


@router.get("/settings", response_model=QcEquipmentSettingsResponse, summary="获取 QC 设备提醒规则配置")
async def get_qc_equipment_settings(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:read")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    cfg = await settings_service.load_qc_equipment_settings(db)
    return build_response(data=cfg.to_payload().model_dump(mode="json"))


@router.put("/settings", response_model=QcEquipmentSettingsResponse, summary="管理员更新 QC 设备提醒规则配置")
async def update_qc_equipment_settings(
    payload: QcEquipmentSettingsUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:qc-equipment:approve")),
    db: AsyncSession = Depends(get_db),
) -> Any:
    updated = await settings_service.update_qc_equipment_settings(
        db,
        payload=payload,
        operator_id=current_user.id,
        operator_name=_actor_name(current_user),
    )
    await db.commit()
    return build_response(data=updated.model_dump(mode="json"), message="提醒规则配置已保存")
