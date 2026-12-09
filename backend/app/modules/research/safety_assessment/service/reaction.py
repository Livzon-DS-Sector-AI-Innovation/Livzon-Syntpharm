"""反应与物料的编排逻辑：总览聚合、CRUD、放热参数维护。"""

from __future__ import annotations

import logging
import uuid
from collections import defaultdict

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment.constants import (
    GRADE_HIGH,
    GRADE_ORDER,
    GRADE_UNKNOWN,
    REACTION_STATUS_ASSESSED,
    REACTION_STATUS_DRAFT,
    THERMAL_PARAM_KEYS,
)
from app.modules.research.safety_assessment.models import SaMaterial, SaReaction, SaThermalStudy
from app.modules.research.safety_assessment.schemas import (
    FeedingRiskRead,
    MaterialCreate,
    MaterialRead,
    MaterialUpdate,
    OverviewResponse,
    OverviewStats,
    ProjectOverviewItem,
    ReactionCreate,
    ReactionDetail,
    ReactionRead,
    ReactionSummary,
    ReactionUpdate,
    ThermalStudyRead,
    ThermalStudyUpsert,
    WasteStreamRead,
)

logger = logging.getLogger(__name__)

_MAX_SUMMARY_REACTIONS = 20


def _as_grade(value: str | None) -> str:
    return value if value in GRADE_ORDER else GRADE_UNKNOWN


def _project_grade(reactions: list[SaReaction]) -> str:
    if not reactions:
        return GRADE_UNKNOWN
    return max((_as_grade(r.latest_grade) for r in reactions), key=lambda g: GRADE_ORDER[g])


async def get_overview(db: AsyncSession, keyword: str | None = None, grade: str | None = None) -> OverviewResponse:
    """一次聚合出所有项目卡片数据，避免逐项目查询（N+1）。"""
    projects = await repo.list_project_ids(db, keyword)
    project_ids = [p.id for p in projects]
    counts = await repo.count_reactions_by_project(db, project_ids)
    reactions = await repo.list_reactions_of_projects(db, project_ids)

    grouped: dict[uuid.UUID, list[SaReaction]] = defaultdict(list)
    for reaction in reactions:
        grouped[reaction.project_id].append(reaction)

    reaction_total = len(reactions)
    high_risk_total = sum(1 for r in reactions if r.latest_grade == GRADE_HIGH)
    pending_total = sum(1 for r in reactions if r.status != REACTION_STATUS_ASSESSED)

    items: list[ProjectOverviewItem] = []
    for project in projects:
        project_reactions = grouped.get(project.id, [])
        max_grade = _project_grade(project_reactions)
        if grade and max_grade != grade:
            continue
        items.append(
            ProjectOverviewItem(
                project_id=project.id,
                project_name=project.name,
                cas_number=getattr(project, "cas_number", None),
                reaction_count=counts.get(project.id, {}).get("total", 0),
                assessed_count=counts.get(project.id, {}).get("assessed", 0),
                max_grade=max_grade,
                last_assessed_at=max(
                    (r.assessed_at for r in project_reactions if r.assessed_at),
                    default=None,
                ),
                reactions=[ReactionSummary.model_validate(r) for r in project_reactions[:_MAX_SUMMARY_REACTIONS]],
            )
        )

    return OverviewResponse(
        stats=OverviewStats(
            project_total=len(projects),
            reaction_total=reaction_total,
            high_risk_total=high_risk_total,
            pending_total=pending_total,
        ),
        items=items,
    )


async def _require_reaction(db: AsyncSession, reaction_id: uuid.UUID) -> SaReaction:
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")
    return reaction


async def _require_project(db: AsyncSession, project_id: uuid.UUID) -> None:
    if await repo.get_project(db, project_id) is None:
        raise AppException(status_code=404, message="研发项目不存在或已删除")


async def get_detail(db: AsyncSession, reaction_id: uuid.UUID) -> ReactionDetail:
    reaction = await _require_reaction(db, reaction_id)
    materials = await repo.list_materials(db, reaction_id)
    thermal = await repo.get_thermal_study(db, reaction_id)
    detail = ReactionDetail.model_validate(reaction)
    detail.materials = [MaterialRead.model_validate(m) for m in materials]
    detail.thermal = ThermalStudyRead.model_validate(thermal) if thermal else None

    # 投料风险与三废挂在「最近一次评估运行」下；没跑过评估就保持空列表
    runs = await repo.list_runs(db, reaction_id, limit=1)
    if runs:
        latest = runs[0]
        feeding = await repo.list_feeding_risks(db, latest.id)
        wastes = await repo.list_waste_streams(db, latest.id)
        detail.feeding_risks = [FeedingRiskRead.model_validate(row) for row in feeding]
        detail.waste_streams = [WasteStreamRead.model_validate(row) for row in wastes]
    return detail


async def list_reactions(db: AsyncSession, project_id: uuid.UUID) -> list[ReactionRead]:
    await _require_project(db, project_id)
    rows = await repo.list_reactions(db, project_id)
    return [ReactionRead.model_validate(r) for r in rows]


async def create_reaction(db: AsyncSession, data: ReactionCreate, user_id: uuid.UUID | None) -> ReactionRead:
    await _require_project(db, data.project_id)
    if await repo.get_reaction_by_step(db, data.project_id, data.step_no) is not None:
        raise AppException(status_code=400, message=f"该项目已存在第 {data.step_no} 步，请调整步骤号")

    reaction = SaReaction(
        project_id=data.project_id,
        step_no=data.step_no,
        step_name=data.step_name,
        process_description=data.process_description,
        notes=data.notes,
        status=REACTION_STATUS_DRAFT,
        created_by=user_id,
        updated_by=user_id,
    )
    db.add(reaction)
    await db.flush()
    logger.info(
        "safety assessment reaction created",
        extra={"reaction_id": str(reaction.id), "project_id": str(data.project_id), "biz_module": "research"},
    )
    return ReactionRead.model_validate(reaction)


async def update_reaction(
    db: AsyncSession, reaction_id: uuid.UUID, data: ReactionUpdate, user_id: uuid.UUID | None
) -> ReactionRead:
    reaction = await _require_reaction(db, reaction_id)
    payload = data.model_dump(exclude_unset=True)

    if "step_no" in payload and payload["step_no"] != reaction.step_no:
        duplicated = await repo.get_reaction_by_step(db, reaction.project_id, payload["step_no"])
        if duplicated is not None and duplicated.id != reaction.id:
            raise AppException(status_code=400, message=f"该项目已存在第 {payload['step_no']} 步")

    for field, value in payload.items():
        setattr(reaction, field, value)
    reaction.updated_by = user_id

    # 反应内容变了，上一次评级就不再成立，退回草稿避免展示过期等级
    stale_fields = {"equation_text", "process_description"}
    if stale_fields & payload.keys() and reaction.status == REACTION_STATUS_ASSESSED:
        reaction.status = REACTION_STATUS_DRAFT
        logger.info(
            "reaction marked stale after edit",
            extra={"reaction_id": str(reaction.id), "biz_module": "research"},
        )

    await db.flush()
    # updated_at 由数据库 onupdate 生成，flush 后已过期，需 refresh 再序列化
    await db.refresh(reaction)
    return ReactionRead.model_validate(reaction)


async def delete_reaction(db: AsyncSession, reaction_id: uuid.UUID, user_id: uuid.UUID | None) -> uuid.UUID:
    reaction = await _require_reaction(db, reaction_id)
    reaction.is_deleted = True
    reaction.updated_by = user_id
    for material in await repo.list_materials(db, reaction_id):
        material.is_deleted = True
        material.updated_by = user_id
    await db.flush()
    return reaction.id


# ------------------------------------------------------------------ 物料
async def _require_material(db: AsyncSession, reaction_id: uuid.UUID, material_id: uuid.UUID) -> SaMaterial:
    for material in await repo.list_materials(db, reaction_id):
        if material.id == material_id:
            return material
    raise AppException(status_code=404, message="物料不存在或已删除")


async def create_material(
    db: AsyncSession, reaction_id: uuid.UUID, data: MaterialCreate, user_id: uuid.UUID | None
) -> MaterialRead:
    await _require_reaction(db, reaction_id)
    existing = await repo.list_materials(db, reaction_id)
    payload = data.model_dump()
    payload["sort_order"] = payload["sort_order"] or len(existing)

    material = SaMaterial(reaction_id=reaction_id, created_by=user_id, updated_by=user_id, **payload)
    db.add(material)
    await db.flush()
    return MaterialRead.model_validate(material)


async def update_material(
    db: AsyncSession, reaction_id: uuid.UUID, material_id: uuid.UUID, data: MaterialUpdate, user_id: uuid.UUID | None
) -> MaterialRead:
    material = await _require_material(db, reaction_id, material_id)
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(material, field, value)
    material.updated_by = user_id
    await db.flush()
    return MaterialRead.model_validate(material)


async def delete_material(
    db: AsyncSession, reaction_id: uuid.UUID, material_id: uuid.UUID, user_id: uuid.UUID | None
) -> uuid.UUID:
    material = await _require_material(db, reaction_id, material_id)
    material.is_deleted = True
    material.updated_by = user_id
    await db.flush()
    return material.id


# ------------------------------------------------------------------ 放热参数
async def upsert_thermal(
    db: AsyncSession, reaction_id: uuid.UUID, data: ThermalStudyUpsert, user_id: uuid.UUID | None
) -> ThermalStudyRead:
    await _require_reaction(db, reaction_id)
    params = {k: v for k, v in data.params.model_dump().items() if k in THERMAL_PARAM_KEYS and v is not None}

    study = await repo.get_thermal_study(db, reaction_id)
    if study is None:
        study = SaThermalStudy(
            reaction_id=reaction_id,
            params=params,
            source="manual",
            study_ref=data.study_ref,
            notes=data.notes,
            created_by=user_id,
            updated_by=user_id,
        )
        db.add(study)
    else:
        study.params = params
        study.study_ref = data.study_ref
        study.notes = data.notes
        study.source = "manual"
        study.updated_by = user_id
    await db.flush()
    return ThermalStudyRead.model_validate(study)
