"""CPV Import API routes."""

import json
import uuid

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import BadRequestException
from app.core.response import DataResponse
from app.modules.quality.cpv import service
from app.modules.quality.cpv.schemas import (
    CpvImportColumn,
    CpvImportConfirmRequest,
    CpvImportPreviewResponse,
    CpvImportTaskResponse,
)
from app.shared.schemas import PaginationMeta

router = APIRouter()


@router.post(
    "/import/preview",
    summary="上传Excel预览",
    response_model=DataResponse[CpvImportPreviewResponse],
)
async def preview_import(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:import")),
    file: UploadFile = File(...),
    product_id: uuid.UUID = Query(..., description="产品ID"),
    data_type: str = Query(..., description="数据类型: CPP/CQA"),
    import_mode: str = Query("create", description="导入模式: create/update/overwrite"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[CpvImportPreviewResponse]:
    """上传Excel文件并预览导入数据"""

    if not file.filename or not file.filename.endswith((".xlsx", ".xls")):
        raise BadRequestException("请上传 Excel 文件 (.xlsx, .xls)")

    file_content = await file.read()

    preview = await service.preview_import(db, file_content, product_id, data_type, import_mode)

    return DataResponse[CpvImportPreviewResponse](data=preview)


@router.post(
    "/import/confirm",
    summary="确认导入",
    response_model=DataResponse[CpvImportTaskResponse],
)
async def confirm_import(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:import")),
    file: UploadFile = File(...),
    product_id: uuid.UUID = Form(..., description="产品ID"),
    data_type: str = Form(..., description="数据类型: CPP/CQA"),
    import_mode: str = Form("create", description="导入模式: create/update/overwrite"),
    file_name: str = Form(..., description="文件名"),
    skip_errors: bool = Form(False, description="跳过错误行"),
    columns_json: str | None = Form(None, description="列映射 JSON（预览确认后的映射）"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[CpvImportTaskResponse]:
    """确认导入Excel数据"""

    file_content = await file.read()

    current_user_id = None

    if current_user:
        current_user_id = current_user.id

    columns: list[CpvImportColumn] | None = None
    if columns_json:
        try:
            payload = json.loads(columns_json)
            columns = [CpvImportColumn.model_validate(item) for item in payload]
        except (ValueError, TypeError) as exc:
            raise BadRequestException("列映射格式错误，请重新预览后再导入") from exc

    request = CpvImportConfirmRequest(
        product_id=product_id,
        data_type=data_type,
        import_mode=import_mode,
        file_name=file_name,
        skip_errors=skip_errors,
        columns=columns,
    )

    task = await service.confirm_import(db, file_content, request, current_user_id)

    return DataResponse[CpvImportTaskResponse](data=task)


@router.get(
    "/import/tasks",
    summary="获取导入任务列表",
    response_model=DataResponse[list[CpvImportTaskResponse]],
)
async def get_import_tasks(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:import")),
    product_id: uuid.UUID | None = Query(None, description="产品ID"),
    page: int = Query(1, ge=1, description="页码"),
    page_size: int = Query(20, ge=1, le=200, description="每页数量"),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[list[CpvImportTaskResponse]]:
    """获取导入任务列表"""

    tasks, total = await service.get_import_tasks(db, product_id, page, page_size)

    return DataResponse[list[CpvImportTaskResponse]](
        data=tasks,
        meta=PaginationMeta(page=page, page_size=page_size, total=total),
    )


@router.get(
    "/import/tasks/{task_id}",
    summary="获取导入任务详情",
    response_model=DataResponse[CpvImportTaskResponse],
)
async def get_import_task(
    current_user: RequiredUser,
    task_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:import")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[CpvImportTaskResponse]:
    """获取导入任务详情"""

    task = await service.get_import_task_by_id(db, task_id)

    return DataResponse[CpvImportTaskResponse](data=task)
