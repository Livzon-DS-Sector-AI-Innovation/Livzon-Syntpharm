"""访问记录 API：上报、查询、导出。

挂载前缀：/api/v1/audit（见 api/router.py）。
权限：查询与导出复用 `platform:audit:read`（与操作记录、登录记录同一个查看码）；
上报只要登录（`RequiredUser`），因为所有页面访问都来自已登录用户。
"""

import csv
import io
import uuid
from datetime import datetime
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import false, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import BadRequestException
from app.core.response import ApiResponse, build_response
from app.platform.audit.access_models import ALL_EVENT_TYPES, EVENT_PAGE_VIEW, AccessEvent
from app.platform.audit.access_schemas import (
    AccessEventCreate,
    AccessEventCreateData,
    AccessEventCreateResponse,
    AccessEventItem,
    AccessEventListData,
    AccessEventListResponse,
)
from app.platform.audit.access_service import (
    allow_by_rate_limit,
    complete_page_view,
    is_duplicate_page_view,
    is_reportable_event,
    record_access_event,
)
from app.platform.audit.api import normalize_page_prefix
from app.platform.audit.request_meta import client_ip
from app.platform.identity.public_api import find_user_ids_by_keyword, resolve_user_briefs

router = APIRouter(tags=["访问记录"])

EVENT_LABELS: dict[str, str] = {
    "page_view": "页面访问",
    "download": "数据导出",
    "denied": "拒绝访问",
    "external_link": "外部跳转",
}


async def _keyword_user_ids(db: AsyncSession, keyword: str | None) -> list[uuid.UUID] | None:
    """把「操作者姓名/账号」关键词交给 identity 公共出口转成用户 id 集合。

    返回 ``None`` 表示未按关键词筛选；返回空列表表示关键词没人命中，调用方据此返回空结果。
    """
    if not keyword or not keyword.strip():
        return None
    return await find_user_ids_by_keyword(db, keyword)


def _apply_filters(
    stmt: Any,
    *,
    user_id: uuid.UUID | None,
    event_type: str | None,
    page_prefix: str | None,
    keyword_user_ids: list[uuid.UUID] | None,
    start_time: datetime | None,
    end_time: datetime | None,
) -> Any:
    """列表与导出共用筛选条件，保证两处口径一致。"""
    if user_id is not None:
        stmt = stmt.where(AccessEvent.user_id == user_id)
    if event_type is not None:
        stmt = stmt.where(AccessEvent.event_type == event_type)
    if page_prefix:
        stmt = stmt.where(
            (AccessEvent.client_route == page_prefix) | AccessEvent.client_route.startswith(page_prefix + "/")
        )
    if keyword_user_ids is not None:
        # 关键词没命中任何账号时直接短路，避免退化成「不过滤」
        stmt = stmt.where(AccessEvent.user_id.in_(keyword_user_ids)) if keyword_user_ids else stmt.where(false())
    if start_time is not None:
        stmt = stmt.where(AccessEvent.created_at >= start_time)
    if end_time is not None:
        stmt = stmt.where(AccessEvent.created_at <= end_time)
    return stmt


def _normalize_event_type(event_type: str | None) -> str | None:
    if event_type is None or not event_type.strip():
        return None
    value = event_type.strip()
    if value not in ALL_EVENT_TYPES:
        raise BadRequestException("event_type 只能是 page_view / download / denied / external_link")
    return value


@router.post("/access-events", response_model=AccessEventCreateResponse, summary="上报访问事件")
async def create_access_event(
    payload: AccessEventCreate,
    request: Request,
    current_user: RequiredUser,
    db: AsyncSession = Depends(get_db),
) -> ApiResponse:
    """前端上报页面访问 / 外部跳转。

    去重与限流命中时同样返回 200（`recorded=false`），前端无需区分、也不应重试。
    """
    from app.shared.module_settings import get_platform_bool_setting

    if not await get_platform_bool_setting("audit", "ACCESS_EVENT_TRACKING_ENABLED", default=True, db=db):
        return build_response(data=AccessEventCreateData(recorded=False).model_dump())

    if not is_reportable_event(payload.event_type):
        return build_response(data=AccessEventCreateData(recorded=False).model_dump())

    # 离开页面补报停留时长：只回填已有记录，不新建。
    # 未命中（进入记录被去重/限流/已被回填）时直接丢弃，避免一次访问出现两条记录。
    if payload.event_type == EVENT_PAGE_VIEW and payload.duration_ms is not None:
        completed = await complete_page_view(db, current_user.id, payload.client_route, payload.duration_ms)
        if completed:
            await db.commit()
        return build_response(data=AccessEventCreateData(recorded=completed).model_dump())

    if (
        payload.event_type == EVENT_PAGE_VIEW
        and payload.duration_ms is None
        and await is_duplicate_page_view(db, current_user.id, payload.client_route)
    ):
        return build_response(data=AccessEventCreateData(recorded=False).model_dump())

    if not await allow_by_rate_limit(current_user.id):
        return build_response(data=AccessEventCreateData(recorded=False).model_dump())

    await record_access_event(
        db,
        event_type=payload.event_type,
        user_id=current_user.id,
        client_route=payload.client_route,
        page_label=payload.page_label,
        module_path=payload.module_path,
        referrer_route=payload.referrer_route,
        target=payload.target,
        duration_ms=payload.duration_ms,
        ip_address=client_ip(request),
    )
    await db.commit()
    return build_response(data=AccessEventCreateData(recorded=True).model_dump())


@router.get("/access-events", response_model=AccessEventListResponse, summary="查询访问记录")
async def list_access_events(
    ctx: PermissionContext = Depends(require_permission("platform:audit:read")),
    db: AsyncSession = Depends(get_db),
    user_id: uuid.UUID | None = Query(None, description="按操作者筛选"),
    event_type: str | None = Query(None, description="事件类型：page_view / download / denied / external_link"),
    page_prefix: str | None = Query(None, description="按来源板块筛选，如 /settings 或 /production"),
    keyword: str | None = Query(None, description="按操作者姓名/账号模糊搜索"),
    start_time: datetime | None = Query(None, description="起始时间（含）"),
    end_time: datetime | None = Query(None, description="结束时间（含）"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
) -> ApiResponse:
    """分页查询访问记录，按时间倒序。"""
    prefix = normalize_page_prefix(page_prefix)
    normalized_type = _normalize_event_type(event_type)

    base = select(AccessEvent)
    base = _apply_filters(
        base,
        user_id=user_id,
        event_type=normalized_type,
        page_prefix=prefix,
        keyword_user_ids=await _keyword_user_ids(db, keyword),
        start_time=start_time,
        end_time=end_time,
    )

    total = int((await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one())
    events = (
        (await db.execute(base.order_by(AccessEvent.created_at.desc()).offset((page - 1) * page_size).limit(page_size)))
        .scalars()
        .all()
    )
    briefs = await resolve_user_briefs(db, {event.user_id for event in events if event.user_id is not None})

    data = []
    for event in events:
        brief = briefs.get(event.user_id) if event.user_id is not None else None
        data.append(
            AccessEventItem(
                id=event.id,
                event_type=event.event_type,
                user_id=event.user_id,
                user_name=brief.name if brief else None,
                username=brief.username if brief else None,
                avatar_url=brief.avatar_url if brief else None,
                client_route=event.client_route,
                page_label=event.page_label,
                module_path=event.module_path,
                referrer_route=event.referrer_route,
                target=event.target,
                method=event.method,
                api_path=event.api_path,
                status_code=event.status_code,
                duration_ms=event.duration_ms,
                ip_address=event.ip_address,
                created_at=event.created_at,
            )
        )
    return build_response(
        data=AccessEventListData(items=data, total=total, page=page, page_size=page_size).model_dump()
    )


@router.get("/access-events/export", summary="导出访问记录（CSV）")
async def export_access_events(
    ctx: PermissionContext = Depends(require_permission("platform:audit:read")),
    db: AsyncSession = Depends(get_db),
    user_id: uuid.UUID | None = Query(None, description="按操作者筛选"),
    event_type: str | None = Query(None, description="事件类型"),
    page_prefix: str | None = Query(None, description="按来源板块筛选"),
    keyword: str | None = Query(None, description="按操作者姓名/账号模糊搜索"),
    start_time: datetime | None = Query(None, description="起始时间（含）"),
    end_time: datetime | None = Query(None, description="结束时间（含）"),
) -> StreamingResponse:
    """按当前筛选条件导出访问记录为 CSV（最多 10000 条，按时间倒序）。"""
    limit = 10000
    prefix = normalize_page_prefix(page_prefix)
    normalized_type = _normalize_event_type(event_type)

    base = select(AccessEvent)
    base = _apply_filters(
        base,
        user_id=user_id,
        event_type=normalized_type,
        page_prefix=prefix,
        keyword_user_ids=await _keyword_user_ids(db, keyword),
        start_time=start_time,
        end_time=end_time,
    )

    events = (await db.execute(base.order_by(AccessEvent.created_at.desc()).limit(limit))).scalars().all()
    briefs = await resolve_user_briefs(db, {event.user_id for event in events if event.user_id is not None})

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(
        [
            "时间",
            "操作者",
            "账号",
            "事件类型",
            "所属模块/功能栏",
            "页面路径",
            "来源页面",
            "目标",
            "接口",
            "状态码",
            "停留秒数",
            "IP",
        ]
    )
    for event in events:
        brief = briefs.get(event.user_id) if event.user_id is not None else None
        writer.writerow(
            [
                event.created_at.isoformat() if event.created_at else "",
                brief.name if brief else "",
                brief.username if brief else "",
                EVENT_LABELS.get(event.event_type, event.event_type),
                event.page_label or "",
                event.client_route or "",
                event.referrer_route or "",
                event.target or "",
                event.api_path or "",
                event.status_code if event.status_code is not None else "",
                round(event.duration_ms / 1000) if event.duration_ms is not None else "",
                event.ip_address or "",
            ]
        )

    csv_bytes = output.getvalue().encode("utf-8-sig")
    filename = f"access_events_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"
    return StreamingResponse(
        iter([csv_bytes]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename*=utf-8''{quote(filename)}"},
    )
