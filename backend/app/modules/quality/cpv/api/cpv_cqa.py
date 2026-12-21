"""CPV · CQA 分析接口。"""

from __future__ import annotations

import uuid
from datetime import date
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory, get_db
from app.core.deps import RequiredUser
from app.core.exceptions import NotFoundException
from app.core.job_models import JOB_DONE, JOB_FAILED
from app.core.job_repository import JobRepository
from app.core.jobs import submit_job
from app.modules.quality.cpv import service
from app.modules.quality.cpv.schemas.cpv_cqa import (
    CpvCqaAiAnalysis,
    CpvCqaAiJobAccepted,
    CpvCqaAiJobAcceptedApiResponse,
    CpvCqaAiJobState,
    CpvCqaAiJobStateApiResponse,
    CpvCqaAnalysisApiResponse,
    CpvCqaChipsApiResponse,
    CpvQcProductCandidate,
    CpvQcProductCandidateApiResponse,
    CpvQcStandardOption,
)
from app.modules.quality.qc_report import public_api as qc_api
from app.platform.permission.deps import PermissionContext, require_permission

router = APIRouter()


@router.get(
    "/qc-products",
    summary="可绑定的质量检验品种（新建品种检索用）",
    response_model=CpvQcProductCandidateApiResponse,
)
async def search_qc_products(
    current_user: RequiredUser,
    keyword: str | None = Query(default=None, description="品种名称或缩写"),
    db: AsyncSession = Depends(get_db),
    ctx: PermissionContext = Depends(require_permission("quality:cpv:create")),
) -> CpvQcProductCandidateApiResponse:
    briefs = await qc_api.search_products(db, keyword, limit=20)
    result: list[CpvQcProductCandidate] = []
    for brief in briefs:
        standards = await qc_api.list_standards(db, brief.id)
        result.append(
            CpvQcProductCandidate(
                id=brief.id,
                name=brief.name,
                abbr=brief.abbr,
                category=brief.category,
                std_codes=[standard.code for standard in standards],
                standards=[CpvQcStandardOption(id=standard.id, code=standard.code) for standard in standards],
                batch_count=brief.batch_count,
            )
        )
    return CpvQcProductCandidateApiResponse(data=result)


@router.get(
    "/products/{cpv_product_id}/cqa/chips",
    summary="CQA 考察项胶囊清单",
    response_model=CpvCqaChipsApiResponse,
)
async def get_cqa_chips(
    current_user: RequiredUser,
    cpv_product_id: uuid.UUID,
    standard_id: uuid.UUID | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
) -> CpvCqaChipsApiResponse:
    data = await service.list_cqa_chips(db, cpv_product_id, standard_id)
    return CpvCqaChipsApiResponse(data=data)


@router.get(
    "/products/{cpv_product_id}/cqa/analysis",
    summary="CQA 考察项分析（统计、过程能力、趋势、定性汇总）",
    response_model=CpvCqaAnalysisApiResponse,
)
async def get_cqa_analysis(
    current_user: RequiredUser,
    cpv_product_id: uuid.UUID,
    cqa_name: str = Query(..., description="CQA 考察项名称，如 残留溶剂"),
    standard_id: uuid.UUID | None = Query(default=None),
    item_id: uuid.UUID | None = Query(default=None, description="子项；缺省取组内第一个定量项"),
    batch_from: str | None = Query(default=None, description="起始批号"),
    batch_to: str | None = Query(default=None, description="结束批号"),
    date_from: date | None = Query(default=None, description="生产日期起"),
    date_to: date | None = Query(default=None, description="生产日期止"),
    db: AsyncSession = Depends(get_db),
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
) -> CpvCqaAnalysisApiResponse:
    data = await service.analyze_cqa(
        db,
        cpv_product_id,
        cqa_name,
        standard_id=standard_id,
        item_id=item_id,
        batch_from=batch_from,
        batch_to=batch_to,
        date_from=date_from,
        date_to=date_to,
    )
    return CpvCqaAnalysisApiResponse(data=data)


@router.get(
    "/products/{cpv_product_id}/cqa/export",
    summary="导出 CQA 明细 Excel（批次 × 检验项目）",
)
async def export_cqa_detail(
    current_user: RequiredUser,
    cpv_product_id: uuid.UUID,
    cqa_name: str | None = Query(default=None, description="CQA 考察项；缺省导出全部"),
    standard_id: uuid.UUID | None = Query(default=None),
    batch_from: str | None = Query(default=None, description="起始批号"),
    batch_to: str | None = Query(default=None, description="结束批号"),
    date_from: date | None = Query(default=None, description="生产日期起"),
    date_to: date | None = Query(default=None, description="生产日期止"),
    db: AsyncSession = Depends(get_db),
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
) -> Response:
    """导出当前筛选范围内的 CQA 明细，不设筛选即全量。"""
    content, file_name = await service.export_cqa_xlsx(
        db,
        cpv_product_id,
        cqa_name=cqa_name,
        standard_id=standard_id,
        batch_from=batch_from,
        batch_to=batch_to,
        date_from=date_from,
        date_to=date_to,
    )
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(file_name)}"},
    )


_AI_JOB_NAME = "quality.cpv-cqa-ai"


@router.post(
    "/products/{cpv_product_id}/cqa/ai-analysis",
    summary="CQA 趋势分析（提交后台任务，大模型生成，失败回退规则文本）",
    response_model=CpvCqaAiJobAcceptedApiResponse,
)
async def generate_cqa_ai_analysis(
    current_user: RequiredUser,
    cpv_product_id: uuid.UUID,
    cqa_name: str = Query(..., description="CQA 考察项名称"),
    standard_id: uuid.UUID | None = Query(default=None),
    item_id: uuid.UUID | None = Query(default=None),
    batch_from: str | None = Query(default=None, description="起始批号"),
    batch_to: str | None = Query(default=None, description="结束批号"),
    date_from: date | None = Query(default=None, description="生产日期起"),
    date_to: date | None = Query(default=None, description="生产日期止"),
    db: AsyncSession = Depends(get_db),
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
) -> CpvCqaAiJobAcceptedApiResponse:
    """提交后台任务并立刻返回 job_id。

    大模型调用最长 60 秒，不能占住 HTTP 请求；前端通过
    GET /products/{cpv_product_id}/cqa/ai-analysis/jobs/{job_id} 轮询结果。
    """

    async def runner(job_id: uuid.UUID) -> dict[str, object]:
        # 后台任务用独立会话：请求的 get_db 会话此时已随请求结束关闭
        async with async_session_factory() as session:
            data = await service.generate_cqa_analysis(
                session,
                cpv_product_id,
                cqa_name,
                standard_id=standard_id,
                item_id=item_id,
                batch_from=batch_from,
                batch_to=batch_to,
                date_from=date_from,
                date_to=date_to,
            )
        return {"result": data.model_dump(mode="json")}

    job_id = await submit_job(_AI_JOB_NAME, runner)
    return CpvCqaAiJobAcceptedApiResponse(data=CpvCqaAiJobAccepted(job_id=job_id))


@router.get(
    "/products/{cpv_product_id}/cqa/ai-analysis/jobs/{job_id}",
    summary="CQA AI 分析任务状态",
    response_model=CpvCqaAiJobStateApiResponse,
)
async def get_cqa_ai_analysis_job(
    current_user: RequiredUser,
    cpv_product_id: uuid.UUID,
    job_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
) -> CpvCqaAiJobStateApiResponse:
    job = await JobRepository(db).get(job_id)
    if job is None or job.name != _AI_JOB_NAME:
        raise NotFoundException("AI 分析任务", str(job_id))
    result_data: CpvCqaAiAnalysis | None = None
    if job.state == JOB_DONE and isinstance(job.result, dict):
        raw = job.result.get("result")
        if isinstance(raw, dict):
            result_data = CpvCqaAiAnalysis.model_validate(raw)
    state = CpvCqaAiJobState(
        status=job.state,
        result=result_data,
        error=job.error if job.state == JOB_FAILED else None,
    )
    return CpvCqaAiJobStateApiResponse(data=state)


__all__ = ["router"]
