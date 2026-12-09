"""法规清单接口：清单列表、条目分页、反应物料命中查询。"""

from __future__ import annotations

import logging
import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import AppException
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment import schemas

logger = logging.getLogger(__name__)

router = APIRouter()

_PERM_READ = "research:safety-assessment:read"


@router.get(
    "/regulatory/lists",
    response_model=schemas.SaRegulatoryListListApiResponse,
    summary="法规清单列表（易制毒/易制爆/监控化学品/危险化学品）",
)
async def list_regulatory_lists_api(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaRegulatoryListListApiResponse:
    rows = await repo.list_regulatory_lists(db, only_active=True)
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
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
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
