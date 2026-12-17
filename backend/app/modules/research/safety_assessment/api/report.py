"""反应安全评估报告导出与母本文件接口。"""

from __future__ import annotations

import logging
import uuid
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import AppException
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment import schemas
from app.modules.research.safety_assessment.service import report as report_service

logger = logging.getLogger(__name__)

router = APIRouter()

_PERM_EXPORT = "research:safety-assessment:export"
_PERM_TEMPLATE = "research:safety-assessment:template"
_PERM_READ = "research:safety-assessment:read"
_PERM_UPDATE = "research:safety-assessment:update"


@router.post(
    "/reactions/{reaction_id}/report/export",
    response_model=schemas.SaReportExportApiResponse,
    summary="导出反应安全评估报告（docx）",
)
async def export_report_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_EXPORT)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaReportExportApiResponse:
    data = await report_service.export_report(db, reaction_id, current_user.id)
    await db.commit()
    return schemas.SaReportExportApiResponse(data=data)


@router.get(
    "/report-templates",
    response_model=schemas.SaTemplateFileListApiResponse,
    summary="获取报告母本列表（无母本时自动播种内置母本）",
)
async def list_report_templates_api(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_TEMPLATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaTemplateFileListApiResponse:
    data = await report_service.list_templates(db)
    await db.commit()
    return schemas.SaTemplateFileListApiResponse(data=data)


@router.post(
    "/report-templates",
    response_model=schemas.SaTemplateFileApiResponse,
    summary="上传替换报告母本（必须包含 21 个键位）",
)
async def upload_report_template_api(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_TEMPLATE)),
    file: UploadFile = File(..., description="报告母本 .docx"),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaTemplateFileApiResponse:
    data = await report_service.replace_template(db, file, current_user.id)
    await db.commit()
    return schemas.SaTemplateFileApiResponse(data=data)


@router.get(
    "/report-templates/{template_id}/download",
    summary="下载报告母本",
)
async def download_report_template_api(
    template_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_TEMPLATE)),
    db: AsyncSession = Depends(get_db),
) -> Response:
    template, content, content_type = await report_service.load_template_file(db, template_id)
    download_name = template.file_name or "报告母本.docx"
    # 文件下载需要直接控制响应头，属规范允许绕过 response_model 的场景
    return Response(
        content=content,
        media_type=content_type,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(download_name)}"},
    )


@router.delete(
    "/report-templates/{template_id}",
    response_model=schemas.SaTemplateFileListApiResponse,
    summary="作废报告母本（之后列表会重新播种内置母本）",
)
async def delete_report_template_api(
    template_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_TEMPLATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaTemplateFileListApiResponse:
    await report_service.delete_template(db, template_id, current_user.id)
    await db.commit()
    # 重新读一次：此时 ensure_template 会补回内置母本，前端无需自己再拉一遍
    data = await report_service.list_templates(db)
    await db.commit()
    return schemas.SaTemplateFileListApiResponse(data=data)


__all__ = ["router"]

@router.get(
    "/reports/exports",
    response_model=schemas.SaReportExportPageApiResponse,
    summary="历史导出报告列表（按反应或项目）",
)
async def list_report_exports_api(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    project_id: uuid.UUID | None = Query(default=None),
    reaction_id: uuid.UUID | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaReportExportPageApiResponse:
    rows, total = await repo.list_report_exports(
        db, project_id=project_id, reaction_id=reaction_id, page=page, page_size=page_size
    )
    return schemas.SaReportExportPageApiResponse(
        data=schemas.ReportExportPage(
            items=[schemas.ReportExportItem.model_validate(row) for row in rows],
            total=total,
            page=page,
            page_size=page_size,
        )
    )


@router.post(
    "/reports/exports/cleanup",
    response_model=schemas.SaReportExportCleanupApiResponse,
    summary="批量清理历史导出记录（默认只软删记录，文件保留）",
)
async def cleanup_report_exports_api(
    payload: schemas.ReportExportCleanupRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaReportExportCleanupApiResponse:
    result = await report_service.cleanup_report_exports(
        db,
        project_id=payload.project_id,
        reaction_id=payload.reaction_id,
        keep_latest=payload.keep_latest,
        before_days=payload.before_days,
        remove_files=payload.remove_files,
        user_id=current_user.id,
    )
    await db.commit()
    return schemas.SaReportExportCleanupApiResponse(
        data=schemas.ReportExportCleanupResult(**result),
        message=f"已清理 {result['deleted']} 条记录，保留 {result['kept']} 条",
    )


@router.delete(
    "/reports/exports/{export_id}",
    summary="删除一条导出记录（软删，文件保留）",
)
async def delete_report_export_api(
    export_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    row = await repo.get_report_export(db, export_id)
    if row is None:
        raise AppException(status_code=404, message="导出记录不存在")
    row.is_deleted = True
    row.updated_by = current_user.id
    await db.commit()
    return {"deleted": True}
