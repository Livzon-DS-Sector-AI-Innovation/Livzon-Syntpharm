"""Safety API — scheduled_tasks endpoints."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import RequiredUser
from app.core.exceptions import NotFoundException
from app.core.response import build_response, paginated_response
from app.modules.safety.schemas import (
    CardPreviewApiResponse,
    CardPreviewRequest,
    CardPreviewResponse,
    DataSourceOption,
    DataSourceOptionListApiResponse,
    FeishuChatItem,
    FeishuChatListApiResponse,
    ScheduledTaskApiResponse,
    ScheduledTaskCreate,
    ScheduledTaskListApiResponse,
    ScheduledTaskLogApiResponse,
    ScheduledTaskLogListApiResponse,
    ScheduledTaskLogResponse,
    ScheduledTaskResponse,
    ScheduledTaskUpdate,
    ToggleScheduledTaskRequest,
)
from app.modules.safety.service import (
    ScheduledTaskService,
)

scheduled_tasks_router = APIRouter()


@scheduled_tasks_router.get(
    "/scheduled-tasks/data-source-options",
    response_model=DataSourceOptionListApiResponse,
    summary="获取可用数据来源选项",
)
async def get_data_source_options(current_user: RequiredUser) -> Any:
    """获取可用的数据来源列表（供前端下拉选择）"""
    options = ScheduledTaskService.get_data_source_options()
    return DataSourceOptionListApiResponse(data=[DataSourceOption.model_validate(o) for o in options])


@scheduled_tasks_router.post(
    "/scheduled-tasks/preview-card", response_model=CardPreviewApiResponse, summary="预览消息卡片"
)
async def preview_card(
    current_user: RequiredUser,
    data: CardPreviewRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """预览消息卡片渲染效果"""
    service = ScheduledTaskService(db)
    result = await service.preview_card(data)
    return CardPreviewApiResponse(data=CardPreviewResponse.model_validate(result))


@scheduled_tasks_router.get(
    "/scheduled-tasks/feishu-chats", response_model=FeishuChatListApiResponse, summary="获取飞书群聊列表"
)
async def get_feishu_chats(
    current_user: RequiredUser,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """获取可选的飞书群聊列表（从缓存或配置中读取）"""
    from app.shared.module_settings import get_setting

    chats: list[dict[str, Any]] = []
    equipment_chat_id = (await get_setting("equipment", "FEISHU_CHAT_ID", "", db=db)).strip()
    safety_chat_id = (await get_setting("safety", "FEISHU_CHAT_ID", "", db=db)).strip()
    if equipment_chat_id:
        chats.append(
            {
                "chat_id": equipment_chat_id,
                "name": "设备管理群",
            }
        )
    if safety_chat_id:
        chats.append(
            {
                "chat_id": safety_chat_id,
                "name": "安全模块功能测试群",
            }
        )
    return FeishuChatListApiResponse(data=[FeishuChatItem.model_validate(c) for c in chats])


@scheduled_tasks_router.get("/scheduled-tasks", response_model=ScheduledTaskListApiResponse, summary="获取定时任务列表")
async def get_scheduled_tasks(
    current_user: RequiredUser,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    is_enabled: bool | None = None,
    search: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """获取定时任务列表（分页）"""
    service = ScheduledTaskService(db)
    skip = (page - 1) * page_size
    items, total = await service.get_tasks(skip, page_size, is_enabled, search)
    return paginated_response(
        data=[ScheduledTaskResponse.model_validate(t) for t in items],
        page=page,
        page_size=page_size,
        total=total,
    )


@scheduled_tasks_router.post("/scheduled-tasks", response_model=ScheduledTaskApiResponse, summary="创建定时任务")
async def create_scheduled_task(
    current_user: RequiredUser,
    data: ScheduledTaskCreate,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """创建新的定时任务"""
    service = ScheduledTaskService(db)
    task = await service.create_task(data)
    await db.commit()
    return build_response(data=ScheduledTaskResponse.model_validate(task))


@scheduled_tasks_router.get(
    "/scheduled-tasks/{task_id}", response_model=ScheduledTaskApiResponse, summary="获取定时任务详情"
)
async def get_scheduled_task(
    current_user: RequiredUser,
    task_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """获取单个定时任务详情"""
    service = ScheduledTaskService(db)
    task = await service.get_task(task_id)
    if not task:
        raise NotFoundException(resource="定时任务")
    return build_response(data=ScheduledTaskResponse.model_validate(task))


@scheduled_tasks_router.put(
    "/scheduled-tasks/{task_id}", response_model=ScheduledTaskApiResponse, summary="更新定时任务"
)
async def update_scheduled_task(
    current_user: RequiredUser,
    task_id: uuid.UUID,
    data: ScheduledTaskUpdate,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """更新定时任务配置"""
    service = ScheduledTaskService(db)
    task = await service.update_task(task_id, data)
    if not task:
        raise NotFoundException(resource="定时任务")
    await db.commit()
    return build_response(data=ScheduledTaskResponse.model_validate(task))


@scheduled_tasks_router.delete(
    "/scheduled-tasks/{task_id}", response_model=ScheduledTaskApiResponse, summary="删除定时任务"
)
async def delete_scheduled_task(
    current_user: RequiredUser,
    task_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """删除定时任务（软删除）"""
    service = ScheduledTaskService(db)
    ok = await service.delete_task(task_id)
    if not ok:
        raise NotFoundException(resource="定时任务")
    await db.commit()
    return build_response(message="删除成功")


@scheduled_tasks_router.post(
    "/scheduled-tasks/{task_id}/toggle", response_model=ScheduledTaskApiResponse, summary="启用/禁用定时任务"
)
async def toggle_scheduled_task(
    current_user: RequiredUser,
    task_id: uuid.UUID,
    data: ToggleScheduledTaskRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """切换定时任务的启用/禁用状态"""
    service = ScheduledTaskService(db)
    task = await service.toggle_task(task_id, data.enabled)
    if not task:
        raise NotFoundException(resource="定时任务")
    await db.commit()
    return build_response(data=ScheduledTaskResponse.model_validate(task))


@scheduled_tasks_router.post(
    "/scheduled-tasks/{task_id}/run", response_model=ScheduledTaskLogApiResponse, summary="手动执行定时任务"
)
async def run_scheduled_task_now(
    current_user: RequiredUser,
    task_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """立即手动执行一次定时任务"""
    service = ScheduledTaskService(db)
    log = await service.run_task_now(task_id)
    if not log:
        raise NotFoundException(resource="定时任务")
    await db.commit()
    return ScheduledTaskLogApiResponse(data=ScheduledTaskLogResponse.model_validate(log))


@scheduled_tasks_router.get(
    "/scheduled-tasks/{task_id}/logs", response_model=ScheduledTaskLogListApiResponse, summary="获取定时任务执行日志"
)
async def get_scheduled_task_logs(
    current_user: RequiredUser,
    task_id: uuid.UUID,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """获取定时任务的执行日志列表"""
    service = ScheduledTaskService(db)
    skip = (page - 1) * page_size
    logs, total = await service.get_logs(task_id, skip, page_size)
    return paginated_response(
        data=[ScheduledTaskLogResponse.model_validate(log) for log in logs],
        page=page,
        page_size=page_size,
        total=total,
    )
