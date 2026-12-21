"""品种、检验项目与双文件导入接口。"""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from collections.abc import AsyncIterator
from typing import Any

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory, get_db
from app.core.deps import RequiredUser
from app.core.exceptions import AppException, NotFoundException
from app.core.jobs import submit_job
from app.modules.quality.qc_report.repository import get_product
from app.modules.quality.qc_report.schemas import (
    QcDeleteApiResponse,
    QcDeleteResponse,
    QcImportCommitApiResponse,
    QcImportPreviewApiResponse,
    QcItemApiResponse,
    QcItemListApiResponse,
    QcItemUpdate,
    QcProductApiResponse,
    QcProductCreate,
    QcProductDeleteImpactApiResponse,
    QcProductListApiResponse,
    QcProductUpdate,
    QcRejudgeApiResponse,
)
from app.modules.quality.qc_report.service import import_service
from app.modules.quality.qc_report.service import product as product_service
from app.platform.permission.deps import PermissionContext, require_permission

logger = logging.getLogger(__name__)

router = APIRouter()


async def _read_file_pair(
    standard_file: UploadFile,
    result_file: UploadFile,
) -> tuple[bytes, str, bytes, str]:
    """按后缀识别两个文件，放错框也能自动纠正。"""
    first_name = (standard_file.filename or "").lower()
    second_name = (result_file.filename or "").lower()

    first_bytes = await standard_file.read()
    second_bytes = await result_file.read()

    if first_name.endswith(".xlsx") and second_name.endswith(".docx"):
        first_bytes, second_bytes = second_bytes, first_bytes
        first_name, second_name = second_name, first_name

    if not first_name.endswith(".docx"):
        raise AppException(status_code=400, message="标准表需要是 Word 文档（.docx）")
    if not second_name.endswith(".xlsx"):
        raise AppException(status_code=400, message="结果表需要是 Excel 文件（.xlsx）")

    return (
        first_bytes,
        standard_file.filename or "标准表.docx",
        second_bytes,
        result_file.filename or "结果表.xlsx",
    )


# ── 品种 ────────────────────────────────────────────────
@router.get("/products", response_model=QcProductListApiResponse, summary="品种列表（含批次统计）")
async def list_products_api(
    current_user: RequiredUser,
    keyword: str | None = Query(default=None, description="品种名称或缩写"),
    category: str | None = Query(default=None, description="物料分类"),
    top_level: str | None = Query(default=None, description="最高等级筛选"),
    db: AsyncSession = Depends(get_db),
) -> QcProductListApiResponse:
    items = await product_service.list_products_with_stats(db, keyword=keyword, category=category, top_level=top_level)
    return QcProductListApiResponse(data=items)


@router.post("/products", response_model=QcProductApiResponse, summary="新建品种（不含文件）")
async def create_product_api(
    current_user: RequiredUser,
    data: QcProductCreate,
    db: AsyncSession = Depends(get_db),
) -> QcProductApiResponse:
    created = await product_service.create_product(db, data, current_user.id)
    await db.commit()
    return QcProductApiResponse(data=created)


@router.get("/products/{product_id}", response_model=QcProductApiResponse, summary="品种详情")
async def get_product_api(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> QcProductApiResponse:
    product = await get_product(db, product_id)
    if product is None:
        raise NotFoundException("品种", str(product_id))
    return QcProductApiResponse(data=product_service.to_product_response(product))


@router.put("/products/{product_id}", response_model=QcProductApiResponse, summary="修改品种")
async def update_product_api(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    data: QcProductUpdate,
    db: AsyncSession = Depends(get_db),
) -> QcProductApiResponse:
    updated = await product_service.update_product(db, product_id, data, current_user.id)
    await db.commit()
    return QcProductApiResponse(data=updated)


@router.get(
    "/products/{product_id}/delete-impact",
    summary="删除品种前的影响面",
    response_model=QcProductDeleteImpactApiResponse,
)
async def get_product_delete_impact_api(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    ctx: PermissionContext = Depends(require_permission("quality:qc-report:read")),
    db: AsyncSession = Depends(get_db),
) -> QcProductDeleteImpactApiResponse:
    """删除前先看清：几个标准、多少批次、多少 CQA 项、哪些 CPV 品种在用。"""
    data = await product_service.get_delete_impact(db, product_id)
    return QcProductDeleteImpactApiResponse(data=data)


@router.delete("/products/{product_id}", response_model=QcDeleteApiResponse, summary="删除品种（软删）")
async def delete_product_api(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> QcDeleteApiResponse:
    await product_service.delete_product(db, product_id, current_user.id)
    await db.commit()
    return QcDeleteApiResponse(data=QcDeleteResponse(id=product_id))


# ── 检验项目 ────────────────────────────────────────────
@router.get("/products/{product_id}/items", response_model=QcItemListApiResponse, summary="检验项目清单")
async def list_items_api(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    standard_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
) -> QcItemListApiResponse:
    """不传 standard_id 时返回品种级视图（历史行为），传了则按该标准的限值与 CQA 标记返回。"""
    items = await product_service.get_items(db, product_id, standard_id)
    return QcItemListApiResponse(data=items)


@router.put("/items/{item_id}", response_model=QcItemApiResponse, summary="修改项目标准或 3σ")
async def update_item_api(
    current_user: RequiredUser,
    item_id: uuid.UUID,
    data: QcItemUpdate,
    db: AsyncSession = Depends(get_db),
) -> QcItemApiResponse:
    updated = await product_service.update_item(db, item_id, data, current_user.id)
    await db.commit()
    return QcItemApiResponse(data=updated)


@router.post("/products/{product_id}/rejudge", response_model=QcRejudgeApiResponse, summary="标准变更后重算批次")
async def rejudge_api(
    current_user: RequiredUser,
    product_id: uuid.UUID,
    standard_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
) -> QcRejudgeApiResponse:
    """不传 standard_id 时按品种全量重判（历史行为），传了只重算该标准。"""
    result = await product_service.rejudge_product(db, product_id, current_user.id, standard_id=standard_id)
    await db.commit()
    return QcRejudgeApiResponse(data=result)


# ── 导入 ────────────────────────────────────────────────
# 心跳间隔：解析期间必须持续吐字节，否则会被上游按「空闲」断开
# （Next dev 代理 proxyTimeout 默认 30s，nginx proxy_read_timeout 默认 60s）。
SSE_HEARTBEAT_SECONDS = 10


def _parse_json_form(raw: str | None, *, label: str) -> dict[str, str]:
    """把 Form 里的 JSON 字符串转成 dict；格式错误直接 400（仍在流开始前）。"""
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise AppException(status_code=400, message=f"{label}的格式不正确，应为 JSON") from exc
    if not isinstance(parsed, dict):
        return {}
    return {str(key): str(value) for key, value in parsed.items()}


def _sse_response(
    queue: asyncio.Queue[dict[str, object] | None],
    *,
    job_name: str,
    job_id: uuid.UUID,
) -> StreamingResponse:
    """把队列里的进度事件转成 SSE 流，解析期间用注释帧保持连接活跃。"""

    async def event_stream() -> AsyncIterator[bytes]:
        try:
            # 首行立即冲刷：先让上游拿到响应头，客户端才知道请求已被受理
            yield b": connected\n\n"
            while True:
                try:
                    item = await asyncio.wait_for(queue.get(), timeout=SSE_HEARTBEAT_SECONDS)
                except TimeoutError:
                    # 注释帧不以 data: 开头，前端按 \n\n 切帧时会自然忽略
                    yield b": ping\n\n"
                    continue
                if item is None:
                    break
                yield f"data: {json.dumps(item, ensure_ascii=False)}\n\n".encode()
        finally:
            # 客户端断开时任务仍在后台跑，状态可在 core.background_jobs 查到
            logger.info("qc_report stream closed", extra={"job_name": job_name, "job_id": str(job_id)})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post(
    "/import/preview",
    # 实际返回 text/event-stream；response_model 仅用于让 OpenAPI 保留
    # QcImportPreviewResponse 契约，避免生成的前端类型丢字段。
    response_model=QcImportPreviewApiResponse,
    summary="解析两个文件并预览（流式）",
)
async def preview_import_api(
    current_user: RequiredUser,
    standard_file: UploadFile = File(..., description="标准表（docx）"),
    result_file: UploadFile = File(..., description="结果表（xlsx）"),
    product_id: uuid.UUID | None = Form(default=None, description="再次导入时传入已有品种，复用历史映射"),
    manual_mapping: str | None = Form(default=None, description='本次人工指定的对应关系 JSON：{"项目名": "列字母"}'),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    """解析两个文件并返回预览（SSE）。

    结果表动辄数万行，解析要几十秒。同步返回会让响应头也等几十秒，
    撞上代理/网关的空闲超时（实测 Next dev 30s 就断流）。所以改成：
    先回响应头 → 解析放进后台任务 → 进度与结果通过事件推送。
    """
    docx_bytes, docx_name, xlsx_bytes, xlsx_name = await _read_file_pair(standard_file, result_file)
    saved_mapping = await product_service.get_saved_mapping(db, product_id) if product_id else None
    mapping = _parse_json_form(manual_mapping, label="对应关系")

    queue: asyncio.Queue[dict[str, object] | None] = asyncio.Queue()
    loop = asyncio.get_running_loop()

    async def emit(payload: dict[str, object]) -> None:
        await queue.put(payload)

    def emit_from_thread(stage: str, percent: int, message: str) -> None:
        # 解析在线程池里跑，回调必须线程安全地投递到事件循环
        loop.call_soon_threadsafe(
            queue.put_nowait,
            {"stage": stage, "percent": percent, "message": message},
        )

    async def runner(job_id: uuid.UUID) -> dict[str, object]:
        try:
            preview = await asyncio.to_thread(
                import_service.preview_import,
                docx_bytes,
                docx_name,
                xlsx_bytes,
                xlsx_name,
                saved_mapping=saved_mapping,
                manual_mapping=mapping,
                on_progress=emit_from_thread,
            )
            payload = preview.model_dump(mode="json")
            await emit({"stage": "done", "percent": 100, "message": "解析完成", "result": payload})
            return payload
        except AppException as exc:
            # 「标准表/结果表解析失败：xxx」这类业务原因原样带给前端
            logger.warning("qc_report preview rejected", extra={"job_id": str(job_id), "reason": exc.message})
            await emit({"stage": "error", "percent": 100, "message": exc.message})
            raise
        except Exception:
            logger.exception("qc_report preview failed", extra={"job_id": str(job_id)})
            # 内部异常细节只留服务端日志
            await emit({"stage": "error", "percent": 100, "message": "解析失败，请联系管理员查看服务端日志"})
            raise
        finally:
            await queue.put(None)

    job_id = await submit_job("quality.qc-report-import-preview", runner)
    return _sse_response(queue, job_name="preview", job_id=job_id)


@router.post(
    "/import/commit",
    # 实际返回 text/event-stream；response_model 仅用于让 OpenAPI 保留 done 事件里的
    # QcImportCommitResponse（及其引用的标准来源类型），避免生成类型丢失契约。
    response_model=QcImportCommitApiResponse,
    summary="确认导入并入库",
)
async def commit_import_api(
    current_user: RequiredUser,
    standard_file: UploadFile = File(..., description="标准表（docx）"),
    result_file: UploadFile = File(..., description="结果表（xlsx）"),
    name: str = Form(..., description="品种名称"),
    abbr: str = Form(..., description="品名缩写"),
    category: str = Form(..., description="物料分类"),
    quality_standard: str | None = Form(default=None, description="质量标准"),
    manual_mapping: str | None = Form(default=None, description="人工指认的 JSON：{项目名: 列名}"),
    resolutions: str | None = Form(default=None, description='冲突裁决 JSON：{"列号|层": "docx"|"excel"|"none"}'),
) -> StreamingResponse:
    """导入提交。返回 text/event-stream，边解析边写库并推真实进度。

    文件后缀等入参校验仍在流开始前完成（普通 JSON + 状态码）；
    解析结果表要几十秒，所以解析也移入后台任务，失败原因通过 error 事件回传。
    """
    docx_bytes, docx_name, xlsx_bytes, xlsx_name = await _read_file_pair(standard_file, result_file)
    mapping = _parse_json_form(manual_mapping, label="人工指认")
    choices = _parse_json_form(resolutions, label="冲突裁决")

    # 解析与写库都走 core.jobs（状态落 core.background_jobs，避免 create_task 处理业务逻辑）；
    # 进度用进程内队列转给 SSE，任务本身可被 core.background_jobs 追踪与事后排查。
    queue: asyncio.Queue[dict[str, object] | None] = asyncio.Queue()
    loop = asyncio.get_running_loop()

    async def emit(payload: dict[str, object]) -> None:
        await queue.put(payload)

    def emit_from_thread(stage: str, percent: int, message: str) -> None:
        loop.call_soon_threadsafe(
            queue.put_nowait,
            {"stage": stage, "percent": percent, "message": message},
        )

    async def runner(job_id: uuid.UUID) -> dict[str, Any]:
        try:
            # 整簿解析是纯 CPU 操作，放线程池避免阻塞事件循环；
            # 必须在后台任务里做，否则响应头要等解析完才发出，会被代理超时掐断。
            prepared = await asyncio.to_thread(
                import_service.prepare_import,
                docx_bytes=docx_bytes,
                docx_name=docx_name,
                xlsx_bytes=xlsx_bytes,
                xlsx_name=xlsx_name,
                name=name,
                abbr=abbr,
                category=category,
                quality_standard=quality_standard,
                manual_mapping=mapping,
                resolutions=choices,
                on_progress=emit_from_thread,
            )
        except AppException as exc:
            # 「品种已存在」「存在未裁决冲突」等业务原因原样带给前端
            logger.warning("qc_report import rejected", extra={"job_id": str(job_id), "reason": exc.message})
            await emit({"stage": "error", "percent": 100, "message": exc.message})
            await queue.put(None)
            raise
        except Exception:
            logger.exception("qc_report import prepare failed", extra={"job_id": str(job_id)})
            await emit({"stage": "error", "percent": 100, "message": "解析失败，请联系管理员查看服务端日志"})
            await queue.put(None)
            raise

        # 流式响应不能用 get_db（它会在 yield 后自动 commit），这里自建会话
        async with async_session_factory() as session:
            try:
                result = await import_service.write_prepared(
                    session,
                    prepared,
                    user_id=current_user.id,
                    user_name=current_user.name,
                    on_progress=emit,
                )
                await session.commit()
                await emit(
                    {
                        "stage": "done",
                        "percent": 100,
                        "message": "导入完成",
                        "result": result.model_dump(mode="json"),
                    }
                )
                return {"result": result.model_dump(mode="json")}
            except Exception:
                await session.rollback()
                logger.exception(
                    "qc_report import failed",
                    extra={"job_id": str(job_id), "product_name": name, "abbr": abbr},
                )
                # 不把内部异常文本回传前端，细节只留服务端日志
                await emit({"stage": "error", "percent": 100, "message": "导入失败，请联系管理员查看服务端日志"})
                raise
            finally:
                await queue.put(None)

    job_id = await submit_job("quality.qc-report-import", runner)
    return _sse_response(queue, job_name="import", job_id=job_id)


__all__ = ["router"]
