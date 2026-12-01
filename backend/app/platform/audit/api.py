"""操作记录查询 API。

挂载前缀：/api/v1/audit（见 api/router.py）。
权限：`platform:audit:read`（与登录记录复用同一审计查看码，审计本身只读）。
"""

import csv
import io
import json
import re
import uuid
from datetime import datetime
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, require_permission
from app.core.exceptions import BadRequestException
from app.core.response import ApiResponse, build_response
from app.platform.audit.models import AuditLog
from app.platform.audit.schemas import AuditLogItem, AuditLogListData, AuditLogListResponse
from app.platform.identity.models import User
from app.shared.sql_utils import LIKE_ESCAPE, contains_pattern

router = APIRouter(tags=["操作记录"])

# 板块前缀只允许站内路径字符；排除 `%` 与 `_`，避免被当作 LIKE 通配符
PAGE_PREFIX_PATTERN = re.compile(r"^/[A-Za-z0-9/.-]*$")
PAGE_PREFIX_MAX_LENGTH = 100


def normalize_page_prefix(raw: str | None) -> str | None:
    """校验并规范化板块前缀（如 `/production`）。

    - 只接受站内绝对路径，长度 ≤ 100，字符集限 `[A-Za-z0-9/.-]`；
    - 末尾斜杠去掉；根路径或非法输入直接 400，不静默忽略（避免"筛选没生效"的误判）。
    """
    if raw is None:
        return None
    prefix = raw.strip()
    if not prefix:
        return None
    if len(prefix) > PAGE_PREFIX_MAX_LENGTH or not PAGE_PREFIX_PATTERN.match(prefix):
        raise BadRequestException("page_prefix 只能是站内路径前缀，如 /settings 或 /production")
    prefix = prefix.rstrip("/")
    if not prefix:
        raise BadRequestException("page_prefix 不能是根路径")
    return prefix


def _where_page_prefix(stmt: Any, prefix: str | None) -> Any:
    """按板块过滤：命中前缀本身或其下任何子路径（边界匹配，避免 /settingsfoo 误命中）。"""
    if not prefix:
        return stmt
    return stmt.where(or_(AuditLog.client_route == prefix, AuditLog.client_route.startswith(prefix + "/")))


def _apply_filters(
    stmt: Any,
    *,
    user_id: uuid.UUID | None,
    action: str | None,
    resource_type: str | None,
    keyword: str | None,
    page_prefix: str | None,
) -> Any:
    """列表与导出共用的筛选条件，保证两处口径一致。"""
    if user_id is not None:
        stmt = stmt.where(AuditLog.user_id == user_id)
    if action is not None:
        stmt = stmt.where(AuditLog.action == action)
    if resource_type is not None:
        stmt = stmt.where(AuditLog.resource_type == resource_type)
    if keyword:
        # 转义 `%` / `_` / `\`，否则 keyword="%" 会退化成全表匹配
        pattern = contains_pattern(keyword)
        stmt = stmt.where(
            User.name.ilike(pattern, escape=LIKE_ESCAPE) | User.username.ilike(pattern, escape=LIKE_ESCAPE)
        )
    return _where_page_prefix(stmt, page_prefix)


@router.get("/logs", response_model=AuditLogListResponse, summary="查询操作记录")
async def list_audit_logs(
    ctx: PermissionContext = Depends(require_permission("platform:audit:read")),
    db: AsyncSession = Depends(get_db),
    user_id: uuid.UUID | None = Query(None, description="按操作者筛选"),
    action: str | None = Query(None, description="按动作筛选，如 user.update / grant.create"),
    resource_type: str | None = Query(None, description="按资源类型筛选，如 user / role / grant"),
    keyword: str | None = Query(None, description="按操作者姓名/账号模糊搜索"),
    page_prefix: str | None = Query(None, description="按来源板块筛选，如 /settings 或 /production"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
) -> ApiResponse:
    """分页查询操作记录，按时间倒序。"""
    prefix = normalize_page_prefix(page_prefix)

    base = (
        select(AuditLog, User.name, User.username, User.avatar_thumb, User.avatar_url)
        .outerjoin(User, User.id == AuditLog.user_id)
        .where(AuditLog.action.isnot(None))
    )
    base = _apply_filters(
        base,
        user_id=user_id,
        action=action,
        resource_type=resource_type,
        keyword=keyword,
        page_prefix=prefix,
    )

    total = int((await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one())

    rows = (
        await db.execute(base.order_by(AuditLog.created_at.desc()).offset((page - 1) * page_size).limit(page_size))
    ).all()

    data = [
        AuditLogItem(
            id=log.id,
            user_id=log.user_id,
            user_name=user_name,
            username=username,
            avatar_url=avatar_thumb or avatar_url,
            action=log.action,
            resource_type=log.resource_type,
            resource_id=log.resource_id,
            old_value=log.old_value,
            new_value=log.new_value,
            extra=log.extra,
            ip_address=log.ip_address,
            client_route=log.client_route,
            client_page_label=log.client_page_label,
            method=log.method,
            path=log.path,
            created_at=log.created_at,
        )
        for log, user_name, username, avatar_thumb, avatar_url in rows
    ]
    return build_response(data=AuditLogListData(items=data, total=total, page=page, page_size=page_size).model_dump())


@router.get("/logs/export", summary="导出操作记录（CSV）")
async def export_audit_logs(
    ctx: PermissionContext = Depends(require_permission("platform:audit:read")),
    db: AsyncSession = Depends(get_db),
    user_id: uuid.UUID | None = Query(None, description="按操作者筛选"),
    action: str | None = Query(None, description="按动作筛选"),
    resource_type: str | None = Query(None, description="按资源类型筛选"),
    keyword: str | None = Query(None, description="按操作者姓名/账号模糊搜索"),
    page_prefix: str | None = Query(None, description="按来源板块筛选"),
) -> StreamingResponse:
    """按当前筛选条件导出操作记录为 CSV（最多 10000 条，按时间倒序）。"""
    limit = 10000
    prefix = normalize_page_prefix(page_prefix)

    base = (
        select(AuditLog, User.name, User.username)
        .outerjoin(User, User.id == AuditLog.user_id)
        .where(AuditLog.action.isnot(None))
    )
    base = _apply_filters(
        base,
        user_id=user_id,
        action=action,
        resource_type=resource_type,
        keyword=keyword,
        page_prefix=prefix,
    )

    rows = (await db.execute(base.order_by(AuditLog.created_at.desc()).limit(limit))).all()

    output = io.StringIO()
    writer = csv.writer(output)
    header = [
        "操作时间",
        "操作者",
        "账号",
        "动作",
        "资源类型",
        "资源ID",
        "所属模块/功能栏",
        "页面路径",
        "IP",
        "改前",
        "改后",
        "附加信息",
    ]
    writer.writerow(header)
    for log, user_name, username in rows:
        writer.writerow(
            [
                log.created_at.isoformat() if log.created_at else "",
                user_name or "",
                username or "",
                log.action or "",
                log.resource_type or "",
                str(log.resource_id) if log.resource_id else "",
                log.client_page_label or "",
                log.client_route or "",
                log.ip_address or "",
                json.dumps(log.old_value, ensure_ascii=False) if log.old_value else "",
                json.dumps(log.new_value, ensure_ascii=False) if log.new_value else "",
                json.dumps(log.extra, ensure_ascii=False) if log.extra else "",
            ]
        )

    # utf-8-sig 带 BOM，Excel 打开中文不乱码
    csv_bytes = output.getvalue().encode("utf-8-sig")
    filename = f"audit_logs_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"
    return StreamingResponse(
        iter([csv_bytes]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename*=utf-8''{quote(filename)}"},
    )
