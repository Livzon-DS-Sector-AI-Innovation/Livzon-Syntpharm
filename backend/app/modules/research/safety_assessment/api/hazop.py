"""HAZOP 分析接口：生成网格、读取网格、提交内容生成、人工修订。

网格生成是确定性计算（秒级），同步返回；内容生成要调 LLM（几十秒到几分钟），
走异步任务，前端轮询网格即可看到内容陆续填充。
"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory, get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import AppException
from app.core.jobs import submit_job
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment import schemas
from app.modules.research.safety_assessment.models import SaHazopJob
from app.modules.research.safety_assessment.service import hazop as hazop_service
from app.modules.research.safety_assessment.service import overall as overall_service
from app.shared.schemas import AsyncJobAccepted, AsyncJobAcceptedResponse

logger = logging.getLogger(__name__)

router = APIRouter()

_PERM_READ = "research:safety-assessment:read"
_PERM_UPDATE = "research:safety-assessment:update"

HAZOP_CONTENT_JOB = "safety_assessment_hazop_content"
HAZOP_GRID_JOB = "safety_assessment_hazop_grid"

#: 档位 → 统计字段
_BAND_FIELDS = {"很高": "very_high", "高": "high", "中": "medium", "低": "low"}

#: 任务停滞判定：running 超过该分钟数没有任何推进，视为已死（进程重启/崩溃）
STALE_JOB_MINUTES = 20


async def _fail_stale_job(db: AsyncSession, reaction_id: uuid.UUID) -> None:
    """把停滞的 running 任务标记为失败，避免一直挡住重新生成。"""
    job = await repo.get_latest_hazop_job(db, reaction_id)
    if job is None or job.status != "running":
        return
    created = job.created_at
    if created is None:
        return
    if created.tzinfo is None:
        created = created.replace(tzinfo=UTC)
    if (datetime.now(UTC) - created).total_seconds() < STALE_JOB_MINUTES * 60:
        raise AppException(
            status_code=409,
            message=(
                f"已有内容生成任务在进行中（已生成 {job.done}/{job.total} 条），"
                f"请等待其完成，或 {STALE_JOB_MINUTES} 分钟后再试"
            ),
        )

    job.status = "failed"
    job.error = "任务停滞（可能服务重启），已自动标记失败，可重新生成"
    job.finished_at = datetime.now(UTC)
    await db.commit()
    logger.warning(
        "hazop stale job marked failed",
        extra={"biz_module": "research", "reaction_id": str(reaction_id), "job_id": str(job.id)},
    )


def _to_read(deviation: Any) -> schemas.HazopDeviationRead:
    stages = hazop_service.stage_view(deviation)
    return schemas.HazopDeviationRead(
        id=deviation.id,
        node_id=deviation.node_id,
        parameter=deviation.parameter,
        guide_word=deviation.guide_word,
        deviation_text=deviation.deviation_text,
        applicable=deviation.applicable,
        causes=deviation.causes,
        consequences=deviation.consequences,
        existing_safeguards=deviation.existing_safeguards,
        recommendation=deviation.recommendation,
        original=schemas.HazopStageAssessment(**stages["original"]),
        reduced=schemas.HazopStageAssessment(**stages["reduced"]),
        suggested=schemas.HazopStageAssessment(**stages["suggested"]),
        edited=deviation.edited,
    )


def _current_band(deviation: Any) -> str | None:
    """当前生效判断：有削减后就取削减后，否则取原有（与现场的实时风险一致）。"""
    stages: dict[str, dict[str, Any]] = hazop_service.stage_view(deviation)
    for stage in ("reduced", "original"):
        band = stages[stage]["band"]
        if band:
            return str(band)
    return None


@router.get(
    "/reactions/{reaction_id}/hazop",
    response_model=schemas.HazopGridApiResponse,
    summary="读取 HAZOP 网格（节点 + 偏差 + 三阶段判断）",
)
async def get_hazop_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> schemas.HazopGridApiResponse:
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")

    grid = await hazop_service.load_grid(db, reaction_id)
    stats = schemas.HazopBandStats()
    applicable_count = 0
    deviation_count = 0

    nodes: list[schemas.HazopNodeRead] = []
    for node, deviations in grid:
        deviation_count += len(deviations)
        for deviation in deviations:
            if not deviation.applicable:
                continue
            applicable_count += 1
            band = _current_band(deviation)
            field = _BAND_FIELDS.get(band or "")
            if field:
                setattr(stats, field, getattr(stats, field) + 1)
            else:
                stats.unknown += 1
        nodes.append(
            schemas.HazopNodeRead(
                id=node.id,
                step_index=node.step_index,
                operation=node.operation,
                design_intent=node.design_intent,
                source_passage=node.source_passage,
                deviations=[_to_read(item) for item in deviations],
            )
        )

    return schemas.HazopGridApiResponse(
        data=schemas.HazopGridRead(
            nodes=nodes,
            node_count=len(nodes),
            deviation_count=deviation_count,
            applicable_count=applicable_count,
            stats=stats,
        )
    )


@router.post(
    "/reactions/{reaction_id}/hazop/grid",
    response_model=AsyncJobAcceptedResponse,
    summary="生成 HAZOP 网格（异步任务，覆盖上一轮）",
)
async def generate_hazop_grid_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobAcceptedResponse:
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")
    user_id = current_user.id

    async def _runner(job_id: uuid.UUID) -> dict[str, object]:
        async with async_session_factory() as session:
            target = await repo.get_reaction(session, reaction_id)
            if target is None:
                return {"reaction_id": str(reaction_id), "skipped": True}
            summary = await hazop_service.generate_grid(session, target, str(user_id))
            await overall_service.sync_grade(session, reaction_id)
            await session.commit()
            return summary

    job_id = await submit_job(HAZOP_GRID_JOB, _runner)
    logger.info(
        "hazop grid generation submitted",
        extra={"biz_module": "research", "reaction_id": str(reaction_id), "job_id": str(job_id)},
    )
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.post(
    "/reactions/{reaction_id}/hazop/content",
    response_model=schemas.HazopContentApiResponse,
    summary="AI 生成偏差内容（异步）",
)
async def generate_hazop_content_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.HazopContentApiResponse:
    nodes = await repo.list_hazop_nodes(db, reaction_id)
    if not nodes:
        raise AppException(status_code=400, message="还没有 HAZOP 网格，请先点「生成网格」")

    deviations = await repo.list_hazop_deviations(db, [node.id for node in nodes])
    applicable = [item for item in deviations if item.applicable]
    if not applicable:
        raise AppException(status_code=400, message="网格里没有适用的偏差，无法生成内容")

    # 上一次的「running」任务若已停滞（进程崩溃/重启导致），先判失败再允许重跑，
    # 否则用户会一直看到「已有任务在进行中」却永远没有结果。
    await _fail_stale_job(db, reaction_id)

    job_row = SaHazopJob(
        reaction_id=reaction_id,
        run_id=nodes[0].run_id,
        status="running",
        total=len(applicable),
        created_by=current_user.id,
        updated_by=current_user.id,
    )
    db.add(job_row)
    await db.flush()

    user_id = str(current_user.id)
    job_row_id = job_row.id

    # 必须先提交：后台任务在另一个会话里读这行，只 flush 不 commit 会读不到，
    # 于是任务直接跳过、状态永远停在 running（曾因此出现「点了没反应」）。
    await db.commit()

    async def _runner(job_id: uuid.UUID) -> dict[str, object]:
        async with async_session_factory() as session:
            target = await session.get(SaHazopJob, job_row_id)
            if target is None:
                logger.error(
                    "hazop job row missing in runner",
                    extra={"biz_module": "research", "reaction_id": str(reaction_id), "job_id": str(job_id)},
                )
                return {"missing": True}
            target.job_id = job_id
            await session.commit()
            await hazop_service.generate_content(session, target, user_id)
            # 内容评定完，HAZOP 维度才有等级，同步一次综合评价
            await overall_service.sync_grade(session, reaction_id)
        return {"reaction_id": str(reaction_id)}

    job_id = await submit_job(HAZOP_CONTENT_JOB, _runner)
    job_row.job_id = job_id
    await db.commit()

    logger.info(
        "hazop content submitted",
        extra={"biz_module": "research", "reaction_id": str(reaction_id), "job_id": str(job_id)},
    )
    return schemas.HazopContentApiResponse(data=schemas.HazopContentResult(reaction_id=reaction_id, job_id=job_id))


@router.put(
    "/hazop/deviations/{deviation_id}",
    response_model=schemas.HazopDeviationApiResponse,
    summary="人工修订偏差内容或阶段判断",
)
async def update_hazop_deviation_api(
    deviation_id: uuid.UUID,
    data: schemas.HazopDeviationUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.HazopDeviationApiResponse:
    payload = data.model_dump(exclude_unset=True)
    deviation = await hazop_service.update_deviation(db, deviation_id, payload, str(current_user.id))
    await db.commit()
    return schemas.HazopDeviationApiResponse(data=_to_read(deviation))


__all__ = ["router"]
