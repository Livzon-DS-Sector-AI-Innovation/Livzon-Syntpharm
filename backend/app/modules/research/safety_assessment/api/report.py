"""反应安全评估报告导出与母本文件接口。"""

from __future__ import annotations

import logging
import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory, get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import AppException
from app.core.jobs import submit_job
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment import schemas
from app.modules.research.safety_assessment.service import report as report_service
from app.shared.schemas import AsyncJobAccepted, AsyncJobAcceptedResponse

logger = logging.getLogger(__name__)

router = APIRouter()

_PERM_EXPORT = "research:safety-assessment:export"
_PERM_READ = "research:safety-assessment:read"
_PERM_UPDATE = "research:safety-assessment:update"

EXPORT_REPORT_JOB = "safety_assessment_report_export"


@router.post(
    "/reactions/{reaction_id}/report/export",
    response_model=AsyncJobAcceptedResponse,
    summary="导出反应安全评估报告（异步任务）",
)
async def export_report_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_EXPORT)),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobAcceptedResponse:
    user_id = current_user.id

    async def _runner(job_id: uuid.UUID) -> dict[str, object]:
        async with async_session_factory() as session:
            data = await report_service.export_report(session, reaction_id, user_id)
            await session.commit()
            return data.model_dump(mode="json")

    job_id = await submit_job(EXPORT_REPORT_JOB, _runner)
    logger.info(
        "safety assessment report export submitted",
        extra={"biz_module": "research", "reaction_id": str(reaction_id), "job_id": str(job_id)},
    )
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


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
    response_model=schemas.SaReportExportDeleteApiResponse,
    summary="删除一条导出记录（软删，文件保留）",
)
async def delete_report_export_api(
    export_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaReportExportDeleteApiResponse:
    row = await repo.get_report_export(db, export_id)
    if row is None:
        raise AppException(status_code=404, message="导出记录不存在")
    row.is_deleted = True
    row.updated_by = current_user.id
    await db.commit()
    return schemas.SaReportExportDeleteApiResponse(data=schemas.ReportExportDeleteResult(deleted=True))
