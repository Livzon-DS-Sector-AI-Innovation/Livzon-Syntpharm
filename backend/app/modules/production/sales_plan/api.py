"""销售计划接口（M2）。

挂在 ``/api/v1/production`` 下：计划头、客户明细、汇总（含第三级产品汇总）、
交期（首排 / 变更 / 留痕 / 待排产与逾期清单）、校验面板、导出。
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.modules.production.sales_plan.analytics import SalesAnalyticsService
from app.modules.production.sales_plan.export import build_sales_workbook
from app.modules.production.sales_plan.imports import SalesImportService, build_template
from app.modules.production.sales_plan.schemas import (
    CapacityUtilizationResponse,
    CustomerStructureResponse,
    DeliveryAchievementResponse,
    InvoiceImportPreviewResponse,
    NextSalesPlanNoResponse,
    OverdueDeliveryItem,
    PendingDeliveryItem,
    PlanAccuracyResponse,
    SalesDeliveryCancel,
    SalesDeliveryChangeResponse,
    SalesDeliveryCreate,
    SalesDeliveryUpdate,
    SalesGapItemResponse,
    SalesImportResultResponse,
    SalesImportUndoResponse,
    SalesLineCreate,
    SalesLineImportPreviewResponse,
    SalesLineResponse,
    SalesLineUpdate,
    SalesPlanHeadCreate,
    SalesPlanHeadResponse,
    SalesPlanHeadUpdate,
    SalesPlanImportInspectResponse,
    SalesPlanImportResultResponse,
    SalesSummaryCreate,
    SalesSummaryResponse,
    SalesSummaryRow,
    SalesSummaryUpdate,
    SalesValidationResponse,
    ShipmentImportPreviewResponse,
    StockSnapshotCreate,
    StockSnapshotImportPreviewResponse,
    StockSnapshotResponse,
    StockSnapshotUpdate,
)
from app.modules.production.sales_plan.service import SalesPlanService
from app.shared.schemas import DataResponse

router = APIRouter()


def _meta(page: int, page_size: int, total: int) -> dict[str, int]:
    return {"page": page, "page_size": page_size, "total": total}


# ── 计划头 ──────────────────────────────────────────────────────────────


@router.get("/sales-plans", summary="销售计划列表")
async def list_sales_plans(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-plans:read")),
    keyword: str | None = None,
    status: str | None = None,
    plan_month: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[SalesPlanHeadResponse]]:
    service = SalesPlanService(db)
    rows, total = await service.list_plans(
        keyword=keyword,
        status=status,
        plan_month=plan_month,
        page=page,
        page_size=page_size,
    )
    return DataResponse[list[SalesPlanHeadResponse]](
        data=[SalesPlanHeadResponse.model_validate(row) for row in rows],
        meta=_meta(page, page_size, total),
    )


@router.post("/sales-plans", summary="新增销售计划")
async def create_sales_plan(
    payload: SalesPlanHeadCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-plans:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesPlanHeadResponse]:
    service = SalesPlanService(db)
    plan = await service.create_plan(payload, user_id=current_user.id, user_name=current_user.name)
    return DataResponse[SalesPlanHeadResponse](data=SalesPlanHeadResponse.model_validate(plan))


@router.get("/sales-plans/next-no", summary="生成下一个销售计划编号")
async def get_next_sales_plan_no(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-plans:create")),
    plan_month: str = Query(..., description="计划月份 YYYY-MM"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[NextSalesPlanNoResponse]:
    service = SalesPlanService(db)
    plan_no = await service.next_plan_no(plan_month)
    return DataResponse[NextSalesPlanNoResponse](data=NextSalesPlanNoResponse(plan_no=plan_no))


@router.post("/sales-plans/import/inspect", summary="导入前识别销售计划表内容")
async def inspect_sales_plan_import(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-imports:create")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesPlanImportInspectResponse]:
    service = SalesImportService(db)
    content = await file.read()
    result = await service.inspect_plan_import(content, file.filename or "")
    return DataResponse[SalesPlanImportInspectResponse](data=result)


@router.post("/sales-plans/{plan_id}/import", summary="导入销售计划整表（明细 + 汇总 + 结账库存）")
async def import_sales_plan(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-imports:create")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesPlanImportResultResponse]:
    service = SalesImportService(db)
    content = await file.read()
    result = await service.import_plan(plan_id, content, file.filename or "")
    return DataResponse[SalesPlanImportResultResponse](data=result)


@router.get("/sales-plans/{plan_id}", summary="销售计划详情")
async def get_sales_plan(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-plans:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesPlanHeadResponse]:
    service = SalesPlanService(db)
    plan = await service.get_plan_or_404(plan_id)
    return DataResponse[SalesPlanHeadResponse](data=SalesPlanHeadResponse.model_validate(plan))


@router.put("/sales-plans/{plan_id}", summary="修改销售计划")
async def update_sales_plan(
    plan_id: uuid.UUID,
    payload: SalesPlanHeadUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-plans:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesPlanHeadResponse]:
    service = SalesPlanService(db)
    plan = await service.update_plan(plan_id, payload)
    return DataResponse[SalesPlanHeadResponse](data=SalesPlanHeadResponse.model_validate(plan))


@router.delete("/sales-plans/{plan_id}", summary="删除销售计划（软删除）")
async def delete_sales_plan(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-plans:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesPlanHeadResponse]:
    service = SalesPlanService(db)
    plan = await service.delete_plan(plan_id)
    return DataResponse[SalesPlanHeadResponse](data=SalesPlanHeadResponse.model_validate(plan))


@router.post("/sales-plans/{plan_id}/submit", summary="提交销售计划")
async def submit_sales_plan(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-plans:submit")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesPlanHeadResponse]:
    service = SalesPlanService(db)
    plan = await service.submit_plan(plan_id, user_id=current_user.id, user_name=current_user.name)
    return DataResponse[SalesPlanHeadResponse](data=SalesPlanHeadResponse.model_validate(plan))


@router.post("/sales-plans/{plan_id}/approve", summary="批准销售计划")
async def approve_sales_plan(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-plans:approve")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesPlanHeadResponse]:
    service = SalesPlanService(db)
    plan = await service.approve_plan(plan_id, user_id=current_user.id, user_name=current_user.name)
    return DataResponse[SalesPlanHeadResponse](data=SalesPlanHeadResponse.model_validate(plan))


@router.post("/sales-plans/{plan_id}/revise", summary="滚动更新：生成新版本草稿")
async def revise_sales_plan(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-plans:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesPlanHeadResponse]:
    service = SalesPlanService(db)
    plan = await service.revise_plan(plan_id, user_id=current_user.id, user_name=current_user.name)
    return DataResponse[SalesPlanHeadResponse](data=SalesPlanHeadResponse.model_validate(plan))


@router.get("/sales-plans/{plan_id}/versions", summary="计划版本历史")
async def list_sales_plan_versions(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-plans:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[SalesPlanHeadResponse]]:
    service = SalesPlanService(db)
    rows = await service.list_versions(plan_id)
    return DataResponse[list[SalesPlanHeadResponse]](data=[SalesPlanHeadResponse.model_validate(row) for row in rows])


@router.get("/sales-plans/{plan_id}/validation", summary="销售计划校验面板（只提示不拦截）")
async def get_sales_plan_validation(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-plans:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesValidationResponse]:
    service = SalesPlanService(db)
    blocked, issues = await service.get_validation(plan_id)
    return DataResponse[SalesValidationResponse](
        data=SalesValidationResponse(plan_id=plan_id, blocked=blocked, issues=issues)
    )


@router.get("/sales-plans/{plan_id}/export", summary="导出销售计划（明细 + 汇总，全 KG）")
async def export_sales_plan(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-plans:export")),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    service = SalesPlanService(db)
    plan = await service.get_plan_or_404(plan_id)
    lines = await service.list_lines(plan_id)
    summary = await service.get_summaries(plan_id)
    output = build_sales_workbook(
        plan_no=plan.plan_no,
        plan_month=plan.plan_month,
        status=plan.status,
        lines=lines,
        summary=summary,
    )
    filename = f"sales_plan_{plan.plan_no}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{filename}"},
    )


# ── 客户明细 ────────────────────────────────────────────────────────────


@router.get("/sales-plans/{plan_id}/lines", summary="销售明细列表")
async def list_sales_lines(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-lines:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[SalesLineResponse]]:
    service = SalesPlanService(db)
    rows = await service.list_lines(plan_id)
    return DataResponse[list[SalesLineResponse]](data=rows)


@router.post("/sales-plans/{plan_id}/lines", summary="新增销售明细")
async def create_sales_line(
    plan_id: uuid.UUID,
    payload: SalesLineCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-lines:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesLineResponse]:
    service = SalesPlanService(db)
    line = await service.create_line(plan_id, payload, user_id=current_user.id, user_name=current_user.name)
    return DataResponse[SalesLineResponse](data=line)


@router.put("/sales-lines/{line_id}", summary="修改销售明细")
async def update_sales_line(
    line_id: uuid.UUID,
    payload: SalesLineUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-lines:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesLineResponse]:
    service = SalesPlanService(db)
    line = await service.update_line(line_id, payload)
    return DataResponse[SalesLineResponse](data=line)


@router.delete("/sales-lines/{line_id}", summary="删除销售明细（软删除）")
async def delete_sales_line(
    line_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-lines:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesLineResponse]:
    service = SalesPlanService(db)
    line = await service.delete_line(line_id)
    return DataResponse[SalesLineResponse](data=line)


# ── 汇总行 ──────────────────────────────────────────────────────────────


@router.get("/sales-plans/{plan_id}/summaries", summary="销售汇总（第三级产品汇总 + 第二级品名标准小计）")
async def get_sales_summaries(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-summaries:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesSummaryResponse]:
    service = SalesPlanService(db)
    return DataResponse[SalesSummaryResponse](data=await service.get_summaries(plan_id))


@router.post("/sales-plans/{plan_id}/summaries", summary="新增空白汇总行")
async def create_sales_summary(
    plan_id: uuid.UUID,
    payload: SalesSummaryCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-summaries:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesSummaryRow]:
    service = SalesPlanService(db)
    row = await service.create_summary(plan_id, payload)
    return DataResponse[SalesSummaryRow](data=row)


@router.put("/sales-summaries/{summary_id}", summary="维护销售汇总行手工列")
async def update_sales_summary(
    summary_id: uuid.UUID,
    payload: SalesSummaryUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-summaries:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesSummaryRow]:
    service = SalesPlanService(db)
    row = await service.update_summary(summary_id, payload)
    return DataResponse[SalesSummaryRow](data=row)


# ── 交期 ────────────────────────────────────────────────────────────────


@router.post("/sales-lines/{line_id}/delivery", summary="首排交期（写入留痕）")
async def schedule_sales_line_delivery(
    line_id: uuid.UUID,
    payload: SalesDeliveryCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-deliveries:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesLineResponse]:
    service = SalesPlanService(db)
    line = await service.schedule_first(line_id, payload, user_id=current_user.id, user_name=current_user.name)
    return DataResponse[SalesLineResponse](data=line)


@router.put("/sales-lines/{line_id}/delivery", summary="变更交期（保留原值）")
async def change_sales_line_delivery(
    line_id: uuid.UUID,
    payload: SalesDeliveryUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-deliveries:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesLineResponse]:
    service = SalesPlanService(db)
    line = await service.change_delivery(line_id, payload, user_id=current_user.id, user_name=current_user.name)
    return DataResponse[SalesLineResponse](data=line)


@router.post("/sales-lines/{line_id}/delivery/cancel", summary="取消排期（交期置回待排产）")
async def cancel_sales_line_delivery(
    line_id: uuid.UUID,
    payload: SalesDeliveryCancel,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-deliveries:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesLineResponse]:
    service = SalesPlanService(db)
    line = await service.cancel_delivery(line_id, payload, user_id=current_user.id, user_name=current_user.name)
    return DataResponse[SalesLineResponse](data=line)


@router.get("/sales-lines/{line_id}/delivery-changes", summary="交期变更留痕")
async def list_sales_delivery_changes(
    line_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-deliveries:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[SalesDeliveryChangeResponse]]:
    service = SalesPlanService(db)
    rows = await service.list_delivery_changes(line_id)
    return DataResponse[list[SalesDeliveryChangeResponse]](data=rows)


@router.get("/sales-deliveries/pending", summary="待排产 / 26 日催办清单（不判逾期）")
async def list_pending_sales_deliveries(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-deliveries:read")),
    plan_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[PendingDeliveryItem]]:
    service = SalesPlanService(db)
    rows = await service.pending_deliveries(plan_id=plan_id)
    return DataResponse[list[PendingDeliveryItem]](data=rows)


@router.get("/sales-deliveries/overdue", summary="逾期未发完清单（交期为空不判逾期）")
async def list_overdue_sales_deliveries(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-deliveries:read")),
    plan_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[OverdueDeliveryItem]]:
    service = SalesPlanService(db)
    rows = await service.overdue_deliveries(plan_id=plan_id)
    return DataResponse[list[OverdueDeliveryItem]](data=rows)


# ── 结账库存快照（M3） ──────────────────────────────────────────────────


@router.get("/stock-snapshots", summary="结账库存快照列表")
async def list_stock_snapshots(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:stock-snapshots:read")),
    plan_month: str | None = None,
    product_id: uuid.UUID | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[StockSnapshotResponse]]:
    service = SalesPlanService(db)
    rows, total = await service.list_stock_snapshots(
        plan_month=plan_month, product_id=product_id, page=page, page_size=page_size
    )
    return DataResponse[list[StockSnapshotResponse]](data=rows, meta=_meta(page, page_size, total))


@router.post("/stock-snapshots", summary="新增结账库存快照（手工）")
async def create_stock_snapshot(
    payload: StockSnapshotCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:stock-snapshots:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[StockSnapshotResponse]:
    service = SalesPlanService(db)
    row = await service.create_stock_snapshot(payload)
    return DataResponse[StockSnapshotResponse](data=row)


@router.put("/stock-snapshots/{snapshot_id}", summary="修改结账库存快照")
async def update_stock_snapshot(
    snapshot_id: uuid.UUID,
    payload: StockSnapshotUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:stock-snapshots:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[StockSnapshotResponse]:
    service = SalesPlanService(db)
    row = await service.update_stock_snapshot(snapshot_id, payload)
    return DataResponse[StockSnapshotResponse](data=row)


# ── 缺口清单（M3） ──────────────────────────────────────────────────────


@router.get("/sales-gaps", summary="销售缺口清单")
async def list_sales_gaps(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-gaps:read")),
    plan_id: uuid.UUID | None = None,
    plan_month: str | None = None,
    status: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[SalesGapItemResponse]]:
    service = SalesPlanService(db)
    rows = await service.list_gap_items(plan_id=plan_id, plan_month=plan_month, status=status)
    return DataResponse[list[SalesGapItemResponse]](data=rows)


@router.post("/sales-gaps/{gap_id}/push", summary="推送销售缺口到生产侧")
async def push_sales_gap(
    gap_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-gaps:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesGapItemResponse]:
    service = SalesPlanService(db)
    item = await service.push_gap(gap_id)
    return DataResponse[SalesGapItemResponse](data=item)


# ── 导入（M3） ──────────────────────────────────────────────────────────


@router.get("/sales-imports/templates/{template_kind}", summary="下载销售导入模板")
async def download_sales_import_template(
    template_kind: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-imports:read")),
) -> StreamingResponse:
    buffer, filename = build_template(template_kind)
    return StreamingResponse(
        buffer,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{filename}"},
    )


@router.post("/sales-imports/shipments/preview", summary="预览发货单导入")
async def preview_shipments_import(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-imports:create")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ShipmentImportPreviewResponse]:
    service = SalesImportService(db)
    content = await file.read()
    result = await service.preview_shipments(content, file.filename or "")
    return DataResponse[ShipmentImportPreviewResponse](data=result)


@router.post("/sales-imports/shipments/import", summary="导入发货单")
async def import_shipments(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-imports:create")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesImportResultResponse]:
    service = SalesImportService(db)
    content = await file.read()
    result = await service.import_shipments(content, file.filename or "")
    return DataResponse[SalesImportResultResponse](data=result)


@router.post("/sales-imports/invoices/preview", summary="预览开票记录导入")
async def preview_invoices_import(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-imports:create")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[InvoiceImportPreviewResponse]:
    service = SalesImportService(db)
    content = await file.read()
    result = await service.preview_invoices(content, file.filename or "")
    return DataResponse[InvoiceImportPreviewResponse](data=result)


@router.post("/sales-imports/invoices/import", summary="导入开票记录")
async def import_invoices(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-imports:create")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesImportResultResponse]:
    service = SalesImportService(db)
    content = await file.read()
    result = await service.import_invoices(content, file.filename or "")
    return DataResponse[SalesImportResultResponse](data=result)


@router.post("/sales-imports/stock-snapshots/preview", summary="预览结账库存快照导入")
async def preview_stock_snapshots_import(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-imports:create")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[StockSnapshotImportPreviewResponse]:
    service = SalesImportService(db)
    content = await file.read()
    result = await service.preview_stock_snapshots(content, file.filename or "")
    return DataResponse[StockSnapshotImportPreviewResponse](data=result)


@router.post("/sales-imports/stock-snapshots/import", summary="导入结账库存快照")
async def import_stock_snapshots(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-imports:create")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesImportResultResponse]:
    service = SalesImportService(db)
    content = await file.read()
    result = await service.import_stock_snapshots(content, file.filename or "")
    return DataResponse[SalesImportResultResponse](data=result)


@router.post("/sales-imports/sales-lines/preview", summary="预览销售计划明细导入（吨→KG）")
async def preview_sales_lines_import(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-imports:create")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesLineImportPreviewResponse]:
    service = SalesImportService(db)
    content = await file.read()
    result = await service.preview_sales_lines(content, file.filename or "")
    return DataResponse[SalesLineImportPreviewResponse](data=result)


@router.post("/sales-plans/{plan_id}/lines-import", summary="导入销售计划明细（吨→KG）")
async def import_sales_lines(
    plan_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-imports:create")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesImportResultResponse]:
    service = SalesImportService(db)
    content = await file.read()
    result = await service.import_sales_lines(plan_id, content, file.filename or "")
    return DataResponse[SalesImportResultResponse](data=result)


@router.delete("/sales-imports/{batch_id}", summary="撤销导入批次（按 import_batch_id 软删除）")
async def undo_sales_import(
    batch_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:sales-imports:delete")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[SalesImportUndoResponse]:
    service = SalesImportService(db)
    result = await service.undo(batch_id)
    return DataResponse[SalesImportUndoResponse](data=result)


# ── 分析（M3） ──────────────────────────────────────────────────────────


@router.get("/analytics/plan-accuracy", summary="计划准确率分析")
async def get_plan_accuracy(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-analytics:read")),
    plan_month: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PlanAccuracyResponse]:
    service = SalesAnalyticsService(db)
    return DataResponse[PlanAccuracyResponse](data=await service.plan_accuracy(plan_month))


@router.get("/analytics/customer-structure", summary="客户与业务员结构分析")
async def get_customer_structure(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-analytics:read")),
    plan_month: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> DataResponse[CustomerStructureResponse]:
    service = SalesAnalyticsService(db)
    return DataResponse[CustomerStructureResponse](data=await service.customer_structure(plan_month))


@router.get("/analytics/capacity-utilization", summary="产能利用率分析")
async def get_capacity_utilization(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-analytics:read")),
    plan_month: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> DataResponse[CapacityUtilizationResponse]:
    service = SalesAnalyticsService(db)
    return DataResponse[CapacityUtilizationResponse](data=await service.capacity_utilization(plan_month))


@router.get("/analytics/delivery-achievement", summary="交期达成率与改期稳定性分析")
async def get_delivery_achievement(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:plan-analytics:read")),
    plan_month: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> DataResponse[DeliveryAchievementResponse]:
    service = SalesAnalyticsService(db)
    return DataResponse[DeliveryAchievementResponse](data=await service.delivery_achievement(plan_month))
