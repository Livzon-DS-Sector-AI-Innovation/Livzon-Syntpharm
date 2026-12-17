"""生产计划接口（M1）。

挂在 ``/api/v1/production`` 下：计划头、矩阵、行、日单元格、占产事件、委外、
变更单、校验面板、跨车间汇总、达成率。旧 ``/plans/{id}/tasks`` 与 ``/tasks`` 已下线。
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.modules.production.plan.export import build_plan_workbook
from app.modules.production.plan.imports import PlanImportService
from app.modules.production.plan.schemas import (
    NextPlanNoResponse,
    PlanAchievementResponse,
    PlanActualsUpsert,
    PlanCellResponse,
    PlanCellsUpsert,
    PlanChangeCreate,
    PlanChangeResponse,
    PlanEventCreate,
    PlanEventResponse,
    PlanEventUpdate,
    PlanHeadCreate,
    PlanHeadResponse,
    PlanHeadUpdate,
    PlanImportInspectResponse,
    PlanImportPreviewResponse,
    PlanImportResultResponse,
    PlanLineCreate,
    PlanLineResponse,
    PlanLineUpdate,
    PlanMatrixResponse,
    PlanOutsourceCreate,
    PlanOutsourceResponse,
    PlanOutsourceUpdate,
    PlanReferenceResponse,
    PlanValidationResponse,
    StepSummaryResponse,
)
from app.modules.production.plan.service import PlanService
from app.shared.schemas import DataResponse

router = APIRouter()


def _meta(page: int, page_size: int, total: int) -> dict[str, int]:
    return {"page": page, "page_size": page_size, "total": total}


# ── 计划头 ──────────────────────────────────────────────────────────────


@router.get("/plans", summary="生产计划列表")
async def list_plans(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:read")),
    keyword: str | None = None,
    status: str | None = None,
    plan_month: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[PlanHeadResponse]]:
    service = PlanService(db)
    rows, total = await service.list_plans(
        keyword=keyword,
        status=status,
        plan_month=plan_month,
        page=page,
        page_size=page_size,
    )
    return DataResponse[list[PlanHeadResponse]](
        data=[PlanHeadResponse.model_validate(row) for row in rows],
        meta=_meta(page, page_size, total),
    )


@router.post("/plans", summary="新增生产计划")
async def create_plan(
    payload: PlanHeadCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanHeadResponse]:
    service = PlanService(db)
    plan = await service.create_plan(payload, user_id=current_user.id, user_name=current_user.name)
    return DataResponse[PlanHeadResponse](data=PlanHeadResponse.model_validate(plan))


@router.get("/plans/next-no", summary="生成下一个计划编号")
async def get_next_plan_no(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:create")),
    plan_month: str = Query(..., description="计划月份 YYYY-MM"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[NextPlanNoResponse]:
    service = PlanService(db)
    plan_no = await service.next_plan_no(plan_month)
    return DataResponse[NextPlanNoResponse](
        data=NextPlanNoResponse(plan_no=plan_no, plan_name=PlanService.default_plan_name(plan_month))
    )


@router.get("/plans/previous-locked", summary="查询上月锁定计划参考")
async def get_previous_locked_plan(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:create")),
    plan_month: str = Query(..., description="新计划月份 YYYY-MM"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanReferenceResponse | None]:
    service = PlanService(db)
    reference = await service.get_previous_locked_reference(plan_month)
    if reference is None:
        return DataResponse[PlanReferenceResponse | None](data=None)
    plan, line_count = reference
    return DataResponse[PlanReferenceResponse | None](
        data=PlanReferenceResponse(
            plan_id=plan.id,
            plan_no=plan.plan_no,
            plan_name=plan.plan_name,
            plan_month=plan.plan_month,
            status=str(plan.status),
            period_start=plan.period_start,
            period_end=plan.period_end,
            line_count=line_count,
        )
    )


@router.get("/plans/{plan_id}", summary="生产计划详情")
async def get_plan(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanHeadResponse]:
    service = PlanService(db)
    plan = await service.get_plan_or_404(plan_id)
    return DataResponse[PlanHeadResponse](data=PlanHeadResponse.model_validate(plan))


@router.put("/plans/{plan_id}", summary="修改生产计划")
async def update_plan(
    plan_id: uuid.UUID,
    payload: PlanHeadUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanHeadResponse]:
    service = PlanService(db)
    plan = await service.update_plan(plan_id, payload)
    return DataResponse[PlanHeadResponse](data=PlanHeadResponse.model_validate(plan))


@router.delete("/plans/{plan_id}", summary="删除生产计划（软删除）")
async def delete_plan(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanHeadResponse]:
    service = PlanService(db)
    plan = await service.delete_plan(plan_id)
    return DataResponse[PlanHeadResponse](data=PlanHeadResponse.model_validate(plan))


@router.post("/plans/{plan_id}/submit", summary="提交生产计划")
async def submit_plan(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:submit")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanHeadResponse]:
    service = PlanService(db)
    plan = await service.submit_plan(plan_id, user_id=current_user.id, user_name=current_user.name)
    return DataResponse[PlanHeadResponse](data=PlanHeadResponse.model_validate(plan))


@router.post("/plans/{plan_id}/review", summary="审核生产计划")
async def review_plan(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:review")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanHeadResponse]:
    service = PlanService(db)
    plan = await service.review_plan(plan_id, user_id=current_user.id, user_name=current_user.name)
    return DataResponse[PlanHeadResponse](data=PlanHeadResponse.model_validate(plan))


@router.post("/plans/{plan_id}/approve", summary="批准生产计划（签批后锁定）")
async def approve_plan(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:approve")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanHeadResponse]:
    service = PlanService(db)
    plan = await service.approve_plan(plan_id, user_id=current_user.id, user_name=current_user.name)
    return DataResponse[PlanHeadResponse](data=PlanHeadResponse.model_validate(plan))


# ── 矩阵与汇总 ──────────────────────────────────────────────────────────


@router.get("/plans/{plan_id}/matrix", summary="计划矩阵")
async def get_plan_matrix(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:read")),
    view: str = Query(default="natural_month", description="natural_month / rolling_window"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanMatrixResponse]:
    service = PlanService(db)
    return DataResponse[PlanMatrixResponse](data=await service.get_matrix(plan_id, view))


@router.get("/plans/{plan_id}/validation", summary="计划校验面板")
async def get_plan_validation(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanValidationResponse]:
    service = PlanService(db)
    plan = await service.get_plan_or_404(plan_id)
    issues = await service.validator.validate_plan(plan)
    return DataResponse[PlanValidationResponse](
        data=PlanValidationResponse(
            plan_id=plan.id,
            blocked=any(issue.level == "block" for issue in issues),
            issues=issues,
        )
    )


@router.get("/plans/{plan_id}/step-summary", summary="跨车间按工序合并")
async def get_plan_step_summary(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:read")),
    view: str = Query(default="natural_month", description="natural_month / rolling_window"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[StepSummaryResponse]:
    service = PlanService(db)
    return DataResponse[StepSummaryResponse](data=await service.get_step_summary(plan_id, view))


@router.get("/plans/{plan_id}/achievement", summary="计划达成率（批数与数量双口径）")
async def get_plan_achievement(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:read")),
    view: str = Query(default="natural_month", description="natural_month / rolling_window"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanAchievementResponse]:
    service = PlanService(db)
    return DataResponse[PlanAchievementResponse](data=await service.get_achievement(plan_id, view))


# ── 计划行 ──────────────────────────────────────────────────────────────


@router.get("/plans/{plan_id}/lines", summary="计划行列表")
async def list_plan_lines(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-lines:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[PlanLineResponse]]:
    service = PlanService(db)
    rows = await service.list_lines(plan_id)
    return DataResponse[list[PlanLineResponse]](data=[PlanLineResponse.model_validate(row) for row in rows])


@router.post("/plans/{plan_id}/lines", summary="新增计划行")
async def create_plan_line(
    plan_id: uuid.UUID,
    payload: PlanLineCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-lines:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanLineResponse]:
    service = PlanService(db)
    line = await service.create_line(plan_id, payload)
    return DataResponse[PlanLineResponse](data=PlanLineResponse.model_validate(line))


@router.put("/lines/{line_id}", summary="修改计划行")
async def update_plan_line(
    line_id: uuid.UUID,
    payload: PlanLineUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-lines:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanLineResponse]:
    service = PlanService(db)
    line = await service.update_line(line_id, payload)
    return DataResponse[PlanLineResponse](data=PlanLineResponse.model_validate(line))


@router.delete("/lines/{line_id}", summary="删除计划行（软删除）")
async def delete_plan_line(
    line_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-lines:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanLineResponse]:
    service = PlanService(db)
    line = await service.delete_line(line_id)
    return DataResponse[PlanLineResponse](data=PlanLineResponse.model_validate(line))


# ── 日单元格 ────────────────────────────────────────────────────────────


@router.put("/lines/{line_id}/cells", summary="批量维护日批数")
async def upsert_plan_cells(
    line_id: uuid.UUID,
    payload: PlanCellsUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-cells:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[PlanCellResponse]]:
    service = PlanService(db)
    cells = await service.upsert_cells(line_id, payload)
    return DataResponse[list[PlanCellResponse]](data=[PlanCellResponse.model_validate(cell) for cell in cells])


@router.post("/lines/{line_id}/actuals", summary="回写实际批数")
async def upsert_plan_actuals(
    line_id: uuid.UUID,
    payload: PlanActualsUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-cells:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[PlanCellResponse]]:
    service = PlanService(db)
    cells = await service.upsert_actuals(line_id, payload)
    return DataResponse[list[PlanCellResponse]](data=[PlanCellResponse.model_validate(cell) for cell in cells])


# ── 占产事件 ────────────────────────────────────────────────────────────


@router.get("/lines/{line_id}/events", summary="占产事件列表")
async def list_plan_events(
    line_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-events:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[PlanEventResponse]]:
    service = PlanService(db)
    rows = await service.list_events(line_id)
    return DataResponse[list[PlanEventResponse]](data=[PlanEventResponse.model_validate(row) for row in rows])


@router.post("/lines/{line_id}/events", summary="新增占产事件")
async def create_plan_event(
    line_id: uuid.UUID,
    payload: PlanEventCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-events:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanEventResponse]:
    service = PlanService(db)
    event = await service.create_event(line_id, payload)
    return DataResponse[PlanEventResponse](data=PlanEventResponse.model_validate(event))


@router.put("/plan-events/{event_id}", summary="修改占产事件")
async def update_plan_event(
    event_id: uuid.UUID,
    payload: PlanEventUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-events:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanEventResponse]:
    service = PlanService(db)
    event = await service.update_event(event_id, payload)
    return DataResponse[PlanEventResponse](data=PlanEventResponse.model_validate(event))


@router.delete("/plan-events/{event_id}", summary="删除占产事件（软删除）")
async def delete_plan_event(
    event_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-events:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanEventResponse]:
    service = PlanService(db)
    event = await service.delete_event(event_id)
    return DataResponse[PlanEventResponse](data=PlanEventResponse.model_validate(event))


# ── 委外 ────────────────────────────────────────────────────────────────


@router.get("/lines/{line_id}/outsource", summary="委外登记列表")
async def list_plan_outsource(
    line_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-outsource:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[PlanOutsourceResponse]]:
    service = PlanService(db)
    rows = await service.list_outsource(line_id)
    return DataResponse[list[PlanOutsourceResponse]](data=[PlanOutsourceResponse.model_validate(row) for row in rows])


@router.post("/lines/{line_id}/outsource", summary="登记委外发出")
async def create_plan_outsource(
    line_id: uuid.UUID,
    payload: PlanOutsourceCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-outsource:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanOutsourceResponse]:
    service = PlanService(db)
    record = await service.create_outsource(line_id, payload)
    return DataResponse[PlanOutsourceResponse](data=PlanOutsourceResponse.model_validate(record))


@router.put("/plan-outsource/{record_id}", summary="登记委外回货")
async def update_plan_outsource(
    record_id: uuid.UUID,
    payload: PlanOutsourceUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-outsource:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanOutsourceResponse]:
    service = PlanService(db)
    record = await service.update_outsource(record_id, payload)
    return DataResponse[PlanOutsourceResponse](data=PlanOutsourceResponse.model_validate(record))


# ── 变更单 ──────────────────────────────────────────────────────────────


@router.get("/plan-changes", summary="变更留痕列表")
async def list_plan_changes(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-changes:read")),
    plan_id: uuid.UUID = Query(..., description="计划头"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[PlanChangeResponse]]:
    service = PlanService(db)
    rows = await service.list_changes(plan_id)
    return DataResponse[list[PlanChangeResponse]](data=[PlanChangeResponse.model_validate(row) for row in rows])


@router.post("/plan-changes", summary="提交变更单")
async def create_plan_change(
    payload: PlanChangeCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-changes:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanChangeResponse]:
    service = PlanService(db)
    change = await service.create_change(payload, user_id=current_user.id, user_name=current_user.name)
    return DataResponse[PlanChangeResponse](data=PlanChangeResponse.model_validate(change))


@router.post("/plan-changes/{change_id}/approve", summary="批准变更单并写回")
async def approve_plan_change(
    change_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-changes:approve")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanChangeResponse]:
    service = PlanService(db)
    change = await service.approve_change(change_id, user_name=current_user.name)
    return DataResponse[PlanChangeResponse](data=PlanChangeResponse.model_validate(change))


# ── 导出 ────────────────────────────────────────────────────────────────


@router.get("/plans/{plan_id}/export", summary="导出生产计划签批单")
async def export_plan(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:export")),
    view: str = Query(default="natural_month", description="natural_month / rolling_window"),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    service = PlanService(db)
    matrix = await service.get_matrix(plan_id, view)
    output = build_plan_workbook(matrix)
    filename = f"production_plan_{matrix.plan_no}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{filename}"},
    )


# ── 导入 ────────────────────────────────────────────────────────────────


@router.post("/plans/import/inspect", summary="导入前识别生产计划表内容")
async def inspect_plan_import(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:import")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanImportInspectResponse]:
    service = PlanImportService(db)
    content = await file.read()
    result = await service.inspect(content, file.filename or "")
    return DataResponse[PlanImportInspectResponse](data=result)


@router.post("/plans/{plan_id}/import/preview", summary="预览生产计划 Excel 导入")
async def preview_plan_import(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:import")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanImportPreviewResponse]:
    service = PlanImportService(db)
    content = await file.read()
    result = await service.preview(plan_id, content, file.filename or "")
    return DataResponse[PlanImportPreviewResponse](data=result)


@router.post("/plans/{plan_id}/import/commit", summary="确认保存生产计划导入")
async def commit_plan_import(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plans:import")),
    file: UploadFile = File(...),
    replace: bool = Form(default=False, description="是否先清除已填批数、备注与占产事件后导入"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanImportResultResponse]:
    service = PlanImportService(db)
    content = await file.read()
    result = await service.commit(plan_id, content, file.filename or "", replace=replace)
    return DataResponse[PlanImportResultResponse](data=result)
