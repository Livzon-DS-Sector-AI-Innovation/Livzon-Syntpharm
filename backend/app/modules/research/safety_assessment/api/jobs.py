"""反应安全评估异步任务状态查询。"""

from __future__ import annotations

import uuid
from typing import Literal

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import NotFoundException
from app.core.job_models import JOB_DONE, JOB_FAILED
from app.core.job_repository import JobRepository
from app.shared.schemas import AsyncJobState, AsyncJobStateResponse

router = APIRouter()

_PERM_READ = "research:safety-assessment:read"
_JOB_NAME_PREFIX = "safety_assessment_"


def _job_status(state: str) -> Literal["running", "done", "failed"]:
    if state == JOB_DONE:
        return "done"
    if state == JOB_FAILED:
        return "failed"
    return "running"


@router.get(
    "/background-jobs/{job_id}",
    response_model=AsyncJobStateResponse,
    summary="查询反应安全评估后台任务状态",
)
async def get_background_job_api(
    job_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobStateResponse:
    job = await JobRepository(db).get(job_id)
    if job is None or not job.name.startswith(_JOB_NAME_PREFIX):
        raise NotFoundException("后台任务", str(job_id))
    return AsyncJobStateResponse(
        data=AsyncJobState(
            job_id=str(job.id),
            status=_job_status(job.state),
            result=job.result if job.state == JOB_DONE and isinstance(job.result, dict) else None,
            error=job.error if job.state == JOB_FAILED else None,
        )
    )


__all__ = ["router"]
