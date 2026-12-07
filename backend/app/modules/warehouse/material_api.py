"""物料档案（物料主数据）接口。

挂在 ``/api/v1/warehouse/inbound/materials`` 下；数据独立于入库台账与飞书同步。
OCR 只做表单预填：上传 → 后台识别 → 前端轮询结果，不保存原件。
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.job_store import get_job_state_or_404
from app.core.response import build_response
from app.modules.warehouse import material_ocr, report_extraction
from app.modules.warehouse.material_master import MaterialMasterService
from app.modules.warehouse.schemas import (
    MaterialMasterApiResponse,
    MaterialMasterListApiResponse,
    MaterialMasterResponse,
    MaterialMasterUpsert,
    MaterialOcrJobState,
    MaterialOcrJobStateApiResponse,
    MaterialOcrResultPayload,
)
from app.shared.schemas import AsyncJobAccepted, AsyncJobAcceptedResponse

router = APIRouter(prefix="/inbound/materials", tags=["warehouse-material-master"])


def get_material_master_service(
    session: AsyncSession = Depends(get_db),
) -> MaterialMasterService:
    return MaterialMasterService(session)


@router.get("", summary="物料档案列表", response_model=MaterialMasterListApiResponse)
async def list_material_masters(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("warehouse:material-master:read")),
    keyword: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    service: MaterialMasterService = Depends(get_material_master_service),
) -> Any:
    items, total = await service.list_materials(keyword=keyword, page=page, page_size=page_size)
    data = [MaterialMasterResponse.model_validate(item).model_dump(mode="json") for item in items]

    return build_response(data=data, meta={"total": total, "page": page, "page_size": page_size})


@router.post("", summary="新增物料档案", response_model=MaterialMasterApiResponse)
async def create_material_master(
    current_user: RequiredUser,
    payload: MaterialMasterUpsert,
    ctx: PermissionContext = Depends(require_permission("warehouse:material-master:create")),
    service: MaterialMasterService = Depends(get_material_master_service),
) -> Any:
    material = await service.create_material(payload)
    data = MaterialMasterResponse.model_validate(material).model_dump(mode="json")

    return build_response(data=data)


@router.put("/{material_id}", summary="修改物料档案", response_model=MaterialMasterApiResponse)
async def update_material_master(
    current_user: RequiredUser,
    material_id: UUID,
    payload: MaterialMasterUpsert,
    ctx: PermissionContext = Depends(require_permission("warehouse:material-master:update")),
    service: MaterialMasterService = Depends(get_material_master_service),
) -> Any:
    material = await service.update_material(material_id, payload)
    data = MaterialMasterResponse.model_validate(material).model_dump(mode="json")

    return build_response(data=data)


@router.delete("/{material_id}", summary="删除物料档案（软删除）", response_model=MaterialMasterApiResponse)
async def delete_material_master(
    current_user: RequiredUser,
    material_id: UUID,
    ctx: PermissionContext = Depends(require_permission("warehouse:material-master:delete")),
    service: MaterialMasterService = Depends(get_material_master_service),
) -> Any:
    material = await service.delete_material(material_id)
    data = MaterialMasterResponse.model_validate(material).model_dump(mode="json")

    return build_response(data=data)


# ── OCR 预填（异步任务 + 轮询）────────────────────────────────────────


@router.post("/ocr", summary="上传报告单/图片识别物料信息", response_model=AsyncJobAcceptedResponse)
async def submit_material_ocr(
    current_user: RequiredUser,
    file: UploadFile = File(..., description="报告单或物料标签（PDF/JPG/PNG/WEBP）"),
    ctx: PermissionContext = Depends(require_permission("warehouse:material-master:create")),
) -> Any:
    max_mb, _ = await report_extraction.load_report_limits()
    data = await file.read(max_mb * 1024 * 1024 + 1)
    job_id = await material_ocr.submit_material_ocr(
        data=data,
        file_name=file.filename or "",
        content_type=file.content_type,
    )

    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=job_id))


@router.get("/ocr/{job_id}", summary="查询物料 OCR 识别结果", response_model=MaterialOcrJobStateApiResponse)
async def get_material_ocr_job(
    current_user: RequiredUser,
    job_id: str,
    ctx: PermissionContext = Depends(require_permission("warehouse:material-master:create")),
) -> Any:
    state = get_job_state_or_404(material_ocr.material_ocr_job_store, job_id)
    result = MaterialOcrResultPayload.model_validate(state.result) if state.result else None
    data = MaterialOcrJobState(
        job_id=state.job_id,
        status=state.status,
        result=result,
        error=state.error,
    )

    return MaterialOcrJobStateApiResponse(data=data)
