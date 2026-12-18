"""法规清单接口：清单列表、条目分页、反应物料命中查询。"""

from __future__ import annotations

import logging
import uuid

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import AppException
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment import schemas
from app.modules.research.safety_assessment.service import regulatory as regulatory_service

logger = logging.getLogger(__name__)

router = APIRouter()

#: 法规清单用独立权限码（需求 #255 决策 10）：查看 / 维护（导入·启停）/ 删除
_PERM_READ = "research:sa-regulatory-list:read"
#: 反应物料命中属于「评估视角」，仍随反应评估的查看权限走
_PERM_SA_READ = "research:safety-assessment:read"


@router.get(
    "/regulatory/lists",
    response_model=schemas.SaRegulatoryListListApiResponse,
    summary="法规清单列表（易制毒/易制爆/监控化学品/危险化学品）",
)
async def list_regulatory_lists_api(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    only_active: bool = Query(default=False, description="只看启用中的清单"),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaRegulatoryListListApiResponse:
    rows = await regulatory_service.list_with_counts(db, only_active=only_active)
    return schemas.SaRegulatoryListListApiResponse(
        data=[schemas.RegulatoryListRead.model_validate(row) for row in rows]
    )


@router.get(
    "/regulatory/lists/{list_id}/hits",
    response_model=schemas.RegulatoryHitPageApiResponse,
    summary="清单条目分页（按 CAS 或名称搜索）",
)
async def list_regulatory_hits_api(
    list_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    keyword: str | None = Query(default=None, description="按 CAS 号或物质名称模糊搜索"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> schemas.RegulatoryHitPageApiResponse:
    row = await repo.get_regulatory_list(db, list_id)
    if row is None:
        raise AppException(status_code=404, message="法规清单不存在")

    rows, total = await repo.page_hits_by_list(db, list_id, keyword, page, page_size)
    return schemas.RegulatoryHitPageApiResponse(
        data=schemas.RegulatoryHitPage(
            items=[schemas.RegulatoryHitRead.model_validate(item) for item in rows],
            total=total,
            page=page,
            page_size=page_size,
        )
    )


@router.get(
    "/reactions/{reaction_id}/regulatory-hits",
    response_model=schemas.SaRegulatoryHitListApiResponse,
    summary="该反应物料命中的法规条目",
)
async def list_reaction_regulatory_hits_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_SA_READ)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaRegulatoryHitListApiResponse:
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")

    materials = await repo.list_materials(db, reaction_id)
    cas_list = [row.cas_number for row in materials if row.cas_number]
    hits = await repo.list_hits_by_cas(db, cas_list)

    # 按清单顺序返回，便于前端分组展示
    lists = await repo.list_regulatory_lists(db, only_active=False)
    order = {row.id: row.sort_order for row in lists}
    ordered = sorted(hits, key=lambda hit: (order.get(hit.list_id, 999), hit.material_name))
    return schemas.SaRegulatoryHitListApiResponse(
        data=[schemas.RegulatoryHitRead.model_validate(hit) for hit in ordered]
    )


__all__ = ["router"]

_PERM_UPDATE = "research:sa-regulatory-list:create"
_PERM_DELETE = "research:sa-regulatory-list:delete"


@router.post(
    "/regulatory/lists/import",
    response_model=schemas.SaRegulatoryImportApiResponse,
    summary="导入法规清单（CSV / JSON / XLSX）",
)
async def import_regulatory_list_api(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    name: str = Form(..., description="清单名称，可自建"),
    file: UploadFile = File(..., description="CSV / JSON / XLSX"),
    authority: str | None = Form(default=None),
    version: str | None = Form(default=None),
    description: str | None = Form(default=None),
    mode: str = Form(default="overwrite", description="overwrite=覆盖同名清单 / new_version=另存新版"),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaRegulatoryImportApiResponse:
    content = await file.read()
    if not content:
        raise AppException(status_code=400, message="文件是空的")
    report = await regulatory_service.import_list(
        db,
        name=name,
        authority=authority,
        version=version,
        description=description,
        content=content,
        filename=file.filename or "",
        mode=mode,
        user_id=current_user.id,
    )
    await db.commit()
    return schemas.SaRegulatoryImportApiResponse(
        data=schemas.RegulatoryImportReportRead(**report.as_dict())
    )


@router.delete(
    "/regulatory/lists/{list_id}",
    response_model=schemas.SaRegulatoryListListApiResponse,
    summary="删除法规清单（软删，历史报告不受影响）",
)
async def delete_regulatory_list_api(
    list_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_DELETE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaRegulatoryListListApiResponse:
    await regulatory_service.delete_list(db, list_id, current_user.id)
    await db.commit()
    rows = await regulatory_service.list_with_counts(db, only_active=False)
    return schemas.SaRegulatoryListListApiResponse(
        data=[schemas.RegulatoryListRead.model_validate(row) for row in rows]
    )


@router.put(
    "/regulatory/lists/{list_id}/active",
    response_model=schemas.SaRegulatoryListListApiResponse,
    summary="启用 / 停用法规清单",
)
async def toggle_regulatory_list_api(
    list_id: uuid.UUID,
    active: bool = Query(..., description="true=启用，false=停用"),
    current_user: RequiredUser = None,  # type: ignore[assignment]
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaRegulatoryListListApiResponse:
    await regulatory_service.set_active(db, list_id, active, current_user.id if current_user else None)
    await db.commit()
    rows = await regulatory_service.list_with_counts(db, only_active=False)
    return schemas.SaRegulatoryListListApiResponse(
        data=[schemas.RegulatoryListRead.model_validate(row) for row in rows]
    )


@router.get("/regulatory/template", summary="下载法规清单导入模板（CSV）")
async def regulatory_template_api(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
) -> Response:
    return Response(
        content=regulatory_service.CSV_TEMPLATE.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="regulatory-template.csv"'},
    )


@router.post(
    "/regulatory/check-batch",
    response_model=schemas.SaRegulatoryBatchApiResponse,
    summary="批量检查：反应 × 清单命中矩阵（可按项目过滤）",
)
async def batch_check_regulatory_api(
    payload: schemas.RegulatoryBatchCheckRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaRegulatoryBatchApiResponse:
    data = await regulatory_service.batch_check(db, payload.project_id)
    return schemas.SaRegulatoryBatchApiResponse(
        data=schemas.RegulatoryBatchCheckRead(
            lists=[schemas.RegulatoryBatchListRef(**item) for item in data["lists"]],
            rows=[schemas.RegulatoryBatchRow(**item) for item in data["rows"]],
            totals=data["totals"],
        )
    )
