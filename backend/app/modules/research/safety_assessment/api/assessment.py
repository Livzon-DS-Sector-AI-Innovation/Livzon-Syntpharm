"""一键评估的提交、进度查询与运行详情接口。"""

from __future__ import annotations

import logging
import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment import schemas
from app.modules.research.safety_assessment.service import assessment as assessment_service

logger = logging.getLogger(__name__)

router = APIRouter()

_PERM_READ = "research:safety-assessment:read"
# 发起评估是独立动作（与「创建反应」分开授权）：现场工艺人员可评估但不能改反应基本信息
_PERM_ASSESS = "research:safety-assessment:assess"


@router.post(
    "/reactions/{reaction_id}/assess",
    response_model=schemas.SaAssessmentSubmitApiResponse,
    summary="发起一键评估（同反应运行中则复用）",
)
async def submit_assessment_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_ASSESS)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaAssessmentSubmitApiResponse:
    data = await assessment_service.submit_assessment(db, reaction_id, current_user.id)
    await db.commit()
    return schemas.SaAssessmentSubmitApiResponse(data=data)


@router.get(
    "/jobs/{run_id}",
    response_model=schemas.SaAssessmentJobApiResponse,
    summary="查询评估进度",
)
async def get_assessment_job_api(
    run_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaAssessmentJobApiResponse:
    return schemas.SaAssessmentJobApiResponse(data=await assessment_service.get_job_status(db, run_id))


@router.get(
    "/reactions/{reaction_id}/runs",
    response_model=schemas.SaAssessmentRunListApiResponse,
    summary="反应的评估历史",
)
async def list_runs_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaAssessmentRunListApiResponse:
    rows = await repo.list_runs(db, reaction_id)
    return schemas.SaAssessmentRunListApiResponse(data=[schemas.AssessmentRunRead.model_validate(row) for row in rows])


@router.get(
    "/runs/{run_id}",
    response_model=schemas.SaAssessmentRunApiResponse,
    summary="评估运行详情（结论、投料、三废）",
)
async def get_run_api(
    run_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaAssessmentRunApiResponse:
    return schemas.SaAssessmentRunApiResponse(data=await assessment_service.get_run_detail(db, run_id))




@router.post(
    "/projects/{project_id}/assess-batch",
    response_model=schemas.SaBatchAssessApiResponse,
    summary="项目级批量评估（逐步骤提交，运行中的复用）",
)
async def submit_project_assessments_api(
    project_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_ASSESS)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaBatchAssessApiResponse:
    rows = await assessment_service.submit_project_assessments(db, project_id, current_user.id)
    await db.commit()
    return schemas.SaBatchAssessApiResponse(data=[schemas.BatchAssessItem(**row) for row in rows])


__all__ = ["router"]
