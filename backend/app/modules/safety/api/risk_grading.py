"""Safety API — 风险分级管控台账（作业活动危险源，LEC）。"""

from __future__ import annotations

import asyncio
import uuid
from datetime import datetime
from typing import Any
from urllib.parse import quote
from uuid import uuid4

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory, get_db
from app.core.deps import RequiredUser
from app.core.exceptions import BadRequestException, NotFoundException
from app.core.job_store import JobStore, get_job_state_or_404, start_job
from app.core.response import build_response
from app.core.storage import get_object, upload_object
from app.modules.safety.schemas.risk_grading import (
    EquipmentFacilityHazardApiResponse,
    EquipmentFacilityHazardCreate,
    EquipmentFacilityHazardListApiResponse,
    EquipmentFacilityHazardListMeta,
    EquipmentFacilityHazardResponse,
    RiskGradingExportJobCreate,
    WorkActivityHazardApiResponse,
    WorkActivityHazardCreate,
    WorkActivityHazardListApiResponse,
    WorkActivityHazardListMeta,
    WorkActivityHazardResponse,
)
from app.modules.safety.service.risk_grading import (
    EquipmentFacilityHazardService,
    WorkActivityHazardService,
)
from app.shared.schemas import (
    AsyncJobAccepted,
    AsyncJobAcceptedResponse,
    AsyncJobStateResponse,
)

work_activity_hazards_router = APIRouter()

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


@work_activity_hazards_router.get(
    "/work-activity-hazards",
    response_model=WorkActivityHazardListApiResponse,
    summary="获取作业活动危险源台账列表",
)
async def list_work_activity_hazards(
    current_user: RequiredUser,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    control_level: str | None = Query(None, description="管控层级（部门）"),
    evaluation_grade: int | None = Query(None, ge=1, le=4, description="评价级别 1–4"),
    residual_risk: str | None = Query(None, description="残余风险 key"),
    keyword: str | None = Query(None, description="关键字（覆盖各文本字段）"),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """按创建时间倒序返回作业活动危险源台账，支持组合筛选与关键字搜索。"""
    service = WorkActivityHazardService(db)
    skip = (page - 1) * page_size
    items, total = await service.list_hazards(
        skip,
        page_size,
        control_level=control_level,
        evaluation_grade=evaluation_grade,
        residual_risk=residual_risk,
        keyword=keyword,
    )
    return build_response(
        data=[WorkActivityHazardResponse.model_validate(item) for item in items],
        meta=WorkActivityHazardListMeta(page=page, page_size=page_size, total=total).model_dump(),
    )


@work_activity_hazards_router.post(
    "/work-activity-hazards",
    response_model=WorkActivityHazardApiResponse,
    summary="新建作业活动危险源台账记录",
)
async def create_work_activity_hazard(
    current_user: RequiredUser,
    data: WorkActivityHazardCreate,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """创建记录；D 与评价级别由服务端计算，D < 20 直接拒绝。"""
    service = WorkActivityHazardService(db)
    item = await service.create_hazard(data)
    await db.commit()
    return build_response(data=WorkActivityHazardResponse.model_validate(item))


# ============ 导出任务（异步：提交 → 轮询 → 下载） ============
#
# 全量读取台账并生成 xlsx 可能耗时（`AGENTS.md`「异步任务」的 5 秒红线），
# 因此导出不再在 HTTP 请求内完成，而是走 `app/core/job_store.py` 的
# 提交 + 轮询模式。状态存进程内（重启即丢，`D-11`），单副本部署下可接受；
# 产物落在 MinIO（模块桶 safety），下载由后端代理。

_export_job_store = JobStore()
_EXPORT_OBJECT_PREFIX = "risk-grading-exports"


async def _store_export_artifact(content: bytes, filename_stem: str, ascii_stem: str) -> dict[str, Any]:
    """把生成的 xlsx 上传到模块桶，返回任务 result 携带的产物元信息。"""
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    object_key = f"{_EXPORT_OBJECT_PREFIX}/{uuid4()}.xlsx"
    await asyncio.to_thread(upload_object, "safety", object_key, content, len(content), XLSX_MEDIA_TYPE)
    return {
        "object_key": object_key,
        "filename": f"{filename_stem}_{timestamp}.xlsx",
        "ascii_filename": f"{ascii_stem}_{timestamp}.xlsx",
    }


export_jobs_router = APIRouter()


@export_jobs_router.get(
    "/jobs/{job_id}",
    response_model=AsyncJobStateResponse,
    summary="查询风险分级台账导出任务状态",
)
async def get_export_job_state(current_user: RequiredUser, job_id: str) -> AsyncJobStateResponse:
    """轮询导出任务；404 只代表「查不到状态」（服务可能已重启），不代表失败。"""
    return AsyncJobStateResponse(data=get_job_state_or_404(_export_job_store, job_id))


@export_jobs_router.get(
    "/jobs/{job_id}/download",
    summary="下载已完成的风险分级台账导出文件",
    response_class=Response,
)
async def download_export_job_result(current_user: RequiredUser, job_id: str) -> Response:
    """下载已生成好的 .xlsx；未完成/失败/产物丢失分别返回 400 与 404。"""
    state = get_job_state_or_404(_export_job_store, job_id)
    if state.status != "done":
        raise BadRequestException("导出任务尚未完成或已失败，无法下载")
    result = state.result or {}
    object_key = result.get("object_key")
    filename = result.get("filename")
    ascii_filename = result.get("ascii_filename")
    if not isinstance(object_key, str) or not isinstance(filename, str) or not isinstance(ascii_filename, str):
        raise NotFoundException(resource="导出文件", resource_id=job_id)

    artifact = await asyncio.to_thread(get_object, "safety", object_key)
    if artifact is None:
        raise NotFoundException(resource="导出文件", resource_id=job_id)
    data, _content_type = artifact

    disposition = f"attachment; filename=\"{ascii_filename}\"; filename*=UTF-8''{quote(filename)}"
    return Response(
        content=data,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": disposition},
    )


@work_activity_hazards_router.post(
    "/work-activity-hazards/export-jobs",
    response_model=AsyncJobAcceptedResponse,
    status_code=202,
    summary="提交作业活动危险源台账导出任务（异步）",
)
async def submit_work_activity_hazard_export(
    current_user: RequiredUser,
    data: RiskGradingExportJobCreate,
) -> AsyncJobAcceptedResponse:
    """按与列表相同的筛选条件异步导出 .xlsx；轮询 GET /safety/jobs/{job_id}。"""
    filters = data.model_dump()

    async def _run(_job_id: str) -> dict[str, Any]:
        async with async_session_factory() as job_db:
            content = await WorkActivityHazardService(job_db).export_hazards(**filters)
        return await _store_export_artifact(content, "作业活动危险源台账", "work_activity_hazards")

    job_id = start_job(_export_job_store, "safety.work-activity-export", _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=job_id))


@work_activity_hazards_router.get(
    "/work-activity-hazards/{hazard_id}",
    response_model=WorkActivityHazardApiResponse,
    summary="获取作业活动危险源台账详情",
)
async def get_work_activity_hazard(
    current_user: RequiredUser,
    hazard_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> Any:
    service = WorkActivityHazardService(db)
    item = await service.get_hazard(hazard_id)
    return build_response(data=WorkActivityHazardResponse.model_validate(item))


@work_activity_hazards_router.put(
    "/work-activity-hazards/{hazard_id}",
    response_model=WorkActivityHazardApiResponse,
    summary="完整更新作业活动危险源台账记录",
)
async def replace_work_activity_hazard(
    current_user: RequiredUser,
    hazard_id: uuid.UUID,
    data: WorkActivityHazardCreate,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """完整更新（PUT）：所有创建规则重新生效，D 与评价级别由服务端重算。"""
    service = WorkActivityHazardService(db)
    item = await service.update_hazard(hazard_id, data)
    await db.commit()
    return build_response(data=WorkActivityHazardResponse.model_validate(item), message="更新成功")


@work_activity_hazards_router.delete(
    "/work-activity-hazards/{hazard_id}",
    response_model=WorkActivityHazardApiResponse,
    summary="删除作业活动危险源台账记录（软删除）",
)
async def delete_work_activity_hazard(
    current_user: RequiredUser,
    hazard_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """软删除记录：列表与详情不再返回，但数据行保留。"""
    service = WorkActivityHazardService(db)
    await service.delete_hazard(hazard_id)
    await db.commit()
    return build_response(code=200, message="删除成功")


equipment_facility_hazards_router = APIRouter()


@equipment_facility_hazards_router.get(
    "/equipment-facility-hazards",
    response_model=EquipmentFacilityHazardListApiResponse,
    summary="获取设备设施危险源台账列表",
)
async def list_equipment_facility_hazards(
    current_user: RequiredUser,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    control_level: str | None = Query(None, description="管控层级（部门）"),
    evaluation_grade: int | None = Query(None, ge=1, le=4, description="评价级别 1–4"),
    residual_risk: str | None = Query(None, description="残余风险 key"),
    keyword: str | None = Query(None, description="关键字（覆盖各文本字段）"),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """按创建时间倒序返回设备设施危险源台账，支持组合筛选与关键字搜索。"""
    service = EquipmentFacilityHazardService(db)
    skip = (page - 1) * page_size
    items, total = await service.list_hazards(
        skip,
        page_size,
        control_level=control_level,
        evaluation_grade=evaluation_grade,
        residual_risk=residual_risk,
        keyword=keyword,
    )
    return build_response(
        data=[EquipmentFacilityHazardResponse.model_validate(item) for item in items],
        meta=EquipmentFacilityHazardListMeta(page=page, page_size=page_size, total=total).model_dump(),
    )


@equipment_facility_hazards_router.post(
    "/equipment-facility-hazards",
    response_model=EquipmentFacilityHazardApiResponse,
    summary="新建设备设施危险源台账记录",
)
async def create_equipment_facility_hazard(
    current_user: RequiredUser,
    data: EquipmentFacilityHazardCreate,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """创建记录；危险评价 R 由服务端按 L/S 查安全风险矩阵计算。"""
    service = EquipmentFacilityHazardService(db)
    item = await service.create_hazard(data)
    await db.commit()
    return build_response(data=EquipmentFacilityHazardResponse.model_validate(item))


@equipment_facility_hazards_router.post(
    "/equipment-facility-hazards/export-jobs",
    response_model=AsyncJobAcceptedResponse,
    status_code=202,
    summary="提交设备设施危险源台账导出任务（异步）",
)
async def submit_equipment_facility_hazard_export(
    current_user: RequiredUser,
    data: RiskGradingExportJobCreate,
) -> AsyncJobAcceptedResponse:
    """按与列表相同的筛选条件异步导出 .xlsx；轮询 GET /safety/jobs/{job_id}。"""
    filters = data.model_dump()

    async def _run(_job_id: str) -> dict[str, Any]:
        async with async_session_factory() as job_db:
            content = await EquipmentFacilityHazardService(job_db).export_hazards(**filters)
        return await _store_export_artifact(content, "设备设施危险源台账", "equipment_facility_hazards")

    job_id = start_job(_export_job_store, "safety.equipment-facility-export", _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=job_id))


@equipment_facility_hazards_router.get(
    "/equipment-facility-hazards/{hazard_id}",
    response_model=EquipmentFacilityHazardApiResponse,
    summary="获取设备设施危险源台账详情",
)
async def get_equipment_facility_hazard(
    current_user: RequiredUser,
    hazard_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> Any:
    service = EquipmentFacilityHazardService(db)
    item = await service.get_hazard(hazard_id)
    return build_response(data=EquipmentFacilityHazardResponse.model_validate(item))


@equipment_facility_hazards_router.put(
    "/equipment-facility-hazards/{hazard_id}",
    response_model=EquipmentFacilityHazardApiResponse,
    summary="完整更新设备设施危险源台账记录",
)
async def replace_equipment_facility_hazard(
    current_user: RequiredUser,
    hazard_id: uuid.UUID,
    data: EquipmentFacilityHazardCreate,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """完整更新（PUT）：所有创建规则重新生效，R 由服务端按 L/S 重新查表。"""
    service = EquipmentFacilityHazardService(db)
    item = await service.update_hazard(hazard_id, data)
    await db.commit()
    return build_response(data=EquipmentFacilityHazardResponse.model_validate(item), message="更新成功")


@equipment_facility_hazards_router.delete(
    "/equipment-facility-hazards/{hazard_id}",
    response_model=EquipmentFacilityHazardApiResponse,
    summary="删除设备设施危险源台账记录（软删除）",
)
async def delete_equipment_facility_hazard(
    current_user: RequiredUser,
    hazard_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """软删除记录：列表与详情不再返回，但数据行保留。"""
    service = EquipmentFacilityHazardService(db)
    await service.delete_hazard(hazard_id)
    await db.commit()
    return build_response(code=200, message="删除成功")
