"""CQA 大项映射规则的维护接口。

规则表决定「检验项目 → 考察项（大项）」的归组，替代了原先写死在代码里的关键词白名单。
品种专属规则（product_id 有值）优先于全局规则，`内毒素` 这类需要独立成项的靠 priority 保证先命中。
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import RequiredUser
from app.core.exceptions import NotFoundException
from app.modules.quality.qc_report.models import QcCqaGroupRule
from app.modules.quality.qc_report.schemas import (
    CqaGroupRuleApiResponse,
    CqaGroupRuleCreate,
    CqaGroupRuleListApiResponse,
    CqaGroupRuleResponse,
    CqaGroupRuleUpdate,
)
from app.platform.permission.deps import PermissionContext, require_permission

router = APIRouter()


def _to_response(rule: QcCqaGroupRule) -> CqaGroupRuleResponse:
    return CqaGroupRuleResponse(
        id=rule.id,
        product_id=rule.product_id,
        pattern=rule.pattern,
        group_name=rule.group_name,
        priority=rule.priority,
        sort_order=rule.sort_order,
        is_enabled=rule.is_enabled,
    )


@router.get(
    "/cqa-group-rules",
    summary="CQA 大项映射规则清单",
    response_model=CqaGroupRuleListApiResponse,
)
async def list_cqa_group_rules_api(
    current_user: RequiredUser,
    product_id: uuid.UUID | None = None,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:read")),
    db: AsyncSession = Depends(get_db),
) -> CqaGroupRuleListApiResponse:
    """按优先级返回规则；传 product_id 时同时返回该品种的专属规则。"""
    stmt = select(QcCqaGroupRule).where(QcCqaGroupRule.is_deleted == False)  # noqa: E712
    if product_id is not None:
        stmt = stmt.where(
            (QcCqaGroupRule.product_id == product_id) | (QcCqaGroupRule.product_id.is_(None)),
        )
    rows = (
        await db.execute(stmt.order_by(QcCqaGroupRule.priority, QcCqaGroupRule.sort_order))
    ).scalars().all()
    return CqaGroupRuleListApiResponse(data=[_to_response(row) for row in rows])


@router.post(
    "/cqa-group-rules",
    summary="新增 CQA 大项映射规则",
    response_model=CqaGroupRuleApiResponse,
)
async def create_cqa_group_rule_api(
    payload: CqaGroupRuleCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:update")),
    db: AsyncSession = Depends(get_db),
) -> CqaGroupRuleApiResponse:
    rule = QcCqaGroupRule(
        product_id=payload.product_id,
        pattern=payload.pattern.strip(),
        group_name=payload.group_name.strip(),
        priority=payload.priority,
        sort_order=payload.sort_order,
        is_enabled=payload.is_enabled,
        created_by=current_user.id,
        updated_by=current_user.id,
    )
    db.add(rule)
    await db.flush()
    await db.commit()
    return CqaGroupRuleApiResponse(data=_to_response(rule))


@router.put(
    "/cqa-group-rules/{rule_id}",
    summary="修改 CQA 大项映射规则",
    response_model=CqaGroupRuleApiResponse,
)
async def update_cqa_group_rule_api(
    rule_id: uuid.UUID,
    payload: CqaGroupRuleUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:update")),
    db: AsyncSession = Depends(get_db),
) -> CqaGroupRuleApiResponse:
    rule = await db.get(QcCqaGroupRule, rule_id)
    if rule is None or rule.is_deleted:
        raise NotFoundException("CQA 大项规则", str(rule_id))

    data = payload.model_dump(exclude_unset=True)
    for field, value in data.items():
        setattr(rule, field, value.strip() if isinstance(value, str) else value)
    rule.updated_by = current_user.id
    await db.flush()
    await db.commit()
    return CqaGroupRuleApiResponse(data=_to_response(rule))


@router.delete(
    "/cqa-group-rules/{rule_id}",
    summary="删除 CQA 大项映射规则",
    response_model=CqaGroupRuleApiResponse,
)
async def delete_cqa_group_rule_api(
    rule_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:cpv:update")),
    db: AsyncSession = Depends(get_db),
) -> CqaGroupRuleApiResponse:
    rule = await db.get(QcCqaGroupRule, rule_id)
    if rule is None or rule.is_deleted:
        raise NotFoundException("CQA 大项规则", str(rule_id))
    rule.is_deleted = True
    rule.updated_by = current_user.id
    await db.flush()
    await db.commit()
    return CqaGroupRuleApiResponse(data=_to_response(rule))
