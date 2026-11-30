"""HTTP API for 离职流程接入平台（需求文档-人事-002）。"""

from __future__ import annotations

from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import AppException
from app.core.response import build_response, paginated_response
from app.modules.hr.offboarding_certificate_generator import resolve_certificate_file
from app.modules.hr.offboarding_schemas import (
    OffboardingAfterActionUpdate,
    OffboardingBackfillCreate,
    OffboardingBoardApiResponse,
    OffboardingCertificateCreate,
    OffboardingCertificateListApiResponse,
    OffboardingCertificateVoid,
    OffboardingClearanceUpdate,
    OffboardingFlowDetailApiResponse,
    OffboardingFlowListApiResponse,
    OffboardingMessageApiResponse,
    OffboardingPersonInfoUpdate,
    OffboardingReconciliationApiResponse,
    OffboardingRemindCreate,
    OffboardingSyncApiResponse,
    OffboardingTodoApiResponse,
)
from app.modules.hr.offboarding_service import OffboardingService, load_offboarding_config
from app.modules.hr.offboarding_sync import (
    collect_reconciliation,
    send_manual_reminder,
    sync_instance_code,
)

router = APIRouter(prefix="/offboarding", tags=["HR 离职流程"])


def get_service(session: AsyncSession = Depends(get_db)) -> OffboardingService:
    return OffboardingService(session)


async def _ensure_enabled() -> None:
    config = await load_offboarding_config()
    if not config.enabled:
        raise AppException(status_code=503, message="离职流程功能已关闭（hr.offboarding.enabled=false）")


@router.get("/flows", response_model=OffboardingFlowListApiResponse, summary="离职流程列表")
async def list_flows(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:read")),
    keyword: str | None = Query(None, description="姓名 / 流程号 / 部门 / 岗位"),
    department: str | None = Query(None, description="一级或二级部门"),
    status: str | None = Query(None, description="流程状态"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    service: OffboardingService = Depends(get_service),
) -> Any:
    await _ensure_enabled()
    items, total = await service.list_flows(
        keyword=keyword,
        department=department,
        status=status,
        page=page,
        page_size=page_size,
    )
    return paginated_response(
        data=[item.model_dump(mode="json") for item in items],
        page=page,
        page_size=page_size,
        total=total,
    )


@router.get("/flows/{flow_id}", response_model=OffboardingFlowDetailApiResponse, summary="离职流程详情")
async def get_flow_detail(
    flow_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:read")),
    service: OffboardingService = Depends(get_service),
) -> Any:
    await _ensure_enabled()
    detail = await service.get_detail(flow_id)
    return build_response(data=detail.model_dump(mode="json"))


@router.post("/flows/{flow_id}/sync", response_model=OffboardingSyncApiResponse, summary="强制刷新单条流程")
async def sync_flow(
    flow_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
    service: OffboardingService = Depends(get_service),
) -> Any:
    await _ensure_enabled()
    detail = await service.get_detail(flow_id)
    if not detail.feishu_instance_code:
        raise AppException(status_code=409, message="该流程没有飞书实例号，无法同步")
    flow = await sync_instance_code(detail.feishu_instance_code)
    data = {
        "flow_id": str(flow.id),
        "status": flow.status,
        "nodes": 0,
        "clearance_items": 0,
        "message": "已刷新",
    }
    refreshed = await service.get_detail(flow.id)
    data["nodes"] = len(refreshed.nodes)
    data["clearance_items"] = len(refreshed.clearance_items)
    return build_response(data=data, message="流程已刷新")


@router.post("/flows/{flow_id}/close", response_model=OffboardingSyncApiResponse, summary="办结并回写台账")
async def close_flow(
    flow_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
    service: OffboardingService = Depends(get_service),
) -> Any:
    await _ensure_enabled()
    flow = await service.close_flow(flow_id, user_id=current_user.id)
    await service.session.commit()
    data = {
        "flow_id": str(flow.id),
        "status": flow.status,
        "nodes": 0,
        "clearance_items": 0,
        "message": "已办结",
    }
    return build_response(data=data, message="离职流程已办结")


@router.post("/flows/{flow_id}/archive", response_model=OffboardingMessageApiResponse, summary="归档流程")
async def archive_flow(
    flow_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
    service: OffboardingService = Depends(get_service),
) -> Any:
    await _ensure_enabled()
    flow = await service.archive_flow(flow_id, user_id=current_user.id)
    return build_response(data={"flow_id": str(flow.id), "status": flow.status}, message="流程已归档")


@router.patch(
    "/flows/{flow_id}/person-info",
    response_model=OffboardingFlowDetailApiResponse,
    summary="补录人员与办结前置信息",
)
async def update_person_info(
    flow_id: UUID,
    payload: OffboardingPersonInfoUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
    service: OffboardingService = Depends(get_service),
) -> Any:
    await _ensure_enabled()
    await service.update_person_info(flow_id, payload, user_id=current_user.id)
    detail = await service.get_detail(flow_id)
    return build_response(data=detail.model_dump(mode="json"), message="人员信息已保存")


@router.get("/board", response_model=OffboardingBoardApiResponse, summary="卡点看板")
async def get_board(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:read")),
    department: str | None = Query(None, description="按一级/二级部门下钻"),
    service: OffboardingService = Depends(get_service),
) -> Any:
    await _ensure_enabled()
    board = await service.board(department=department)
    return build_response(data=board.model_dump(mode="json"))


@router.get(
    "/reconciliation",
    response_model=OffboardingReconciliationApiResponse,
    summary="待核对清单（飞书已通过、平台无记录）",
)
async def get_reconciliation(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:read")),
) -> Any:
    await _ensure_enabled()
    items = await collect_reconciliation()
    return build_response(data=[item.model_dump(mode="json") for item in items])


@router.post(
    "/reconciliation/backfill",
    response_model=OffboardingFlowDetailApiResponse,
    summary="一键补建流程与台账来源标记",
)
async def backfill(
    payload: OffboardingBackfillCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
    service: OffboardingService = Depends(get_service),
) -> Any:
    await _ensure_enabled()
    flow = await sync_instance_code(payload.instance_code, source="manual_backfill")
    overrides = payload.model_dump(
        exclude_unset=True,
        exclude_none=True,
        exclude={"instance_code"},
    )
    if overrides:
        from app.modules.hr.offboarding_schemas import OffboardingPersonInfoUpdate

        allowed = {
            key: value
            for key, value in overrides.items()
            if key in OffboardingPersonInfoUpdate.model_fields
        }
        if allowed:
            await service.update_person_info(flow.id, OffboardingPersonInfoUpdate(**allowed), user_id=current_user.id)
        snapshot_keys = (
            "position",
            "department_level1",
            "department_level2",
            "hire_date",
            "leave_category",
            "leave_reason",
        )
        for key in snapshot_keys:
            if key in overrides:
                setattr(flow, key, overrides[key])
        await service.repo.save(flow)
    detail = await service.get_detail(flow.id)
    return build_response(data=detail.model_dump(mode="json"), message="已补建流程")


@router.get("/todos", response_model=OffboardingTodoApiResponse, summary="我的离职相关待办")
async def get_todos(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:read")),
    service: OffboardingService = Depends(get_service),
) -> Any:
    await _ensure_enabled()
    open_id = current_user.feishu_open_id or ""
    groups = await service.todos(open_id)
    return build_response(data=[group.model_dump(mode="json") for group in groups])


@router.patch(
    "/clearance/{item_id}",
    response_model=OffboardingFlowDetailApiResponse,
    summary="办理清退节点（串行校验）",
)
async def update_clearance(
    item_id: UUID,
    payload: OffboardingClearanceUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:clearance")),
    service: OffboardingService = Depends(get_service),
) -> Any:
    await _ensure_enabled()
    _item, flow = await service.update_clearance(
        item_id,
        action=payload.action,
        signer_name=payload.signer_name,
        sign_method=payload.sign_method,
        account_disabled_at=payload.account_disabled_at,
        related_systems=payload.related_systems,
        remark=payload.remark,
        user_id=current_user.id,
    )
    detail = await service.get_detail(flow.id)
    return build_response(data=detail.model_dump(mode="json"), message="清退状态已更新")


@router.post(
    "/flows/{flow_id}/certificate",
    response_model=OffboardingCertificateListApiResponse,
    summary="生成离职证明（重开生成新版本并作废旧版）",
)
async def create_certificate(
    flow_id: UUID,
    payload: OffboardingCertificateCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:certificate")),
    service: OffboardingService = Depends(get_service),
) -> Any:
    await _ensure_enabled()
    await service.create_certificate(flow_id, reason=payload.reason, user_id=current_user.id)
    certificates = await service.repo.list_certificates(flow_id)
    data = [
        {
            "id": str(cert.id),
            "version": cert.version,
            "is_current": cert.is_current,
            "reason": cert.reason,
            "file_name": cert.file_name,
            "generated_at": cert.generated_at.isoformat() if cert.generated_at else None,
            "voided_at": cert.voided_at.isoformat() if cert.voided_at else None,
            "void_reason": cert.void_reason,
        }
        for cert in certificates
    ]
    return build_response(data=data, message="离职证明已生成")


@router.post(
    "/certificates/{cert_id}/void",
    response_model=OffboardingMessageApiResponse,
    summary="作废旧版离职证明",
)
async def void_certificate(
    cert_id: UUID,
    payload: OffboardingCertificateVoid,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:certificate")),
    service: OffboardingService = Depends(get_service),
) -> Any:
    await _ensure_enabled()
    cert = await service.void_certificate(cert_id, reason=payload.reason, user_id=current_user.id)
    return build_response(
        data={"certificate_id": str(cert.id), "is_current": cert.is_current},
        message="离职证明已作废",
    )


@router.get("/certificates/{cert_id}/download", summary="下载离职证明 docx")
async def download_certificate(
    cert_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:certificate")),
    service: OffboardingService = Depends(get_service),
) -> FileResponse:
    await _ensure_enabled()
    cert = await service.repo.get_certificate(cert_id)
    if cert is None:
        raise AppException(status_code=404, message="离职证明不存在")
    path: Path = resolve_certificate_file(cert.file_path)
    if not path.exists():
        raise AppException(status_code=404, message="离职证明文件已丢失，请重新生成")
    return FileResponse(
        path,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        filename=cert.file_name,
    )


@router.patch(
    "/after-actions/{action_id}",
    response_model=OffboardingMessageApiResponse,
    summary="更新离职后待办",
)
async def update_after_action(
    action_id: UUID,
    payload: OffboardingAfterActionUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:action")),
    service: OffboardingService = Depends(get_service),
) -> Any:
    await _ensure_enabled()
    action = await service.update_after_action(
        action_id,
        status=payload.status,
        owner_name=payload.owner_name,
        owner_open_id=payload.owner_open_id,
        evidence_file_token=payload.evidence_file_token,
        remark=payload.remark,
        user_id=current_user.id,
    )
    return build_response(
        data={"action_id": str(action.id), "status": action.status},
        message="待办已更新",
    )


@router.post("/alerts/remind", response_model=OffboardingMessageApiResponse, summary="手动催办")
async def remind(
    payload: OffboardingRemindCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
) -> Any:
    await _ensure_enabled()
    result = await send_manual_reminder(
        flow_id=payload.flow_id,
        node_scope=payload.node_scope,
        node_seq=payload.node_seq,
        force=payload.force,
    )
    return build_response(data=result, message="催办已发送" if result.get("sent") else "催办已存在，未重复发送")
