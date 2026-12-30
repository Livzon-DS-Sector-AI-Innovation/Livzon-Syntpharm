"""反应安全评估的数据访问层：只做 SQL，不含业务判断。"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from typing import Any

from sqlalchemy import ColumnElement, Select, case, delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.research.models import RdDeliverableTemplate, RdProject
from app.modules.research.safety_assessment.constants import RUN_STATUS_RUNNING
from app.modules.research.safety_assessment.models import (
    SaAssessmentFinding,
    SaAssessmentRun,
    SaFeedingRisk,
    SaHazopDeviation,
    SaHazopJob,
    SaHazopNode,
    SaMaterial,
    SaMaterialHazard,
    SaReaction,
    SaRegulatoryHit,
    SaRegulatoryList,
    SaSdsFile,
    SaThermalStudy,
    SaWasteStream,
)
from app.platform.identity import public_api as identity_public_api
from app.shared.base_model import BaseModel
from app.shared.sql_utils import LIKE_ESCAPE, contains_pattern

_ALIVE_MODELS = (
    SaReaction,
    SaMaterial,
    SaMaterialHazard,
    SaSdsFile,
    SaThermalStudy,
    SaAssessmentRun,
    SaAssessmentFinding,
    SaFeedingRisk,
    SaWasteStream,
    SaRegulatoryList,
    SaRegulatoryHit,
)


def _alive(model: type[BaseModel]) -> ColumnElement[bool]:
    return model.is_deleted.is_(False)


# ------------------------------------------------------------------ 反应
async def get_reaction(db: AsyncSession, reaction_id: uuid.UUID) -> SaReaction | None:
    stmt = select(SaReaction).where(SaReaction.id == reaction_id, _alive(SaReaction))
    return (await db.execute(stmt)).scalar_one_or_none()


async def get_reaction_by_step(db: AsyncSession, project_id: uuid.UUID, step_no: int) -> SaReaction | None:
    stmt = select(SaReaction).where(
        SaReaction.project_id == project_id,
        SaReaction.step_no == step_no,
        _alive(SaReaction),
    )
    return (await db.execute(stmt)).scalar_one_or_none()


async def list_reactions(db: AsyncSession, project_id: uuid.UUID) -> Sequence[SaReaction]:
    stmt = (
        select(SaReaction).where(SaReaction.project_id == project_id, _alive(SaReaction)).order_by(SaReaction.step_no)
    )
    return (await db.execute(stmt)).scalars().all()


async def list_reactions_of_projects(db: AsyncSession, project_ids: Sequence[uuid.UUID]) -> Sequence[SaReaction]:
    if not project_ids:
        return []
    stmt = (
        select(SaReaction)
        .where(SaReaction.project_id.in_(project_ids), _alive(SaReaction))
        .order_by(SaReaction.project_id, SaReaction.step_no)
    )
    return (await db.execute(stmt)).scalars().all()


async def max_step_no(db: AsyncSession, project_id: uuid.UUID) -> int:
    stmt = select(func.max(SaReaction.step_no)).where(SaReaction.project_id == project_id, _alive(SaReaction))
    return int((await db.execute(stmt)).scalar() or 0)


# ------------------------------------------------------------------ 总览
async def get_project(db: AsyncSession, project_id: uuid.UUID) -> RdProject | None:
    stmt = select(RdProject).where(RdProject.id == project_id, RdProject.is_deleted.is_(False))
    return (await db.execute(stmt)).scalar_one_or_none()


async def list_project_ids(db: AsyncSession, keyword: str | None = None) -> Sequence[RdProject]:
    stmt: Select[tuple[RdProject]] = select(RdProject).where(RdProject.is_deleted.is_(False))
    if keyword:
        stmt = stmt.where(RdProject.name.ilike(contains_pattern(keyword.strip()), escape=LIKE_ESCAPE))
    stmt = stmt.order_by(RdProject.created_at.desc())
    return (await db.execute(stmt)).scalars().all()


async def count_reactions_by_project(
    db: AsyncSession, project_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, dict[str, int]]:
    """一次 GROUP BY 拿到每个项目的反应总数与已评估数，避免 N+1。"""
    if not project_ids:
        return {}
    assessed = case((SaReaction.status == "assessed", 1), else_=0)
    stmt = (
        select(
            SaReaction.project_id,
            func.count().label("total"),
            func.sum(assessed).label("assessed"),
        )
        .where(SaReaction.project_id.in_(project_ids), _alive(SaReaction))
        .group_by(SaReaction.project_id)
    )
    rows = (await db.execute(stmt)).all()
    return {row.project_id: {"total": int(row.total), "assessed": int(row.assessed or 0)} for row in rows}


# ------------------------------------------------------------------ 物料
async def list_materials(db: AsyncSession, reaction_id: uuid.UUID) -> Sequence[SaMaterial]:
    stmt = (
        select(SaMaterial)
        .where(SaMaterial.reaction_id == reaction_id, _alive(SaMaterial))
        .order_by(SaMaterial.sort_order, SaMaterial.created_at)
    )
    return (await db.execute(stmt)).scalars().all()


# ------------------------------------------------------------------ 物质危害
async def list_hazards_by_cas(db: AsyncSession, cas_list: Sequence[str]) -> Sequence[SaMaterialHazard]:
    normalized = [c for c in {c.strip() for c in cas_list if c} if c]
    if not normalized:
        return []
    stmt = select(SaMaterialHazard).where(SaMaterialHazard.cas_number.in_(normalized), _alive(SaMaterialHazard))
    return (await db.execute(stmt)).scalars().all()


async def get_hazard_by_cas(db: AsyncSession, cas: str) -> SaMaterialHazard | None:
    stmt = select(SaMaterialHazard).where(SaMaterialHazard.cas_number == cas.strip(), _alive(SaMaterialHazard))
    return (await db.execute(stmt)).scalar_one_or_none()


async def list_sds_by_cas(db: AsyncSession, cas: str) -> Sequence[SaSdsFile]:
    stmt = (
        select(SaSdsFile)
        .where(SaSdsFile.cas_number == cas.strip(), _alive(SaSdsFile))
        .order_by(SaSdsFile.created_at.desc())
    )
    return (await db.execute(stmt)).scalars().all()


async def get_sds_file(db: AsyncSession, file_id: uuid.UUID) -> SaSdsFile | None:
    stmt = select(SaSdsFile).where(SaSdsFile.id == file_id, _alive(SaSdsFile))
    return (await db.execute(stmt)).scalar_one_or_none()


async def list_sds_of_reaction(db: AsyncSession, reaction_id: uuid.UUID) -> Sequence[SaSdsFile]:
    """某个反应相关的 SDS：按该反应物料登记的 CAS 关联。"""
    cas_list = (
        (
            await db.execute(
                select(SaMaterial.cas_number)
                .where(SaMaterial.reaction_id == reaction_id, _alive(SaMaterial), SaMaterial.cas_number.is_not(None))
                .distinct()
            )
        )
        .scalars()
        .all()
    )
    normalized = [c.strip() for c in cas_list if c]
    if not normalized:
        return []
    stmt = (
        select(SaSdsFile)
        .where(SaSdsFile.cas_number.in_(normalized), _alive(SaSdsFile))
        .order_by(SaSdsFile.created_at.desc())
    )
    return (await db.execute(stmt)).scalars().all()


# ------------------------------------------------------------------ 放热研究
async def get_thermal_study(db: AsyncSession, reaction_id: uuid.UUID) -> SaThermalStudy | None:
    stmt = (
        select(SaThermalStudy)
        .where(SaThermalStudy.reaction_id == reaction_id, _alive(SaThermalStudy))
        .order_by(SaThermalStudy.created_at.desc())
        .limit(1)
    )
    return (await db.execute(stmt)).scalar_one_or_none()


# ------------------------------------------------------------------ 运行
async def get_run(db: AsyncSession, run_id: uuid.UUID) -> SaAssessmentRun | None:
    stmt = select(SaAssessmentRun).where(SaAssessmentRun.id == run_id, _alive(SaAssessmentRun))
    return (await db.execute(stmt)).scalar_one_or_none()


async def get_running_run(db: AsyncSession, reaction_id: uuid.UUID) -> SaAssessmentRun | None:
    """幂等：同一反应只允许一个 running 运行（需求 #255 Q9）。"""
    stmt = (
        select(SaAssessmentRun)
        .where(
            SaAssessmentRun.reaction_id == reaction_id,
            SaAssessmentRun.status == RUN_STATUS_RUNNING,
            _alive(SaAssessmentRun),
        )
        .order_by(SaAssessmentRun.created_at.desc())
        .limit(1)
    )
    return (await db.execute(stmt)).scalar_one_or_none()


async def list_runs(db: AsyncSession, reaction_id: uuid.UUID, limit: int = 10) -> Sequence[SaAssessmentRun]:
    stmt = (
        select(SaAssessmentRun)
        .where(SaAssessmentRun.reaction_id == reaction_id, _alive(SaAssessmentRun))
        .order_by(SaAssessmentRun.created_at.desc())
        .limit(limit)
    )
    return (await db.execute(stmt)).scalars().all()


async def list_findings(db: AsyncSession, run_id: uuid.UUID) -> Sequence[SaAssessmentFinding]:
    stmt = (
        select(SaAssessmentFinding)
        .where(SaAssessmentFinding.run_id == run_id, _alive(SaAssessmentFinding))
        .order_by(SaAssessmentFinding.sort_order)
    )
    return (await db.execute(stmt)).scalars().all()


async def list_feeding_risks(db: AsyncSession, run_id: uuid.UUID) -> Sequence[SaFeedingRisk]:
    stmt = (
        select(SaFeedingRisk)
        .where(SaFeedingRisk.run_id == run_id, _alive(SaFeedingRisk))
        .order_by(SaFeedingRisk.sort_order)
    )
    return (await db.execute(stmt)).scalars().all()


async def list_waste_streams(db: AsyncSession, run_id: uuid.UUID) -> Sequence[SaWasteStream]:
    stmt = (
        select(SaWasteStream)
        .where(SaWasteStream.run_id == run_id, _alive(SaWasteStream))
        .order_by(SaWasteStream.sort_order)
    )
    return (await db.execute(stmt)).scalars().all()


# ------------------------------------------------------------------ 法规清单
async def list_regulatory_lists(db: AsyncSession, only_active: bool = False) -> Sequence[SaRegulatoryList]:
    stmt = select(SaRegulatoryList).where(_alive(SaRegulatoryList))
    if only_active:
        stmt = stmt.where(SaRegulatoryList.is_active.is_(True))
    stmt = stmt.order_by(SaRegulatoryList.sort_order, SaRegulatoryList.code)
    return (await db.execute(stmt)).scalars().all()


async def get_regulatory_list(db: AsyncSession, list_id: uuid.UUID) -> SaRegulatoryList | None:
    stmt = select(SaRegulatoryList).where(SaRegulatoryList.id == list_id, _alive(SaRegulatoryList))
    return (await db.execute(stmt)).scalar_one_or_none()


async def get_regulatory_list_by_code(db: AsyncSession, code: str) -> SaRegulatoryList | None:
    stmt = select(SaRegulatoryList).where(SaRegulatoryList.code == code, _alive(SaRegulatoryList))
    return (await db.execute(stmt)).scalar_one_or_none()


async def list_hits_by_cas(db: AsyncSession, cas_list: Sequence[str]) -> Sequence[SaRegulatoryHit]:
    normalized = [c for c in {c.strip() for c in cas_list if c} if c]
    if not normalized:
        return []
    stmt = select(SaRegulatoryHit).where(SaRegulatoryHit.cas_number.in_(normalized), _alive(SaRegulatoryHit))
    return (await db.execute(stmt)).scalars().all()


async def list_hits_by_list(db: AsyncSession, list_id: uuid.UUID) -> Sequence[SaRegulatoryHit]:
    stmt = select(SaRegulatoryHit).where(SaRegulatoryHit.list_id == list_id, _alive(SaRegulatoryHit))
    return (await db.execute(stmt)).scalars().all()


async def page_hits_by_list(
    db: AsyncSession,
    list_id: uuid.UUID,
    keyword: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[Sequence[SaRegulatoryHit], int]:
    """分页查某份清单的条目；keyword 同时匹配 CAS 号与物质名称。"""
    stmt = select(SaRegulatoryHit).where(SaRegulatoryHit.list_id == list_id, _alive(SaRegulatoryHit))
    if keyword:
        pattern = contains_pattern(keyword.strip())
        stmt = stmt.where(
            or_(
                SaRegulatoryHit.cas_number.ilike(pattern, escape=LIKE_ESCAPE),
                SaRegulatoryHit.material_name.ilike(pattern, escape=LIKE_ESCAPE),
            )
        )

    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (
        (await db.execute(stmt.order_by(SaRegulatoryHit.material_name).offset((page - 1) * page_size).limit(page_size)))
        .scalars()
        .all()
    )
    return rows, int(total)


async def count_hits_by_list(db: AsyncSession) -> dict[uuid.UUID, int]:
    """各清单条目数，供清单列表页展示规模。"""
    stmt = (
        select(SaRegulatoryHit.list_id, func.count()).where(_alive(SaRegulatoryHit)).group_by(SaRegulatoryHit.list_id)
    )
    return {row[0]: int(row[1]) for row in (await db.execute(stmt)).all()}


# ------------------------------------------------------------------ 报告模板
async def get_template_by_type(db: AsyncSession, deliverable_type: str) -> RdDeliverableTemplate | None:
    stmt = (
        select(RdDeliverableTemplate)
        .where(
            RdDeliverableTemplate.deliverable_type == deliverable_type,
            RdDeliverableTemplate.is_deleted.is_(False),
            RdDeliverableTemplate.is_active.is_(True),
        )
        .order_by(RdDeliverableTemplate.updated_at.desc())
        .limit(1)
    )
    return (await db.execute(stmt)).scalar_one_or_none()


async def get_template(db: AsyncSession, template_id: uuid.UUID) -> RdDeliverableTemplate | None:
    stmt = select(RdDeliverableTemplate).where(
        RdDeliverableTemplate.id == template_id, RdDeliverableTemplate.is_deleted.is_(False)
    )
    return (await db.execute(stmt)).scalar_one_or_none()


async def list_templates(db: AsyncSession, deliverable_type: str) -> Sequence[RdDeliverableTemplate]:
    stmt = (
        select(RdDeliverableTemplate)
        .where(
            RdDeliverableTemplate.deliverable_type == deliverable_type,
            RdDeliverableTemplate.is_deleted.is_(False),
        )
        .order_by(RdDeliverableTemplate.updated_at.desc())
    )
    return (await db.execute(stmt)).scalars().all()


async def get_user_name(db: AsyncSession, user_id: uuid.UUID | None) -> str | None:
    if user_id is None:
        return None
    names = await identity_public_api.resolve_user_names(db, [user_id])
    return names.get(user_id)


# ------------------------------------------------------------------ HAZOP
async def list_hazop_nodes(db: AsyncSession, reaction_id: uuid.UUID) -> Sequence[SaHazopNode]:
    stmt = (
        select(SaHazopNode)
        .where(SaHazopNode.reaction_id == reaction_id, _alive(SaHazopNode))
        .order_by(SaHazopNode.sort_order, SaHazopNode.step_index)
    )
    return (await db.execute(stmt)).scalars().all()


async def list_hazop_deviations(db: AsyncSession, node_ids: Sequence[uuid.UUID]) -> Sequence[SaHazopDeviation]:
    if not node_ids:
        return []
    stmt = (
        select(SaHazopDeviation)
        .where(SaHazopDeviation.node_id.in_(list(node_ids)), _alive(SaHazopDeviation))
        .order_by(SaHazopDeviation.sort_order)
    )
    return (await db.execute(stmt)).scalars().all()


async def get_hazop_deviation(db: AsyncSession, deviation_id: uuid.UUID) -> SaHazopDeviation | None:
    stmt = select(SaHazopDeviation).where(SaHazopDeviation.id == deviation_id, _alive(SaHazopDeviation))
    return (await db.execute(stmt)).scalar_one_or_none()


async def delete_hazop_of_reaction(db: AsyncSession, reaction_id: uuid.UUID) -> None:
    """物理删除该反应的旧网格（节点与偏差）；重新生成时覆盖上一轮。"""
    nodes = await list_hazop_nodes(db, reaction_id)
    if not nodes:
        return
    node_ids = [node.id for node in nodes]
    await db.execute(delete(SaHazopDeviation).where(SaHazopDeviation.node_id.in_(node_ids)))
    await db.execute(delete(SaHazopNode).where(SaHazopNode.id.in_(node_ids)))


async def get_latest_hazop_job(db: AsyncSession, reaction_id: uuid.UUID) -> SaHazopJob | None:
    stmt = (
        select(SaHazopJob)
        .where(SaHazopJob.reaction_id == reaction_id, _alive(SaHazopJob))
        .order_by(SaHazopJob.created_at.desc())
        .limit(1)
    )
    return (await db.execute(stmt)).scalar_one_or_none()


async def get_thermal_params(db: AsyncSession, reaction_id: uuid.UUID) -> dict[str, Any] | None:
    """取放热参数（综合评价用）。"""
    study = await get_thermal_study(db, reaction_id)
    return study.params if study is not None else None


async def list_sds_by_cas_batch(db: AsyncSession, cas_list: Sequence[str]) -> Sequence[SaSdsFile]:
    """按一批 CAS 查 SDS 文件（物料表判断「查看 SDS」是否可点）。"""
    normalized = [c.strip() for c in cas_list if c and c.strip()]
    if not normalized:
        return []
    stmt = select(SaSdsFile).where(SaSdsFile.cas_number.in_(normalized), _alive(SaSdsFile))
    return (await db.execute(stmt)).scalars().all()


async def create_report_export(db: AsyncSession, row: Any) -> Any:
    """写入一条报告导出记录。"""
    db.add(row)
    await db.flush()
    return row


async def list_report_exports(
    db: AsyncSession,
    *,
    project_id: uuid.UUID | None = None,
    reaction_id: uuid.UUID | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[Sequence[Any], int]:
    """导出记录分页：按反应或按项目过滤，新的在前。"""
    from app.modules.research.safety_assessment.models import SaReportExport

    stmt = select(SaReportExport).where(_alive(SaReportExport))
    if reaction_id is not None:
        stmt = stmt.where(SaReportExport.reaction_id == reaction_id)
    elif project_id is not None:
        stmt = stmt.where(SaReportExport.project_id == project_id)
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (
        (
            await db.execute(
                stmt.order_by(SaReportExport.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
            )
        )
        .scalars()
        .all()
    )
    return rows, int(total)


async def get_report_export(db: AsyncSession, export_id: uuid.UUID) -> Any:
    from app.modules.research.safety_assessment.models import SaReportExport

    return (
        await db.execute(select(SaReportExport).where(SaReportExport.id == export_id, _alive(SaReportExport)))
    ).scalar_one_or_none()


async def list_report_exports_for_cleanup(
    db: AsyncSession,
    *,
    project_id: uuid.UUID | None = None,
    reaction_id: uuid.UUID | None = None,
) -> Sequence[Any]:
    """列出全部未删除的导出记录（新的在前），供批量清理判断保留哪些。"""
    from app.modules.research.safety_assessment.models import SaReportExport

    stmt = select(SaReportExport).where(_alive(SaReportExport))
    if reaction_id is not None:
        stmt = stmt.where(SaReportExport.reaction_id == reaction_id)
    elif project_id is not None:
        stmt = stmt.where(SaReportExport.project_id == project_id)
    return (await db.execute(stmt.order_by(SaReportExport.created_at.desc()))).scalars().all()
