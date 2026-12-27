"""Safety API — hazards endpoints."""

import logging
import os
import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, Query, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.core.database import async_session_factory, get_db
from app.core.deps import RequiredUser
from app.core.exceptions import BadRequestException, NotFoundException
from app.core.image_utils import compress_image
from app.core.jobs import submit_job, submit_job_safe
from app.core.response import build_response
from app.core.storage import is_enabled as minio_enabled
from app.core.storage import upload_object
from app.modules.safety.schemas.hazards import (
    DepartmentLeaderApiResponse,
    DepartmentLeaderResponse,
    DepartmentSafetyOfficerApiResponse,
    DepartmentSafetyOfficerResponse,
    HazardAiRunApiResponse,
    HazardAiRunData,
    HazardApiResponse,
    HazardCategoryApiResponse,
    HazardCategoryCreate,
    HazardCategoryListApiResponse,
    HazardCategoryResponse,
    HazardCategoryUpdate,
    HazardDiagnoseApiResponse,
    HazardListApiResponse,
    HazardRectificationNotifyApiResponse,
    HazardRectificationNotifyData,
    HazardReportCreate,
    HazardReportUpdate,
    HazardStatsApiResponse,
    HazardStatsResponse,
    HazardVerifyNotifyApiResponse,
    HazardVerifyNotifyData,
    RectificationReplyRequest,
    VerifyLevelRequest,
)
from app.modules.safety.service import (
    HazardService,
)
from app.modules.safety.service.hazard import (
    _send_rectification_notification,
    _send_verify_notification,
)
from app.modules.safety.service.hazard_person import (
    to_hazard_response,
    to_hazard_responses,
)
from app.platform.permission.deps import PermissionContext, require_permission

logger = logging.getLogger(__name__)

hazards_router = APIRouter()


@hazards_router.get("/hazards", response_model=HazardListApiResponse, summary="获取隐患列表")
async def get(
    current_user: RequiredUser,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    status: str | None = None,
    rectification_status: str | None = None,
    hazard_type: str | None = None,
    hazard_level: str | None = None,
    hazard_category: str | None = None,
    inspection_category: str | None = None,
    department: str | None = None,
    keyword: str | None = None,
    person_match: str | None = Query(
        None,
        pattern="^(pending)$",
        description='人员绑定状态筛选："pending" 仅返回待匹配（有姓名、未绑定系统用户）',
    ),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """获取隐患列表"""
    service = HazardService(db)
    skip = (page - 1) * page_size
    items, total = await service.get_hazards(
        skip,
        page_size,
        status,
        rectification_status,
        hazard_type,
        hazard_level,
        hazard_category,
        inspection_category,
        department,
        keyword,
        person_match,
    )
    return HazardListApiResponse(
        data=await to_hazard_responses(db, items),
        meta={"page": page, "page_size": page_size, "total": total},
    )


@hazards_router.get("/hazards/stats", response_model=HazardStatsApiResponse, summary="获取隐患统计数据")
async def handler(
    current_user: RequiredUser,
    db: AsyncSession = Depends(get_db),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """获取隐患全局统计数据（不受分页/筛选影响，用于统计药丸展示）。"""
    service = HazardService(db)
    stats = await service.get_hazard_stats()
    return HazardStatsApiResponse(data=HazardStatsResponse(**stats))


@hazards_router.get(  # type: ignore[no-redef]
    "/hazards/department-leader", response_model=DepartmentLeaderApiResponse, summary="查询部门负责人"
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    department_name: str = Query(..., min_length=1, description="部门名称"),
    db: AsyncSession = Depends(get_db),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """根据部门名称查询部门负责人姓名。

    优先精确匹配，找不到时自动模糊匹配。
    数据来源：identity.departments 和 identity.users（每日同步自飞书）。
    """
    from app.modules.safety.feishu import IdentityResolver

    resolver = IdentityResolver(db)
    person = await resolver.resolve_department_leader(department_name)
    if person is None:
        raise NotFoundException(resource=f"部门 '{department_name}' 的负责人")
    return DepartmentLeaderApiResponse(
        data=DepartmentLeaderResponse(
            department=person.department or department_name,
            leader_name=person.name,
            leader_id=person.id or None,
        )
    )


@hazards_router.get(  # type: ignore[no-redef]
    "/hazards/department-safety-officer",
    response_model=DepartmentSafetyOfficerApiResponse,
    summary="查询部门分管安全员",
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    department_name: str = Query(..., min_length=1, description="部门名称"),
    db: AsyncSession = Depends(get_db),
) -> Any:  # noqa: F821  # type: ignore[name-defined]
    """根据部门名称查询分管安全员姓名。

    数据来源：DEPARTMENT_CONFIG（人工维护），仅返回已配置安全员的部门。
    未配置安全员的部门返回 404。
    """
    from app.modules.safety.feishu import IdentityResolver

    resolver = IdentityResolver(db)
    person = await resolver.resolve_safety_officer(department_name)
    if person is None:
        raise NotFoundException(resource=f"部门 '{department_name}' 的安全员")
    return DepartmentSafetyOfficerApiResponse(
        data=DepartmentSafetyOfficerResponse(
            department=person.department or department_name,
            safety_officer_name=person.name,
            safety_officer_id=person.id or None,
        )
    )


@hazards_router.get(  # type: ignore[no-redef]
    "/hazards/{hazard_id}", response_model=HazardApiResponse, summary="获取隐患详情"
)
async def handler(  # noqa: F811
    current_user: RequiredUser, hazard_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """获取隐患详情"""
    service = HazardService(db)
    item = await service.get_hazard(hazard_id)
    if not item:
        raise NotFoundException(resource="隐患")
    return HazardApiResponse(data=await to_hazard_response(db, item))


@hazards_router.get(
    "/hazard-categories",
    response_model=HazardCategoryListApiResponse,
    summary="获取隐患类别字典（内置 7 类 + 用户新增）",
)
async def get_hazard_categories(current_user: RequiredUser, db: AsyncSession = Depends(get_db)) -> Any:
    """隐患登记下拉用的类别清单：内置类别与字典表增量合并去重"""
    service = HazardService(db)
    data = await service.list_hazard_categories()
    return HazardCategoryListApiResponse(data=[HazardCategoryResponse(**item) for item in data])


@hazards_router.post(
    "/hazard-categories",
    response_model=HazardCategoryApiResponse,
    summary="新增隐患类别（全公司共享）",
)
async def post_hazard_category(
    current_user: RequiredUser,
    data: HazardCategoryCreate,
    db: AsyncSession = Depends(get_db),
    # 全局权限开关关闭时中间件不拦截，这里显式校验，保证只有类别管理员能写
    ctx: PermissionContext = Depends(require_permission("safety:hazard-category:manage")),
) -> Any:
    """新增隐患类别：重名直接返回已有记录（幂等），软删除记录自动恢复"""
    service = HazardService(db)
    try:
        item = await service.create_hazard_category(data.name)
    except ValueError as exc:
        raise BadRequestException(message=str(exc)) from exc
    await db.commit()
    return HazardCategoryApiResponse(data=HazardCategoryResponse(**item))


@hazards_router.put(
    "/hazard-categories/{category_id}",
    response_model=HazardCategoryApiResponse,
    summary="修改隐患类别名称（全公司共享）",
)
async def put_hazard_category(
    current_user: RequiredUser,
    category_id: uuid.UUID,
    data: HazardCategoryUpdate,
    db: AsyncSession = Depends(get_db),
    ctx: PermissionContext = Depends(require_permission("safety:hazard-category:manage")),
) -> Any:
    """类别改名：同步刷新历史台账里的旧名称；内置类别不允许改名"""
    service = HazardService(db)
    try:
        item = await service.update_hazard_category(category_id, data.name)
    except ValueError as exc:
        raise BadRequestException(message=str(exc)) from exc
    except LookupError as exc:
        raise NotFoundException(resource="隐患类别") from exc
    await db.commit()
    return HazardCategoryApiResponse(data=HazardCategoryResponse(**item))


@hazards_router.delete(
    "/hazard-categories/{category_id}",
    response_model=HazardCategoryApiResponse,
    summary="删除隐患类别（软删除，全公司共享）",
)
async def delete_hazard_category(
    current_user: RequiredUser,
    category_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    ctx: PermissionContext = Depends(require_permission("safety:hazard-category:manage")),
) -> Any:
    """删除类别：软删除，历史台账保留原类别名；内置 7 类不可删"""
    service = HazardService(db)
    try:
        item = await service.delete_hazard_category(category_id)
    except LookupError as exc:
        raise NotFoundException(resource="隐患类别") from exc
    await db.commit()
    return HazardCategoryApiResponse(data=HazardCategoryResponse(**item))


@hazards_router.post("/hazards", response_model=HazardApiResponse, summary="创建隐患")
async def post(current_user: RequiredUser, data: HazardReportCreate, db: AsyncSession = Depends(get_db)) -> Any:
    """创建隐患（AI 识别不在此处执行——调用方应在图片上传完成后通过
    POST /hazards/{id}/ai/run/1 手动触发，与 Bitable 同步流程对齐）。"""
    service = HazardService(db)
    item = await service.create_hazard(data, auto_run_ai=False)
    await db.commit()
    return HazardApiResponse(data=await to_hazard_response(db, item))


@hazards_router.put(  # type: ignore[no-redef]
    "/hazards/{hazard_id}", response_model=HazardApiResponse, summary="更新隐患"
)
async def handler(  # noqa: F811
    current_user: RequiredUser, hazard_id: uuid.UUID, data: HazardReportUpdate, db: AsyncSession = Depends(get_db)
) -> Any:
    """更新隐患"""
    service = HazardService(db)
    item = await service.update_hazard(hazard_id, data)
    if not item:
        raise NotFoundException(resource="隐患")
    await db.commit()
    return HazardApiResponse(data=await to_hazard_response(db, item))


@hazards_router.post(  # type: ignore[no-redef]
    "/hazards/{hazard_id}/upload-photo",
    response_model=HazardApiResponse,
    summary="上传隐患图片",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, hazard_id: uuid.UUID, file: UploadFile, db: AsyncSession = Depends(get_db)
) -> Any:
    """上传隐患缺陷图片，追加到 defect_photos JSON 数组"""

    content = await file.read()
    # Pillow 解码/重编码是 CPU 密集同步操作，放线程池避免阻塞事件循环
    content, file_ext, content_type = await run_in_threadpool(compress_image, content, file.filename, file.content_type)
    # 时间戳仅到秒，同秒多图会互相覆盖，追加随机后缀保证对象名唯一
    safe_name = f"hazard_{hazard_id}_{int(datetime.now().timestamp())}_{uuid.uuid4().hex[:8]}{file_ext}"

    if minio_enabled():
        object_key = f"hazard/{safe_name}"
        # MinIO 客户端是同步阻塞调用，放线程池避免大图上传期间阻塞事件循环
        await run_in_threadpool(
            upload_object,
            "safety",
            object_key,
            content,
            len(content),
            content_type,
        )
        stored_path = object_key
    else:
        upload_dir = os.path.join("uploads", "safety", "hazard")
        os.makedirs(upload_dir, exist_ok=True)
        file_path = os.path.join(upload_dir, safe_name)
        with open(file_path, "wb") as f:
            f.write(content)
        # Store path relative to uploads/ to avoid double-prefix when serving
        # (serve_file joins with ./uploads/ → ./uploads/safety/hazard/file.jpg)
        stored_path = os.path.join("safety", "hazard", safe_name)

    service = HazardService(db)
    item = await service.upload_hazard_photo(hazard_id, file.filename or "unknown", stored_path)
    if not item:
        raise NotFoundException(resource="隐患")
    await db.commit()
    return HazardApiResponse(data=await to_hazard_response(db, item))


@hazards_router.post(  # type: ignore[no-redef]
    "/hazards/{hazard_id}/upload-rectification-photo",
    response_model=HazardApiResponse,
    summary="上传整改图片",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, hazard_id: uuid.UUID, file: UploadFile, db: AsyncSession = Depends(get_db)
) -> Any:
    """上传整改后图片，追加到 rectification_photos JSON 数组"""

    content = await file.read()
    # Pillow 解码/重编码是 CPU 密集同步操作，放线程池避免阻塞事件循环
    content, file_ext, content_type = await run_in_threadpool(compress_image, content, file.filename, file.content_type)
    # 时间戳仅到秒，同秒多图会互相覆盖，追加随机后缀保证对象名唯一
    safe_name = f"rectification_{hazard_id}_{int(datetime.now().timestamp())}_{uuid.uuid4().hex[:8]}{file_ext}"

    if minio_enabled():
        object_key = f"hazard/{safe_name}"
        # MinIO 客户端是同步阻塞调用，放线程池避免大图上传期间阻塞事件循环
        await run_in_threadpool(
            upload_object,
            "safety",
            object_key,
            content,
            len(content),
            content_type,
        )
        stored_path = object_key
    else:
        upload_dir = os.path.join("uploads", "safety", "hazard")
        os.makedirs(upload_dir, exist_ok=True)
        file_path = os.path.join(upload_dir, safe_name)
        with open(file_path, "wb") as f:
            f.write(content)
        # Store path relative to uploads/ to avoid double-prefix when serving
        stored_path = os.path.join("safety", "hazard", safe_name)

    service = HazardService(db)
    item = await service.upload_rectification_photo(hazard_id, stored_path)
    if not item:
        raise NotFoundException(resource="隐患")
    await db.commit()
    return HazardApiResponse(data=await to_hazard_response(db, item))


@hazards_router.post(  # type: ignore[no-redef]
    "/hazards/{hazard_id}/rectification/start",
    response_model=HazardApiResponse,
    summary="开始整改",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, hazard_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """开始整改"""
    service = HazardService(db)
    item = await service.start_rectification(hazard_id)
    if not item:
        raise BadRequestException(message="无法开始整改，当前状态不允许")
    await db.commit()
    return HazardApiResponse(data=await to_hazard_response(db, item))


@hazards_router.post(  # type: ignore[no-redef]
    "/hazards/{hazard_id}/rectification/reply",
    response_model=HazardApiResponse,
    summary="整改回复",
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    hazard_id: uuid.UUID,
    data: RectificationReplyRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """责任人提交整改回复（含纠正预防措施），rectification_status: in_progress → replied"""
    service = HazardService(db)
    item = await service.reply_rectification(
        hazard_id,
        reply_content=data.reply_content,
        rectification_photos=data.rectification_photos,
        corrective_preventive_measures=data.corrective_preventive_measures,
        rectification_reply=data.rectification_reply,
        actual_completion_date=data.actual_completion_date,
        capa_measures=data.capa_measures,
    )
    if not item:
        raise BadRequestException(message="无法回复，当前状态不允许")
    await db.commit()
    return HazardApiResponse(data=await to_hazard_response(db, item))


@hazards_router.post(  # type: ignore[no-redef]
    "/hazards/{hazard_id}/rectification/verify-level",
    response_model=HazardApiResponse,
    summary="三级复核",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, hazard_id: uuid.UUID, data: VerifyLevelRequest, db: AsyncSession = Depends(get_db)
) -> Any:
    """三级复核确认：1=一级(部门负责人), 2=二级(分管领导), 3=三级(隐患发现人)"""
    service = HazardService(db)
    user_id = current_user.id if current_user else None
    user_name = current_user.name if current_user else None
    item = await service.verify_level(
        hazard_id,
        level=data.level,
        action=data.action,
        opinion=data.opinion,
        user_id=user_id,
        user_name=user_name,
    )
    if not item:
        raise BadRequestException(message="无法复核，当前状态不允许")
    await db.commit()
    return HazardApiResponse(data=await to_hazard_response(db, item))


@hazards_router.post(  # type: ignore[no-redef]
    "/hazards/{hazard_id}/rectification/rework",
    response_model=HazardApiResponse,
    summary="重新整改",
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    hazard_id: uuid.UUID,
    data: RectificationReplyRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """复核驳回后重新整改，rejected → replied，重置所有复核级别"""
    service = HazardService(db)
    user_id = current_user.id if current_user else None
    user_name = current_user.name if current_user else None
    item = await service.rework_rectification(
        hazard_id,
        reply_content=data.reply_content,
        rectification_photos=data.rectification_photos,
        user_id=user_id,
        user_name=user_name,
        capa_measures=data.capa_measures,
    )
    if not item:
        raise BadRequestException(message="无法重新整改，当前状态不允许")
    await db.commit()
    return HazardApiResponse(data=await to_hazard_response(db, item))


@hazards_router.delete(  # type: ignore[no-redef]
    "/hazards/{hazard_id}", response_model=HazardApiResponse, summary="删除隐患"
)
async def handler(  # noqa: F811
    current_user: RequiredUser, hazard_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """删除隐患"""
    service = HazardService(db)
    result = await service.delete_hazard(hazard_id)
    if not result:
        raise NotFoundException(resource="隐患")
    await db.commit()
    return HazardApiResponse(code=200, message="删除成功", data=None)


@hazards_router.post(  # type: ignore[no-redef]
    "/hazards/{hazard_id}/ai/run/{script_number}",
    response_model=HazardAiRunApiResponse,
    summary="执行隐患AI工作流",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, hazard_id: uuid.UUID, script_number: int, db: AsyncSession = Depends(get_db)
) -> Any:
    """提交隐患AI工作流脚本（后台异步执行）。

    AI 调用耗时通常远超 HTTP 请求预算（AGENTS.md：请求内不执行超过 5 秒的操作），
    所以这里只做存在性校验 + 置「执行中」标记，真正的 AI 调用交给后台任务；
    前端轮询隐患详情，读 `ai_node_progress` / `ai_error_message` 取最终结果。

    没有 body 参数——FastAPI 不会解析请求 body，避免空 body + JSON Content-Type 触发 422。
    """
    service = HazardService(db)
    exist = await service.get_hazard(hazard_id)
    if not exist:
        raise NotFoundException(resource="隐患")

    # 先落「执行中」，前端据此区分「尚未开始」与「已结束」，重跑时也不会读到上一次的 completed
    await service.repo.update_hazard(hazard_id, {"ai_node_progress": "running", "ai_error_message": None})
    await db.commit()

    async def _runner(_job_id: uuid.UUID) -> dict[str, Any]:
        async with async_session_factory() as bg_session:
            bg_service = HazardService(bg_session)
            try:
                updated = await bg_service.run_hazard_ai_script(hazard_id, script_number)
            except Exception:
                # 兜底：异常时不能让 ai_node_progress 永远停在 running，否则前端轮询到超时
                logger.exception(
                    "隐患 AI 工作流执行异常: hazard_id=%s script=%s",
                    hazard_id,
                    script_number,
                    extra={"biz_module": "safety", "hazard_id": str(hazard_id), "script_number": script_number},
                )
                await bg_session.rollback()
                await bg_service.repo.update_hazard(
                    hazard_id,
                    {"ai_node_progress": "failed", "ai_error_message": "AI 工作流执行异常，请稍后重试"},
                )
                await bg_session.commit()
                raise

            if updated is None:
                await bg_session.rollback()
                await bg_service.repo.update_hazard(
                    hazard_id,
                    {"ai_node_progress": "failed", "ai_error_message": "隐患不存在，AI 工作流未执行"},
                )
                await bg_session.commit()
                raise RuntimeError(f"隐患 {hazard_id} 不存在，AI 工作流未执行")

            # 脚本内部失败只写 ai_error_message，不会推进 ai_node_progress，这里补齐终态避免前端一直轮询
            if updated.ai_node_progress == "running":
                await bg_service.repo.update_hazard(hazard_id, {"ai_node_progress": "failed"})
            await bg_session.commit()

            # AI 识别完成后异步通知责任人整改（与 Bitable 同步流程对齐：
            # _create_hazard_from_bitable → AI 完成 → _send_rectification_notification）
            if script_number == 1 and not updated.ai_error_message:
                fresh = await bg_service.repo.get_hazard_by_id(hazard_id)
                if fresh is not None:
                    await submit_job_safe(
                        "safety.hazard-rectification-notify",
                        lambda _job_id, h=fresh: _send_rectification_notification(h),
                    )

            return {
                "hazard_id": str(hazard_id),
                "script_number": script_number,
                "ai_error_message": updated.ai_error_message,
            }

    job_id = await submit_job("safety.hazard-ai-run", _runner)

    return HazardAiRunApiResponse(
        message="AI 工作流已提交，正在后台执行",
        data=HazardAiRunData(job_id=str(job_id), hazard_id=str(hazard_id), script_number=script_number),
    )


@hazards_router.post(  # type: ignore[no-redef]
    "/hazards/{hazard_id}/rectification/notify-reviewer",
    response_model=HazardVerifyNotifyApiResponse,
    summary="飞书通知当前复核人",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, hazard_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """手动触发飞书通知，提醒当前复核阶段的责任人进行复核。

    根据隐患当前状态自动判断复核级别：
    - 待部门负责人复核（level 1）→ 通知部门负责人
    - 待分管领导复核（level 2）→ 通知分管领导
    - 待检查人员复核（level 3）→ 通知检查人员
    """
    service = HazardService(db)
    hazard = await service.repo.get_hazard_by_id(hazard_id)
    if not hazard:
        raise NotFoundException(resource="隐患")

    # 判断当前复核级别（与前端 currentLevel 逻辑一致）
    rstatus = hazard.rectification_status
    is_general = hazard.hazard_level == "general"
    v1 = hazard.verify_level_1_status
    v2 = hazard.verify_level_2_status
    v3 = hazard.verify_level_3_status
    v1_done = v1 in ("approved", "rejected", "no_review_needed")
    v2_done = v2 in ("approved", "rejected", "no_review_needed")
    v3_done = v3 in ("approved", "rejected")

    current_level = None
    if rstatus and rstatus not in ("pending", "in_progress"):
        if not v1_done:
            current_level = 1
        elif not is_general and not v2_done:
            current_level = 2
        elif not v3_done:
            current_level = 3

    if current_level is None:
        raise BadRequestException(message="当前无需复核，无法发送通知")

    level_labels = {1: "部门负责人", 2: "分管领导", 3: "检查人员"}

    # 异步发送飞书通知，不阻塞响应
    await submit_job_safe(
        "safety.hazard-verify-notify",
        lambda _job_id: _send_verify_notification(hazard, current_level),
    )

    return HazardVerifyNotifyApiResponse(
        message=f"已向{level_labels[current_level]}发送飞书通知",
        data=HazardVerifyNotifyData(level=current_level, level_label=level_labels[current_level]),
    )


@hazards_router.post(  # type: ignore[no-redef]
    "/hazards/{hazard_id}/rectification/review",
    response_model=HazardApiResponse,
    summary="触发整改回复 AI 初审",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, hazard_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """手动触发整改回复 AI 初审（异步执行，不阻塞响应）。

    适用场景：
    - AI 初审失败后重试
    - 前端手动触发重新审查
    """
    service = HazardService(db)
    hazard = await service.repo.get_hazard_by_id(hazard_id)
    if not hazard:
        raise NotFoundException(resource="隐患")

    if hazard.rectification_status not in ("replied",):
        raise BadRequestException(message="当前整改状态不允许触发 AI 初审，仅「已回复」状态可触发")

    # 异步执行，不阻塞 HTTP 响应
    await submit_job(
        "safety.rectification-review",
        lambda _job_id: service.run_rectification_review(hazard_id),
    )

    return build_response(message="AI 初审已触发，正在异步处理中")


@hazards_router.post(  # type: ignore[no-redef]
    "/hazards/{hazard_id}/rectification/notify-rectification",
    response_model=HazardRectificationNotifyApiResponse,
    summary="飞书通知整改责任人",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, hazard_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """手动触发飞书通知，提醒整改责任人进行整改回复。"""
    service = HazardService(db)
    hazard = await service.repo.get_hazard_by_id(hazard_id)
    if not hazard:
        raise NotFoundException(resource="隐患")

    # 异步发送飞书通知，不阻塞响应
    await submit_job_safe(
        "safety.hazard-rectification-notify",
        lambda _job_id: _send_rectification_notification(hazard),
    )

    return HazardRectificationNotifyApiResponse(
        message="已向整改责任人发送飞书通知",
        data=HazardRectificationNotifyData(target=hazard.rectification_responsible_person_name or "未知"),
    )


@hazards_router.get(  # type: ignore[no-redef]
    "/hazards/catch-up/diagnose",
    response_model=HazardDiagnoseApiResponse,
    summary="Bitable 漏单诊断",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, db: AsyncSession = Depends(get_db)
) -> Any:
    """诊断 Bitable 多维表格中是否有在 WebSocket 断线期间被遗漏的记录。

    使用飞书 Bitable 系统字段「修改时间」做精准增量查询：
    - 获取本地最新记录的 updated_at 作为时间下界
    - 查询 Bitable 中 last_modified_time > 此值的记录
    - 按 feishu_record_id 比对，找出本地不存在的记录

    纯查询操作，不修改数据库或 Bitable 中的任何数据。

    返回字段：
    - cutoff_time: 时间下界（ISO 格式）
    - bitable_matched: 查询窗口内 Bitable 返回的记录总数
    - local_total: 本地已关联 feishu_record_id 的记录数
    - missed: 漏单数（Bitable 有但本地没有），-1 表示诊断失败
    - existing: 两边都存在的记录数
    - missed_records: 漏单详情（最多 50 条，含 record_id + 关键字段）
    """
    from app.modules.safety.feishu.catch_up import diagnose_missed_records

    result = await diagnose_missed_records(db)
    return build_response(data=result)
