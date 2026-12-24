"""HTTP API for HR offboarding workflow (24 endpoints under /api/v1/hr/offboarding)."""

from __future__ import annotations

from io import BytesIO
from typing import Any
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory, get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.job_store import start_job
from app.core.response import build_response, paginated_response
from app.modules.hr.job_store import hr_job_store
from app.modules.hr.offboarding_schemas import (
    OffboardingAfterActionApiResponse,
    OffboardingAfterActionResponse,
    OffboardingAfterActionUpdate,
    OffboardingAlertResponse,
    OffboardingBoardApiResponse,
    OffboardingCertificateApiResponse,
    OffboardingCertificateGenerateRequest,
    OffboardingCertificateListApiResponse,
    OffboardingCertificateResponse,
    OffboardingCertificateVoidRequest,
    OffboardingClearancePatch,
    OffboardingCloseRequest,
    OffboardingDraftCreate,
    OffboardingFeishuHealthApiResponse,
    OffboardingFlowDetailApiResponse,
    OffboardingFlowListApiResponse,
    OffboardingPersonInfoUpdate,
    OffboardingReconciliationActionApiResponse,
    OffboardingReconciliationBackfillRequest,
    OffboardingReconciliationIgnoreRequest,
    OffboardingReconciliationItemResponse,
    OffboardingReconciliationListApiResponse,
    OffboardingRemindApiResponse,
    OffboardingRemindRequest,
    OffboardingTodoListApiResponse,
)
from app.modules.hr.offboarding_service import OffboardingService
from app.shared.schemas import AsyncJobAccepted, AsyncJobAcceptedResponse

router = APIRouter(prefix="/offboarding", tags=["HR 离职流程"])

_DOCX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def get_offboarding_service(session: AsyncSession = Depends(get_db)) -> OffboardingService:
    return OffboardingService(session)


@router.get("/flows", response_model=OffboardingFlowListApiResponse, summary="离职流程列表")
async def list_offboarding_flows(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:read")),
    status: str | None = Query(None, description="流程状态筛选"),
    keyword: str | None = Query(None, description="姓名 / 编号 / 部门 / 岗位关键词"),
    department_level1: str | None = Query(None, description="一级部门筛选"),
    leave_category: str | None = Query(None, description="离职类别筛选"),
    only_stuck: bool = Query(False, description="仅看卡点流程"),
    include_archived: bool = Query(True, description="是否包含已归档"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    items, total = await service.list_flows(
        status=status,
        keyword=keyword,
        department_level1=department_level1,
        leave_category=leave_category,
        only_stuck=only_stuck,
        include_archived=include_archived,
        page=page,
        page_size=page_size,
    )
    return paginated_response(
        data=[item.model_dump(mode="json") for item in items],
        page=page,
        page_size=page_size,
        total=total,
    )


@router.post("/flows/draft", response_model=OffboardingFlowDetailApiResponse, summary="创建我的离职草稿")
async def create_offboarding_draft(
    payload: OffboardingDraftCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:self")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    detail = await service.create_draft(
        payload,
        current_user_id=current_user.id,
        current_open_id=current_user.feishu_open_id,
        current_user_name=current_user.name,
    )
    return build_response(data=detail.model_dump(mode="json"), message="离职草稿已创建")


@router.get("/my-flows", response_model=OffboardingFlowListApiResponse, summary="我的离职流程列表")
async def list_my_offboarding_flows(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:self")),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    open_id = (current_user.feishu_open_id or "").strip()
    if not open_id:
        return paginated_response(data=[], page=page, page_size=page_size, total=0)
    items, total = await service.list_flows(
        applicant_open_id=open_id,
        include_archived=True,
        page=page,
        page_size=page_size,
    )
    return paginated_response(
        data=[item.model_dump(mode="json") for item in items],
        page=page,
        page_size=page_size,
        total=total,
    )


@router.get("/my-flows/{flow_id}", response_model=OffboardingFlowDetailApiResponse, summary="我的离职流程详情")
async def get_my_offboarding_flow(
    flow_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:self")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    detail = await service.get_my_flow_detail(flow_id, current_user.feishu_open_id)
    return build_response(data=detail.model_dump(mode="json"))


@router.get("/flows/{flow_id}", response_model=OffboardingFlowDetailApiResponse, summary="离职流程详情")
async def get_offboarding_flow(
    flow_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:read")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    detail = await service.get_flow_detail(flow_id)
    return build_response(data=detail.model_dump(mode="json"))


@router.post("/flows/{flow_id}/sync", response_model=OffboardingFlowDetailApiResponse, summary="同步单条飞书审批")
async def sync_single_offboarding_flow(
    flow_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    detail = await service.sync_single_flow(flow_id)
    return build_response(data=detail.model_dump(mode="json"), message="同步完成")


@router.post("/sync", response_model=AsyncJobAcceptedResponse, status_code=202, summary="手动触发批量增量同步")
async def trigger_offboarding_sync(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> AsyncJobAcceptedResponse:
    await service.ensure_enabled()

    async def _run(_job_id: str) -> dict[str, Any]:
        async with async_session_factory() as job_db:
            return await OffboardingService(job_db).run_incremental_sync(lookback_days=7)

    job_id = start_job(hr_job_store, "hr-offboarding-sync", _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=job_id))


@router.patch("/flows/{flow_id}/person-info", response_model=OffboardingFlowDetailApiResponse, summary="补录人员信息")
async def update_offboarding_person_info(
    flow_id: UUID,
    payload: OffboardingPersonInfoUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    detail = await service.update_person_info(flow_id, payload, operator_id=current_user.id)
    return build_response(data=detail.model_dump(mode="json"), message="人员信息已更新")


@router.patch("/clearance/{item_id}", response_model=OffboardingFlowDetailApiResponse, summary="更新物资清退节点")
async def patch_offboarding_clearance(
    item_id: UUID,
    payload: OffboardingClearancePatch,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:clearance")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    detail = await service.patch_clearance(
        item_id,
        payload,
        operator_id=current_user.id,
        operator_name=current_user.name,
    )
    return build_response(data=detail.model_dump(mode="json"), message="清退节点已更新")


@router.post(
    "/clearance/{item_id}/disable-erp-account",
    response_model=OffboardingFlowDetailApiResponse,
    summary="一键停用 ERP 账号",
)
async def disable_offboarding_erp_account(
    item_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:clearance")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    detail = await service.disable_erp_account(
        item_id,
        operator_id=current_user.id,
        operator_name=current_user.name,
    )
    return build_response(data=detail.model_dump(mode="json"), message="ERP 账号停用已执行")


@router.post("/flows/{flow_id}/close", response_model=OffboardingFlowDetailApiResponse, summary="办结离职流程")
async def close_offboarding_flow(
    flow_id: UUID,
    payload: OffboardingCloseRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    detail = await service.close_flow(flow_id, payload, operator_id=current_user.id)
    return build_response(data=detail.model_dump(mode="json"), message="离职流程已办结并回写台账")


@router.post("/flows/{flow_id}/archive", response_model=OffboardingFlowDetailApiResponse, summary="归档离职流程")
async def archive_offboarding_flow(
    flow_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    detail = await service.archive_flow(flow_id, operator_id=current_user.id)
    return build_response(data=detail.model_dump(mode="json"), message="离职流程已归档")


@router.post(
    "/flows/{flow_id}/certificate",
    response_model=OffboardingCertificateListApiResponse,
    summary="生成/重开离职证明",
)
async def generate_offboarding_certificate(
    flow_id: UUID,
    payload: OffboardingCertificateGenerateRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:certificate")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    certs = await service.generate_certificate(flow_id, payload, operator_id=current_user.id)
    data = [OffboardingCertificateResponse.model_validate(c).model_dump(mode="json") for c in certs]
    return build_response(data=data, message="离职证明已生成")


@router.post(
    "/certificates/{cert_id}/void",
    response_model=OffboardingCertificateApiResponse,
    summary="作废离职证明版本",
)
async def void_offboarding_certificate(
    cert_id: UUID,
    payload: OffboardingCertificateVoidRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:certificate")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    cert = await service.void_certificate(cert_id, payload, operator_id=current_user.id)
    return build_response(
        data=OffboardingCertificateResponse.model_validate(cert).model_dump(mode="json"),
        message="离职证明已作废",
    )


@router.get("/certificates/{cert_id}/download", summary="下载离职证明 Word")
async def download_offboarding_certificate(
    cert_id: UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:certificate")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> StreamingResponse:
    file_name, data = await service.download_certificate(cert_id)
    encoded = quote(file_name)
    return StreamingResponse(
        BytesIO(data),
        media_type=_DOCX_MEDIA_TYPE,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{encoded}"},
    )


@router.patch(
    "/after-actions/{action_id}",
    response_model=OffboardingAfterActionApiResponse,
    summary="更新离职后待办",
)
async def update_offboarding_after_action(
    action_id: UUID,
    payload: OffboardingAfterActionUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:action")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    data = await service.update_after_action(action_id, payload, operator_id=current_user.id)
    return build_response(
        data=OffboardingAfterActionResponse.model_validate(data).model_dump(mode="json"),
        message="待办已更新",
    )


@router.get("/board", response_model=OffboardingBoardApiResponse, summary="离职卡点看板")
async def get_offboarding_board(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:read")),
    department_level1: str | None = Query(None, description="按一级部门下钻"),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    board = await service.get_board(department_level1=department_level1)
    return build_response(data=board.model_dump(mode="json"))


@router.get("/reconciliation", response_model=OffboardingReconciliationListApiResponse, summary="对账异常列表")
async def list_offboarding_reconciliation(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:read")),
    status: str | None = Query(None, description="pending / resolved / ignored"),
    anomaly_type: str | None = Query(None, description="missing_in_platform / unmapped_node / status_conflict"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    items, total = await service.list_reconciliation(
        status=status,
        anomaly_type=anomaly_type,
        page=page,
        page_size=page_size,
    )
    data = [OffboardingReconciliationItemResponse.model_validate(i).model_dump(mode="json") for i in items]
    return paginated_response(data=data, page=page, page_size=page_size, total=total)


@router.post(
    "/reconciliation/run",
    response_model=AsyncJobAcceptedResponse,
    status_code=202,
    summary="手动触发对账核查",
)
async def run_offboarding_reconciliation(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> AsyncJobAcceptedResponse:
    await service.ensure_enabled()

    async def _run(_job_id: str) -> dict[str, Any]:
        async with async_session_factory() as job_db:
            return await OffboardingService(job_db).run_reconciliation(days=30)

    job_id = start_job(hr_job_store, "hr-offboarding-reconcile", _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=job_id))


@router.post(
    "/reconciliation/{item_id}/backfill",
    response_model=OffboardingReconciliationActionApiResponse,
    summary="对账异常一键补建台账",
)
async def backfill_offboarding_reconciliation(
    item_id: UUID,
    payload: OffboardingReconciliationBackfillRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    item = await service.backfill_reconciliation_item(item_id, payload, operator_id=current_user.id)
    return build_response(
        data={
            "item": OffboardingReconciliationItemResponse.model_validate(item).model_dump(mode="json"),
            "flow_id": str(item.flow_id) if item.flow_id else None,
            "departure_record_id": str(item.departure_record_id) if item.departure_record_id else None,
        },
        message="已补建离职流程与台账",
    )


@router.post(
    "/reconciliation/{item_id}/ignore",
    response_model=OffboardingReconciliationActionApiResponse,
    summary="忽略对账异常",
)
async def ignore_offboarding_reconciliation(
    item_id: UUID,
    payload: OffboardingReconciliationIgnoreRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    item = await service.ignore_reconciliation_item(item_id, payload, operator_id=current_user.id)
    return build_response(
        data={
            "item": OffboardingReconciliationItemResponse.model_validate(item).model_dump(mode="json"),
            "flow_id": str(item.flow_id) if item.flow_id else None,
            "departure_record_id": str(item.departure_record_id) if item.departure_record_id else None,
        },
        message="已标记忽略",
    )


@router.get("/todos", response_model=OffboardingTodoListApiResponse, summary="我的离职待办")
async def list_offboarding_todos(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:self")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    data = await service.list_my_todos(current_user.feishu_open_id)
    return build_response(data=data.model_dump(mode="json"))


@router.post("/alerts/remind", response_model=OffboardingRemindApiResponse, summary="手动发送催办")
async def send_offboarding_remind(
    payload: OffboardingRemindRequest,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:offboarding:manage")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    sent, failed, alerts = await service.manual_remind(payload)
    return build_response(
        data={
            "sent_count": sent,
            "failed_count": failed,
            "alerts": [OffboardingAlertResponse.model_validate(a).model_dump(mode="json") for a in alerts],
        },
        message=f"催办处理完成：成功 {sent}，失败 {failed}",
    )


@router.get("/feishu-health", response_model=OffboardingFeishuHealthApiResponse, summary="飞书离职审批连通性检查")
async def get_offboarding_feishu_health(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("hr:system-settings:read")),
    service: OffboardingService = Depends(get_offboarding_service),
) -> Any:
    health = await service.feishu_health()
    return build_response(data=health.model_dump(mode="json"))
