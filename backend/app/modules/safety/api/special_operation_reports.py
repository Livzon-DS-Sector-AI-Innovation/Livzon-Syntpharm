"""Safety API — special_operation_reports endpoints."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import RequiredUser
from app.core.exceptions import BadRequestException, NotFoundException
from app.modules.safety.schemas import (
    LedgerExportRequest,
    LedgerQueryParseApiResponse,
    LedgerQueryParseData,
    RejectSpecialOperationReportRequest,
    SetCriticalRequest,
    SpecialOperationLedgerStats,
    SpecialOperationLedgerStatsApiResponse,
    SpecialOperationReportApiResponse,
    SpecialOperationReportCreate,
    SpecialOperationReportListApiResponse,
    SpecialOperationReportResponse,
    SpecialOperationReportUpdate,
)
from app.modules.safety.service import (
    SpecialOperationReportService,
)

special_operation_reports_router = APIRouter()


@special_operation_reports_router.get(
    "/special-operation-reports",
    response_model=SpecialOperationReportListApiResponse,
    summary="获取特殊作业报备列表",
)
async def handler(
    current_user: RequiredUser,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    status: str | None = None,
    operation_type: str | None = None,
    operation_level: str | None = None,
    risk_level: str | None = None,
    department: str | None = None,
    date_from: str | None = Query(None, description="计划开始日期起 (YYYY-MM-DD)"),
    date_to: str | None = Query(None, description="计划结束日期止 (YYYY-MM-DD)"),
    keyword: str | None = None,
    is_critical: bool | None = Query(None, description="是否关键作业"),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """获取特殊作业报备列表"""
    service = SpecialOperationReportService(db)
    skip = (page - 1) * page_size
    items, total = await service.get_reports(
        skip,
        page_size,
        status,
        operation_type,
        operation_level,
        risk_level,
        department,
        date_from,
        date_to,
        keyword,
        is_critical,
    )
    return SpecialOperationReportListApiResponse(
        data=[SpecialOperationReportResponse.model_validate(i) for i in items],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@special_operation_reports_router.post(  # type: ignore[no-redef]
    "/special-operation-reports", response_model=SpecialOperationReportApiResponse, summary="创建特殊作业报备"
)
async def handler(  # noqa: F811
    current_user: RequiredUser, data: SpecialOperationReportCreate, db: AsyncSession = Depends(get_db)
) -> Any:
    """创建特殊作业报备"""
    service = SpecialOperationReportService(db)
    item = await service.create_report(data)
    await db.commit()
    return SpecialOperationReportApiResponse(data=SpecialOperationReportResponse.model_validate(item))


@special_operation_reports_router.get(  # type: ignore[no-redef]
    "/special-operation-reports/{report_id}",
    response_model=SpecialOperationReportApiResponse,
    summary="获取特殊作业报备详情",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, report_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """获取特殊作业报备详情"""
    service = SpecialOperationReportService(db)
    item = await service.get_report(report_id)
    if not item:
        raise NotFoundException(resource="报备")
    return SpecialOperationReportApiResponse(data=SpecialOperationReportResponse.model_validate(item))


@special_operation_reports_router.put(  # type: ignore[no-redef]
    "/special-operation-reports/{report_id}",
    response_model=SpecialOperationReportApiResponse,
    summary="更新特殊作业报备",
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    report_id: uuid.UUID,
    data: SpecialOperationReportUpdate,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """更新特殊作业报备"""
    service = SpecialOperationReportService(db)
    item = await service.update_report(report_id, data)
    if not item:
        raise NotFoundException(resource="报备")
    await db.commit()
    return SpecialOperationReportApiResponse(data=SpecialOperationReportResponse.model_validate(item))


@special_operation_reports_router.delete(  # type: ignore[no-redef]
    "/special-operation-reports/{report_id}",
    response_model=SpecialOperationReportApiResponse,
    summary="删除特殊作业报备",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, report_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """删除特殊作业报备（软删除）"""
    service = SpecialOperationReportService(db)
    ok = await service.delete_report(report_id)
    if not ok:
        raise NotFoundException(resource="报备")
    await db.commit()
    return SpecialOperationReportApiResponse(code=200, message="删除成功", data=None)


@special_operation_reports_router.post(  # type: ignore[no-redef]
    "/special-operation-reports/{report_id}/submit",
    response_model=SpecialOperationReportApiResponse,
    summary="提交特殊作业报备",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, report_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """提交报备（草稿→已提交）"""
    service = SpecialOperationReportService(db)
    item = await service.submit_report(report_id)
    if not item:
        raise BadRequestException("无法提交，当前状态不允许")
    await db.commit()
    return SpecialOperationReportApiResponse(data=SpecialOperationReportResponse.model_validate(item))


@special_operation_reports_router.post(  # type: ignore[no-redef]
    "/special-operation-reports/{report_id}/approve",
    response_model=SpecialOperationReportApiResponse,
    summary="审批特殊作业报备",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, report_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """审批通过报备（已提交→已审批）"""
    service = SpecialOperationReportService(db)
    item = await service.approve_report(report_id)
    if not item:
        raise BadRequestException("无法审批，当前状态不允许")
    await db.commit()
    return SpecialOperationReportApiResponse(data=SpecialOperationReportResponse.model_validate(item))


@special_operation_reports_router.post(  # type: ignore[no-redef]
    "/special-operation-reports/{report_id}/reject",
    response_model=SpecialOperationReportApiResponse,
    summary="驳回特殊作业报备",
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    report_id: uuid.UUID,
    data: RejectSpecialOperationReportRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """驳回报备（已提交→已驳回）"""
    service = SpecialOperationReportService(db)
    item = await service.reject_report(report_id, data.reason)
    if not item:
        raise BadRequestException("无法驳回，当前状态不允许")
    await db.commit()
    return SpecialOperationReportApiResponse(data=SpecialOperationReportResponse.model_validate(item))


@special_operation_reports_router.put(  # type: ignore[no-redef]
    "/special-operation-reports/{report_id}/critical",
    response_model=SpecialOperationReportApiResponse,
    summary="手动设置关键作业标记",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, report_id: uuid.UUID, data: SetCriticalRequest, db: AsyncSession = Depends(get_db)
) -> Any:
    """手动修改特殊作业报备的关键作业标记"""
    service = SpecialOperationReportService(db)
    updated_by = current_user.name if current_user else None
    item = await service.set_critical_manual(report_id, data.is_critical, data.reason, updated_by)
    if not item:
        raise NotFoundException(resource="报备")
    await db.commit()
    return SpecialOperationReportApiResponse(data=SpecialOperationReportResponse.model_validate(item))


# ==================== 特殊作业台账 Routes ====================


@special_operation_reports_router.get(  # type: ignore[no-redef]
    "/special-operation-ledger",
    response_model=SpecialOperationReportListApiResponse,
    summary="获取特殊作业台账列表",
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    operation_type: str | None = None,
    operation_level: str | None = None,
    risk_level: str | None = None,
    department: str | None = None,
    date_from: str | None = Query(None, description="计划开始日期起 (YYYY-MM-DD)"),
    date_to: str | None = Query(None, description="计划结束日期止 (YYYY-MM-DD)"),
    keyword: str | None = None,
    is_critical: bool | None = Query(None, description="是否关键作业"),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """获取特殊作业台账列表（审批中 + 已审批的报备记录）"""
    service = SpecialOperationReportService(db)
    skip = (page - 1) * page_size
    items, total = await service.get_ledger(
        skip=skip,
        limit=page_size,
        operation_type=operation_type,
        operation_level=operation_level,
        risk_level=risk_level,
        department=department,
        date_from=date_from,
        date_to=date_to,
        keyword=keyword,
        is_critical=is_critical,
    )
    return SpecialOperationReportListApiResponse(
        data=[SpecialOperationReportResponse.model_validate(i) for i in items],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@special_operation_reports_router.get(  # type: ignore[no-redef]
    "/special-operation-ledger/stats",
    response_model=SpecialOperationLedgerStatsApiResponse,
    summary="获取特殊作业台账统计",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, db: AsyncSession = Depends(get_db)
) -> Any:
    """按作业类型统计台账数量和关键作业数量"""
    service = SpecialOperationReportService(db)
    stats = await service.get_ledger_stats()
    return SpecialOperationLedgerStatsApiResponse(data=[SpecialOperationLedgerStats(**s) for s in stats])


@special_operation_reports_router.post(  # type: ignore[no-redef]
    "/special-operation-ledger/parse-query",
    response_model=LedgerQueryParseApiResponse,
    summary="AI 解析自然语言筛选条件",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, data: LedgerExportRequest, db: AsyncSession = Depends(get_db)
) -> Any:
    """使用 AI 将自然语言查询解析为结构化的台账筛选条件"""
    service = SpecialOperationReportService(db)
    if not data.natural_query:
        raise BadRequestException("请提供自然语言查询")
    result = await service.parse_natural_query(data.natural_query)
    return LedgerQueryParseApiResponse(data=LedgerQueryParseData.model_validate(result))
