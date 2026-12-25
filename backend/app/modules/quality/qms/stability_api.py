# mypy: ignore-errors
"""Stability Study (稳定性试验) API routes"""

from datetime import datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import BadRequestException, NotFoundException
from app.core.response import DataResponse, build_response
from app.modules.quality.qms.stability_schemas import (
    StabilityApprovalCreate,
    StabilityInspectionApiResponse,
    StabilityInspectionCreate,
    StabilityInspectionFilter,
    StabilityInspectionListResponse,
    StabilityInspectionPageResponse,
    StabilityInspectionResponse,
    StabilityInspectionUpdate,
    StabilitySampleNodeApiResponse,
    StabilitySampleNodeResponse,
    StabilitySampleNodeUpdate,
    StabilityStudyApiResponse,
    StabilityStudyCreate,
    StabilityStudyFilter,
    StabilityStudyListResponse,
    StabilityStudyPageResponse,
    StabilityStudyResponse,
    StabilityStudyUpdate,
    StabilityTrendApiResponse,
    StabilityTrendResponse,
)
from app.modules.quality.qms.stability_service import StabilityStudyService

router = APIRouter(prefix="/stability", tags=["稳定性试验管理"])


def get_stability_service(
    session: AsyncSession = Depends(get_db),
) -> StabilityStudyService:
    return StabilityStudyService(session)


def _parse_iso_datetime(value: str | None, field_name: str) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value)
    except ValueError as exc:
        raise BadRequestException(f"无效的 {field_name} 日期格式: {value}") from exc


# ========== Stability Study Routes ==========


@router.post("/studies", response_model=StabilityStudyApiResponse, status_code=201)
async def post(
    current_user: RequiredUser,
    data: StabilityStudyCreate,
    ctx: PermissionContext = Depends(require_permission("quality:stability:create")),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """创建稳定性试验方案"""
    try:
        study = await service.create_study(data, current_user.id)
        return StabilityStudyApiResponse(
            message="创建成功",
            data=StabilityStudyResponse.model_validate(study),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.get("/studies", response_model=DataResponse[StabilityStudyPageResponse])
async def get(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:stability:read")),
    study_no: str | None = Query(None, description="方案编号"),
    product_code: str | None = Query(None, description="产品编码"),
    product_name: str | None = Query(None, description="产品名称"),
    study_type: str | None = Query(None, description="试验类型"),
    status: str | None = Query(None, description="状态"),
    batch_no: str | None = Query(None, description="批号"),
    start_date: str | None = Query(None, description="开始日期"),
    end_date: str | None = Query(None, description="结束日期"),
    page: int = Query(1, ge=1, description="页码"),
    page_size: int = Query(20, ge=1, le=100, description="每页数量"),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """获取稳定性试验方案列表"""
    filters = StabilityStudyFilter(
        study_no=study_no,
        product_code=product_code,
        product_name=product_name,
        study_type=study_type,
        status=status,
        batch_no=batch_no,
        start_date=_parse_iso_datetime(start_date, "start_date"),
        end_date=_parse_iso_datetime(end_date, "end_date"),
    )
    items, total = await service.get_study_list(filters, (page - 1) * page_size, page_size)
    return build_response(
        data=StabilityStudyPageResponse(
            items=[StabilityStudyListResponse.model_validate(item) for item in items],
            total=total,
            page=page,
            page_size=page_size,
        )
    )


@router.get("/studies/{study_id}", response_model=StabilityStudyApiResponse)  # type: ignore[no-redef]
async def get(  # noqa: F811
    current_user: RequiredUser,
    study_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:stability:read")),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """获取稳定性试验方案详情"""
    try:
        study = await service.get_study(study_id)
        return StabilityStudyApiResponse(data=StabilityStudyResponse.model_validate(study))
    except ValueError as e:
        raise NotFoundException(resource="稳定性试验方案", resource_id=str(study_id)) from e


@router.put("/studies/{study_id}", response_model=StabilityStudyApiResponse)
async def put(
    current_user: RequiredUser,
    study_id: UUID,
    data: StabilityStudyUpdate,
    ctx: PermissionContext = Depends(require_permission("quality:stability:update")),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """更新稳定性试验方案"""
    try:
        study = await service.update_study(study_id, data, current_user.id)
        return StabilityStudyApiResponse(
            message="更新成功",
            data=StabilityStudyResponse.model_validate(study),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.delete("/studies/{study_id}", response_model=StabilityStudyApiResponse)
async def delete(
    current_user: RequiredUser,
    study_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:stability:delete")),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """删除稳定性试验方案"""
    try:
        await service.delete_study(study_id, current_user.id)
        return StabilityStudyApiResponse(code=200, message="操作成功", data=None)
    except ValueError as e:
        raise BadRequestException(str(e))


@router.post("/studies/{study_id}/submit", response_model=StabilityStudyApiResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    study_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:stability:submit")),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """提交稳定性试验方案"""
    try:
        study = await service.submit_study(study_id, current_user.id)
        return StabilityStudyApiResponse(
            message="提交成功",
            data=StabilityStudyResponse.model_validate(study),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.post("/studies/{study_id}/approve", response_model=StabilityStudyApiResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    study_id: UUID,
    data: StabilityApprovalCreate,
    ctx: PermissionContext = Depends(require_permission("quality:stability:approve")),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """审批稳定性试验方案"""
    try:
        role = "approver"
        study = await service.approve_study(study_id, data, current_user.id, current_user.name, role)
        return StabilityStudyApiResponse(
            message="审批完成",
            data=StabilityStudyResponse.model_validate(study),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


# ========== Sample Node Routes ==========


@router.get("/studies/{study_id}/sample-nodes", response_model=DataResponse[list[StabilitySampleNodeResponse]])
async def handler(
    current_user: RequiredUser,
    study_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:stability:read")),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """获取取样节点列表"""
    nodes = await service.get_sample_nodes(study_id)
    return build_response(data=[StabilitySampleNodeResponse.model_validate(node) for node in nodes])


@router.put("/sample-nodes/{node_id}", response_model=StabilitySampleNodeApiResponse)  # type: ignore[no-redef]
async def put(  # noqa: F811
    current_user: RequiredUser,
    node_id: UUID,
    data: StabilitySampleNodeUpdate,
    ctx: PermissionContext = Depends(require_permission("quality:stability:update")),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """更新取样节点"""
    try:
        node = await service.update_sample_node(node_id, data, current_user.id)
        return StabilitySampleNodeApiResponse(
            message="更新成功",
            data=StabilitySampleNodeResponse.model_validate(node),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


# ========== Stability Inspection Routes ==========


@router.post("/inspections", response_model=StabilityInspectionApiResponse, status_code=201)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    data: StabilityInspectionCreate,
    ctx: PermissionContext = Depends(require_permission("quality:stability:create")),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """创建稳定性检验记录"""
    try:
        inspection = await service.create_inspection(data, current_user.id)
        return StabilityInspectionApiResponse(
            message="创建成功",
            data=StabilityInspectionResponse.model_validate(inspection),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.get("/inspections", response_model=DataResponse[StabilityInspectionPageResponse])  # type: ignore[no-redef]
async def get(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:stability:read")),
    study_id: UUID | None = Query(None, description="试验ID"),
    study_no: str | None = Query(None, description="方案编号"),
    inspection_no: str | None = Query(None, description="检验单号"),
    batch_no: str | None = Query(None, description="批号"),
    status: str | None = Query(None, description="状态"),
    start_date: str | None = Query(None, description="开始日期"),
    end_date: str | None = Query(None, description="结束日期"),
    page: int = Query(1, ge=1, description="页码"),
    page_size: int = Query(20, ge=1, le=100, description="每页数量"),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """获取稳定性检验记录列表"""
    StabilityInspectionFilter(
        study_id=study_id,
        study_no=study_no,
        inspection_no=inspection_no,
        batch_no=batch_no,
        status=status,
        start_date=_parse_iso_datetime(start_date, "start_date"),
        end_date=_parse_iso_datetime(end_date, "end_date"),
    )
    items, total = await service.get_inspection_list(study_id, (page - 1) * page_size, page_size)
    return build_response(
        data=StabilityInspectionPageResponse(
            items=[StabilityInspectionListResponse.model_validate(item) for item in items],
            total=total,
            page=page,
            page_size=page_size,
        )
    )


@router.get("/inspections/{inspection_id}", response_model=StabilityInspectionApiResponse)  # type: ignore[no-redef]
async def get(  # noqa: F811
    current_user: RequiredUser,
    inspection_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:stability:read")),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """获取稳定性检验记录详情"""
    try:
        inspection = await service.get_inspection(inspection_id)
        return StabilityInspectionApiResponse(data=StabilityInspectionResponse.model_validate(inspection))
    except ValueError as e:
        raise NotFoundException(resource="稳定性检验记录", resource_id=str(inspection_id)) from e


@router.put("/inspections/{inspection_id}", response_model=StabilityInspectionApiResponse)  # type: ignore[no-redef]
async def put(  # noqa: F811
    current_user: RequiredUser,
    inspection_id: UUID,
    data: StabilityInspectionUpdate,
    ctx: PermissionContext = Depends(require_permission("quality:stability:update")),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """更新稳定性检验记录"""
    try:
        inspection = await service.update_inspection(inspection_id, data, current_user.id)
        return StabilityInspectionApiResponse(
            message="更新成功",
            data=StabilityInspectionResponse.model_validate(inspection),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.post("/inspections/{inspection_id}/submit", response_model=StabilityInspectionApiResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    inspection_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:stability:submit")),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """提交稳定性检验记录"""
    try:
        inspection = await service.submit_inspection(inspection_id, current_user.id)
        return StabilityInspectionApiResponse(
            message="提交成功",
            data=StabilityInspectionResponse.model_validate(inspection),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


# ========== Trend Analysis Routes ==========


@router.get("/studies/{study_id}/trend", response_model=StabilityTrendApiResponse)  # type: ignore[no-redef]
async def get(  # noqa: F811
    current_user: RequiredUser,
    study_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:stability:read")),
    service: StabilityStudyService = Depends(get_stability_service),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """获取稳定性试验趋势数据"""
    try:
        trend_data = await service.get_trend_data(study_id)
        # Validate and convert to StabilityTrendResponse
        trend_response = StabilityTrendResponse.model_validate(trend_data)
        return StabilityTrendApiResponse(data=trend_response)
    except ValueError as e:
        raise BadRequestException(str(e))
