"""Product sync config API routes.

同步类动作（推送/拉取/双向同步/预览）会逐页驱动飞书分页并按条读写记录，超过
HTTP 请求 5 秒预算，因此全部走 `app/core/jobs.py` 的异步任务 + 轮询端点
（`backend/AGENTS.md`「异步任务」）。
"""

import json
import logging
import uuid
from collections.abc import Awaitable, Callable
from typing import Any, Literal, cast

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory, get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import BadRequestException, NotFoundException
from app.core.job_models import JOB_DONE, JOB_FAILED, BackgroundJob
from app.core.job_repository import JobRepository
from app.core.jobs import submit_job
from app.modules.production.product.output_schemas import (
    PreviewPullResponse,
    PreviewPushResponse,
    UndoSyncResponse,
)
from app.modules.production.product.sync_config_models import ProductSyncConfig
from app.modules.production.product.sync_config_schemas import (
    BidirectionalSyncResult,
    ProductSyncConfigCreate,
    ProductSyncConfigResponse,
    ProductSyncConfigUpdate,
    SyncJobState,
    SyncJobStateApiResponse,
    SyncResult,
)
from app.modules.production.product.sync_config_service import ProductSyncConfigService
from app.shared.schemas import (
    AsyncJobAccepted,
    AsyncJobAcceptedResponse,
    DataResponse,
    MessageApiResponse,
)

logger = logging.getLogger(__name__)

router = APIRouter()

_JOB_PUSH = "production.product-sync.push"
_JOB_PULL = "production.product-sync.pull"
_JOB_SYNC = "production.product-sync.bidirectional"
_JOB_PREVIEW_PUSH = "production.product-sync.preview-push"
_JOB_PREVIEW_PULL = "production.product-sync.preview-pull"

_JobStatus = Literal["running", "done", "failed"]


async def _require_config(service: ProductSyncConfigService, product_id: uuid.UUID) -> ProductSyncConfig:
    config = await service.get_config(product_id)
    if not config:
        raise NotFoundException("同步配置", str(product_id))
    return config


async def _load_sync_job(db: AsyncSession, job_id: uuid.UUID, job_name: str) -> BackgroundJob:
    job = await JobRepository(db).get(job_id)
    if job is None or job.name != job_name:
        raise NotFoundException("同步任务", str(job_id))
    return job


def _job_status(value: str) -> _JobStatus:
    if value in ("running", "done", "failed"):
        return cast(_JobStatus, value)
    return "running"


def _build_job_state[T: BaseModel](job: BackgroundJob, model: type[T]) -> SyncJobState[T]:
    """把持久化任务行转成轮询端点的状态载荷（结果按目标模型校验）。"""
    result: T | None = None
    if job.state == JOB_DONE and isinstance(job.result, dict):
        raw = job.result.get("result")
        if isinstance(raw, dict):
            result = model.model_validate(raw)
    return SyncJobState[T](
        status=_job_status(job.state),
        result=result,
        error=job.error if job.state == JOB_FAILED else None,
    )


async def _guarded(
    action_label: str,
    product_id: uuid.UUID,
    action: Callable[[AsyncSession], Awaitable[dict[str, Any]]],
) -> dict[str, Any]:
    """在独立会话中执行同步动作；异常必记日志，业务可读原因原样透出给轮询方。"""
    try:
        async with async_session_factory() as session:
            return await action(session)
    except RuntimeError as exc:
        logger.exception(
            "%s失败",
            action_label,
            extra={"biz_module": "production", "product_id": str(product_id)},
        )
        raise RuntimeError(str(exc)) from exc
    except Exception as exc:
        logger.exception(
            "%s异常",
            action_label,
            extra={"biz_module": "production", "product_id": str(product_id)},
        )
        raise RuntimeError("同步失败，请稍后重试") from exc


@router.get("/product-sync-config/{product_id}", summary="获取产品同步配置")
async def get_sync_config(
    product_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:read")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ProductSyncConfigResponse]:
    service = ProductSyncConfigService(db)
    config = await _require_config(service, product_id)
    return DataResponse(data=ProductSyncConfigResponse.model_validate(config))


@router.post("/product-sync-config", summary="创建产品同步配置")
async def create_sync_config(
    data: ProductSyncConfigCreate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:create")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ProductSyncConfigResponse]:
    service = ProductSyncConfigService(db)
    existing = await service.get_config(data.product_id)
    if existing:
        raise BadRequestException("该产品已有同步配置，请使用更新接口")
    config = await service.create_config(data)
    return DataResponse(data=ProductSyncConfigResponse.model_validate(config))


@router.put("/product-sync-config/{config_id}", summary="更新产品同步配置")
async def update_sync_config(
    config_id: uuid.UUID,
    data: ProductSyncConfigUpdate,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[ProductSyncConfigResponse]:
    service = ProductSyncConfigService(db)
    config = await service.update_config(config_id, data)
    if not config:
        raise NotFoundException("同步配置", str(config_id))
    return DataResponse(data=ProductSyncConfigResponse.model_validate(config))


@router.delete("/product-sync-config/{config_id}", summary="删除产品同步配置")
async def delete_sync_config(
    config_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:delete")),
    db: AsyncSession = Depends(get_db),
) -> MessageApiResponse:
    service = ProductSyncConfigService(db)
    success = await service.delete_config(config_id)
    if not success:
        raise NotFoundException("同步配置", str(config_id))
    return MessageApiResponse(message="删除成功")


@router.post(
    "/product-sync-config/{product_id}/push",
    summary="推送到飞书（异步）",
    response_model=AsyncJobAcceptedResponse,
    status_code=202,
)
async def push_to_feishu(
    product_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:sync")),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobAcceptedResponse:
    await _require_config(ProductSyncConfigService(db), product_id)

    async def _run(_job_id: uuid.UUID) -> dict[str, Any]:
        async def _action(session: AsyncSession) -> dict[str, Any]:
            result = await ProductSyncConfigService(session).sync_push(product_id)
            return {"result": result.model_dump(mode="json")}

        return await _guarded("推送飞书", product_id, _action)

    job_id = await submit_job(_JOB_PUSH, _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.get(
    "/product-sync-config/{product_id}/push-jobs/{job_id}",
    summary="查询推送任务状态",
    response_model=SyncJobStateApiResponse[SyncResult],
)
async def get_push_job(
    product_id: uuid.UUID,
    job_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:read")),
    db: AsyncSession = Depends(get_db),
) -> SyncJobStateApiResponse[SyncResult]:
    job = await _load_sync_job(db, job_id, _JOB_PUSH)
    return SyncJobStateApiResponse[SyncResult](data=_build_job_state(job, SyncResult))


@router.post(
    "/product-sync-config/{product_id}/pull",
    summary="从飞书拉取（异步）",
    response_model=AsyncJobAcceptedResponse,
    status_code=202,
)
async def pull_from_feishu(
    product_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:sync")),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobAcceptedResponse:
    await _require_config(ProductSyncConfigService(db), product_id)

    async def _run(_job_id: uuid.UUID) -> dict[str, Any]:
        async def _action(session: AsyncSession) -> dict[str, Any]:
            result = await ProductSyncConfigService(session).sync_pull(product_id)
            return {"result": result.model_dump(mode="json")}

        return await _guarded("从飞书拉取", product_id, _action)

    job_id = await submit_job(_JOB_PULL, _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.get(
    "/product-sync-config/{product_id}/pull-jobs/{job_id}",
    summary="查询拉取任务状态",
    response_model=SyncJobStateApiResponse[SyncResult],
)
async def get_pull_job(
    product_id: uuid.UUID,
    job_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:read")),
    db: AsyncSession = Depends(get_db),
) -> SyncJobStateApiResponse[SyncResult]:
    job = await _load_sync_job(db, job_id, _JOB_PULL)
    return SyncJobStateApiResponse[SyncResult](data=_build_job_state(job, SyncResult))


@router.post(
    "/product-sync-config/{product_id}/sync",
    summary="双向同步（异步）",
    response_model=AsyncJobAcceptedResponse,
    status_code=202,
)
async def bidirectional_sync(
    product_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:sync")),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobAcceptedResponse:
    await _require_config(ProductSyncConfigService(db), product_id)

    async def _run(_job_id: uuid.UUID) -> dict[str, Any]:
        async def _action(session: AsyncSession) -> dict[str, Any]:
            raw = await ProductSyncConfigService(session).sync_bidirectional(product_id)
            if "error" in raw:
                raise RuntimeError(str(raw["error"]))
            result = BidirectionalSyncResult.model_validate(raw)
            return {"result": result.model_dump(mode="json")}

        return await _guarded("双向同步", product_id, _action)

    job_id = await submit_job(_JOB_SYNC, _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.get(
    "/product-sync-config/{product_id}/sync-jobs/{job_id}",
    summary="查询双向同步任务状态",
    response_model=SyncJobStateApiResponse[BidirectionalSyncResult],
)
async def get_bidirectional_sync_job(
    product_id: uuid.UUID,
    job_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:read")),
    db: AsyncSession = Depends(get_db),
) -> SyncJobStateApiResponse[BidirectionalSyncResult]:
    job = await _load_sync_job(db, job_id, _JOB_SYNC)
    return SyncJobStateApiResponse[BidirectionalSyncResult](data=_build_job_state(job, BidirectionalSyncResult))


async def _preview_runner(
    action_label: str,
    product_id: uuid.UUID,
    job_name: str,
    is_push: bool,
) -> uuid.UUID:
    """提交预览任务（推送/拉取共用同一套初始化与落盘逻辑）。"""
    from app.modules.production.product.feishu.sync import ProductSyncService

    async def _run(_job_id: uuid.UUID) -> dict[str, Any]:
        async def _action(session: AsyncSession) -> dict[str, Any]:
            config = await ProductSyncConfigService(session).get_config(product_id)
            if not config:
                raise RuntimeError("未找到同步配置")
            try:
                field_mapping = json.loads(config.field_mapping) if config.field_mapping else None
            except ValueError as exc:
                logger.exception(
                    "同步配置的字段映射不是合法 JSON",
                    extra={"biz_module": "production", "product_id": str(product_id)},
                )
                raise RuntimeError("同步配置的字段映射不是合法 JSON") from exc
            sync_service = ProductSyncService(session, config.app_token, config.table_id, field_mapping)
            preview: PreviewPushResponse | PreviewPullResponse
            if is_push:
                preview = await sync_service.preview_push(str(product_id))
            else:
                preview = await sync_service.preview_pull(str(product_id))
            return {"result": preview.model_dump(mode="json")}

        return await _guarded(action_label, product_id, _action)

    return await submit_job(job_name, _run)


@router.post(
    "/product-sync-config/{product_id}/preview-push",
    summary="预览推送操作（异步）",
    response_model=AsyncJobAcceptedResponse,
    status_code=202,
)
async def preview_push(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:read")),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobAcceptedResponse:
    """预览推送到飞书的操作，不实际执行"""
    await _require_config(ProductSyncConfigService(db), product_id)
    job_id = await _preview_runner("预览推送", product_id, _JOB_PREVIEW_PUSH, is_push=True)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.get(
    "/product-sync-config/{product_id}/preview-push-jobs/{job_id}",
    summary="查询预览推送任务状态",
    response_model=SyncJobStateApiResponse[PreviewPushResponse],
)
async def get_preview_push_job(
    product_id: uuid.UUID,
    job_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:read")),
    db: AsyncSession = Depends(get_db),
) -> SyncJobStateApiResponse[PreviewPushResponse]:
    job = await _load_sync_job(db, job_id, _JOB_PREVIEW_PUSH)
    return SyncJobStateApiResponse[PreviewPushResponse](data=_build_job_state(job, PreviewPushResponse))


@router.post(
    "/product-sync-config/{product_id}/preview-pull",
    summary="预览拉取操作（异步）",
    response_model=AsyncJobAcceptedResponse,
    status_code=202,
)
async def preview_pull(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:read")),
    db: AsyncSession = Depends(get_db),
) -> AsyncJobAcceptedResponse:
    """预览从飞书拉取的操作，不实际执行"""
    await _require_config(ProductSyncConfigService(db), product_id)
    job_id = await _preview_runner("预览拉取", product_id, _JOB_PREVIEW_PULL, is_push=False)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=str(job_id)))


@router.get(
    "/product-sync-config/{product_id}/preview-pull-jobs/{job_id}",
    summary="查询预览拉取任务状态",
    response_model=SyncJobStateApiResponse[PreviewPullResponse],
)
async def get_preview_pull_job(
    product_id: uuid.UUID,
    job_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:read")),
    db: AsyncSession = Depends(get_db),
) -> SyncJobStateApiResponse[PreviewPullResponse]:
    job = await _load_sync_job(db, job_id, _JOB_PREVIEW_PULL)
    return SyncJobStateApiResponse[PreviewPullResponse](data=_build_job_state(job, PreviewPullResponse))


@router.post("/product-sync-config/{product_id}/undo-last-sync", summary="撤销上次同步")
async def undo_last_sync(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("production:product-sync-config:update")),
    db: AsyncSession = Depends(get_db),
) -> DataResponse[UndoSyncResponse]:
    """撤销上次同步操作"""

    from app.modules.production.product.feishu.sync import SyncOperationLog

    # 获取最新操作日志
    log = await SyncOperationLog.get_latest_operation(db, str(product_id))
    if not log:
        raise NotFoundException("同步操作记录", str(product_id))

    operation_type = log["operation_type"]
    records = log["records"]

    if operation_type == "push":
        # 撤销推送：删除新增的飞书记录，恢复更新的记录
        # 这里简化处理，只记录日志，实际删除需要飞书删除权限
        return DataResponse(
            data=UndoSyncResponse(deleted=0),
            message=f"撤销推送操作已记录，共 {len(records)} 条记录需要处理",
        )

    # 撤销拉取：删除新增的平台记录，恢复更新的记录
    deleted = 0
    for record in records:
        if record.get("action") == "新增":
            # 软删除新增的记录
            await db.execute(
                text("""
                UPDATE production.product_outputs
                SET is_deleted = true
                WHERE product_id = :product_id
                AND batch_no = :batch_no
                AND is_deleted = false
                """),
                {
                    "product_id": str(product_id),
                    "batch_no": record["batch_no"],
                },
            )
            deleted += 1

    await db.commit()
    return DataResponse(data=UndoSyncResponse(deleted=deleted))
