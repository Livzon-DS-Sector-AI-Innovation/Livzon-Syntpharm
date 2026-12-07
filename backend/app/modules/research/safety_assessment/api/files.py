"""评估附件上传与代理下载接口。"""

from __future__ import annotations

import logging
import uuid
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.modules.research.safety_assessment import schemas
from app.modules.research.safety_assessment.service import files as file_service

logger = logging.getLogger(__name__)

router = APIRouter()

_PERM_READ = "research:safety-assessment:read"
_PERM_UPDATE = "research:safety-assessment:update"


@router.post(
    "/reactions/{reaction_id}/files/equation",
    response_model=schemas.SaUploadApiResponse,
    summary="上传反应结构文件（cdxml/cdx/int）",
)
async def upload_equation_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    file: UploadFile = File(..., description="ChemDraw 结构文件"),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaUploadApiResponse:
    result = await file_service.attach_structure_file(db, reaction_id, file, current_user.id)
    await db.commit()
    return schemas.SaUploadApiResponse(data=result)


@router.post(
    "/reactions/{reaction_id}/files/thermal-report",
    response_model=schemas.SaUploadApiResponse,
    summary="上传放热研究报告 PDF",
)
async def upload_thermal_report_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    file: UploadFile = File(..., description="放热研究报告 PDF"),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaUploadApiResponse:
    result = await file_service.attach_thermal_report(db, reaction_id, file, current_user.id)
    await db.commit()
    return schemas.SaUploadApiResponse(data=result)


@router.post(
    "/reactions/{reaction_id}/files/process-description",
    response_model=schemas.SaProcessDescriptionApiResponse,
    summary="上传工艺描述 docx 并抽取正文",
)
async def upload_process_description_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    file: UploadFile = File(..., description="工艺描述 .docx"),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaProcessDescriptionApiResponse:
    result, text = await file_service.attach_process_description(db, reaction_id, file, current_user.id)
    await db.commit()
    data = schemas.SaProcessDescriptionResult(**result.model_dump(), text=text)
    return schemas.SaProcessDescriptionApiResponse(data=data)


@router.post(
    "/reactions/{reaction_id}/files/sds",
    response_model=schemas.SaUploadApiResponse,
    summary="上传物质 SDS PDF",
)
async def upload_sds_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    file: UploadFile = File(..., description="SDS PDF"),
    cas_number: str | None = Query(default=None, description="对应的 CAS 号"),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaUploadApiResponse:
    result = await file_service.attach_sds_file(db, reaction_id, file, current_user.id, cas_number)
    await db.commit()
    return schemas.SaUploadApiResponse(data=result)


@router.get("/files/download", summary="代理下载评估附件")
async def download_file_api(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    object_key: str = Query(..., description="上传接口返回的对象键"),
    file_name: str | None = Query(default=None, description="下载显示的文件名"),
) -> Response:
    content, content_type = await file_service.load_object(object_key)
    download_name = file_name or object_key.rsplit("/", 1)[-1]
    # 文件下载需要直接控制响应头，属规范允许绕过 response_model 的场景
    return Response(
        content=content,
        media_type=content_type,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(download_name)}"},
    )


__all__ = ["router"]
