from __future__ import annotations

import logging
from datetime import date, datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory, get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import NotFoundException
from app.core.job_repository import JobRepository
from app.core.job_store import JobStore, get_job_state_or_404, start_job
from app.core.jobs import submit_job
from app.modules.energy import service
from app.modules.energy.adapters import ADAPTERS
from app.modules.energy.job_store import sync_job_store
from app.modules.energy.schemas import (
    AIAnalysisRequest,
    AlertRecordProcessRequest,
    BitableCrossImportRequest,
    CollectLogDetailApiResponse,
    CollectLogDetailResponse,
    CollectLogListApiResponse,
    CollectLogResponse,
    CollectTriggerApiResponse,
    CollectTriggerRequest,
    EnergyAiJobState,
    EnergyAiJobStateApiResponse,
    EnergyAlertRecordApiResponse,
    EnergyAlertRecordListApiResponse,
    EnergyAlertRecordResponse,
    EnergyAlertRuleApiResponse,
    EnergyAlertRuleCreate,
    EnergyAlertRuleListApiResponse,
    EnergyAlertRuleResponse,
    EnergyAlertRuleUpdate,
    EnergyDataListApiResponse,
    EnergyDataResponse,
    EnergyDeleteResponse,
    EnergyDeviceConfigApiResponse,
    EnergyDeviceConfigCreate,
    EnergyDeviceConfigListApiResponse,
    EnergyDeviceConfigResponse,
    EnergyDeviceConfigUpdate,
    EnergyMonthlyBatchCreateApiResponse,
    EnergyMonthlyRecordApiResponse,
    EnergyMonthlyRecordBatchCreate,
    EnergyMonthlyRecordCreate,
    EnergyMonthlyRecordListApiResponse,
    EnergyMonthlyRecordResponse,
    EnergyOverviewApiResponse,
    EnergyPlatformListApiResponse,
    EnergyPlatformResponse,
    EnergyStatisticsApiResponse,
    EnergyStatisticsResponse,
    EnergyWorkshopApiResponse,
    EnergyWorkshopCreate,
    EnergyWorkshopListApiResponse,
    EnergyWorkshopResponse,
    EnergyWorkshopUpdate,
    FeishuEnergyImportRequest,
    FeishuEnergyImportResponse,
    FeishuImportJobState,
    FeishuImportJobStateApiResponse,
    MonthlySummaryApiResponse,
    MonthlySummaryItem,
    SyncJobApiResponse,
    SyncJobResult,
    SyncJobStatus,
    UnitConsumptionTargetApiResponse,
    UnitConsumptionTargetCreate,
    UnitConsumptionTargetResponse,
    UnitConsumptionTargetUpdate,
)
from app.shared.module_api import create_module_router
from app.shared.module_registry import MODULES_BY_CODE
from app.shared.schemas import AsyncJobAccepted, AsyncJobAcceptedResponse

logger = logging.getLogger(__name__)

router = create_module_router(MODULES_BY_CODE["energy"])

# AI 能耗分析后台任务状态表（进程内；与飞书同步的 sync_job_store 分开，结果 schema 不同）
_energy_ai_job_store = JobStore()
device_router = APIRouter()
data_router = APIRouter()
collect_router = APIRouter()
alert_router = APIRouter()
alert_record_router = APIRouter()
workshop_router = APIRouter()
monthly_router = APIRouter()
sync_router = APIRouter()


# ── 平台信息 ──


@router.get("/platforms", summary="获取已登记的平台列表", response_model=EnergyPlatformListApiResponse)
async def list_platforms(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:platform:read")),
) -> EnergyPlatformListApiResponse:
    data = [EnergyPlatformResponse(code=code, name=adapter.platform_name) for code, adapter in ADAPTERS.items()]
    return EnergyPlatformListApiResponse(data=data)


# ── 设备配置 ──


@device_router.post("", summary="新增设备配置", response_model=EnergyDeviceConfigApiResponse)
async def create_device_config(
    data: EnergyDeviceConfigCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:device:create")),
    db: AsyncSession = Depends(get_db),
) -> EnergyDeviceConfigApiResponse:
    obj = await service.create_device_config(db, data)
    await db.commit()
    return EnergyDeviceConfigApiResponse(
        data=EnergyDeviceConfigResponse(
            id=str(obj.id),
            platform_code=obj.platform_code,
            platform_device_code=obj.platform_device_code,
            device_name=obj.device_name,
            energy_type=obj.energy_type,
            api_endpoint=obj.api_endpoint,
            workshop=obj.workshop,
            production_line=obj.production_line,
            monitor_level=obj.monitor_level,
            unit=obj.unit,
            collection_interval=obj.collection_interval,
            is_enabled=obj.is_enabled,
            remark=obj.remark,
            created_at=obj.created_at,
            updated_at=obj.updated_at,
        )
    )


@device_router.get("", summary="查询设备配置列表", response_model=EnergyDeviceConfigListApiResponse)
async def list_device_configs(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:device:read")),
    platform_code: str | None = Query(default=None, description="平台标识"),
    energy_type: str | None = Query(default=None, description="能源类型"),
    workshop: str | None = Query(default=None, description="车间"),
    is_enabled: bool | None = Query(default=None, description="是否启用"),
    keyword: str | None = Query(default=None, description="设备名称关键词搜索"),
    page: int = Query(default=1, ge=1, description="页码"),
    page_size: int = Query(default=20, ge=1, le=100, description="每页条数"),
    db: AsyncSession = Depends(get_db),
) -> EnergyDeviceConfigListApiResponse:
    items, total = await service.list_device_configs(
        db,
        platform_code=platform_code,
        energy_type=energy_type,
        workshop=workshop,
        is_enabled=is_enabled,
        keyword=keyword,
        page=page,
        page_size=page_size,
    )
    return EnergyDeviceConfigListApiResponse(
        data=[
            EnergyDeviceConfigResponse(
                id=str(i.id),
                platform_code=i.platform_code,
                platform_device_code=i.platform_device_code,
                device_name=i.device_name,
                energy_type=i.energy_type,
                api_endpoint=i.api_endpoint,
                workshop=i.workshop,
                production_line=i.production_line,
                monitor_level=i.monitor_level,
                unit=i.unit,
                collection_interval=i.collection_interval,
                is_enabled=i.is_enabled,
                remark=i.remark,
                created_at=i.created_at,
                updated_at=i.updated_at,
            )
            for i in items
        ],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@device_router.get("/{config_id}", summary="查询单个设备配置", response_model=EnergyDeviceConfigApiResponse)
async def get_device_config(
    config_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:device:read")),
    db: AsyncSession = Depends(get_db),
) -> EnergyDeviceConfigApiResponse:
    obj = await service.get_device_config(db, config_id)
    return EnergyDeviceConfigApiResponse(
        data=EnergyDeviceConfigResponse(
            id=str(obj.id),
            platform_code=obj.platform_code,
            platform_device_code=obj.platform_device_code,
            device_name=obj.device_name,
            energy_type=obj.energy_type,
            api_endpoint=obj.api_endpoint,
            workshop=obj.workshop,
            production_line=obj.production_line,
            monitor_level=obj.monitor_level,
            unit=obj.unit,
            collection_interval=obj.collection_interval,
            is_enabled=obj.is_enabled,
            remark=obj.remark,
            created_at=obj.created_at,
            updated_at=obj.updated_at,
        )
    )


@device_router.put("/{config_id}", summary="修改设备配置", response_model=EnergyDeviceConfigApiResponse)
async def update_device_config(
    config_id: UUID,
    data: EnergyDeviceConfigUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:device:update")),
    db: AsyncSession = Depends(get_db),
) -> EnergyDeviceConfigApiResponse:
    obj = await service.update_device_config(db, config_id, data)
    await db.commit()
    return EnergyDeviceConfigApiResponse(
        data=EnergyDeviceConfigResponse(
            id=str(obj.id),
            platform_code=obj.platform_code,
            platform_device_code=obj.platform_device_code,
            device_name=obj.device_name,
            energy_type=obj.energy_type,
            api_endpoint=obj.api_endpoint,
            workshop=obj.workshop,
            production_line=obj.production_line,
            monitor_level=obj.monitor_level,
            unit=obj.unit,
            collection_interval=obj.collection_interval,
            is_enabled=obj.is_enabled,
            remark=obj.remark,
            created_at=obj.created_at,
            updated_at=obj.updated_at,
        )
    )


@device_router.delete("/{config_id}", summary="删除设备配置")
async def delete_device_config(
    config_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:device:delete")),
    db: AsyncSession = Depends(get_db),
) -> EnergyDeleteResponse:
    await service.delete_device_config(db, config_id)
    await db.commit()
    return EnergyDeleteResponse()


# ── 能耗数据 ──


@data_router.get("", summary="查询能耗数据", response_model=EnergyDataListApiResponse)
async def list_energy_data(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:data:read")),
    device_config_id: UUID | None = Query(default=None, description="设备配置ID"),
    energy_type: str | None = Query(default=None, description="能源类型"),
    workshop: str | None = Query(default=None, description="车间"),
    start_time: str = Query(..., description="开始时间(ISO格式)"),
    end_time: str = Query(..., description="结束时间(ISO格式)"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> EnergyDataListApiResponse:
    items, total = await service.list_energy_data(
        db,
        device_config_id=device_config_id,
        energy_type=energy_type,
        workshop=workshop,
        start_time=datetime.fromisoformat(start_time),
        end_time=datetime.fromisoformat(end_time),
        page=page,
        page_size=page_size,
    )
    return EnergyDataListApiResponse(
        data=[
            EnergyDataResponse(
                id=str(i.id),
                device_config_id=str(i.device_config_id),
                timestamp=i.timestamp,
                value=float(i.value),
                unit=i.unit,
                collected_at=i.collected_at,
            )
            for i in items
        ],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@data_router.get("/statistics", summary="能耗统计", response_model=EnergyStatisticsApiResponse)
async def get_energy_statistics(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:data:read")),
    group_by: str = Query(default="workshop", description="分组维度: workshop/production_line/device"),
    energy_type: str | None = Query(default=None, description="能源类型"),
    start_time: str = Query(..., description="开始时间(ISO格式)"),
    end_time: str = Query(..., description="结束时间(ISO格式)"),
    db: AsyncSession = Depends(get_db),
) -> EnergyStatisticsApiResponse:
    result = await service.get_energy_statistics(
        db,
        group_by=group_by,
        energy_type=energy_type,
        start_time=datetime.fromisoformat(start_time),
        end_time=datetime.fromisoformat(end_time),
    )
    return EnergyStatisticsApiResponse(
        data=[
            EnergyStatisticsResponse(
                group_key=row["group_key"],
                total_value=row["total_value"],
                unit=row["unit"],
                data_count=row["data_count"],
            )
            for row in result
        ]
    )


# ── 采集管理 ──


@collect_router.post("/trigger", summary="手动触发采集", response_model=CollectTriggerApiResponse)
async def trigger_collection(
    request: CollectTriggerRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:collect:create")),
    db: AsyncSession = Depends(get_db),
) -> CollectTriggerApiResponse:
    result = await service.trigger_collection(db, request)
    return CollectTriggerApiResponse(data=result, message="采集任务已执行")


@collect_router.get("/logs", summary="查询采集日志")
async def list_collect_logs(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:collect:read")),
    platform_code: str | None = Query(default=None, description="平台标识"),
    status: str | None = Query(default=None, description="状态"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> CollectLogListApiResponse:
    items, total = await service.list_collect_logs(
        db,
        platform_code=platform_code,
        status=status,
        page=page,
        page_size=page_size,
    )
    return CollectLogListApiResponse(
        data=[
            CollectLogResponse(
                id=str(i.id),
                platform_code=i.platform_code,
                collect_time=i.collect_time,
                status=i.status,
                device_count=i.device_count,
                success_count=i.success_count,
                error_message=i.error_message,
                created_at=i.created_at,
            )
            for i in items
        ],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@collect_router.get("/logs/{log_id}/detail", summary="查询采集日志详情", response_model=CollectLogDetailApiResponse)
async def get_collect_log_detail(
    log_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:collect:read")),
    db: AsyncSession = Depends(get_db),
) -> CollectLogDetailApiResponse:
    result = await service.get_collect_log_detail(db, log_id)
    return CollectLogDetailApiResponse(
        data=CollectLogDetailResponse(
            id=result["id"],
            platform_code=result["platform_code"],
            collect_time=result["collect_time"],
            status=result["status"],
            device_count=result["device_count"],
            success_count=result["success_count"],
            error_message=result["error_message"],
            created_at=result["created_at"],
            devices=result["devices"],
            time_range_start=result["time_range_start"],
            time_range_end=result["time_range_end"],
        )
    )


# ── 能源总览 ──


@router.get("/overview", summary="能源总览数据")
async def get_energy_overview(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:overview:read")),
    energy_type: str | None = Query(default=None, description="能源类型筛选"),
    start_time: str = Query(..., description="开始时间(ISO格式)"),
    end_time: str = Query(..., description="结束时间(ISO格式)"),
    db: AsyncSession = Depends(get_db),
) -> EnergyOverviewApiResponse:
    result = await service.get_overview(
        db,
        start_time=datetime.fromisoformat(start_time),
        end_time=datetime.fromisoformat(end_time),
        energy_type=energy_type,
    )
    return EnergyOverviewApiResponse(data=result)


# ── 预警规则 ──


@alert_router.post("", summary="新增预警规则", response_model=EnergyAlertRuleApiResponse)
async def create_alert_rule(
    data: EnergyAlertRuleCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:alert-rule:create")),
    db: AsyncSession = Depends(get_db),
) -> EnergyAlertRuleApiResponse:
    obj = await service.create_alert_rule(db, data)
    await db.commit()
    return EnergyAlertRuleApiResponse(
        data=EnergyAlertRuleResponse(
            id=str(obj.id),
            rule_name=obj.rule_name,
            rule_description=obj.rule_description,
            energy_type=obj.energy_type,
            monitor_metric=obj.monitor_metric,
            threshold_type=obj.threshold_type,
            threshold_value=float(obj.threshold_value),
            unit=obj.unit,
            alert_level=obj.alert_level,
            notify_method=obj.notify_method,
            notify_users=obj.notify_users,
            notify_frequency=obj.notify_frequency,
            effective_time=obj.effective_time,
            custom_time_start=obj.custom_time_start,
            custom_time_end=obj.custom_time_end,
            is_enabled=obj.is_enabled,
            created_at=obj.created_at,
            updated_at=obj.updated_at,
        )
    )


@alert_router.get("", summary="查询预警规则列表", response_model=EnergyAlertRuleListApiResponse)
async def list_alert_rules(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:alert-rule:read")),
    energy_type: str | None = Query(default=None, description="能源类型"),
    alert_level: str | None = Query(default=None, description="预警等级"),
    is_enabled: bool | None = Query(default=None, description="是否启用"),
    page: int = Query(default=1, ge=1, description="页码"),
    page_size: int = Query(default=20, ge=1, le=100, description="每页条数"),
    db: AsyncSession = Depends(get_db),
) -> EnergyAlertRuleListApiResponse:
    items, total = await service.list_alert_rules(
        db,
        energy_type=energy_type,
        alert_level=alert_level,
        is_enabled=is_enabled,
        page=page,
        page_size=page_size,
    )
    return EnergyAlertRuleListApiResponse(
        data=[
            EnergyAlertRuleResponse(
                id=str(i.id),
                rule_name=i.rule_name,
                rule_description=i.rule_description,
                energy_type=i.energy_type,
                monitor_metric=i.monitor_metric,
                threshold_type=i.threshold_type,
                threshold_value=float(i.threshold_value),
                unit=i.unit,
                alert_level=i.alert_level,
                notify_method=i.notify_method,
                notify_users=i.notify_users,
                notify_frequency=i.notify_frequency,
                effective_time=i.effective_time,
                custom_time_start=i.custom_time_start,
                custom_time_end=i.custom_time_end,
                is_enabled=i.is_enabled,
                created_at=i.created_at,
                updated_at=i.updated_at,
            )
            for i in items
        ],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@alert_router.get("/{rule_id}", summary="查询单个预警规则", response_model=EnergyAlertRuleApiResponse)
async def get_alert_rule(
    rule_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:alert-rule:read")),
    db: AsyncSession = Depends(get_db),
) -> EnergyAlertRuleApiResponse:
    obj = await service.get_alert_rule(db, rule_id)
    return EnergyAlertRuleApiResponse(
        data=EnergyAlertRuleResponse(
            id=str(obj.id),
            rule_name=obj.rule_name,
            rule_description=obj.rule_description,
            energy_type=obj.energy_type,
            monitor_metric=obj.monitor_metric,
            threshold_type=obj.threshold_type,
            threshold_value=float(obj.threshold_value),
            unit=obj.unit,
            alert_level=obj.alert_level,
            notify_method=obj.notify_method,
            notify_users=obj.notify_users,
            notify_frequency=obj.notify_frequency,
            effective_time=obj.effective_time,
            custom_time_start=obj.custom_time_start,
            custom_time_end=obj.custom_time_end,
            is_enabled=obj.is_enabled,
            created_at=obj.created_at,
            updated_at=obj.updated_at,
        )
    )


@alert_router.put("/{rule_id}", summary="修改预警规则", response_model=EnergyAlertRuleApiResponse)
async def update_alert_rule(
    rule_id: UUID,
    data: EnergyAlertRuleUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:alert-rule:update")),
    db: AsyncSession = Depends(get_db),
) -> EnergyAlertRuleApiResponse:
    obj = await service.update_alert_rule(db, rule_id, data)
    await db.commit()
    return EnergyAlertRuleApiResponse(
        data=EnergyAlertRuleResponse(
            id=str(obj.id),
            rule_name=obj.rule_name,
            rule_description=obj.rule_description,
            energy_type=obj.energy_type,
            monitor_metric=obj.monitor_metric,
            threshold_type=obj.threshold_type,
            threshold_value=float(obj.threshold_value),
            unit=obj.unit,
            alert_level=obj.alert_level,
            notify_method=obj.notify_method,
            notify_users=obj.notify_users,
            notify_frequency=obj.notify_frequency,
            effective_time=obj.effective_time,
            custom_time_start=obj.custom_time_start,
            custom_time_end=obj.custom_time_end,
            is_enabled=obj.is_enabled,
            created_at=obj.created_at,
            updated_at=obj.updated_at,
        )
    )


@alert_router.delete("/{rule_id}", summary="删除预警规则")
async def delete_alert_rule(
    rule_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:alert-rule:delete")),
    db: AsyncSession = Depends(get_db),
) -> EnergyDeleteResponse:
    await service.delete_alert_rule(db, rule_id)
    await db.commit()
    return EnergyDeleteResponse()


# ── 预警记录 ──


@alert_record_router.get("", summary="查询预警记录列表", response_model=EnergyAlertRecordListApiResponse)
async def list_alert_records(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:alert-record:read")),
    energy_type: str | None = Query(default=None, description="能源类型"),
    alert_level: str | None = Query(default=None, description="预警等级"),
    status: str | None = Query(default=None, description="处理状态"),
    start_time: str | None = Query(default=None, description="开始时间(ISO格式)"),
    end_time: str | None = Query(default=None, description="结束时间(ISO格式)"),
    page: int = Query(default=1, ge=1, description="页码"),
    page_size: int = Query(default=20, ge=1, le=100, description="每页条数"),
    db: AsyncSession = Depends(get_db),
) -> EnergyAlertRecordListApiResponse:
    items, total = await service.list_alert_records(
        db,
        energy_type=energy_type,
        alert_level=alert_level,
        status=status,
        start_time=datetime.fromisoformat(start_time) if start_time else None,
        end_time=datetime.fromisoformat(end_time) if end_time else None,
        page=page,
        page_size=page_size,
    )
    return EnergyAlertRecordListApiResponse(
        data=[
            EnergyAlertRecordResponse(
                id=str(i.id),
                rule_id=str(i.rule_id) if i.rule_id else "",
                device_config_id=str(i.device_config_id) if i.device_config_id else None,
                energy_type=i.energy_type,
                alert_level=i.alert_level,
                trigger_value=float(i.trigger_value),
                threshold_value=float(i.threshold_value),
                unit=i.unit,
                alert_time=i.alert_time,
                status=i.status,
                processed_by=i.processed_by,
                processed_at=i.processed_at,
                process_note=i.process_note,
                created_at=i.created_at,
            )
            for i in items
        ],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@alert_record_router.put("/{record_id}/process", summary="处理预警记录", response_model=EnergyAlertRecordApiResponse)
async def process_alert_record(
    record_id: UUID,
    request: AlertRecordProcessRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:alert-record:update")),
    db: AsyncSession = Depends(get_db),
) -> EnergyAlertRecordApiResponse:
    obj = await service.process_alert_record(db, record_id, request)
    await db.commit()
    return EnergyAlertRecordApiResponse(
        data=EnergyAlertRecordResponse(
            id=str(obj.id),
            rule_id=str(obj.rule_id) if obj.rule_id else "",
            device_config_id=str(obj.device_config_id) if obj.device_config_id else None,
            energy_type=obj.energy_type,
            alert_level=obj.alert_level,
            trigger_value=float(obj.trigger_value),
            threshold_value=float(obj.threshold_value),
            unit=obj.unit,
            alert_time=obj.alert_time,
            status=obj.status,
            processed_by=obj.processed_by,
            processed_at=obj.processed_at,
            process_note=obj.process_note,
            created_at=obj.created_at,
        ),
        message="处理完成",
    )


@alert_record_router.delete("/{record_id}", summary="删除预警记录")
async def delete_alert_record(
    record_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:alert-record:update")),
    db: AsyncSession = Depends(get_db),
) -> EnergyDeleteResponse:
    await service.delete_alert_record(db, record_id)
    await db.commit()
    return EnergyDeleteResponse()


router.include_router(device_router, prefix="/devices")
router.include_router(data_router, prefix="/data")
router.include_router(collect_router, prefix="/collect")
router.include_router(alert_router, prefix="/alerts/rules")
router.include_router(alert_record_router, prefix="/alerts/records")

# ── 车间管理 ──


@workshop_router.post("", summary="新增车间", response_model=EnergyWorkshopApiResponse)
async def create_workshop(
    data: EnergyWorkshopCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:workshop:create")),
    db: AsyncSession = Depends(get_db),
) -> EnergyWorkshopApiResponse:
    obj = await service.create_workshop(db, data)
    await db.commit()
    return EnergyWorkshopApiResponse(
        data=EnergyWorkshopResponse(
            id=str(obj.id),
            code=obj.code,
            name=obj.name,
            category=obj.category,
            parent_id=str(obj.parent_id) if obj.parent_id else None,
            sort_order=obj.sort_order,
            is_active=obj.is_active,
            excluded_energy_types=list(obj.excluded_energy_types),
            created_at=obj.created_at,
            updated_at=obj.updated_at,
        )
    )


@workshop_router.get("", summary="查询车间列表", response_model=EnergyWorkshopListApiResponse)
async def list_workshops(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:workshop:read")),
    category: str | None = Query(default=None, description="分类"),
    is_active: bool | None = Query(default=None, description="是否启用"),
    production_only: bool = Query(default=False, description="仅生产车间（AI 能耗分析用），按名字白名单过滤"),
    page: int = Query(default=1, ge=1, description="页码"),
    page_size: int = Query(default=100, ge=1, le=500, description="每页条数"),
    db: AsyncSession = Depends(get_db),
) -> EnergyWorkshopListApiResponse:
    items, total = await service.list_workshops(
        db,
        category=category,
        is_active=is_active,
        production_only=production_only,
        page=page,
        page_size=page_size,
    )
    return EnergyWorkshopListApiResponse(
        data=[
            EnergyWorkshopResponse(
                id=str(i.id),
                code=i.code,
                name=i.name,
                category=i.category,
                parent_id=str(i.parent_id) if i.parent_id else None,
                sort_order=i.sort_order,
                is_active=i.is_active,
                excluded_energy_types=list(i.excluded_energy_types),
                created_at=i.created_at,
                updated_at=i.updated_at,
            )
            for i in items
        ],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@workshop_router.get("/{workshop_id}", summary="查询单个车间", response_model=EnergyWorkshopApiResponse)
async def get_workshop(
    workshop_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:workshop:read")),
    db: AsyncSession = Depends(get_db),
) -> EnergyWorkshopApiResponse:
    obj = await service.get_workshop(db, workshop_id)
    return EnergyWorkshopApiResponse(
        data=EnergyWorkshopResponse(
            id=str(obj.id),
            code=obj.code,
            name=obj.name,
            category=obj.category,
            parent_id=str(obj.parent_id) if obj.parent_id else None,
            sort_order=obj.sort_order,
            is_active=obj.is_active,
            excluded_energy_types=list(obj.excluded_energy_types),
            created_at=obj.created_at,
            updated_at=obj.updated_at,
        )
    )


@workshop_router.put("/{workshop_id}", summary="修改车间", response_model=EnergyWorkshopApiResponse)
async def update_workshop(
    workshop_id: UUID,
    data: EnergyWorkshopUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:workshop:update")),
    db: AsyncSession = Depends(get_db),
) -> EnergyWorkshopApiResponse:
    obj = await service.update_workshop(db, workshop_id, data)
    await db.commit()
    return EnergyWorkshopApiResponse(
        data=EnergyWorkshopResponse(
            id=str(obj.id),
            code=obj.code,
            name=obj.name,
            category=obj.category,
            parent_id=str(obj.parent_id) if obj.parent_id else None,
            sort_order=obj.sort_order,
            is_active=obj.is_active,
            excluded_energy_types=list(obj.excluded_energy_types),
            created_at=obj.created_at,
            updated_at=obj.updated_at,
        )
    )


@workshop_router.delete("/{workshop_id}", summary="删除车间")
async def delete_workshop(
    workshop_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:workshop:delete")),
    db: AsyncSession = Depends(get_db),
) -> EnergyDeleteResponse:
    await service.delete_workshop(db, workshop_id)
    await db.commit()
    return EnergyDeleteResponse()


# ── 月度记录 ──


@monthly_router.post("", summary="新增月度记录")
async def create_monthly_record(
    data: EnergyMonthlyRecordCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:monthly-record:create")),
    db: AsyncSession = Depends(get_db),
) -> EnergyMonthlyRecordApiResponse:
    obj = await service.create_monthly_record(db, data)
    await db.commit()
    return EnergyMonthlyRecordApiResponse(
        data=EnergyMonthlyRecordResponse(
            id=str(obj.id),
            workshop_id=str(obj.workshop_id),
            energy_type=obj.energy_type,
            record_date=obj.record_date,
            date_range_end=obj.date_range_end,
            value=obj.value,
            unit=obj.unit,
            source=obj.source,
            remark=obj.remark,
            created_at=obj.created_at,
            updated_at=obj.updated_at,
        )
    )


@monthly_router.post("/batch", summary="批量新增月度记录")
async def batch_create_monthly_records(
    data: EnergyMonthlyRecordBatchCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:monthly-record:create")),
    db: AsyncSession = Depends(get_db),
) -> EnergyMonthlyBatchCreateApiResponse:
    objs = await service.batch_create_monthly_records(db, data.records)
    await db.commit()
    result = [
        EnergyMonthlyRecordResponse(
            id=str(o.id),
            workshop_id=str(o.workshop_id),
            energy_type=o.energy_type,
            record_date=o.record_date,
            date_range_end=o.date_range_end,
            value=o.value,
            unit=o.unit,
            source=o.source,
            remark=o.remark,
            created_at=o.created_at,
            updated_at=o.updated_at,
        )
        for o in objs
    ]
    return EnergyMonthlyBatchCreateApiResponse(data={"created": len(result), "records": result})


@monthly_router.get("", summary="查询月度记录列表")
async def list_monthly_records(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:monthly-record:read")),
    workshop_id: UUID | None = Query(default=None, description="车间ID"),
    energy_type: str | None = Query(default=None, description="能源类型"),
    start_date: str | None = Query(default=None, description="开始日期(YYYY-MM-DD)"),
    end_date: str | None = Query(default=None, description="结束日期(YYYY-MM-DD)"),
    page: int = Query(default=1, ge=1, description="页码"),
    page_size: int = Query(default=100, ge=1, le=500, description="每页条数"),
    db: AsyncSession = Depends(get_db),
) -> EnergyMonthlyRecordListApiResponse:
    from datetime import date as date_type

    start = date_type.fromisoformat(start_date) if start_date else None
    end = date_type.fromisoformat(end_date) if end_date else None

    items, total = await service.list_monthly_records(
        db,
        workshop_id=workshop_id,
        energy_type=energy_type,
        start_date=start,
        end_date=end,
        page=page,
        page_size=page_size,
    )
    return EnergyMonthlyRecordListApiResponse(
        data=[
            EnergyMonthlyRecordResponse(
                id=str(i.id),
                workshop_id=str(i.workshop_id),
                workshop_name=getattr(i, "workshop_name", None),
                energy_type=i.energy_type,
                record_date=i.record_date,
                date_range_end=i.date_range_end,
                value=i.value,
                unit=i.unit,
                source=i.source,
                remark=i.remark,
                created_at=i.created_at,
                updated_at=i.updated_at,
            )
            for i in items
        ],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@monthly_router.get("/summary", summary="月度记录汇总", response_model=MonthlySummaryApiResponse)
async def get_monthly_summary(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:monthly-record:read")),
    workshop_id: UUID | None = Query(default=None, description="车间ID"),
    energy_type: str | None = Query(default=None, description="能源类型"),
    start_date: str | None = Query(default=None, description="开始日期(YYYY-MM-DD)"),
    end_date: str | None = Query(default=None, description="结束日期(YYYY-MM-DD)"),
    db: AsyncSession = Depends(get_db),
) -> MonthlySummaryApiResponse:
    from datetime import date as date_type

    start = date_type.fromisoformat(start_date) if start_date else None
    end = date_type.fromisoformat(end_date) if end_date else None

    summary = await service.get_monthly_summary(
        db,
        workshop_id=workshop_id,
        energy_type=energy_type,
        start_date=start,
        end_date=end,
    )
    summary_data = {k: MonthlySummaryItem(**v) if isinstance(v, dict) else v for k, v in summary.items()}
    return MonthlySummaryApiResponse(data={k: v.model_dump() for k, v in summary_data.items()})


@monthly_router.get("/{record_id}", summary="查询单个月度记录", response_model=EnergyMonthlyRecordApiResponse)
async def get_monthly_record(
    record_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:monthly-record:read")),
    db: AsyncSession = Depends(get_db),
) -> EnergyMonthlyRecordApiResponse:
    obj = await service.get_monthly_record(db, record_id)
    return EnergyMonthlyRecordApiResponse(
        data=EnergyMonthlyRecordResponse(
            id=str(obj.id),
            workshop_id=str(obj.workshop_id),
            energy_type=obj.energy_type,
            record_date=obj.record_date,
            date_range_end=obj.date_range_end,
            value=obj.value,
            unit=obj.unit,
            source=obj.source,
            remark=obj.remark,
            created_at=obj.created_at,
            updated_at=obj.updated_at,
        )
    )


@monthly_router.delete("/{record_id}", summary="删除月度记录")
async def delete_monthly_record(
    record_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:monthly-record:delete")),
    db: AsyncSession = Depends(get_db),
) -> EnergyDeleteResponse:
    await service.delete_monthly_record(db, record_id)
    return EnergyDeleteResponse()


# 注册新的路由
router.include_router(workshop_router, prefix="/workshops", tags=["车间管理"])


# ── 飞书导入 ──


_MONTHLY_FEISHU_IMPORT_JOB = "energy.monthly-import-feishu"


@monthly_router.post(
    "/import/feishu",
    status_code=202,
    response_model=AsyncJobAcceptedResponse,
    summary="从飞书表格导入能耗数据（异步任务）",
)
async def import_from_feishu(
    data: FeishuEnergyImportRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:monthly-record:create")),
) -> AsyncJobAcceptedResponse:
    """提交飞书表格月度能耗导入后台任务（轮询 GET /monthly/import-jobs/{job_id}）"""
    req_data = data.model_copy()

    async def _run(_job_id: UUID) -> dict[str, Any]:
        from app.modules.energy.feishu_import import FeishuEnergyImporter

        async with async_session_factory() as job_db:
            importer = FeishuEnergyImporter()
            result = await importer.import_from_spreadsheet(
                job_db,
                spreadsheet_token=req_data.spreadsheet_token,
                sheet_id=req_data.sheet_id,
                source=req_data.source,
                dry_run=req_data.dry_run,
            )
            return FeishuEnergyImportResponse(
                workshops_created=result.workshops_created,
                workshops_existing=result.workshops_existing,
                records_created=result.records_created,
                records_updated=result.records_updated,
                records_skipped=result.records_skipped,
                errors=result.errors,
            ).model_dump()

    job_id = await submit_job(_MONTHLY_FEISHU_IMPORT_JOB, _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@monthly_router.get(
    "/import-jobs/{job_id}",
    response_model=FeishuImportJobStateApiResponse,
    summary="查询飞书表格月度能耗导入任务状态",
)
async def get_monthly_feishu_import_job(
    job_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:monthly-record:create")),
    db: AsyncSession = Depends(get_db),
) -> FeishuImportJobStateApiResponse:
    try:
        parsed_id = UUID(job_id)
    except ValueError as exc:
        raise NotFoundException("导入任务") from exc

    job = await JobRepository(db).get(parsed_id)
    if job is None or job.name != _MONTHLY_FEISHU_IMPORT_JOB:
        raise NotFoundException("导入任务")

    return FeishuImportJobStateApiResponse(
        data=FeishuImportJobState.model_validate(
            {
                "job_id": str(job.id),
                "status": job.state,
                "result": job.result,
                "error": job.error,
            }
        )
    )


router.include_router(monthly_router, prefix="/monthly", tags=["月度记录"])


# ── 飞书多维表格同步 ──


@router.post("/sync/bitable", summary="从飞书多维表格同步数据")
async def sync_from_bitable(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:sync:create")),
) -> SyncJobApiResponse:
    job_id = sync_job_store.create()

    async def _run() -> None:
        from app.modules.energy.bitable_sync import EnergyBitableSync

        async with async_session_factory() as db:
            try:
                sync_service = EnergyBitableSync()
                result = await sync_service.sync_all(db)
                sync_job_store.complete(job_id, result)
            except Exception as e:
                logger.exception("sync_from_bitable failed", extra={"biz_module": "energy", "job_id": job_id})
                sync_job_store.fail(job_id, str(e))

    await submit_job("energy.sync-bitable", lambda _job_id: _run())
    return SyncJobApiResponse(data=SyncJobStatus(job_id=job_id, status="running"))


@router.post("/sync/bitable/workshops", summary="从飞书多维表格同步车间数据")
async def sync_workshops_from_bitable(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:sync:create")),
) -> SyncJobApiResponse:
    job_id = sync_job_store.create()

    async def _run() -> None:
        from app.modules.energy.bitable_sync import EnergyBitableSync

        async with async_session_factory() as db:
            try:
                sync_service = EnergyBitableSync()
                result = await sync_service.sync_workshops(db)
                sync_job_store.complete(job_id, result)
            except Exception as e:
                logger.exception("sync_workshops_from_bitable failed", extra={"biz_module": "energy", "job_id": job_id})
                sync_job_store.fail(job_id, str(e))

    await submit_job("energy.sync-workshops", lambda _job_id: _run())
    return SyncJobApiResponse(data=SyncJobStatus(job_id=job_id, status="running"))


@router.post("/sync/bitable/monthly", summary="从飞书多维表格同步月度记录")
async def sync_monthly_from_bitable(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:sync:create")),
) -> SyncJobApiResponse:
    job_id = sync_job_store.create()

    async def _run() -> None:
        from app.modules.energy.bitable_sync import EnergyBitableSync

        async with async_session_factory() as db:
            try:
                sync_service = EnergyBitableSync()
                result = await sync_service.sync_monthly_records(db)
                sync_job_store.complete(job_id, result)
            except Exception as e:
                logger.exception("sync_monthly_from_bitable failed", extra={"biz_module": "energy", "job_id": job_id})
                sync_job_store.fail(job_id, str(e))

    await submit_job("energy.sync-monthly", lambda _job_id: _run())
    return SyncJobApiResponse(data=SyncJobStatus(job_id=job_id, status="running"))


@router.post("/sync/bitable/cross-import", summary="从飞书多维表格交叉表导入数据")
async def cross_import_from_bitable(
    body: BitableCrossImportRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:sync:create")),
) -> SyncJobApiResponse:
    job_id = sync_job_store.create()

    async def _run() -> None:
        from app.modules.energy.bitable_cross_import import EnergyBitableCrossImport

        async with async_session_factory() as db:
            try:
                importer = EnergyBitableCrossImport()
                if body.year:
                    result = await importer.import_year(db, body.year)
                elif body.month:
                    result = await importer.import_month(db, body.month)
                else:
                    sync_job_store.fail(job_id, "请提供 year 或 month 参数")
                    return
                sync_job_store.complete(job_id, result)
            except Exception as e:
                logger.exception("cross_import_from_bitable failed", extra={"biz_module": "energy", "job_id": job_id})
                sync_job_store.fail(job_id, str(e))

    await submit_job("energy.cross-import", lambda _job_id: _run())
    return SyncJobApiResponse(data=SyncJobStatus(job_id=job_id, status="running"))


@router.post("/sync/bitable/daily-import", summary="从飞书表格导入每日数据并检查预警")
async def daily_import_from_bitable(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:sync:create")),
) -> SyncJobApiResponse:
    job_id = sync_job_store.create()

    async def _run() -> None:
        from sqlalchemy import distinct, select

        from app.modules.energy.bitable_daily_import import EnergyBitableDailyImport
        from app.modules.energy.models import EnergyDailyData

        async with async_session_factory() as db:
            try:
                importer = EnergyBitableDailyImport()
                result = await importer.import_all_tables(db)

                dates_result = await db.execute(
                    select(distinct(EnergyDailyData.date))
                    .where(EnergyDailyData.is_alert, EnergyDailyData.alert_record_id.is_(None))
                    .order_by(EnergyDailyData.date.desc())
                )
                dates_to_check = [str(d) for d in dates_result.scalars().all()]

                total_alerts = 0
                for date_str in dates_to_check:
                    check_date = date.fromisoformat(date_str)
                    alert_records = await importer.check_alerts(db, check_date)
                    total_alerts += len(alert_records)

                result["auto_check_alerts"] = total_alerts
                sync_job_store.complete(job_id, result)
            except Exception as e:
                logger.exception("daily_import_from_bitable failed", extra={"biz_module": "energy", "job_id": job_id})
                sync_job_store.fail(job_id, str(e))

    await submit_job("energy.daily-import", lambda _job_id: _run())
    return SyncJobApiResponse(data=SyncJobStatus(job_id=job_id, status="running"))


@router.get("/jobs/{job_id}", summary="查询异步任务状态")
async def get_job_status(
    job_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:job:read")),
) -> SyncJobApiResponse:
    job = sync_job_store.get(job_id)
    if job is None:
        raise NotFoundException("job", job_id)
    result = SyncJobResult.model_validate(job.result) if job.result is not None else None
    return SyncJobApiResponse(data=SyncJobStatus(job_id=job.job_id, status=job.status, result=result, error=job.error))


# ── 单耗目标 ──────────────────────────────────────────────────────────────


@router.post("/targets", summary="创建单耗目标")
async def create_target(
    body: UnitConsumptionTargetCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:target:create")),
    db: AsyncSession = Depends(get_db),
) -> UnitConsumptionTargetApiResponse:
    target = await service.create_target(
        db,
        workshop_id=UUID(body.workshop_id),
        target_month=body.target_month,
        target_unit_consumption=body.target_unit_consumption,
    )
    return UnitConsumptionTargetApiResponse(
        data=UnitConsumptionTargetResponse(
            id=str(target.id),
            workshop_id=str(target.workshop_id),
            target_month=target.target_month.strftime("%Y-%m"),
            target_unit_consumption=float(target.target_unit_consumption),
            created_at=target.created_at,
        )
    )


@router.get("/targets/{workshop_id}/{target_month}", summary="查询单耗目标")
async def get_target(
    workshop_id: UUID,
    target_month: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:target:read")),
    db: AsyncSession = Depends(get_db),
) -> UnitConsumptionTargetApiResponse:
    target = await service.get_target(db, workshop_id, target_month)
    if not target:
        raise NotFoundException("单耗目标", f"{workshop_id}-{target_month}")
    return UnitConsumptionTargetApiResponse(
        data=UnitConsumptionTargetResponse(
            id=str(target.id),
            workshop_id=str(target.workshop_id),
            target_month=target.target_month.strftime("%Y-%m"),
            target_unit_consumption=float(target.target_unit_consumption),
            created_at=target.created_at,
        )
    )


@router.put("/targets/{target_id}", summary="更新单耗目标")
async def update_target(
    target_id: UUID,
    body: UnitConsumptionTargetUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:target:update")),
    db: AsyncSession = Depends(get_db),
) -> UnitConsumptionTargetApiResponse:
    target = await service.update_target(db, target_id, body.target_unit_consumption)
    return UnitConsumptionTargetApiResponse(
        data=UnitConsumptionTargetResponse(
            id=str(target.id),
            workshop_id=str(target.workshop_id),
            target_month=target.target_month.strftime("%Y-%m"),
            target_unit_consumption=float(target.target_unit_consumption),
            created_at=target.created_at,
        )
    )


@router.post(
    "/ai-analysis-v2",
    response_model=AsyncJobAcceptedResponse,
    summary="提交 AI 能耗分析任务 V2（支持多产品和单耗）",
)
async def ai_analysis_v2(
    body: AIAnalysisRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:analysis:create")),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobAcceptedResponse:
    """提交 AI 能耗分析后台任务（含 AI 建议生成 >5s）；轮询 GET /ai-analysis-v2/jobs/{job_id}。"""
    from uuid import UUID

    workshop_id = UUID(body.workshop_id)
    analysis_month = body.analysis_month
    production_items = body.production_items
    include_ai_suggestion = body.include_ai_suggestion

    # 提交前同步校验「车间范围 / 折算总产量 >0」：用户输入问题必须立刻 400，
    # 不能藏进后台任务变成一句「任务失败」。prepare 只读，且不会触发 LLM。
    await service.prepare_ai_analysis_data(db, workshop_id, analysis_month, production_items)

    async def _run(_job: str) -> dict[str, Any]:
        async with async_session_factory() as job_db:
            return await service.analyze_energy_v2(
                job_db,
                workshop_id=workshop_id,
                analysis_month=analysis_month,
                production_items=production_items,
                include_ai_suggestion=include_ai_suggestion,
            )

    job_id = start_job(_energy_ai_job_store, "energy-ai-analysis", _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=job_id))


@router.get(
    "/ai-analysis-v2/jobs/{job_id}",
    response_model=EnergyAiJobStateApiResponse,
    summary="查询 AI 能耗分析任务状态",
)
async def get_ai_analysis_job_status(
    job_id: str,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("energy:job:read")),
) -> EnergyAiJobStateApiResponse:
    state = get_job_state_or_404(_energy_ai_job_store, job_id)
    return EnergyAiJobStateApiResponse(data=EnergyAiJobState.model_validate(state.model_dump()))
