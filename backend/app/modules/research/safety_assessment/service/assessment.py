"""评估流程编排：解析 → 危害 → 法规 → 热风险 → 投料 → 三废 → 落库。"""

from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory
from app.core.job_repository import JobRepository
from app.core.jobs import submit_job
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment.constants import (
    GRADE_LABELS,
    GRADE_ORDER,
    REACTION_STATUS_ASSESSED,
    RUN_STATUS_FAILED,
    RUN_STATUS_RUNNING,
    RUN_STATUS_SUCCEEDED,
)
from app.modules.research.safety_assessment.models import (
    SaAssessmentFinding,
    SaAssessmentRun,
    SaFeedingRisk,
    SaWasteStream,
)
from app.modules.research.safety_assessment.schemas import (
    AssessmentJobStatus,
    AssessmentRunDetail,
    AssessmentSubmitResponse,
    FeedingRiskRead,
    FindingRead,
    ThermalGrading,
    ThermalParams,
    WasteStreamRead,
)
from app.modules.research.safety_assessment.service import files as file_service
from app.modules.research.safety_assessment.service.equation import assess_equation
from app.modules.research.safety_assessment.service.feeding import infer_feeding_risks
from app.modules.research.safety_assessment.service.process_steps import split_process_steps
from app.modules.research.safety_assessment.service.thermal import derive_gbt_ratings, grade_thermal
from app.modules.research.safety_assessment.service.waste import infer_waste_streams

logger = logging.getLogger(__name__)

JOB_NAME = "research.safety-assessment"

STAGE_QUEUED = "排队中"
STAGE_EQUATION = "解析反应方程式"
STAGE_HAZARD = "查询物质危害与法规"
STAGE_THERMAL = "计算热风险等级"
STAGE_FEEDING = "分析投料风险与三废"
STAGE_SAVE = "汇总评估结论"

STAGE_TOTAL = 5

#: 同一次运行最多尝试次数（进程重启、临时故障导致的失败会自动再来一遍）
MAX_ATTEMPTS = 2
#: 两次尝试之间等多久（给数据库连接/对象存储一点恢复时间）
RETRY_DELAY_SECONDS = 3


def _now() -> datetime:
    return datetime.now(UTC)


def _stage_index(stage: str | None) -> int:
    order = [STAGE_QUEUED, STAGE_EQUATION, STAGE_HAZARD, STAGE_THERMAL, STAGE_FEEDING, STAGE_SAVE]
    if stage not in order:
        return 0
    return order.index(stage)


async def submit_assessment(
    db: AsyncSession, reaction_id: uuid.UUID, user_id: uuid.UUID | None
) -> AssessmentSubmitResponse:
    """提交评估；同一反应有 running 运行时复用（幂等，需求 Q9）。"""
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        from app.core.exceptions import AppException

        raise AppException(status_code=404, message="反应评估不存在或已删除")

    running = await repo.get_running_run(db, reaction_id)
    if running is not None and running.job_id is not None:
        logger.info(
            "assessment reused running job",
            extra={"reaction_id": str(reaction_id), "run_id": str(running.id), "biz_module": "research"},
        )
        return AssessmentSubmitResponse(run_id=running.id, job_id=running.job_id, reused=True)

    run = SaAssessmentRun(
        reaction_id=reaction_id,
        status=RUN_STATUS_RUNNING,
        stage=STAGE_QUEUED,
        started_at=_now(),
        created_by=user_id,
        updated_by=user_id,
    )
    db.add(run)
    await db.flush()
    # 必须先提交：后台任务用独立会话按 id 查这条 run，未提交时它查不到会直接返回，
    # 运行就会一直停在 running，最后被轮询收敛成「任务状态异常」。
    # 单步评估靠时序侥幸躲过，批量提交两个任务时必然踩到。
    await db.commit()

    run_id = run.id

    async def _runner(job_id: uuid.UUID) -> dict[str, Any]:
        """跑评估；失败自动重试一次（每次用新会话，避免脏事务影响下一轮）。"""
        last_error: Exception | None = None
        for attempt in range(1, MAX_ATTEMPTS + 1):
            async with async_session_factory() as session:
                try:
                    await execute_run(session, run_id, job_id, attempt=attempt)
                    return {"run_id": str(run_id), "reaction_id": str(reaction_id), "attempt": attempt}
                except Exception as exc:  # noqa: BLE001
                    last_error = exc
                    logger.warning(
                        "assessment attempt failed",
                        extra={
                            "biz_module": "research",
                            "run_id": str(run_id),
                            "attempt": attempt,
                            "max_attempts": MAX_ATTEMPTS,
                            "reason": str(exc)[:200],
                        },
                    )
            if attempt < MAX_ATTEMPTS:
                await asyncio.sleep(RETRY_DELAY_SECONDS)
        assert last_error is not None
        raise last_error

    job_id = await submit_job(JOB_NAME, _runner)
    run.job_id = job_id
    await db.flush()
    logger.info(
        "assessment submitted",
        extra={"reaction_id": str(reaction_id), "run_id": str(run_id), "job_id": str(job_id), "biz_module": "research"},
    )
    return AssessmentSubmitResponse(run_id=run_id, job_id=job_id, reused=False)


async def _clear_partial_output(db: AsyncSession, run_id: uuid.UUID) -> None:
    """重试前清掉本运行已写入的投料/三废/结论，避免重复。"""
    from sqlalchemy import delete

    from app.modules.research.safety_assessment.models import (
        SaAssessmentFinding,
        SaFeedingRisk,
        SaWasteStream,
    )

    for model in (SaFeedingRisk, SaWasteStream, SaAssessmentFinding):
        await db.execute(delete(model).where(model.run_id == run_id))
    await db.commit()
    logger.info(
        "assessment partial output cleared before retry",
        extra={"biz_module": "research", "run_id": str(run_id)},
    )


async def _advance(db: AsyncSession, run: SaAssessmentRun, stage: str) -> None:
    run.stage = stage
    await db.commit()


async def execute_run(db: AsyncSession, run_id: uuid.UUID, job_id: uuid.UUID, attempt: int = 1) -> None:
    """在独立会话里跑完整流程；每阶段提交一次，供前端轮询看到阶段文案。

    attempt 由外层重试循环传入：重试前把上一轮可能写了一半的子表清掉，
    否则投料/三废/结论会重复入库。
    """
    run = await repo.get_run(db, run_id)
    if run is None:
        logger.warning("assessment run vanished", extra={"run_id": str(run_id)})
        return
    run.job_id = job_id
    run.attempt = attempt
    run.status = RUN_STATUS_RUNNING
    run.error = None
    await db.commit()

    if attempt > 1:
        await _clear_partial_output(db, run.id)

    try:
        await _execute_stages(db, run)
        # 评估产出（投料/三废/等级）变了：草稿过期，反应的综合等级也要写回，
        # 否则项目页「当前风险」永远显示「未评估」（它读的是 reaction.latest_grade）
        from app.modules.research.safety_assessment.service import overall as overall_service
        from app.modules.research.safety_assessment.service import prose as prose_service

        await overall_service.sync_grade(db, run.reaction_id)
        await prose_service.invalidate(db, run.reaction_id)
        await db.commit()
    except Exception as exc:  # noqa: BLE001 — 失败要落库并让任务标 failed
        logger.exception("assessment failed", extra={"run_id": str(run_id), "biz_module": "research"})
        run.status = RUN_STATUS_FAILED
        run.error = str(exc)[:2000]
        run.finished_at = _now()
        await db.commit()
        raise


async def _execute_stages(db: AsyncSession, run: SaAssessmentRun) -> None:
    reaction = await repo.get_reaction(db, run.reaction_id)
    if reaction is None:
        raise ValueError("反应评估已被删除，任务终止")

    # 1. 方程式
    await _advance(db, run, STAGE_EQUATION)
    equation_result = None
    if reaction.equation_object_key:
        content, _ctype = await file_service.load_object(reaction.equation_object_key)
        equation_result = assess_equation(reaction.equation_format, content)
        reaction.is_balanced = equation_result.is_balanced
        reaction.balance_message = equation_result.message
        reaction.equation_text = " + ".join(equation_result.reactants) + " → " + " + ".join(equation_result.products)
    else:
        reaction.balance_message = "未上传结构文件，跳过配平校验"

    # 2. 危害与法规
    await _advance(db, run, STAGE_HAZARD)
    materials = list(await repo.list_materials(db, reaction.id))
    cas_list = [m.cas_number or "" for m in materials]
    hazards = await repo.list_hazards_by_cas(db, cas_list)
    hits = await repo.list_hits_by_cas(db, cas_list)

    # 3. 热风险
    await _advance(db, run, STAGE_THERMAL)
    study = await repo.get_thermal_study(db, reaction.id)
    params = ThermalParams(**(study.params or {})).model_dump() if study else {}
    grading = grade_thermal(params)
    grade = grading.grade

    # 投料风险的事实依据统一用「国标风险矩阵」等级（与页面「当前风险」同一口径）。
    # 三档判定（grading.grade）与矩阵等级可能不在同一档，混用会出现
    # 「页面显示低风险、投料依据却写『热风险等级为高』」的自相矛盾。
    gbt = derive_gbt_ratings(params or None)
    feeding_grade = (gbt.risk_grade if gbt.has_params else None) or grade

    # 4. 投料与三废
    await _advance(db, run, STAGE_FEEDING)
    # 先按工艺描述拆工序：投料风险与三废都要"逐工序"给结论（原系统报告就是这么列的）
    steps = split_process_steps(reaction.process_description)
    feeding = infer_feeding_risks(materials, reaction.process_description, feeding_grade, steps)
    wastes = infer_waste_streams(materials, reaction.process_description, steps)

    # 5. 落库
    await _advance(db, run, STAGE_SAVE)
    for order, draft in enumerate(feeding):
        db.add(
            SaFeedingRisk(
                run_id=run.id,
                reaction_id=reaction.id,
                step_desc=draft.step_desc,
                risk_level=draft.risk_level,
                reason=draft.reason,
                suggestion=draft.suggestion,
                source=draft.source,
                sort_order=order,
            )
        )
    for order, waste_draft in enumerate(wastes):
        db.add(
            SaWasteStream(
                run_id=run.id,
                waste_type=waste_draft.waste_type,
                component=waste_draft.component,
                amount=waste_draft.amount,
                handling=waste_draft.handling,
                sort_order=order,
            )
        )

    findings = _build_findings(grading, equation_result, hazards, hits, feeding)
    for order, (category, severity, title, detail) in enumerate(findings):
        db.add(
            SaAssessmentFinding(
                run_id=run.id,
                category=category,
                severity=severity,
                title=title,
                detail=detail,
                sort_order=order,
            )
        )

    run.grade = grade
    run.status = RUN_STATUS_SUCCEEDED
    run.stage = None
    run.finished_at = _now()
    run.snapshot = {
        "thermal": grading.model_dump(mode="json"),
        "equation": None
        if equation_result is None
        else {
            "is_balanced": equation_result.is_balanced,
            "reactants": equation_result.reactants,
            "products": equation_result.products,
            "message": equation_result.message,
        },
        "hazard_count": len(hazards),
        "regulatory_hit_count": len(hits),
        "grade_label": GRADE_LABELS[grade],
    }

    reaction.status = REACTION_STATUS_ASSESSED
    reaction.latest_grade = grade
    reaction.latest_run_id = run.id
    reaction.assessed_at = _now()
    await db.commit()


def _worst(severities: list[str]) -> str:
    order = {"info": 0, "low": 1, "medium": 2, "high": 3}
    return max(severities, key=lambda s: order.get(s, 0), default="info")


def _build_findings(
    grading: Any,
    equation_result: Any,
    hazards: Any,
    hits: Any,
    feeding: Any,
) -> list[tuple[str, str, str, str | None]]:
    findings: list[tuple[str, str, str, str | None]] = []

    if equation_result is not None and equation_result.is_balanced is False:
        findings.append(("thermal", "high", "反应方程式未配平", equation_result.message))

    for item in grading.indicators:
        if item.grade == "high":
            findings.append(
                (
                    "thermal",
                    "high",
                    f"{item.label} 处于高风险区",
                    f"实测 {item.value}，判定规则：{item.threshold_hint}",
                )
            )
        elif item.grade == "medium":
            findings.append(
                (
                    "thermal",
                    "medium",
                    f"{item.label} 处于中风险区",
                    f"实测 {item.value}，判定规则：{item.threshold_hint}",
                )
            )

    if grading.missing:
        findings.append(("thermal", "medium", "放热参数不完整", "缺少：" + "、".join(grading.missing)))
    if grading.mtsr_over_mtt:
        findings.append(("thermal", "high", "MTSR 高于 MTT", "存在二次分解风险，需降低工艺温度或减少累积量"))

    for hazard in hazards:
        codes = "、".join(hazard.hazard_statements or hazard.ghs_codes or [])
        findings.append(
            ("hazard", "medium" if codes else "info", f"{hazard.name} 危害信息", codes or "未检索到 GHS 分类")
        )

    for hit in hits:
        findings.append(
            (
                "regulatory",
                "high",
                f"{hit.material_name} 命中法规清单",
                f"{hit.matched_item}（{hit.limit_value or '无明确限值'}）",
            )
        )

    feeding_level = _worst([draft.risk_level for draft in feeding])
    findings.append(("feeding", feeding_level, f"投料风险 {len(feeding)} 条", "详见投料风险清单"))
    return findings


async def get_run_detail(db: AsyncSession, run_id: uuid.UUID) -> AssessmentRunDetail:
    from app.core.exceptions import AppException

    run = await repo.get_run(db, run_id)
    if run is None:
        raise AppException(status_code=404, message="评估运行不存在")

    detail = AssessmentRunDetail.model_validate(run)
    snapshot = run.snapshot or {}
    thermal = snapshot.get("thermal")
    if isinstance(thermal, dict):
        detail.thermal = ThermalGrading.model_validate(thermal)
    detail.findings = [FindingRead.model_validate(f) for f in await repo.list_findings(db, run_id)]
    detail.feeding_risks = [FeedingRiskRead.model_validate(r) for r in await repo.list_feeding_risks(db, run_id)]
    detail.wastes = [WasteStreamRead.model_validate(w) for w in await repo.list_waste_streams(db, run_id)]
    return detail


async def get_job_status(db: AsyncSession, run_id: uuid.UUID) -> AssessmentJobStatus:
    run = await repo.get_run(db, run_id)
    if run is None:
        from app.core.exceptions import AppException

        raise AppException(status_code=404, message="评估运行不存在")

    grade = run.grade if run.grade in GRADE_ORDER else None
    error = run.error

    if run.status == RUN_STATUS_RUNNING and run.job_id is not None:
        job = await JobRepository(db).get(run.job_id)
        if job is None or job.state == "failed":
            # 进程重启会留下永远 running 的孤儿运行：这里收敛为失败，允许重试
            run.status = RUN_STATUS_FAILED
            run.error = (job.error if job and job.error else None) or "任务已中断，请重新发起评估"
            run.finished_at = _now()
            await db.commit()
            error = run.error
        elif job.state == "done" and run.status == RUN_STATUS_RUNNING:
            run.status = RUN_STATUS_FAILED
            run.error = "任务状态异常（已结束但结果未落库），请重新评估"
            run.finished_at = _now()
            await db.commit()
            error = run.error

    return AssessmentJobStatus(
        run_id=run.id,
        reaction_id=run.reaction_id,
        status=run.status,
        stage=run.stage,
        stage_index=_stage_index(run.stage) if run.stage else STAGE_TOTAL,
        stage_total=STAGE_TOTAL,
        grade=grade,
        error=error,
        finished=run.status != RUN_STATUS_RUNNING,
    )


async def submit_project_assessments(
    db: AsyncSession, project_id: uuid.UUID, user_id: uuid.UUID | None
) -> list[dict[str, Any]]:
    """对一个项目下的所有反应批量发起评估。

    逐步骤提交（每一步仍是独立的 run 与 job），返回每步的 run_id/job_id，
    前端据此轮询总进度；已是 running 的步骤会复用，不重复排队。
    """
    reactions = sorted(list(await repo.list_reactions(db, project_id)), key=lambda row: row.step_no)
    results: list[dict[str, Any]] = []
    for reaction in reactions:
        try:
            submitted = await submit_assessment(db, reaction.id, user_id)
        except Exception as exc:  # noqa: BLE001 - 单步失败不影响其他步骤排队
            logger.warning(
                "batch assess skip reaction",
                extra={
                    "biz_module": "research",
                    "project_id": str(project_id),
                    "reaction_id": str(reaction.id),
                    "reason": str(exc)[:200],
                },
            )
            results.append(
                {
                    "reaction_id": str(reaction.id),
                    "step_no": reaction.step_no,
                    "step_name": reaction.step_name,
                    "run_id": None,
                    "job_id": None,
                    "reused": False,
                    "error": str(exc)[:200],
                }
            )
            continue
        results.append(
            {
                "reaction_id": str(reaction.id),
                "step_no": reaction.step_no,
                "step_name": reaction.step_name,
                "run_id": str(submitted.run_id),
                "job_id": str(submitted.job_id) if submitted.job_id else None,
                "reused": submitted.reused,
                "error": None,
            }
        )
    return results
