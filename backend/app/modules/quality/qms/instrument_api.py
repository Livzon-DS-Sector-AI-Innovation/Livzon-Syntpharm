"""Instrument Calibration API (仪器校准管理API路由)

仪器设备台账、校准规则配置、校准记录的API接口
"""

import base64
import logging
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Body, Depends, File, Query, UploadFile
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import async_session_factory, get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import AppException, BadRequestException, NotFoundException
from app.core.job_repository import JobRepository
from app.core.jobs import submit_job
from app.core.llm import llm_client
from app.core.secrets import decrypt_secret, mask_secret
from app.modules.quality.qms.instrument_models import InstrumentCalibrationRecord
from app.modules.quality.qms.instrument_schemas import (
    # Approval
    CalibrationRecordCreate,
    CalibrationRecordResponse,
    CalibrationRecordUpdate,
    # CalibrationRule
    CalibrationRuleCreate,
    CalibrationRuleResponse,
    CalibrationRuleUpdate,
    # API Response Wrappers
    InstrumentApiResponse,
    InstrumentAsyncJobState,
    InstrumentAsyncJobStateApiResponse,
    # Instrument
    InstrumentCreate,
    InstrumentFeishuUserApiResponse,
    InstrumentListApiResponse,
    InstrumentMessageApiResponse,
    InstrumentRecordApiResponse,
    InstrumentRecordListApiResponse,
    InstrumentRecordsForReminderApiResponse,
    InstrumentReminderConfigApiResponse,
    InstrumentReminderConfigListApiResponse,
    InstrumentReminderSendApiResponse,
    InstrumentResponse,
    InstrumentRuleApiResponse,
    InstrumentRuleListApiResponse,
    InstrumentUpcomingPlanApiResponse,
    InstrumentUpcomingRecordsApiResponse,
    InstrumentUpdate,
    # ReminderConfig
    ReminderConfigCreate,
    ReminderConfigUpdate,
)
from app.modules.quality.qms.instrument_service import (
    CalibrationRecordService,
    CalibrationRuleService,
    InstrumentService,
    ReminderConfigService,
)
from app.shared.schemas import (
    AsyncJobAccepted,
    AsyncJobAcceptedResponse,
)

logger = logging.getLogger(__name__)


router = APIRouter(prefix="/instrument", tags=["仪器校准管理"])


def get_instrument_service(session=Depends(get_db)) -> Any:  # type: ignore[no-untyped-def]
    return InstrumentService(session)


def get_rule_service(session=Depends(get_db)) -> Any:  # type: ignore[no-untyped-def]
    return CalibrationRuleService(session)


def get_record_service(session=Depends(get_db)) -> Any:  # type: ignore[no-untyped-def]
    return CalibrationRecordService(session)


def get_reminder_config_service(session=Depends(get_db)) -> Any:  # type: ignore[no-untyped-def]
    return ReminderConfigService(session)


# ========== 飞书通讯录 API ==========


@router.post("/feishu-contacts/resolve-user", response_model=InstrumentFeishuUserApiResponse)
async def post(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:create")),
    mobile: str = Body(None, description="手机号"),
    email: str = Body(None, description="邮箱"),
    service: ReminderConfigService = Depends(get_reminder_config_service),
) -> Any:
    """通过手机号或邮箱获取飞书用户的 open_id"""
    if not mobile and not email:
        return InstrumentFeishuUserApiResponse(message="请提供手机号或邮箱", data={"open_id": None})

    # 获取第一个启用的提醒配置的飞书凭证
    configs = await service.list_active_configs()
    if not configs:
        return InstrumentFeishuUserApiResponse(message="无可用的飞书配置", data={"open_id": None})

    config = configs[0]
    if not config.feishu_app_id or not config.feishu_app_secret:
        return InstrumentFeishuUserApiResponse(message="飞书应用未配置", data={"open_id": None})

    try:
        from app.platform.notification.feishu_client_config import FeishuClient

        # The client needs the plaintext secret, not the stored ciphertext.
        client = FeishuClient(config.feishu_app_id, decrypt_secret(config.feishu_app_secret))
        open_id = await client.get_user_by_mobile_or_email(mobile=mobile, email=email)
        if open_id:
            return InstrumentFeishuUserApiResponse(message="获取成功", data={"open_id": open_id})
        else:
            return InstrumentFeishuUserApiResponse(message="未找到该用户", data={"open_id": None})
    except Exception:
        # Context uses identifiers only, excluding personal mobile/email lookup keys
        # (see backend/AGENTS.md 日志规范).
        logger.exception("获取飞书用户失败", extra={"biz_module": "quality", "config_id": str(config.id)})
        return InstrumentFeishuUserApiResponse(message="获取用户失败，请检查飞书配置", data={"open_id": None})


# ========== 提醒配置管理 API ==========


@router.get("/reminder-config", response_model=InstrumentReminderConfigListApiResponse)
async def get(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:read")),
    service: ReminderConfigService = Depends(get_reminder_config_service),
) -> Any:
    """获取所有提醒配置"""
    configs = await service.list_configs()
    items = [
        {
            "id": str(config.id),
            "name": config.name,
            "feishu_app_id": config.feishu_app_id,
            # Masked: the column holds ciphertext, so echoing it would hand the
            # client the encrypted blob.
            "feishu_app_secret": mask_secret(decrypt_secret(config.feishu_app_secret))
            if config.feishu_app_secret
            else None,
            "chat_id": config.chat_id,
            "receive_id_type": config.receive_id_type,
            "remind_30_days": config.remind_30_days,
            "remind_14_days": config.remind_14_days,
            "remind_7_days": config.remind_7_days,
            "remind_overdue": config.remind_overdue,
            "is_active": config.is_active,
            "last_remind_30_days": config.last_remind_30_days.isoformat() if config.last_remind_30_days else None,
            "last_remind_14_days": config.last_remind_14_days.isoformat() if config.last_remind_14_days else None,
            "last_remind_7_days": config.last_remind_7_days.isoformat() if config.last_remind_7_days else None,
            "last_remind_overdue": config.last_remind_overdue.isoformat() if config.last_remind_overdue else None,
            "created_at": config.created_at.isoformat(),
            "updated_at": config.updated_at.isoformat(),
        }
        for config in configs
    ]

    return InstrumentReminderConfigListApiResponse(message="获取成功", data={"items": items, "total": len(items)})


@router.post("/reminder-config", response_model=InstrumentReminderConfigApiResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    data: ReminderConfigCreate,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:create")),
    service: ReminderConfigService = Depends(get_reminder_config_service),
) -> Any:
    """创建提醒配置"""
    config = await service.create_config(data)

    return InstrumentReminderConfigApiResponse(
        message="创建成功",
        data={
            "id": str(config.id),
            "name": config.name,
            "feishu_app_id": config.feishu_app_id,
            # Masked: the column holds ciphertext.
            "feishu_app_secret": mask_secret(decrypt_secret(config.feishu_app_secret))
            if config.feishu_app_secret
            else None,
            "chat_id": config.chat_id,
            "receive_id_type": config.receive_id_type,
            "remind_30_days": config.remind_30_days,
            "remind_14_days": config.remind_14_days,
            "remind_7_days": config.remind_7_days,
            "remind_overdue": config.remind_overdue,
            "is_active": config.is_active,
            "last_remind_30_days": config.last_remind_30_days.isoformat() if config.last_remind_30_days else None,
            "last_remind_14_days": config.last_remind_14_days.isoformat() if config.last_remind_14_days else None,
            "last_remind_7_days": config.last_remind_7_days.isoformat() if config.last_remind_7_days else None,
            "last_remind_overdue": config.last_remind_overdue.isoformat() if config.last_remind_overdue else None,
            "created_at": config.created_at.isoformat(),
            "updated_at": config.updated_at.isoformat(),
        },
    )


@router.put("/reminder-config/{config_id}", response_model=InstrumentReminderConfigApiResponse)
async def put(
    current_user: RequiredUser,
    config_id: UUID,
    data: ReminderConfigUpdate,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:update")),
    service: ReminderConfigService = Depends(get_reminder_config_service),
) -> Any:
    """更新提醒配置"""
    config = await service.update_config(config_id, data)

    return InstrumentReminderConfigApiResponse(
        message="更新成功",
        data={
            "id": str(config.id),
            "name": config.name,
            "feishu_app_id": config.feishu_app_id,
            # Masked: the column holds ciphertext.
            "feishu_app_secret": mask_secret(decrypt_secret(config.feishu_app_secret))
            if config.feishu_app_secret
            else None,
            "chat_id": config.chat_id,
            "receive_id_type": config.receive_id_type,
            "remind_30_days": config.remind_30_days,
            "remind_14_days": config.remind_14_days,
            "remind_7_days": config.remind_7_days,
            "remind_overdue": config.remind_overdue,
            "is_active": config.is_active,
            "last_remind_30_days": config.last_remind_30_days.isoformat() if config.last_remind_30_days else None,
            "last_remind_14_days": config.last_remind_14_days.isoformat() if config.last_remind_14_days else None,
            "last_remind_7_days": config.last_remind_7_days.isoformat() if config.last_remind_7_days else None,
            "last_remind_overdue": config.last_remind_overdue.isoformat() if config.last_remind_overdue else None,
            "created_at": config.created_at.isoformat(),
            "updated_at": config.updated_at.isoformat(),
        },
    )


@router.delete("/reminder-config/{config_id}", response_model=InstrumentMessageApiResponse)
async def delete(
    current_user: RequiredUser,
    config_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:delete")),
    service: ReminderConfigService = Depends(get_reminder_config_service),
) -> Any:
    """删除提醒配置"""
    await service.delete_config(config_id)

    return InstrumentMessageApiResponse(message="删除成功")


# ========== 仪器设备台账 API ==========


@router.get("", response_model=InstrumentListApiResponse)  # type: ignore[no-redef]
async def get(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:read")),
    instrument_no: str | None = Query(None, description="仪器编号"),
    instrument_name: str | None = Query(None, description="仪器名称"),
    category: str | None = Query(None, description="仪器分类"),
    is_active: bool | None = Query(None, description="是否启用"),
    status: str | None = Query(None, description="状态"),
    is_overdue: bool | None = Query(None, description="是否超期"),
    page: int = Query(1, ge=1, description="页码"),
    page_size: int = Query(20, ge=1, le=100, description="每页数量"),
    service: InstrumentService = Depends(get_instrument_service),
) -> Any:
    """获取仪器设备列表"""
    instruments, total = await service.list_instruments(
        instrument_no=instrument_no,
        instrument_name=instrument_name,
        category=category,
        is_active=is_active,
        status=status,
        is_overdue=is_overdue,
        page=page,
        page_size=page_size,
    )

    # list_instruments 已经返回包含 valid_until 和 is_overdue 的字典列表
    return InstrumentListApiResponse(
        data={
            "items": instruments,  # service.list_instruments 返回的字典已包含 valid_until 和 is_overdue
            "total": total,
            "page": page,
            "page_size": page_size,
        }
    )


@router.post("", response_model=InstrumentApiResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    data: InstrumentCreate,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:create")),
    service: InstrumentService = Depends(get_instrument_service),
) -> Any:
    """创建仪器设备"""
    try:
        instrument = await service.create_instrument(data, current_user.id)
        return InstrumentApiResponse(
            message="创建成功",
            data=InstrumentResponse.model_validate(instrument).model_dump(),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.post("/{instrument_id}/submit", response_model=InstrumentApiResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    instrument_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:submit")),
    service: InstrumentService = Depends(get_instrument_service),
) -> Any:
    """提交仪器审核"""
    try:
        instrument = await service.submit_instrument(instrument_id, current_user.id)
        return InstrumentApiResponse(
            message="提交成功",
            data=InstrumentResponse.model_validate(instrument).model_dump(),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.post("/{instrument_id}/approve", response_model=InstrumentApiResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    instrument_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:approve")),
    approved: bool = Query(..., description="是否批准"),
    comments: str | None = Query(None, description="审批意见"),
    approval_type: str = Query("admin", description="审批类型：admin/qa"),
    service: InstrumentService = Depends(get_instrument_service),
) -> Any:
    """审批仪器"""
    try:
        instrument = await service.approve_instrument(
            instrument_id, approved, comments, approval_type, current_user.id, current_user.username
        )
        return InstrumentApiResponse(
            message="审批完成",
            data=InstrumentResponse.model_validate(instrument).model_dump(),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.post("/{instrument_id}/activate", response_model=InstrumentApiResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    instrument_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:create")),
    service: InstrumentService = Depends(get_instrument_service),
) -> Any:
    """启用仪器"""
    try:
        instrument = await service.activate_instrument(instrument_id, current_user.id)
        return InstrumentApiResponse(
            message="启用成功",
            data=InstrumentResponse.model_validate(instrument).model_dump(),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.post("/{instrument_id}/deactivate", response_model=InstrumentApiResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    instrument_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:create")),
    reason: str = Query(..., description="停用原因"),
    service: InstrumentService = Depends(get_instrument_service),
) -> Any:
    """停用仪器"""
    try:
        instrument = await service.deactivate_instrument(instrument_id, reason, current_user.id)
        return InstrumentApiResponse(
            message="停用成功",
            data=InstrumentResponse.model_validate(instrument).model_dump(),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


# ========== 校准规则 API ==========


@router.get("/rules", response_model=InstrumentRuleListApiResponse)  # type: ignore[no-redef]
async def get(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:read")),
    instrument_id: str | None = Query(None, description="仪器ID"),
    service: CalibrationRuleService = Depends(get_rule_service),
) -> Any:
    """获取校准规则列表"""
    rules = await service.list_rules(instrument_id)
    return InstrumentRuleListApiResponse(
        data=[CalibrationRuleResponse.model_validate(rule).model_dump() for rule in rules]
    )


@router.get("/rules/{instrument_id}", response_model=InstrumentRuleApiResponse)  # type: ignore[no-redef]
async def get(  # noqa: F811
    current_user: RequiredUser,
    instrument_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:read")),
    service: CalibrationRuleService = Depends(get_rule_service),
) -> Any:
    """获取仪器校准规则"""
    rule = await service.repository.get_by_instrument_id(instrument_id)
    if rule:
        return InstrumentRuleApiResponse(data=CalibrationRuleResponse.model_validate(rule).model_dump())
    return InstrumentRuleApiResponse(data=None)


@router.post("/rules", response_model=InstrumentRuleApiResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811  # type: ignore[no-untyped-def]
    current_user: RequiredUser,
    data: CalibrationRuleCreate,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:create")),
    service: CalibrationRuleService = Depends(get_rule_service),
) -> Any:
    """创建校准规则"""
    try:
        user_id = current_user.id if current_user else None
        rule = await service.create_rule(data, user_id)
        return InstrumentRuleApiResponse(
            message="创建成功",
            data=CalibrationRuleResponse.model_validate(rule).model_dump(),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.put("/rules/{rule_id}", response_model=InstrumentRuleApiResponse)  # type: ignore[no-redef]
async def put(  # noqa: F811  # type: ignore[no-untyped-def]
    current_user: RequiredUser,
    rule_id: UUID,
    data: CalibrationRuleUpdate,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:update")),
    service: CalibrationRuleService = Depends(get_rule_service),
) -> Any:
    """更新校准规则"""
    try:
        user_id = current_user.id if current_user else None
        rule = await service.update_rule(rule_id, data, user_id)
        return InstrumentRuleApiResponse(
            message="更新成功",
            data=CalibrationRuleResponse.model_validate(rule).model_dump(),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.delete("/rules/{rule_id}", response_model=InstrumentMessageApiResponse)  # type: ignore[no-redef]
async def delete(  # noqa: F811
    current_user: RequiredUser,
    rule_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:delete")),
    service: CalibrationRuleService = Depends(get_rule_service),
) -> Any:
    """删除校准规则"""
    try:
        await service.delete_rule(rule_id)
        return InstrumentMessageApiResponse(message="删除成功")
    except ValueError as e:
        raise BadRequestException(str(e))


@router.get("/upcoming", response_model=InstrumentUpcomingPlanApiResponse)  # type: ignore[no-redef]
async def get(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:read")),
    days: int = Query(30, description="提前预警天数"),
    service: CalibrationRuleService = Depends(get_rule_service),
) -> Any:
    """获取即将到期的校准计划"""
    rules = await service.get_upcoming_calibrations(days)
    return InstrumentUpcomingPlanApiResponse(
        data=[
            {
                "id": str(rule.id),
                "instrument_id": str(rule.instrument_id),
                "instrument_name": rule.instrument.instrument_name if rule.instrument else None,
                "calibration_method": rule.calibration_method,
                "next_calibration_date": rule.next_calibration_date.isoformat() if rule.next_calibration_date else None,
                "warning_days": rule.warning_days,
            }
            for rule in rules
        ]
    )


# ========== 校准记录 API ==========


@router.get("/records", response_model=InstrumentRecordListApiResponse)  # type: ignore[no-redef]
async def get(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:read")),
    instrument_id: str | None = Query(None, description="仪器ID"),
    rule_id: str | None = Query(None, description="校准规则ID"),
    calibration_no: str | None = Query(None, description="校准单据编号"),
    calibration_result: str | None = Query(None, description="校准结论"),
    status: str | None = Query(None, description="状态"),
    calibration_method: str | None = Query(None, description="校准方式"),
    start_date: str | None = Query(None, description="开始日期"),
    end_date: str | None = Query(None, description="结束日期"),
    page: int = Query(1, ge=1, description="页码"),
    page_size: int = Query(20, ge=1, le=100, description="每页数量"),
    service: CalibrationRecordService = Depends(get_record_service),
) -> Any:
    """获取校准记录列表"""
    from datetime import datetime

    # 直接使用字符串instrument_id，让service层处理转换
    start_dt = datetime.fromisoformat(start_date) if start_date else None
    end_dt = datetime.fromisoformat(end_date) if end_date else None

    records, total = await service.list_records(
        instrument_id=instrument_id,
        rule_id=rule_id,
        calibration_no=calibration_no,
        calibration_result=calibration_result,
        status=status,
        calibration_method=calibration_method,
        start_date=start_dt,
        end_date=end_dt,
        page=page,
        page_size=page_size,
    )

    # 获取仪器信息
    instrument_service = InstrumentService(service.session)
    items = []
    for record in records:
        instrument = await instrument_service.repository.get_by_id(record.instrument_id)
        items.append(
            {
                "id": str(record.id),
                "calibration_no": record.calibration_no,
                "instrument_id": str(record.instrument_id),
                "rule_id": str(record.rule_id) if record.rule_id else None,
                "instrument_no": instrument.instrument_no if instrument else None,
                "instrument_name": instrument.instrument_name if instrument else None,
                "calibration_date": record.calibration_date.isoformat() if record.calibration_date else None,
                "valid_until": record.valid_until.isoformat() if record.valid_until else None,
                "calibration_method": record.calibration_method,
                "calibration_result": record.calibration_result,
                "status": record.status,
                "calibrator_name": record.calibrator_name,
                "certificate_no": record.certificate_no,
                "created_at": record.created_at.isoformat() if record.created_at else None,
            }
        )

    return InstrumentRecordListApiResponse(data={"items": items, "total": total, "page": page, "page_size": page_size})


@router.get("/records/{record_id}", response_model=InstrumentRecordApiResponse)  # type: ignore[no-redef]
async def get(  # noqa: F811
    current_user: RequiredUser,
    record_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:read")),
    service: CalibrationRecordService = Depends(get_record_service),
) -> Any:
    """获取校准记录详情"""
    try:
        record = await service.get_record(record_id)
        return InstrumentRecordApiResponse(data=CalibrationRecordResponse.model_validate(record).model_dump())
    except ValueError as e:
        raise AppException(status_code=404, message=str(e))


@router.post("/records", response_model=InstrumentRecordApiResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811  # type: ignore[no-untyped-def]
    current_user: RequiredUser,
    data: CalibrationRecordCreate,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:create")),
    service: CalibrationRecordService = Depends(get_record_service),
) -> Any:
    """创建校准记录"""
    try:
        user_id = current_user.id if current_user else None
        record = await service.create_record(data, user_id)
        return InstrumentRecordApiResponse(
            message="创建成功",
            data=CalibrationRecordResponse.model_validate(record).model_dump(),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.put("/records/{record_id}", response_model=InstrumentRecordApiResponse)  # type: ignore[no-redef]
async def put(  # noqa: F811  # type: ignore[no-untyped-def]
    current_user: RequiredUser,
    record_id: UUID,
    data: CalibrationRecordUpdate,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:update")),
    service: CalibrationRecordService = Depends(get_record_service),
) -> Any:
    """更新校准记录"""
    try:
        user_id = current_user.id if current_user else None
        record = await service.update_record(record_id, data, user_id)
        return InstrumentRecordApiResponse(
            message="更新成功",
            data=CalibrationRecordResponse.model_validate(record).model_dump(),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.delete("/records/{record_id}", response_model=InstrumentMessageApiResponse)  # type: ignore[no-redef]
async def delete(  # noqa: F811
    current_user: RequiredUser,
    record_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:delete")),
    service: CalibrationRecordService = Depends(get_record_service),
) -> Any:
    """删除校准记录"""
    try:
        await service.delete_record(record_id)
        return InstrumentMessageApiResponse(message="删除成功")
    except ValueError as e:
        raise BadRequestException(str(e))


@router.post("/records/{record_id}/submit", response_model=InstrumentRecordApiResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    record_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:submit")),
    service: CalibrationRecordService = Depends(get_record_service),
) -> Any:
    """提交校准记录"""
    try:
        record = await service.submit_record(record_id, current_user.id)
        return InstrumentRecordApiResponse(
            message="提交成功",
            data=CalibrationRecordResponse.model_validate(record).model_dump(),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.post("/records/{record_id}/approve", response_model=InstrumentRecordApiResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    record_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:approve")),
    approved: bool = Query(..., description="是否批准"),
    comments: str | None = Query(None, description="审批意见"),
    approval_type: str = Query("admin", description="审批类型：admin/qa"),
    service: CalibrationRecordService = Depends(get_record_service),
) -> Any:
    """审批校准记录"""
    try:
        record = await service.approve_record(
            record_id, approved, comments, approval_type, current_user.id, current_user.username
        )
        return InstrumentRecordApiResponse(
            message="审批完成",
            data=CalibrationRecordResponse.model_validate(record).model_dump(),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


# ========== 仪器设备详情/更新/删除 API (必须在/records之后) ==========


@router.get("/{instrument_id}", response_model=InstrumentApiResponse)  # type: ignore[no-redef]
async def get(  # noqa: F811
    current_user: RequiredUser,
    instrument_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:read")),
    service: InstrumentService = Depends(get_instrument_service),
) -> Any:
    """获取仪器详情"""
    try:
        instrument = await service.get_instrument(instrument_id)
        return InstrumentApiResponse(data=InstrumentResponse.model_validate(instrument).model_dump())
    except ValueError as e:
        raise NotFoundException(resource="仪器设备", resource_id=str(instrument_id)) from e


@router.put("/{instrument_id}", response_model=InstrumentApiResponse)  # type: ignore[no-redef]
async def put(  # noqa: F811  # type: ignore[no-untyped-def]
    current_user: RequiredUser,
    instrument_id: UUID,
    data: InstrumentUpdate,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:update")),
    service: InstrumentService = Depends(get_instrument_service),
) -> Any:
    """更新仪器设备"""
    try:
        user_id = current_user.id if current_user else None
        instrument = await service.update_instrument(instrument_id, data, user_id)
        return InstrumentApiResponse(
            message="更新成功",
            data=InstrumentResponse.model_validate(instrument).model_dump(),
        )
    except ValueError as e:
        raise BadRequestException(str(e))


@router.delete("/{instrument_id}", response_model=InstrumentMessageApiResponse)  # type: ignore[no-redef]
async def delete(  # noqa: F811
    current_user: RequiredUser,
    instrument_id: UUID,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:delete")),
    service: InstrumentService = Depends(get_instrument_service),
) -> Any:
    """删除仪器设备"""
    try:
        await service.delete_instrument(instrument_id)
        return InstrumentMessageApiResponse(message="删除成功")
    except ValueError as e:
        raise BadRequestException(str(e))


# ========== AI 识别 API ==========


@router.post("/recognize", status_code=202, response_model=AsyncJobAcceptedResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:create")),
    file: UploadFile = File(..., description="仪器标签图片"),
) -> AsyncJobAcceptedResponse:
    """提交 AI 识别仪器标签后台任务（内存 Base64 直传 llm_client，轮询 GET /instrument/jobs/{job_id}）"""
    import json

    # 同步前置校验文件类型与内容
    if not file.content_type or not file.content_type.startswith("image/"):
        raise BadRequestException("请上传图片文件")

    content = await file.read()
    if not content:
        raise BadRequestException("上传图片内容为空")

    b64_image = base64.b64encode(content).decode("ascii")
    image_data_url = f"data:{file.content_type};base64,{b64_image}"
    uid = str(current_user.id)

    async def _run(_job_id: UUID) -> dict[str, Any]:
        prompt = """你是专业的设备标签信息识别专家，服务于制药行业GMP合规的实验室设备管理系统。\
请从提供的设备标签图片中准确提取指定字段的信息。

请提取以下字段并以JSON格式返回：
- instrument_name: 设备名称/仪器名称
- model: 规格型号
- serial_no: 出厂编号/序列号
- manufacturer: 制造商/生产厂家
- last_calibration_date: 最近校准日期（格式YYYY-MM-DD）
- next_calibration_date: 下次校准日期（格式YYYY-MM-DD）
- calibration_agency: 校准机构

提取规则：
1. 严格按照指定的字段名称提取，不要遗漏任何字段
2. 日期格式统一为YYYY-MM-DD，如图片中的日期格式不符合，请转换为标准格式
3. 如某个字段在图片中不存在或无法识别，对应的值填空字符串
4. 确保提取的信息准确无误，符合制药行业GMP管理的严谨要求
5. 只返回JSON格式，不要有其他文字"""

        from app.core.llm.exceptions import LLMFeatureConfigError
        from app.shared.module_settings import resolve_feature_llm

        choice = await resolve_feature_llm(
            "quality",
            "INSTRUMENT_OCR_AI_CONFIG",
            feature_label="仪器校准识别",
            expected_type="vision",
        )
        try:
            result = await llm_client.chat_vision(
                prompt,
                [image_data_url],
                config_id=choice.config_id,
                model_name=choice.model_name,
                feature_name=choice.feature_name,
            )
        except LLMFeatureConfigError:
            raise
        except Exception as exc:
            logger.exception("仪器标签识别失败", extra={"biz_module": "quality", "user_id": uid})
            raise RuntimeError("识别失败，请稍后重试") from exc

        try:
            json_str = result.strip()
            if json_str.startswith("```json"):
                json_str = json_str[7:]
            if json_str.startswith("```"):
                json_str = json_str[3:]
            if json_str.endswith("```"):
                json_str = json_str[:-3]
            recognized_data = json.loads(json_str.strip())
            return {
                "instrument_name": recognized_data.get("instrument_name", ""),
                "model": recognized_data.get("model", ""),
                "serial_no": recognized_data.get("serial_no", ""),
                "manufacturer": recognized_data.get("manufacturer", ""),
                "last_calibration_date": recognized_data.get("last_calibration_date", ""),
                "next_calibration_date": recognized_data.get("next_calibration_date", ""),
                "calibration_agency": recognized_data.get("calibration_agency", ""),
            }
        except json.JSONDecodeError:
            return {
                "raw_result": result,
                "instrument_name": "",
                "model": "",
                "serial_no": "",
                "manufacturer": "",
                "last_calibration_date": "",
                "next_calibration_date": "",
                "calibration_agency": "",
            }

    job_id = await submit_job("quality.instrument-recognize", _run)
    return AsyncJobAcceptedResponse(
        message="标签识别任务已提交",
        data=AsyncJobAccepted(job_id=str(job_id)),
    )


# ========== 校准记录到期提醒 API ==========


@router.get("/record/upcoming", response_model=InstrumentUpcomingRecordsApiResponse)  # type: ignore[no-redef]
async def get(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:read")),
    days: int = Query(30, ge=1, le=365, description="提前提醒天数"),
    service: CalibrationRecordService = Depends(get_record_service),
) -> Any:
    """获取即将到期的校准记录"""
    records = await service.get_upcoming_records(days=days)

    # 构建响应数据
    items = []
    for record in records:
        instrument = record.instrument
        days_until_expiry = None
        if record.valid_until:
            from datetime import datetime

            days_until_expiry = (record.valid_until.replace(tzinfo=None) - datetime.now()).days

        items.append(
            {
                "id": str(record.id),
                "calibration_no": record.calibration_no,
                "instrument_id": str(record.instrument_id) if record.instrument_id else None,
                "instrument_no": instrument.instrument_no if instrument else None,
                "instrument_name": instrument.instrument_name if instrument else None,
                "calibration_date": record.calibration_date.isoformat() if record.calibration_date else None,
                "valid_until": record.valid_until.isoformat() if record.valid_until else None,
                "calibration_result": record.calibration_result,
                "days_until_expiry": days_until_expiry,
            }
        )

    return InstrumentUpcomingRecordsApiResponse(
        message="获取成功",
        data={
            "items": items,
            "total": len(items),
            "days": days,
        },
    )


@router.get("/record/for-reminder", response_model=InstrumentRecordsForReminderApiResponse)  # type: ignore[no-redef]
async def get(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:read")),
    days: int = Query(30, ge=1, le=365, description="提前提醒天数"),
    service: CalibrationRecordService = Depends(get_record_service),
) -> Any:
    """获取需要提醒的记录（超期 + 即将到期）"""
    result = await service.get_records_for_reminder(days=days)
    return InstrumentRecordsForReminderApiResponse(message="获取成功", data=result)


@router.post("/record/remind", response_model=InstrumentReminderSendApiResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    config_id: UUID = Query(..., description="提醒配置ID"),
    ctx: PermissionContext = Depends(require_permission("quality:instrument:create")),
    days: int = Query(30, ge=1, le=365, description="提前提醒天数"),
    include_overdue: bool = Query(True, description="是否包含超期记录"),
    service: CalibrationRecordService = Depends(get_record_service),
    config_service: ReminderConfigService = Depends(get_reminder_config_service),
) -> Any:
    """发送校准记录到期提醒到飞书。

    Credentials come from the selected reminder config, decrypted server-side.
    They are deliberately NOT accepted as parameters: a secret in a query string
    is written to every access log, proxy log and browser history along the way.
    """
    # Same source as the scheduled reminder — the config, never the caller.
    config = await config_service.get_config(config_id)
    chat_id = config.chat_id
    receive_id_type = config.receive_id_type
    feishu_app_id = config.feishu_app_id
    feishu_app_secret = decrypt_secret(config.feishu_app_secret) if config.feishu_app_secret else None
    if not feishu_app_id or not feishu_app_secret or not chat_id:
        raise BadRequestException(message="提醒配置缺少飞书应用凭证或群 ID")
    import logging

    from app.platform.notification.feishu_client_config import (
        send_feishu_card_from_config,
    )

    logger = logging.getLogger(__name__)
    from datetime import datetime

    try:
        # 获取即将到期的记录
        records = await service.get_upcoming_records(days=days)

        # 获取超期记录
        overdue_records = []
        if include_overdue:
            overdue_records = await service.get_overdue_records()
    except Exception as e:
        logger.error(
            "获取校准提醒记录失败",
            extra={"days": days, "include_overdue": include_overdue, "error": str(e)},
            exc_info=True,
        )
        raise AppException(status_code=500, message=f"获取提醒记录失败: {str(e)}")

    if not records and not overdue_records:
        return InstrumentReminderSendApiResponse(message="没有需要提醒的校准记录", data={"sent": False, "count": 0})

    # 构建消息内容
    now_utc = datetime.now(UTC)
    content_lines = []
    overdue_count = 0
    upcoming_count = 0

    # 超期记录
    if overdue_records:
        content_lines.append("⚠️ **【已超期】**")
        for record in overdue_records:
            instrument = record.instrument
            instrument_name = instrument.instrument_name if instrument else "未知仪器"
            instrument_no = instrument.instrument_no if instrument else "未知编号"
            if record.valid_until:
                valid_until_str = record.valid_until.strftime("%Y-%m-%d")
                days_overdue = (now_utc - record.valid_until).days
                days_str = f"已超期 {days_overdue} 天"
            else:
                valid_until_str = "未设置"
                days_str = ""
            content_lines.append(
                f"• **{instrument_name}** ({instrument_no})\n"
                f"  有效期至: {valid_until_str} {days_str}\n"
                f"  校准结论: {record.calibration_result}"
            )
            overdue_count += 1

    # 即将到期记录
    if records:
        if overdue_records:
            content_lines.append("")
        content_lines.append("📅 **【即将到期】**")
        for record in records:
            instrument = record.instrument
            instrument_name = instrument.instrument_name if instrument else "未知仪器"
            instrument_no = instrument.instrument_no if instrument else "未知编号"
            if record.valid_until:
                valid_until_str = record.valid_until.strftime("%Y-%m-%d")
                days_left = (record.valid_until - now_utc).days
                days_str = f"剩余 {days_left} 天"
            else:
                valid_until_str = "未设置"
                days_str = ""
            content_lines.append(
                f"• **{instrument_name}** ({instrument_no})\n"
                f"  有效期至: {valid_until_str} {days_str}\n"
                f"  校准结论: {record.calibration_result}"
            )
            upcoming_count += 1

        total_count = overdue_count + upcoming_count
        content = "\n".join(content_lines)

        # 构建标题
        title_parts = []
        if overdue_count > 0:
            title_parts.append(f"超期 {overdue_count} 条")
        if upcoming_count > 0:
            title_parts.append(f"即将到期 {upcoming_count} 条")
        title = f"🔔 仪器校准提醒（{'，'.join(title_parts)}）"

        # 发送飞书卡片消息
        try:
            await send_feishu_card_from_config(
                app_id=feishu_app_id,
                app_secret=feishu_app_secret,
                receive_id=chat_id,
                receive_id_type=receive_id_type,
                title=title,
                content=content,
            )
            logger.info(
                "成功发送校准提醒",
                extra={
                    "biz_module": "quality",
                    "receive_id_type": receive_id_type,
                    "chat_id": chat_id,
                    "total_count": total_count,
                    "overdue_count": overdue_count,
                    "upcoming_count": upcoming_count,
                },
            )

            return InstrumentReminderSendApiResponse(
                message="发送成功",
                data={
                    "sent": True,
                    "count": total_count,
                    "overdue_count": overdue_count,
                    "upcoming_count": upcoming_count,
                    "chat_id": chat_id,
                    "receive_id_type": receive_id_type,
                },
            )
        except Exception as e:
            logger.exception(
                "发送飞书提醒失败",
                extra={"biz_module": "quality", "chat_id": chat_id, "receive_id_type": receive_id_type},
            )
            raise AppException(status_code=500, message="发送飞书提醒失败") from e


# ========== 自动提醒触发 API ==========


async def _run_auto_trigger_reminders(job_id: UUID) -> dict[str, Any]:
    """后台执行仪器校准自动提醒任务（使用独立数据库会话，避免阻塞 HTTP 请求）。"""
    async with async_session_factory() as session:
        service = ReminderConfigService(session)
        record_service = CalibrationRecordService(session)
        configs = await service.list_active_configs()

        results = []
        now = datetime.now()

        for config in configs:
            if not config.chat_id:
                continue

            config_results: dict[str, Any] = {"config_name": config.name, "sent": [], "errors": []}

            # 30天提醒
            if config.remind_30_days:
                if not config.last_remind_30_days or (now - config.last_remind_30_days).days >= 1:
                    try:
                        records = await record_service.get_upcoming_records(days=30)
                        records_30 = [
                            r
                            for r in records
                            if r.valid_until and 28 <= (r.valid_until.replace(tzinfo=None) - now).days <= 32
                        ]
                        if records_30:
                            await _send_reminder(records_30, config, "30天")
                            await service.repository.update(config.id, {"last_remind_30_days": now})
                            config_results["sent"].append(f"30天提醒: {len(records_30)}条")
                    except Exception as e:
                        logger.exception(
                            "自动校准提醒发送失败",
                            extra={
                                "biz_module": "quality",
                                "job_id": str(job_id),
                                "config_id": str(config.id),
                                "reminder_type": "30天",
                            },
                        )
                        config_results["errors"].append(f"30天提醒失败: {str(e)}")

            # 14天提醒
            if config.remind_14_days:
                if not config.last_remind_14_days or (now - config.last_remind_14_days).days >= 1:
                    try:
                        records = await record_service.get_upcoming_records(days=14)
                        records_14 = [
                            r
                            for r in records
                            if r.valid_until and 12 <= (r.valid_until.replace(tzinfo=None) - now).days <= 16
                        ]
                        if records_14:
                            await _send_reminder(records_14, config, "14天")
                            await service.repository.update(config.id, {"last_remind_14_days": now})
                            config_results["sent"].append(f"14天提醒: {len(records_14)}条")
                    except Exception as e:
                        logger.exception(
                            "自动校准提醒发送失败",
                            extra={
                                "biz_module": "quality",
                                "job_id": str(job_id),
                                "config_id": str(config.id),
                                "reminder_type": "14天",
                            },
                        )
                        config_results["errors"].append(f"14天提醒失败: {str(e)}")

            # 7天提醒
            if config.remind_7_days:
                if not config.last_remind_7_days or (now - config.last_remind_7_days).days >= 1:
                    try:
                        records = await record_service.get_upcoming_records(days=7)
                        records_7 = [
                            r
                            for r in records
                            if r.valid_until and 5 <= (r.valid_until.replace(tzinfo=None) - now).days <= 9
                        ]
                        if records_7:
                            await _send_reminder(records_7, config, "7天")
                            await service.repository.update(config.id, {"last_remind_7_days": now})
                            config_results["sent"].append(f"7天提醒: {len(records_7)}条")
                    except Exception as e:
                        logger.exception(
                            "自动校准提醒发送失败",
                            extra={
                                "biz_module": "quality",
                                "job_id": str(job_id),
                                "config_id": str(config.id),
                                "reminder_type": "7天",
                            },
                        )
                        config_results["errors"].append(f"7天提醒失败: {str(e)}")

            # 超期提醒
            if config.remind_overdue:
                if not config.last_remind_overdue or (now - config.last_remind_overdue).days >= 1:
                    try:
                        result = await record_service.session.execute(
                            select(InstrumentCalibrationRecord)
                            .options(selectinload(InstrumentCalibrationRecord.instrument))
                            .where(
                                and_(
                                    ~InstrumentCalibrationRecord.is_deleted,
                                    InstrumentCalibrationRecord.status == "active",
                                    InstrumentCalibrationRecord.valid_until.isnot(None),
                                    InstrumentCalibrationRecord.valid_until < now,
                                )
                            )
                            .order_by(InstrumentCalibrationRecord.valid_until)
                        )
                        overdue_records = list(result.scalars().all())
                        if overdue_records:
                            await _send_reminder(overdue_records, config, "已超期", is_overdue=True)
                            await service.repository.update(config.id, {"last_remind_overdue": now})
                            config_results["sent"].append(f"超期提醒: {len(overdue_records)}条")
                    except Exception as e:
                        logger.exception(
                            "自动校准提醒发送失败",
                            extra={
                                "biz_module": "quality",
                                "job_id": str(job_id),
                                "config_id": str(config.id),
                                "reminder_type": "已超期",
                            },
                        )
                        config_results["errors"].append(f"超期提醒失败: {str(e)}")

            results.append(config_results)

        await session.commit()
        return {"results": results}


@router.post("/reminder/auto-trigger", status_code=202, response_model=AsyncJobAcceptedResponse)  # type: ignore[no-redef]
async def post(  # noqa: F811
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:create")),
) -> AsyncJobAcceptedResponse:
    """触发自动提醒后台任务（返回 job_id，通过 GET /instrument/jobs/{job_id} 轮询结果）"""
    job_id = await submit_job("quality.instrument-auto-reminder", _run_auto_trigger_reminders)
    return AsyncJobAcceptedResponse(
        message="自动提醒任务已提交",
        data=AsyncJobAccepted(job_id=str(job_id)),
    )


@router.get("/jobs/{job_id}", response_model=InstrumentAsyncJobStateApiResponse, summary="查询仪器模块后台任务状态")  # type: ignore[no-redef]
async def get(  # noqa: F811
    job_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("quality:instrument:read")),
    db: AsyncSession = Depends(get_db),
) -> InstrumentAsyncJobStateApiResponse:
    """查询仪器模块异步任务状态（running / done / failed）"""
    try:
        parsed_id = UUID(job_id)
    except ValueError as exc:
        raise NotFoundException("任务") from exc

    job = await JobRepository(db).get(parsed_id)
    if job is None:
        raise NotFoundException("任务")

    return InstrumentAsyncJobStateApiResponse(
        data=InstrumentAsyncJobState.model_validate(
            {
                "job_id": str(job.id),
                "status": job.state,
                "result": job.result,
                "error": job.error,
            }
        )
    )


async def _send_reminder(records, config, reminder_type, is_overdue=False) -> Any:  # type: ignore[no-untyped-def]
    """发送提醒的内部函数"""
    from datetime import datetime

    from app.platform.notification.feishu_client_config import (
        send_feishu_card_from_config,
    )

    content_lines = []
    for record in records:
        instrument = record.instrument
        instrument_name = instrument.instrument_name if instrument else "未知仪器"
        instrument_no = instrument.instrument_no if instrument else "未知编号"

        if record.valid_until:
            valid_until_str = record.valid_until.strftime("%Y-%m-%d")
            if is_overdue:
                days_ago = (datetime.now() - record.valid_until.replace(tzinfo=None)).days
                days_str = f"已超期 {days_ago} 天"
            else:
                days_left = (record.valid_until.replace(tzinfo=None) - datetime.now()).days
                days_str = f"剩余 {days_left} 天"
        else:
            valid_until_str = "未设置"
            days_str = ""

        content_lines.append(
            f"• **{instrument_name}** ({instrument_no})\n"
            f"  有效期至: {valid_until_str} {days_str}\n"
            f"  校准结论: {record.calibration_result}"
        )

    content = "\n\n".join(content_lines)

    await send_feishu_card_from_config(
        app_id=config.feishu_app_id,
        app_secret=decrypt_secret(config.feishu_app_secret),
        receive_id=config.chat_id,
        receive_id_type=config.receive_id_type,
        title=f"🔔 仪器校准{reminder_type}提醒（共 {len(records)} 条）",
        content=content,
    )
