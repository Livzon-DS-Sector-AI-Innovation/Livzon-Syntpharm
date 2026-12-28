"""Product output API routes."""

import asyncio
import csv
import io
import logging
import uuid
from datetime import UTC, date, datetime, timedelta, timezone
from typing import Any, Literal, cast
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile
from sqlalchemy import and_, not_, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory, get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import BadRequestException, NotFoundException
from app.core.job_models import JOB_DONE, JOB_FAILED
from app.core.job_repository import JobRepository
from app.core.jobs import submit_job
from app.core.storage import get_object, upload_object
from app.modules.production.product.models import Product
from app.modules.production.product.output_models import WORKSHOP_CHOICES, ProductOutput
from app.modules.production.product.output_schemas import (
    AnnualReviewApiResponse,
    BatchCountItem,
    BatchCountResponse,
    BatchDeleteResponse,
    ImportResponse,
    OutputJobState,
    OutputJobStateApiResponse,
    PreviewImportResponse,
    ProductOutputApiResponse,
    ProductOutputCreate,
    ProductOutputExportRequest,
    ProductOutputListApiResponse,
    ProductOutputResponse,
    ProductOutputUpdate,
    SummaryApiResponse,
    UndoImportResponse,
)
from app.modules.production.product.output_service import ProductOutputService
from app.platform.integrations.feishu.bitable import BitableClient
from app.shared.schemas import (
    AsyncJobAccepted,
    AsyncJobAcceptedResponse,
    AsyncJobState,
    AsyncJobStateResponse,
    DataResponse,
    MessageApiResponse,
)

logger = logging.getLogger(__name__)

router = APIRouter()

_EXCEL_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
_EXPORT_OBJECT_PREFIX = "production-exports"
_STORAGE_MODULE = "production"
_EXPORT_JOB_NAME = "production.product-output-export"
_ANNUAL_REVIEW_EXPORT_JOB_NAME = "production.annual-review-export"
_EXPORT_JOB_NAMES = frozenset({_EXPORT_JOB_NAME, _ANNUAL_REVIEW_EXPORT_JOB_NAME})
_IMPORT_BITABLE_JOB_NAME = "production.import-from-bitable"

_JobStatus = Literal["running", "done", "failed"]


def _job_status(value: str) -> _JobStatus:
    if value in ("running", "done", "failed"):
        return cast(_JobStatus, value)
    return "running"


@router.get("/product-output/workshops", summary="获取车间列表")
async def get_workshops(
    ctx: PermissionContext = Depends(require_permission("production:product-output:read")),
) -> DataResponse[list[str]]:
    """获取所有车间列表"""
    return DataResponse(data=WORKSHOP_CHOICES)


@router.get("/product-output", response_model=ProductOutputListApiResponse, summary="获取产量记录列表")
async def get_product_outputs(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:read")),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=5000),
    workshop: str | None = None,
    product_id: uuid.UUID | None = None,
    product_name: str | None = None,
    batch_no: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    sort_by: str | None = Query(None, description="排序字段: batch_no, production_date, end_date, weight"),
    sort_order: str = Query("desc", description="排序方向: asc 或 desc"),
    db: AsyncSession = Depends(get_db),
) -> ProductOutputListApiResponse:
    """获取产量记录列表"""
    service = ProductOutputService(db)
    skip = (page - 1) * page_size
    records, total = await service.get_list(
        skip=skip,
        limit=page_size,
        workshop=workshop,
        product_id=product_id,
        product_name=product_name,
        batch_no=batch_no,
        start_date=start_date,
        end_date=end_date,
        sort_by=sort_by,
        sort_order=sort_order,
    )
    return ProductOutputListApiResponse(
        data=[ProductOutputResponse.model_validate(r) for r in records],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@router.get("/product-output/summary", response_model=SummaryApiResponse, summary="获取汇总统计")
async def get_product_outputs_summary(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:read")),
    target_date: date | None = Query(None, description="查询日期"),
    month: str | None = Query(None, description="查询月份 YYYY-MM"),
    year: int | None = Query(None, description="查询年份"),
    product_id: uuid.UUID | None = Query(None, description="产品ID"),
    start_date: date | None = Query(None, description="开始日期"),
    end_date: date | None = Query(None, description="结束日期"),
    db: AsyncSession = Depends(get_db),
) -> SummaryApiResponse:
    """获取每日/月/年汇总统计"""
    service = ProductOutputService(db)
    summary = await service.get_summary(
        target_date=target_date,
        month=month,
        year=year,
        product_id=product_id,
        start_date=start_date,
        end_date=end_date,
    )
    return SummaryApiResponse(data=summary)


@router.get("/product-output/batch-count", summary="获取批次统计")
async def get_product_outputs_batch_count(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:read")),
    target_date: date | None = Query(None, description="查询日期"),
    month: str | None = Query(None, description="查询月份 YYYY-MM"),
    year: int | None = Query(None, description="查询年份"),
    product_id: uuid.UUID | None = Query(None, description="产品ID"),
    start_date: date | None = Query(None, description="开始日期"),
    end_date: date | None = Query(None, description="结束日期"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[BatchCountResponse]:
    """获取批次统计"""
    service = ProductOutputService(db)
    batch_counts = await service.get_batch_count(
        target_date=target_date,
        month=month,
        year=year,
        product_id=product_id,
        start_date=start_date,
        end_date=end_date,
    )
    items = [BatchCountItem.model_validate(item) for item in batch_counts]
    return DataResponse(data=BatchCountResponse(batch_counts=items))


def _build_export_workbook(records: list[Any]) -> bytes:
    """按产量记录构建导出的 XLSX 字节内容。"""
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

    wb = Workbook()
    ws = wb.active
    ws.title = "产量记录"

    header_fill = PatternFill(start_color="4472C4", end_color="4472C4", fill_type="solid")
    header_font_white = Font(bold=True, size=11, color="FFFFFF")
    thin_border = Border(
        left=Side(style="thin"),
        right=Side(style="thin"),
        top=Side(style="thin"),
        bottom=Side(style="thin"),
    )

    headers = ["车间", "产品名称", "批号", "生产日期", "结束日期", "重量", "单位", "备注"]
    for col, header in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col, value=header)
        cell.font = header_font_white
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = thin_border

    for row_idx, r in enumerate(records, 2):
        ws.cell(row=row_idx, column=1, value=r.workshop)
        ws.cell(row=row_idx, column=2, value=r.product_name)
        ws.cell(row=row_idx, column=3, value=r.batch_no)
        ws.cell(row=row_idx, column=4, value=r.production_date.isoformat() if r.production_date else "")
        ws.cell(row=row_idx, column=5, value=r.end_date.isoformat() if r.end_date else "")
        ws.cell(row=row_idx, column=6, value=r.weight)
        ws.cell(row=row_idx, column=7, value=r.unit)
        ws.cell(row=row_idx, column=8, value=r.notes or "")
        for col in range(1, 9):
            ws.cell(row=row_idx, column=col).border = thin_border

    column_widths = [12, 20, 15, 12, 12, 10, 8, 20]
    for col, width in enumerate(column_widths, 1):
        ws.column_dimensions[chr(64 + col)].width = width

    output = io.BytesIO()
    wb.save(output)
    return output.getvalue()


async def _store_export_artifact(
    content: bytes,
    *,
    filename: str | None = None,
    ascii_filename: str | None = None,
) -> dict[str, Any]:
    """把导出的 XLSX 存入对象存储，返回可供下载端点使用的描述。"""
    timestamp = datetime.now(UTC).strftime("%Y%m%d_%H%M%S")
    object_key = f"{_EXPORT_OBJECT_PREFIX}/{uuid.uuid4()}.xlsx"
    await asyncio.to_thread(upload_object, _STORAGE_MODULE, object_key, content, len(content), _EXCEL_MEDIA_TYPE)
    return {
        "object_key": object_key,
        "filename": filename or f"产量记录_{timestamp}.xlsx",
        "ascii_filename": ascii_filename or f"product_outputs_{timestamp}.xlsx",
        "media_type": _EXCEL_MEDIA_TYPE,
    }


@router.post(
    "/product-output/export",
    summary="提交产量记录导出任务（异步）",
    response_model=AsyncJobAcceptedResponse,
    status_code=202,
)
async def export_product_outputs(
    current_user: RequiredUser,
    data: ProductOutputExportRequest,
    ctx: PermissionContext = Depends(require_permission("production:product-output:export")),
) -> AsyncJobAcceptedResponse:
    """导出产量记录为 XLSX（异步任务：轮询 /export-jobs/{job_id}，完成后下载）"""
    filters = data.model_dump()

    async def _run(_job_id: uuid.UUID) -> dict[str, Any]:
        try:
            async with async_session_factory() as job_db:
                service = ProductOutputService(job_db)
                records, _ = await service.get_list(skip=0, limit=10000, **filters)
                content = _build_export_workbook(records)
            return await _store_export_artifact(content)
        except Exception as exc:
            logger.exception("产量记录导出失败", extra={"biz_module": "production"})
            raise RuntimeError("导出失败，请稍后重试") from exc

    job_id = await submit_job(_EXPORT_JOB_NAME, _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.get(
    "/product-output/export-jobs/{job_id}",
    summary="查询导出任务状态",
    response_model=AsyncJobStateResponse,
)
async def get_export_job(
    job_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:export")),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobStateResponse:
    job = await JobRepository(db).get(job_id)
    if job is None or job.name not in _EXPORT_JOB_NAMES:
        raise NotFoundException("导出任务", str(job_id))
    state = AsyncJobState(
        job_id=str(job.id),
        status=_job_status(job.state),
        result=job.result if job.state == JOB_DONE and isinstance(job.result, dict) else None,
        error=job.error if job.state == JOB_FAILED else None,
    )
    return AsyncJobStateResponse(data=state)


@router.get(
    "/product-output/export-jobs/{job_id}/download",
    response_class=Response,
    summary="下载导出的产量记录 Excel",
)
async def download_export_job(
    job_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:export")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    job = await JobRepository(db).get(job_id)
    if job is None or job.name not in _EXPORT_JOB_NAMES or job.state != JOB_DONE or not isinstance(job.result, dict):
        raise NotFoundException("导出文件", str(job_id))
    object_key = job.result.get("object_key")
    filename = job.result.get("filename")
    ascii_filename = job.result.get("ascii_filename")
    if not (isinstance(object_key, str) and isinstance(filename, str) and isinstance(ascii_filename, str)):
        raise NotFoundException("导出文件", str(job_id))
    artifact = await asyncio.to_thread(get_object, _STORAGE_MODULE, object_key)
    if artifact is None:
        raise NotFoundException("导出文件", str(job_id))
    content, content_type = artifact
    disposition = f"attachment; filename=\"{ascii_filename}\"; filename*=UTF-8''{quote(filename)}"
    return Response(
        content=content,
        media_type=content_type or _EXCEL_MEDIA_TYPE,
        headers={"Content-Disposition": disposition},
    )


@router.get("/product-output/annual-review", summary="获取年度回顾数据")
async def get_annual_review(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:read")),
    year: int = Query(..., description="年份"),
    db: AsyncSession = Depends(get_db),
) -> AnnualReviewApiResponse:
    """获取年度回顾数据"""
    service = ProductOutputService(db)
    data = await service.get_annual_review(year)
    return AnnualReviewApiResponse(data=data)


def _build_annual_review_workbook(data: Any) -> bytes:
    """构建年度回顾 4-Sheet Excel 二进制内容。"""
    from io import BytesIO

    from openpyxl import Workbook

    wb = Workbook()

    # Sheet 1: 年度概览
    ws1 = wb.active
    ws1.title = "年度概览"
    ws1.append(["指标", "数值"])
    ws1.append(["年度总产量(kg)", data.overview.total_weight])
    ws1.append(["去年总产量(kg)", data.overview.previous_year_weight])
    ws1.append(["产量同比(%)", data.overview.weight_yoy])
    ws1.append(["年度总批次", data.overview.total_batches])
    ws1.append(["去年总批次", data.overview.previous_year_batches])
    ws1.append(["批次同比(%)", data.overview.batch_yoy])
    ws1.append(["活跃车间数", data.overview.active_workshops])
    ws1.append(["活跃产品数", data.overview.active_products])

    # Sheet 2: 月度趋势
    ws2 = wb.create_sheet("月度趋势")
    ws2.append(["月份", "当年产量(kg)", "去年产量(kg)"])
    for item in data.monthly_trend:
        ws2.append([item.month, item.current_year_weight, item.previous_year_weight])

    # Sheet 3: 车间排名
    ws3 = wb.create_sheet("车间排名")
    ws3.append(["排名", "车间", "总产量(kg)", "批次数"])
    for i, wr in enumerate(data.workshop_ranking, 1):
        ws3.append([i, wr.workshop, wr.total_weight, wr.batch_count])

    # Sheet 4: TOP产品
    ws4 = wb.create_sheet("TOP产品")
    ws4.append(["排名", "产品名称", "车间", "总产量(kg)", "批次数", "平均批次重量(kg)"])
    for tp in data.top_products:
        ws4.append([tp.rank, tp.product_name, tp.workshop, tp.total_weight, tp.batch_count, tp.avg_weight])

    output = BytesIO()
    wb.save(output)
    return output.getvalue()


@router.post(
    "/product-output/annual-review/export",
    summary="提交年度回顾Excel导出任务（异步）",
    response_model=AsyncJobAcceptedResponse,
    status_code=202,
)
async def export_annual_review(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:export")),
    year: int = Query(..., description="年份"),
) -> AsyncJobAcceptedResponse:
    """导出年度回顾 Excel（异步任务：轮询 /export-jobs/{job_id}，完成后经 /download 下载）"""

    async def _run(_job_id: uuid.UUID) -> dict[str, Any]:
        try:
            async with async_session_factory() as job_db:
                service = ProductOutputService(job_db)
                data = await service.get_annual_review(year)
                content = _build_annual_review_workbook(data)
            return await _store_export_artifact(
                content,
                filename=f"年度回顾_{year}年.xlsx",
                ascii_filename=f"annual_review_{year}.xlsx",
            )
        except Exception as exc:
            logger.exception("年度回顾导出失败", extra={"biz_module": "production", "year": year})
            raise RuntimeError("导出失败，请稍后重试") from exc

    job_id = await submit_job(_ANNUAL_REVIEW_EXPORT_JOB_NAME, _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.get("/product-output/{record_id}", response_model=ProductOutputApiResponse, summary="获取产量记录详情")
async def get_product_output(
    record_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:read")),
    db: AsyncSession = Depends(get_db),
) -> ProductOutputApiResponse:
    """获取单条产量记录"""
    service = ProductOutputService(db)
    record = await service.get_by_id(record_id)
    if not record:
        raise NotFoundException("产量记录", str(record_id))
    return ProductOutputApiResponse(data=ProductOutputResponse.model_validate(record))


@router.post("/product-output", response_model=ProductOutputApiResponse, summary="新建产量记录")
async def create_product_output(
    data: ProductOutputCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:create")),
    db: AsyncSession = Depends(get_db),
) -> ProductOutputApiResponse:
    """新建产量记录"""
    service = ProductOutputService(db)
    record = await service.create(data)
    return ProductOutputApiResponse(
        data=ProductOutputResponse.model_validate(record),
        message="创建成功",
    )


@router.put("/product-output/{record_id}", response_model=ProductOutputApiResponse, summary="更新产量记录")
async def update_product_output(
    record_id: uuid.UUID,
    data: ProductOutputUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:update")),
    db: AsyncSession = Depends(get_db),
) -> ProductOutputApiResponse:
    """更新产量记录"""
    service = ProductOutputService(db)
    existing = await service.get_by_id(record_id)
    if not existing:
        raise NotFoundException("产量记录", str(record_id))
    record = await service.update(record_id, data)
    return ProductOutputApiResponse(
        data=ProductOutputResponse.model_validate(record),
        message="更新成功",
    )


@router.delete("/product-output/batch", summary="批量删除产量记录")
async def batch_delete_product_outputs(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:delete")),
    ids: str = Query(..., description="逗号分隔的记录 ID 列表"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[BatchDeleteResponse]:
    """批量软删除产量记录"""
    try:
        id_list = [uuid.UUID(id_str.strip()) for id_str in ids.split(",") if id_str.strip()]
    except ValueError as exc:
        raise BadRequestException("记录 ID 格式不正确") from exc
    if not id_list:
        raise BadRequestException("未提供有效的记录 ID")
    service = ProductOutputService(db)
    count = 0
    for record_id in id_list:
        success = await service.delete(record_id)
        if success:
            count += 1
    return DataResponse(data=BatchDeleteResponse(deleted=count), message=f"成功删除 {count} 条记录")


@router.delete("/product-output/{record_id}", summary="删除产量记录")
async def delete_product_output(
    record_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:delete")),
    db: AsyncSession = Depends(get_db),
) -> MessageApiResponse:
    """软删除产量记录"""
    service = ProductOutputService(db)
    success = await service.delete(record_id)
    if not success:
        raise NotFoundException("产量记录", str(record_id))
    return MessageApiResponse(message="删除成功")


async def parse_import_file(file: UploadFile, db: AsyncSession) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """解析导入文件，返回 (有效记录，无效记录)

    返回格式:
    - 有效记录：包含所有字段 + product_found (bool) + is_duplicate (bool)
    - 无效记录：包含错误信息
    """
    products_result = await db.execute(select(Product).where(not_(Product.is_deleted)))
    all_products = products_result.scalars().all()
    product_map: dict[tuple[str, str], uuid.UUID] = {}
    for p in all_products:
        workshop_key = p.workshop.replace(" ", "")
        product_map[(workshop_key, p.name)] = p.id

    filename = file.filename or ""
    file_ext = filename.lower().split(".")[-1] if "." in filename else ""
    content = await file.read()

    records_data = []
    invalid_records = []

    def parse_row(row_dict: dict[str, Any], row_num: int) -> None:
        workshop = str(row_dict.get("车间", "") or "").strip().replace(" ", "")
        product_name = str(row_dict.get("产品名称", "") or "").strip()
        batch_no = str(row_dict.get("批号", "") or "").strip()

        production_date_val = row_dict.get("生产日期")
        if production_date_val is not None and hasattr(production_date_val, "strftime"):
            production_date_str = production_date_val.strftime("%Y-%m-%d")
        else:
            production_date_str = str(production_date_val or "").strip()

        end_date_val = row_dict.get("结束日期")
        if end_date_val is not None and hasattr(end_date_val, "strftime"):
            end_date_str = end_date_val.strftime("%Y-%m-%d")
        else:
            end_date_str = str(end_date_val or "").strip()

        weight_val = row_dict.get("重量")
        weight_str = str(weight_val).strip() if weight_val is not None else ""
        unit = str(row_dict.get("单位", "kg") or "kg").strip() or "kg"
        notes = str(row_dict.get("备注", "") or "").strip() or None

        # 检查必填字段
        if not workshop or not product_name or not batch_no or not production_date_str:
            invalid_records.append({"row": row_num, "error": "缺少必填字段", "data": row_dict})
            return

        # 重量为空按 0 导入（与飞书导入口径一致）
        if not weight_str:
            weight = 0.0
        else:
            try:
                weight = float(weight_str)
            except ValueError:
                invalid_records.append({"row": row_num, "error": f"重量格式错误：{weight_str}", "data": row_dict})
                return

        # 匹配产品
        product_id = product_map.get((workshop, product_name))
        product_found = product_id is not None

        # 解析日期
        try:
            prod_date = date.fromisoformat(production_date_str)
            end_date = date.fromisoformat(end_date_str) if end_date_str else None
        except ValueError as e:
            invalid_records.append({"row": row_num, "error": f"日期格式错误：{e}", "data": row_dict})
            return

        records_data.append(
            {
                "workshop": workshop,
                "product_name": product_name,
                "product_id": product_id,
                "batch_no": batch_no,
                "production_date": prod_date,
                "end_date": end_date,
                "weight": weight,
                "unit": unit,
                "notes": notes,
                "product_found": product_found,
                "row_num": row_num,
            }
        )

    if file_ext == "xlsx":
        from openpyxl import load_workbook

        # data_only=True：单元格存的是公式时读取缓存的计算结果，而不是公式文本（如 =D2+1）
        wb = load_workbook(filename=io.BytesIO(content), data_only=True)
        ws = wb.active
        headers_row = [cell.value for cell in ws[1]]
        for i, row in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
            if not any(row):
                continue
            row_dict = dict(zip(headers_row, row))
            parse_row(row_dict, i)
    else:
        text_content = content.decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(text_content))
        for i, row in enumerate(reader, start=2):
            parse_row(row, i)

    return records_data, invalid_records


@router.post("/product-output/import/preview", summary="预览导入文件")
async def preview_import(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:import")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[PreviewImportResponse]:
    """预览导入文件，返回解析结果（不写入数据库）"""
    records_data, invalid_records = await parse_import_file(file, db)

    # 检查重复
    existing_result = await db.execute(
        select(ProductOutput.batch_no, ProductOutput.product_id).where(
            not_(ProductOutput.is_deleted),
        )
    )
    existing_pairs = set((row.batch_no, row.product_id) for row in existing_result.all())

    for record in records_data:
        record["is_duplicate"] = (record["batch_no"], record["product_id"]) in existing_pairs

    new_count = sum(1 for r in records_data if r["product_found"] and not r["is_duplicate"])
    duplicate_count = sum(1 for r in records_data if r["is_duplicate"])
    not_found_count = sum(1 for r in records_data if not r["product_found"])

    payload = {
        "total_rows": len(records_data) + len(invalid_records),
        "valid_records": len(records_data),
        "invalid_records": len(invalid_records),
        "new_records": new_count,
        "duplicate_records": duplicate_count,
        "not_found_product": not_found_count,
        "records": records_data,
        "invalid_details": invalid_records,
    }
    return DataResponse(data=PreviewImportResponse.model_validate(payload))


@router.post("/product-output/import", summary="导入产量记录")
async def import_product_outputs(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:import")),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ImportResponse]:
    """通过 CSV 或 XLSX 文件批量导入产量记录"""
    import time

    batch_id = f"batch_{int(time.time())}"

    records_data, invalid_records = await parse_import_file(file, db)

    if not records_data:
        raise BadRequestException("未找到有效数据，请检查文件格式")

    # 按 (批号 + 产品ID) 组合检查重复
    existing_result = await db.execute(
        select(ProductOutput.batch_no, ProductOutput.product_id).where(
            not_(ProductOutput.is_deleted),
        )
    )
    existing_pairs = set((row.batch_no, row.product_id) for row in existing_result.all())

    new_records = [r for r in records_data if (r["batch_no"], r["product_id"]) not in existing_pairs]
    skipped_count = len(records_data) - len(new_records)

    if not new_records:
        raise BadRequestException(f"所有 {skipped_count} 条记录的批号已存在，跳过导入")

    # 添加批次ID
    for record in new_records:
        record["import_batch_id"] = batch_id
        # 移除预览用的临时字段
        record.pop("product_found", None)
        record.pop("row_num", None)

    service = ProductOutputService(db)
    count = await service.batch_import(new_records)

    message = f"成功导入 {count} 条记录"
    if skipped_count > 0:
        message += f"，跳过 {skipped_count} 条重复批号"

    return DataResponse(
        data=ImportResponse(imported=count, skipped=skipped_count, batch_id=batch_id),
        message=message,
    )


@router.delete("/product-output/import/{batch_id}", summary="撤销导入批次")
async def undo_import(
    current_user: RequiredUser,
    batch_id: str,
    ctx: PermissionContext = Depends(require_permission("production:product-output:import")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[UndoImportResponse]:
    """撤销指定批次的导入记录"""
    result = await db.execute(
        select(ProductOutput).where(
            ProductOutput.import_batch_id == batch_id,
            not_(ProductOutput.is_deleted),
        )
    )
    records = result.scalars().all()

    if not records:
        raise NotFoundException("导入批次", batch_id)

    count = len(records)
    for record in records:
        record.is_deleted = True

    await db.commit()

    return DataResponse(data=UndoImportResponse(deleted=count, batch_id=batch_id))


async def _resolve_bitable_table_id(app_token: str, table_id: str) -> str:
    """未指定 table_id 时自动取多维表格的第一张表。"""
    if table_id:
        return table_id
    try:
        bitable_temp = BitableClient(app_token=app_token)
        tables = await bitable_temp.get_tables()
    except Exception as exc:
        logger.exception(
            "获取飞书多维表格列表失败",
            extra={"biz_module": "production", "table_id": table_id},
        )
        raise RuntimeError("获取飞书表格列表失败，请稍后重试") from exc
    if not tables:
        raise RuntimeError("该多维表格中没有数据表")
    resolved = str(tables[0].get("table_id", ""))
    if not resolved:
        raise RuntimeError("无法自动获取表格 ID，请在链接中指定 table 参数")
    return resolved


async def _import_outputs_from_bitable(db: AsyncSession, app_token: str, table_id: str) -> ImportResponse:
    """从飞书多维表格读取记录并批量导入产量记录（在后台任务会话中执行）。"""
    from app.modules.production.product.feishu.bitable import ProductBitableClient

    resolved_table_id = await _resolve_bitable_table_id(app_token, table_id)
    bitable = ProductBitableClient(app_token=app_token, table_id=resolved_table_id)
    records = await bitable.search_records(page_size=500)

    if not records:
        raise RuntimeError("多维表格中没有数据")

    def _extract_text(value: Any) -> str:
        if value is None:
            return ""
        if isinstance(value, list):
            if value and isinstance(value[0], dict):
                return str(value[0].get("text", ""))
            return ""
        if isinstance(value, dict):
            return str(value.get("text", value.get("link", "")))
        return str(value)

    def _extract_number(value: Any) -> float:
        if value is None:
            return 0.0
        if isinstance(value, (int, float)):
            return float(value)
        if isinstance(value, list) and value:
            return float(value[0]) if value[0] else 0.0
        try:
            return float(str(value))
        except (ValueError, TypeError):
            return 0.0

    def _extract_date(value: Any) -> str:
        if value is None:
            return ""
        if isinstance(value, (int, float)):
            beijing_tz = timezone(timedelta(hours=8))
            dt = datetime.fromtimestamp(value / 1000, tz=UTC).astimezone(beijing_tz)
            return dt.strftime("%Y-%m-%d")
        if isinstance(value, list) and value:
            return _extract_date(value[0])
        return str(value)

    field_mapping = {
        "车间": "workshop",
        "生产车间": "workshop",
        "车间（生产车间）": "workshop",
        "产品名称": "product_name",
        "产品": "product_name",
        "产品名称（产品）": "product_name",
        "批号": "batch_no",
        "批次编号": "batch_no",
        "批号（批次编号）": "batch_no",
        "生产日期": "production_date",
        "生产开始日": "production_date",
        "生产日期（生产开始日）": "production_date",
        "结束日期": "end_date",
        "完工日": "end_date",
        "结束日期（完工日）": "end_date",
        "重量": "weight",
        "产出量": "weight",
        "重量（产出量）": "weight",
        "单位": "unit",
        "计量单位": "unit",
        "单位（计量单位）": "unit",
        "备注": "notes",
        "说明": "notes",
        "备注（说明）": "notes",
    }

    text_fields = {"workshop", "product_name", "batch_no", "unit", "notes"}
    number_fields = {"weight"}
    date_fields = {"production_date", "end_date"}

    records_data: list[dict[str, Any]] = []
    invalid_skipped = 0
    for record in records:
        fields = record.get("fields", {})
        if not fields:
            continue

        mapped: dict[str, Any] = {}
        for feishu_field, system_field in field_mapping.items():
            if feishu_field in fields:
                raw_value = fields[feishu_field]
                if system_field in text_fields:
                    mapped[system_field] = _extract_text(raw_value)
                elif system_field in number_fields:
                    mapped[system_field] = _extract_number(raw_value)
                elif system_field in date_fields:
                    mapped[system_field] = _extract_date(raw_value)

        workshop = str(mapped.get("workshop", "")).strip()
        product_name = str(mapped.get("product_name", "")).strip()
        batch_no = str(mapped.get("batch_no", "")).strip()
        production_date_str = str(mapped.get("production_date", "")).strip()
        end_date_str = str(mapped.get("end_date", "")).strip()
        weight = float(mapped.get("weight", 0))
        unit = str(mapped.get("unit", "kg")).strip() or "kg"
        notes = str(mapped.get("notes", "")).strip() or None

        if not workshop or not product_name or not batch_no or not production_date_str:
            invalid_skipped += 1
            logger.warning(
                "飞书记录缺少必填字段，已跳过",
                extra={
                    "biz_module": "production",
                    "table_id": resolved_table_id,
                    "batch_no": batch_no,
                    "workshop": workshop,
                },
            )
            continue

        try:
            records_data.append(
                {
                    "workshop": workshop,
                    "product_name": product_name,
                    "batch_no": batch_no,
                    "production_date": date.fromisoformat(production_date_str),
                    "end_date": date.fromisoformat(end_date_str) if end_date_str else None,
                    "weight": weight,
                    "unit": unit,
                    "notes": notes,
                }
            )
        except ValueError:
            invalid_skipped += 1
            logger.warning(
                "飞书记录日期格式非法，已跳过",
                extra={
                    "biz_module": "production",
                    "table_id": resolved_table_id,
                    "batch_no": batch_no,
                    "production_date": production_date_str,
                    "end_date": end_date_str,
                },
            )
            continue

    if not records_data:
        raise RuntimeError("未找到有效数据，请检查多维表格字段")

    existing_keys = set()
    for record_data in records_data:
        existing_keys.add(
            f"{record_data['product_name']}|{record_data['workshop']}|"
            f"{record_data['batch_no']}|{record_data['production_date']}"
        )

    # Check existing records in DB using parameterized queries
    existing_in_db: set[str] = set()
    if existing_keys:
        conditions = []
        for k in existing_keys:
            parts = k.split("|")
            conditions.append(
                and_(
                    ProductOutput.product_name == parts[0],
                    ProductOutput.workshop == parts[1],
                    ProductOutput.batch_no == parts[2],
                    ProductOutput.production_date == parts[3],
                )
            )
        result = await db.execute(
            select(
                ProductOutput.product_name,
                ProductOutput.workshop,
                ProductOutput.batch_no,
                ProductOutput.production_date,
            ).where(
                not_(ProductOutput.is_deleted),
                or_(*conditions),
            )
        )
        for row in result.fetchall():
            existing_in_db.add(f"{row[0]}|{row[1]}|{row[2]}|{row[3]}")

    filtered_records = []
    skipped_count = invalid_skipped
    for record_data in records_data:
        batch_key = (
            f"{record_data['product_name']}|{record_data['workshop']}|"
            f"{record_data['batch_no']}|{record_data['production_date']}"
        )
        if batch_key in existing_in_db:
            skipped_count += 1
            continue
        filtered_records.append(record_data)

    if not filtered_records:
        return ImportResponse(imported=0, skipped=skipped_count, batch_id="")

    # Match product_id
    product_cache: dict[str, uuid.UUID | None] = {}
    for record_data in filtered_records:
        cache_key = f"{record_data['product_name']}|{record_data['workshop']}"
        if cache_key not in product_cache:
            result = await db.execute(
                text(
                    "SELECT id FROM production.products WHERE name = :name "
                    "AND workshop = :workshop AND is_deleted = false LIMIT 1"
                ),
                {"name": record_data["product_name"], "workshop": record_data["workshop"]},
            )
            result_row = result.first()
            product_cache[cache_key] = result_row[0] if result_row else None
        record_data["product_id"] = product_cache[cache_key]

    service = ProductOutputService(db)
    count = await service.batch_import(filtered_records)
    return ImportResponse(imported=count, skipped=skipped_count, batch_id="")


@router.post(
    "/product-output/import-from-bitable",
    summary="从飞书多维表格导入产量记录（异步）",
    response_model=AsyncJobAcceptedResponse,
    status_code=202,
)
async def import_from_bitable(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:import")),
    app_token: str = Query(..., description="飞书多维表格 app_token"),
    table_id: str = Query("", description="飞书多维表格 table_id（不填则自动获取第一个表）"),
) -> AsyncJobAcceptedResponse:
    """从飞书多维表格批量导入产量记录（异步任务：轮询 /import-from-bitable/jobs/{job_id}）"""
    if not app_token:
        raise BadRequestException("请提供 app_token")

    async def _run(_job_id: uuid.UUID) -> dict[str, Any]:
        try:
            async with async_session_factory() as job_db:
                result = await _import_outputs_from_bitable(job_db, app_token, table_id)
            return {"result": result.model_dump(mode="json")}
        except RuntimeError:
            logger.exception(
                "从飞书多维表格导入失败",
                extra={"biz_module": "production", "table_id": table_id},
            )
            raise
        except Exception as exc:
            logger.exception(
                "从飞书多维表格导入异常",
                extra={"biz_module": "production", "table_id": table_id},
            )
            raise RuntimeError("从飞书多维表格导入失败，请稍后重试") from exc

    job_id = await submit_job(_IMPORT_BITABLE_JOB_NAME, _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.get(
    "/product-output/import-from-bitable/jobs/{job_id}",
    summary="查询从飞书导入任务状态",
    response_model=OutputJobStateApiResponse[ImportResponse],
)
async def get_import_from_bitable_job(
    job_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-output:import")),
    db: AsyncSession = Depends(get_db),
) -> OutputJobStateApiResponse[ImportResponse]:
    job = await JobRepository(db).get(job_id)
    if job is None or job.name != _IMPORT_BITABLE_JOB_NAME:
        raise NotFoundException("导入任务", str(job_id))
    result: ImportResponse | None = None
    if job.state == JOB_DONE and isinstance(job.result, dict):
        raw = job.result.get("result")
        if isinstance(raw, dict):
            result = ImportResponse.model_validate(raw)
    state = OutputJobState[ImportResponse](
        status=_job_status(job.state),
        result=result,
        error=job.error if job.state == JOB_FAILED else None,
    )
    return OutputJobStateApiResponse[ImportResponse](data=state)
