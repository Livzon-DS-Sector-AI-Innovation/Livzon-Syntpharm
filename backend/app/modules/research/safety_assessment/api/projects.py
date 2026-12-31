"""总览、反应、物料与放热参数接口。"""

from __future__ import annotations

import logging
import uuid
from typing import Any

from fastapi import APIRouter, Depends, File, Query, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory, get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import AppException
from app.core.jobs import submit_job
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment import schemas
from app.modules.research.safety_assessment.service import (
    cas_lookup,
    heat_parser,
    material_duplicates,
    process_parser,
    process_quantities,
)
from app.modules.research.safety_assessment.service import files as file_service
from app.modules.research.safety_assessment.service import overall as overall_service
from app.modules.research.safety_assessment.service import prose as prose_service
from app.modules.research.safety_assessment.service import reaction as reaction_service
from app.modules.research.safety_assessment.service import report_project as report_project_service
from app.modules.research.safety_assessment.service import thermal as thermal_service
from app.shared.schemas import AsyncJobAccepted, AsyncJobAcceptedResponse

logger = logging.getLogger(__name__)

router = APIRouter()

_PERM_READ = "research:safety-assessment:read"
_PERM_CREATE = "research:safety-assessment:create"
_PERM_UPDATE = "research:safety-assessment:update"
_PERM_DELETE = "research:safety-assessment:delete"

PROCESS_EXTRACT_JOB = "safety_assessment_process_extract"
HEAT_PARSE_JOB = "safety_assessment_heat_report_parse"
CAS_LOOKUP_JOB = "safety_assessment_cas_lookup"
PROJECT_REPORT_EXPORT_JOB = "safety_assessment_project_report_export"
PROSE_DRAFT_JOB = "safety_assessment_report_prose"


@router.get("/overview", response_model=schemas.SaOverviewApiResponse, summary="反应安全评估项目总览")
async def get_overview_api(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    keyword: str | None = Query(default=None, description="品种名模糊搜索"),
    grade: str | None = Query(default=None, description="按最高风险等级筛选：low/medium/high/unknown"),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaOverviewApiResponse:
    data = await reaction_service.get_overview(db, keyword=keyword, grade=grade)
    return schemas.SaOverviewApiResponse(data=data)


@router.get(
    "/projects/{project_id}/reactions",
    response_model=schemas.SaReactionListApiResponse,
    summary="项目下的反应列表",
)
async def list_reactions_api(
    project_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaReactionListApiResponse:
    return schemas.SaReactionListApiResponse(data=await reaction_service.list_reactions(db, project_id))


@router.post("/reactions", response_model=schemas.SaReactionBriefApiResponse, summary="新增反应评估")
async def create_reaction_api(
    data: schemas.ReactionCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_CREATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaReactionBriefApiResponse:
    row = await reaction_service.create_reaction(db, data, current_user.id)
    await db.commit()
    return schemas.SaReactionBriefApiResponse(data=row)


@router.get("/reactions/{reaction_id}", response_model=schemas.SaReactionApiResponse, summary="反应详情")
async def get_reaction_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaReactionApiResponse:
    return schemas.SaReactionApiResponse(data=await reaction_service.get_detail(db, reaction_id))


@router.put("/reactions/{reaction_id}", response_model=schemas.SaReactionBriefApiResponse, summary="更新反应")
async def update_reaction_api(
    reaction_id: uuid.UUID,
    data: schemas.ReactionUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaReactionBriefApiResponse:
    row = await reaction_service.update_reaction(db, reaction_id, data, current_user.id)
    await db.commit()
    return schemas.SaReactionBriefApiResponse(data=row)


@router.delete("/reactions/{reaction_id}", response_model=schemas.SaIdApiResponse, summary="删除反应")
async def delete_reaction_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_DELETE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaIdApiResponse:
    deleted_id = await reaction_service.delete_reaction(db, reaction_id, current_user.id)
    await db.commit()
    return schemas.SaIdApiResponse(data=schemas.SaIdResult(id=deleted_id))


@router.post(
    "/reactions/{reaction_id}/materials",
    response_model=schemas.SaMaterialApiResponse,
    summary="新增物料",
)
async def create_material_api(
    reaction_id: uuid.UUID,
    data: schemas.MaterialCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_CREATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaMaterialApiResponse:
    row = await reaction_service.create_material(db, reaction_id, data, current_user.id)
    await db.commit()
    return schemas.SaMaterialApiResponse(data=row)


@router.put(
    "/reactions/{reaction_id}/materials/{material_id}",
    response_model=schemas.SaMaterialApiResponse,
    summary="更新物料",
)
async def update_material_api(
    reaction_id: uuid.UUID,
    material_id: uuid.UUID,
    data: schemas.MaterialUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaMaterialApiResponse:
    row = await reaction_service.update_material(db, reaction_id, material_id, data, current_user.id)
    await db.commit()
    return schemas.SaMaterialApiResponse(data=row)


@router.delete(
    "/reactions/{reaction_id}/materials/{material_id}",
    response_model=schemas.SaIdApiResponse,
    summary="删除物料",
)
async def delete_material_api(
    reaction_id: uuid.UUID,
    material_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_DELETE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaIdApiResponse:
    deleted_id = await reaction_service.delete_material(db, reaction_id, material_id, current_user.id)
    await db.commit()
    return schemas.SaIdApiResponse(data=schemas.SaIdResult(id=deleted_id))


@router.put(
    "/reactions/{reaction_id}/thermal",
    response_model=schemas.SaThermalStudyApiResponse,
    summary="保存手工放热参数",
)
async def upsert_thermal_api(
    reaction_id: uuid.UUID,
    data: schemas.ThermalStudyUpsert,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaThermalStudyApiResponse:
    row = await reaction_service.upsert_thermal(db, reaction_id, data, current_user.id)
    # 热释放变了，综合评价跟着变；写回 latest_grade，总览统计才不会与实际结论脱节
    await overall_service.sync_grade(db, reaction_id)
    await db.commit()
    return schemas.SaThermalStudyApiResponse(data=row)


@router.get(
    "/reactions/{reaction_id}/thermal/grading",
    response_model=schemas.SaThermalGradingApiResponse,
    summary="按 GB/T 42300 计算热释放五项评级",
)
async def get_thermal_grading_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaThermalGradingApiResponse:
    """只做计算，不写库：结果用于热释放页签展示，不改写反应的评估等级。"""
    detail = await reaction_service.get_detail(db, reaction_id)
    params = detail.thermal.params if detail.thermal else None
    return schemas.SaThermalGradingApiResponse(data=thermal_service.derive_gbt_ratings(params))


@router.post(
    "/reactions/{reaction_id}/process/extract",
    response_model=schemas.SaProcessExtractApiResponse,
    summary="AI 提取工艺描述中的溶剂/催化剂/试剂并追加到物料清单",
)
async def extract_process_substances_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaProcessExtractApiResponse:
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")
    if not (reaction.process_description or "").strip():
        raise AppException(
            status_code=400,
            message="该反应还没有工艺描述。请先在「概览」或「文件」页签录入工艺描述，再点提取",
        )

    user_id = str(current_user.id)

    async def _runner(job_id: uuid.UUID) -> dict[str, object]:
        async with async_session_factory() as session:
            target = await repo.get_reaction(session, reaction_id)
            if target is None:
                return {"reaction_id": str(reaction_id), "skipped": True}
            summary = await process_parser.extract_and_store(session, target, user_id)
            await session.commit()
        return {
            "reaction_id": str(reaction_id),
            "added": summary["added"],
            "skipped": summary["skipped"],
        }

    job_id = await submit_job(PROCESS_EXTRACT_JOB, _runner)
    logger.info(
        "process extract submitted",
        extra={"biz_module": "research", "reaction_id": str(reaction_id), "job_id": str(job_id)},
    )
    return schemas.SaProcessExtractApiResponse(
        data=schemas.ProcessExtractResult(reaction_id=reaction_id, job_id=job_id)
    )


@router.post(
    "/reactions/{reaction_id}/materials/lookup-cas",
    response_model=schemas.SaCasLookupApiResponse,
    summary="按 PubChem 给缺失 CAS 的物料补号（异步）",
)
async def lookup_cas_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaCasLookupApiResponse:
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")

    materials = await repo.list_materials(db, reaction_id)

    def _needs_lookup(row: Any) -> bool:
        """缺 CAS，或已有 CAS 但缺结构式/IUPAC —— 都算待补全。"""
        if not (row.cas_number or "").strip():
            return bool((row.name or "").strip())
        return not (row.smiles or "").strip() or not (row.iupac_name or "").strip()

    pending = [row for row in materials if _needs_lookup(row)]
    if not pending:
        raise AppException(status_code=400, message="该反应的物料 CAS 与结构式都已齐全，无需查询")

    user_id = str(current_user.id)

    async def _runner(job_id: uuid.UUID) -> dict[str, object]:
        async with async_session_factory() as session:
            target = await repo.get_reaction(session, reaction_id)
            if target is None:
                return {"reaction_id": str(reaction_id), "skipped": True}
            summary = await cas_lookup.fill_missing_cas(session, target, user_id)
            await session.commit()
        return summary

    job_id = await submit_job(CAS_LOOKUP_JOB, _runner)
    logger.info(
        "cas lookup submitted",
        extra={
            "biz_module": "research",
            "reaction_id": str(reaction_id),
            "job_id": str(job_id),
            "pending": len(pending),
            "egress_mode": cas_lookup.egress_mode(),
        },
    )
    return schemas.SaCasLookupApiResponse(
        data=schemas.CasLookupResult(
            reaction_id=reaction_id,
            job_id=job_id,
            message=f"已提交 {len(pending)} 条物料的 CAS 查询，请稍后刷新查看",
        )
    )


@router.post(
    "/reactions/{reaction_id}/thermal/parse-report",
    response_model=schemas.SaHeatParseApiResponse,
    summary="上传放热报告 PDF，自动识别 8 个放热参数（异步）",
)
async def parse_heat_report_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    file: UploadFile = File(...),
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaHeatParseApiResponse:
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")

    uploaded, content = await file_service.save_upload(
        file, reaction.project_id, reaction_id, file_service.PDF_EXTS, "放热报告需要 PDF 格式"
    )
    user_id = str(current_user.id)

    async def _runner(job_id: uuid.UUID) -> dict[str, object]:
        async with async_session_factory() as session:
            target = await repo.get_reaction(session, reaction_id)
            if target is None:
                return {"reaction_id": str(reaction_id), "skipped": True}
            study = await repo.get_thermal_study(session, reaction_id)
            try:
                summary = await heat_parser.parse_and_store(
                    session,
                    target,
                    study,
                    content,
                    uploaded.file_name,
                    uploaded.object_key,
                    uploaded.file_size,
                    user_id,
                )
            except AppException as error:
                # 失败原因写进放热记录的备注，用户在页签里能看到，不必翻日志
                target_study = study or await repo.get_thermal_study(session, reaction_id)
                if target_study is not None:
                    target_study.notes = f"放热报告自动识别失败：{error.message}"
                    await session.commit()
                raise
            await session.commit()
        return summary

    job_id = await submit_job(HEAT_PARSE_JOB, _runner)
    logger.info(
        "heat report parse submitted",
        extra={"biz_module": "research", "reaction_id": str(reaction_id), "job_id": str(job_id)},
    )
    return schemas.SaHeatParseApiResponse(
        data=schemas.HeatParseResult(
            reaction_id=reaction_id,
            job_id=job_id,
            file_name=uploaded.file_name,
        )
    )


@router.post(
    "/reactions/{reaction_id}/equation/reparse",
    response_model=AsyncJobAcceptedResponse,
    summary="重新解析已上传的结构文件（异步任务）",
)
async def reparse_equation_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobAcceptedResponse:
    job_id = await file_service.submit_reparse_equation(reaction_id, current_user.id)
    logger.info(
        "safety assessment equation reparse submitted",
        extra={"biz_module": "research", "reaction_id": str(reaction_id), "job_id": str(job_id)},
    )
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.post(
    "/projects/{project_id}/report/export",
    response_model=AsyncJobAcceptedResponse,
    summary="导出项目级报告（异步任务，默认按公司母本合并各步骤）",
)
async def export_project_report_api(
    project_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    layout: str = Query(
        default="template",
        description="template=按母本合并（默认）/ summary=汇总表（旧版式）/ merged=合并版（同类项合并，按维度汇总）",
    ),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobAcceptedResponse:
    user_id = current_user.id

    async def _runner(job_id: uuid.UUID) -> dict[str, object]:
        async with async_session_factory() as session:
            data = await report_project_service.export_project_report(session, project_id, user_id, layout=layout)
            await session.commit()
            return data

    job_id = await submit_job(PROJECT_REPORT_EXPORT_JOB, _runner)
    logger.info(
        "safety assessment project report export submitted",
        extra={
            "biz_module": "research",
            "project_id": str(project_id),
            "layout": layout,
            "job_id": str(job_id),
        },
    )
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.post(
    "/reactions/{reaction_id}/report/prose",
    response_model=AsyncJobAcceptedResponse,
    summary="重新起草报告正文（异步任务）",
)
async def draft_report_prose_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobAcceptedResponse:
    async def _runner(job_id: uuid.UUID) -> dict[str, object]:
        async with async_session_factory() as session:
            drafted = await prose_service.ensure_prose(session, reaction_id, force=True)
            await session.commit()
            if drafted is None:
                raise AppException(status_code=503, message="模型暂时不可用，正文未能起草，报告将沿用规则文案")
            return {"intro": drafted["intro"], "conclusion": drafted["conclusion"]}

    job_id = await submit_job(PROSE_DRAFT_JOB, _runner)
    logger.info(
        "safety assessment prose draft submitted",
        extra={"biz_module": "research", "reaction_id": str(reaction_id), "job_id": str(job_id)},
    )
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


__all__ = ["router"]


@router.get(
    "/reactions/{reaction_id}/overall-rating",
    response_model=schemas.OverallRatingApiResponse,
    summary="综合评价：热释放与 HAZOP 取更差",
)
async def get_overall_rating_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> schemas.OverallRatingApiResponse:
    data = await overall_service.compute(db, reaction_id)
    return schemas.OverallRatingApiResponse(data=schemas.OverallRatingRead(**data))


@router.get(
    "/reactions/{reaction_id}/materials/quantities",
    response_model=schemas.SaQuantityPreviewApiResponse,
    summary="从工艺描述预览可抽取的投料质量 / 当量（不写库）",
)
async def preview_material_quantities_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaQuantityPreviewApiResponse:
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")
    materials = list(await repo.list_materials(db, reaction_id))
    proposals = process_quantities.extract_quantities(reaction.process_description, materials)
    return schemas.SaQuantityPreviewApiResponse(
        data=[schemas.QuantityProposalRead(**item.as_dict()) for item in proposals]
    )


@router.post(
    "/reactions/{reaction_id}/materials/quantities",
    response_model=schemas.SaQuantityApplyApiResponse,
    summary="把用户确认的投料质量 / 当量写回物料（只填空白字段）",
)
async def apply_material_quantities_api(
    reaction_id: uuid.UUID,
    payload: list[schemas.QuantityApplyItem],
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaQuantityApplyApiResponse:
    result = await process_quantities.apply_quantities(
        db, reaction_id, [item.model_dump() for item in payload], current_user.id
    )
    await db.commit()
    return schemas.SaQuantityApplyApiResponse(data=schemas.QuantityApplyResult(**result))


@router.get(
    "/reactions/{reaction_id}/materials/duplicates",
    response_model=schemas.SaDuplicateListApiResponse,
    summary="疑似重复物料（只提示，不自动合并）",
)
async def list_material_duplicates_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaDuplicateListApiResponse:
    groups = await material_duplicates.list_duplicates(db, reaction_id)
    return schemas.SaDuplicateListApiResponse(data=[schemas.DuplicateGroupRead(**group.as_dict()) for group in groups])


@router.put(
    "/reactions/{reaction_id}/thermal-waiver",
    response_model=schemas.SaReactionApiResponse,
    summary="标记/取消「免于量热测试」（需填理由，报告会引用）",
)
async def set_thermal_waiver_api(
    reaction_id: uuid.UUID,
    payload: schemas.ThermalWaiverUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaReactionApiResponse:
    data = await reaction_service.set_thermal_waiver(
        db, reaction_id, waived=payload.waived, reason=payload.reason, user_id=current_user.id
    )
    await db.commit()
    return schemas.SaReactionApiResponse(data=data)
