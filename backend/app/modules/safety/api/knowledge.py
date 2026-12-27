"""Safety API — knowledge endpoints."""

import logging
import os
import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Body, Depends, File, Query, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory, get_db
from app.core.deps import RequiredUser
from app.core.exceptions import AppException, BadRequestException, NotFoundException
from app.core.job_store import JobStore, get_job_state_or_404, start_job
from app.core.response import build_response
from app.core.storage import is_enabled as minio_enabled
from app.core.storage import upload_object
from app.modules.safety.models import GraphKnowledgeEdge, GraphKnowledgeNode
from app.modules.safety.schemas import (
    KnowledgeGraphApiResponse,
    KnowledgeGraphData,
    KnowledgeGraphEdgeListApiResponse,
    KnowledgeGraphGenerateApiResponse,
    KnowledgeGraphGenerateRequest,
    KnowledgeGraphGenerateResult,
    KnowledgeGraphNodeListApiResponse,
    KnowledgeGraphNodeSearchApiResponse,
    PptGenerateRequest,
    SafetyKnowledgeArticleApiResponse,
    SafetyKnowledgeArticleCreate,
    SafetyKnowledgeArticleListApiResponse,
    SafetyKnowledgeArticleResponse,
    SafetyKnowledgeArticleUpdate,
    SafetyKnowledgeBatchImportApiResponse,
    SafetyKnowledgeGenerateCardApiResponse,
    SafetyKnowledgeGenerateSummaryApiResponse,
    SafetyKnowledgePptHistoryApiResponse,
)
from app.modules.safety.service import (
    KnowledgeService,
)
from app.shared.schemas import AsyncJobAccepted, AsyncJobAcceptedResponse, AsyncJobStateResponse

logger = logging.getLogger(__name__)

knowledge_router = APIRouter()
_ppt_job_store = JobStore()


@knowledge_router.get(
    "/knowledge-articles", response_model=SafetyKnowledgeArticleListApiResponse, summary="获取安全知识库文章列表"
)
async def handler(
    current_user: RequiredUser,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    category: str | None = None,
    status: str | None = None,
    keyword: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """获取安全知识库文章列表"""
    service = KnowledgeService(db)
    skip = (page - 1) * page_size
    items, total = await service.get_articles(skip, page_size, category, status, keyword)
    return SafetyKnowledgeArticleListApiResponse(
        data=[SafetyKnowledgeArticleResponse.model_validate(a) for a in items],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@knowledge_router.post(  # type: ignore[no-redef]
    "/knowledge-articles", response_model=SafetyKnowledgeArticleApiResponse, summary="创建安全知识库文章"
)
async def handler(  # noqa: F811
    current_user: RequiredUser, data: SafetyKnowledgeArticleCreate, db: AsyncSession = Depends(get_db)
) -> Any:
    """创建安全知识库文章"""
    service = KnowledgeService(db)
    item = await service.create_article(data)
    await db.commit()
    return SafetyKnowledgeArticleApiResponse(data=SafetyKnowledgeArticleResponse.model_validate(item))


@knowledge_router.get(  # type: ignore[no-redef]
    "/knowledge-articles/{article_id}",
    response_model=SafetyKnowledgeArticleApiResponse,
    summary="获取安全知识库文章详情",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, article_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """获取安全知识库文章详情"""
    service = KnowledgeService(db)
    item = await service.get_article(article_id)
    if not item:
        raise NotFoundException(resource="文章")
    return SafetyKnowledgeArticleApiResponse(data=SafetyKnowledgeArticleResponse.model_validate(item))


@knowledge_router.put(  # type: ignore[no-redef]
    "/knowledge-articles/{article_id}",
    response_model=SafetyKnowledgeArticleApiResponse,
    summary="更新安全知识库文章",
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    article_id: uuid.UUID,
    data: SafetyKnowledgeArticleUpdate,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """更新安全知识库文章"""
    service = KnowledgeService(db)
    item = await service.update_article(article_id, data)
    if not item:
        raise NotFoundException(resource="文章")
    await db.commit()
    return SafetyKnowledgeArticleApiResponse(data=SafetyKnowledgeArticleResponse.model_validate(item))


@knowledge_router.delete(  # type: ignore[no-redef]
    "/knowledge-articles/{article_id}",
    response_model=SafetyKnowledgeArticleApiResponse,
    summary="删除安全知识库文章",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, article_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """删除安全知识库文章"""
    service = KnowledgeService(db)
    result = await service.delete_article(article_id)
    if not result:
        raise NotFoundException(resource="文章")
    await db.commit()
    return SafetyKnowledgeArticleApiResponse(code=200, message="删除成功", data=None)


@knowledge_router.post(  # type: ignore[no-redef]
    "/knowledge-articles/{article_id}/publish",
    response_model=SafetyKnowledgeArticleApiResponse,
    summary="发布知识库文章",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, article_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """发布文章（草稿→已发布）"""
    service = KnowledgeService(db)
    item = await service.publish_article(article_id)
    if not item:
        raise BadRequestException("无法发布，当前状态不允许")
    await db.commit()
    return SafetyKnowledgeArticleApiResponse(data=SafetyKnowledgeArticleResponse.model_validate(item))


@knowledge_router.post(  # type: ignore[no-redef]
    "/knowledge-articles/{article_id}/archive",
    response_model=SafetyKnowledgeArticleApiResponse,
    summary="归档知识库文章",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, article_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """归档文章（已发布→已归档）"""
    service = KnowledgeService(db)
    item = await service.archive_article(article_id)
    if not item:
        raise BadRequestException("无法归档，当前状态不允许")
    await db.commit()
    return SafetyKnowledgeArticleApiResponse(data=SafetyKnowledgeArticleResponse.model_validate(item))


@knowledge_router.post(  # type: ignore[no-redef]
    "/knowledge-articles/{article_id}/upload",
    response_model=SafetyKnowledgeArticleApiResponse,
    summary="上传知识库文章附件",
)
async def handler(  # noqa: F811
    current_user: RequiredUser, article_id: uuid.UUID, file: UploadFile, db: AsyncSession = Depends(get_db)
) -> Any:
    """上传知识库文章附件"""

    file_ext = os.path.splitext(file.filename or ".bin")[1]
    safe_name = f"{article_id}_{int(datetime.now().timestamp())}{file_ext}"
    content = await file.read()

    if minio_enabled():
        object_key = f"knowledge/{safe_name}"
        upload_object(
            "safety",
            object_key,
            content,
            len(content),
            file.content_type or "application/octet-stream",
        )
        stored_path = object_key
    else:
        upload_dir = os.path.join("uploads", "safety", "knowledge")
        os.makedirs(upload_dir, exist_ok=True)
        file_path = os.path.join(upload_dir, safe_name)
        with open(file_path, "wb") as f:
            f.write(content)
        stored_path = file_path

    service = KnowledgeService(db)
    item = await service.repo.update_knowledge_article(
        article_id,
        {
            "attachment_path": stored_path,
            "attachment_original_name": file.filename or "unknown",
        },
    )
    if not item:
        raise NotFoundException(resource="文章")
    await db.commit()
    return SafetyKnowledgeArticleApiResponse(data=SafetyKnowledgeArticleResponse.model_validate(item))


# ── 知识图谱端点 ──────────────────────────────────────────


def _node_to_dict(n: GraphKnowledgeNode) -> dict[str, Any]:
    """节点 ORM → dict"""
    return {
        "id": str(n.id),
        "name": n.name,
        "node_type": n.node_type,
        "aliases": n.aliases,
        "article_id": str(n.article_id) if n.article_id else None,
        "entity_type": n.entity_type,
        "ai_summary": n.ai_summary,
        "confidence": n.confidence,
        "status": n.status,
        "merged_into_id": str(n.merged_into_id) if n.merged_into_id else None,
        "metadata": n.extra_metadata,
        "created_at": n.created_at.isoformat() if n.created_at else None,
        "updated_at": n.updated_at.isoformat() if n.updated_at else None,
    }


def _edge_to_dict(e: GraphKnowledgeEdge) -> dict[str, Any]:
    """边 ORM → dict"""
    return {
        "id": str(e.id),
        "source_node_id": str(e.source_node_id),
        "target_node_id": str(e.target_node_id),
        "relation_type": e.relation_type,
        "description": e.description,
        "evidence_text": e.evidence_text,
        "confidence": e.confidence,
        "status": e.status,
        "metadata": e.extra_metadata,
        "created_at": e.created_at.isoformat() if e.created_at else None,
        "updated_at": e.updated_at.isoformat() if e.updated_at else None,
    }


@knowledge_router.get(
    "/knowledge-graph/full-graph",
    response_model=KnowledgeGraphApiResponse,
    summary="获取完整知识图谱",
)
async def get_full_graph(
    current_user: RequiredUser,
    node_types: str | None = None,
    relation_types: str | None = None,
    max_nodes: int = Query(500, ge=1, le=1000),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """获取完整知识图谱数据"""
    from app.modules.safety.service import KnowledgeGraphService

    service = KnowledgeGraphService(db)
    data = await service.get_full_graph(node_types, relation_types, max_nodes)
    return KnowledgeGraphApiResponse(
        data=KnowledgeGraphData.model_validate(
            {
                "nodes": [_node_to_dict(n) for n in data["nodes"]],
                "edges": [_edge_to_dict(e) for e in data["edges"]],
                "stats": data["stats"],
            }
        )
    )


@knowledge_router.get(
    "/knowledge-graph/nodes",
    response_model=KnowledgeGraphNodeListApiResponse,
    summary="获取图谱节点列表",
)
async def get_graph_nodes(
    current_user: RequiredUser,
    node_type: str | None = None,
    entity_type: str | None = None,
    status: str | None = None,
    keyword: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """获取图谱节点列表"""
    from app.modules.safety.service import KnowledgeGraphService

    service = KnowledgeGraphService(db)
    offset = (page - 1) * page_size
    items, total = await service.get_nodes(node_type, entity_type, status, keyword, offset, page_size)
    return KnowledgeGraphNodeListApiResponse(
        data=[_node_to_dict(n) for n in items],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@knowledge_router.get(
    "/knowledge-graph/edges",
    response_model=KnowledgeGraphEdgeListApiResponse,
    summary="获取图谱边列表",
)
async def get_graph_edges(
    current_user: RequiredUser,
    relation_type: str | None = None,
    status: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """获取图谱边列表"""
    from app.modules.safety.service import KnowledgeGraphService

    service = KnowledgeGraphService(db)
    offset = (page - 1) * page_size
    items, total = await service.get_edges(relation_type, status, offset, page_size)
    return KnowledgeGraphEdgeListApiResponse(
        data=[_edge_to_dict(e) for e in items],
        meta={"page": page, "page_size": page_size, "total": total},
    )


@knowledge_router.get(
    "/knowledge-graph/search",
    response_model=KnowledgeGraphNodeSearchApiResponse,
    summary="搜索图谱节点",
)
async def search_graph_nodes(
    current_user: RequiredUser,
    query: str = Query(..., min_length=1),
    node_types: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """搜索图谱节点"""
    from app.modules.safety.service import KnowledgeGraphService

    service = KnowledgeGraphService(db)
    items = await service.search_nodes(query, node_types)
    return KnowledgeGraphNodeSearchApiResponse(data=[_node_to_dict(n) for n in items])


@knowledge_router.get(
    "/knowledge-graph/expand",
    response_model=KnowledgeGraphApiResponse,
    summary="展开节点邻居",
)
async def expand_graph_node(
    current_user: RequiredUser,
    node_id: uuid.UUID,
    hops: int = Query(1, ge=1, le=3),
    relation_types: str | None = None,
    max_nodes: int = Query(30, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """展开指定节点的邻居节点"""
    from app.modules.safety.service import KnowledgeGraphService

    service = KnowledgeGraphService(db)
    data = await service.expand_node(node_id, hops, relation_types, max_nodes)
    return KnowledgeGraphApiResponse(
        data=KnowledgeGraphData.model_validate(
            {
                "nodes": [_node_to_dict(n) for n in data["nodes"]],
                "edges": [_edge_to_dict(e) for e in data["edges"]],
                "stats": data["stats"],
            }
        )
    )


@knowledge_router.post(
    "/knowledge-graph/generate",
    response_model=KnowledgeGraphGenerateApiResponse,
    summary="AI 生成知识图谱",
)
async def generate_graph(
    current_user: RequiredUser,
    data: KnowledgeGraphGenerateRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """从知识库文章 AI 生成知识图谱"""
    from app.modules.safety.service import KnowledgeGraphService

    service = KnowledgeGraphService(db)
    result = await service.generate_graph(data.document_ids, data.force_rebuild)
    await db.commit()
    return KnowledgeGraphGenerateApiResponse(data=KnowledgeGraphGenerateResult.model_validate(result))


@knowledge_router.post(  # type: ignore[no-redef]
    "/knowledge-articles/batch-import",
    response_model=SafetyKnowledgeBatchImportApiResponse,
    summary="批量导入知识库文章",
)
async def handler(  # noqa: F811
    current_user: RequiredUser,
    files: list[UploadFile] = File(...),
    category: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """批量导入知识库文章"""
    from app.modules.safety.service.document_parser import parse_document

    if not files:
        raise BadRequestException("未选择文件")

    if len(files) > 20:
        raise BadRequestException("单次最多导入 20 个文件")

    service = KnowledgeService(db)
    repo = service.repo
    results = []
    success_count = 0
    error_count = 0

    for file in files:
        try:
            # 读取文件内容
            content = await file.read()
            filename = file.filename or "unknown"

            # 检查文件大小（最大 50MB）
            if len(content) > 50 * 1024 * 1024:
                results.append(
                    {
                        "filename": filename,
                        "status": "error",
                        "message": "文件过大（超过 50MB）",
                    }
                )
                error_count += 1
                continue

            # 解析文档
            parsed = await parse_document(filename, content)

            # 使用用户指定的分类，或使用推断的分类
            final_category = category if category else parsed["category"]

            # 检查是否已存在同名文章
            existing = await repo.get_knowledge_article_by_title(parsed["title"])
            if existing:
                results.append(
                    {
                        "filename": filename,
                        "status": "skipped",
                        "message": f"已存在同名文章: {parsed['title']}",
                    }
                )
                error_count += 1
                continue

            # 创建文章
            article_data = {
                "title": parsed["title"],
                "summary": parsed["summary"],
                "content": parsed["content"],
                "category": final_category,
                "tags": parsed["tags"],
                "status": "draft",
            }
            article = await repo.create_knowledge_article(article_data)

            # 保存附件
            file_ext = os.path.splitext(filename)[1]
            safe_name = f"{article.id}_{int(datetime.now().timestamp())}{file_ext}"

            if minio_enabled():
                object_key = f"knowledge/{safe_name}"
                upload_object(
                    "safety",
                    object_key,
                    content,
                    len(content),
                    file.content_type or "application/octet-stream",
                )
                stored_path = object_key
            else:
                upload_dir = os.path.join("uploads", "safety", "knowledge")
                os.makedirs(upload_dir, exist_ok=True)
                file_path = os.path.join(upload_dir, safe_name)
                with open(file_path, "wb") as f:
                    f.write(content)
                stored_path = file_path

            # 更新文章的附件信息
            await repo.update_knowledge_article(
                article.id,
                {
                    "attachment_path": stored_path,
                    "attachment_original_name": filename,
                },
            )

            results.append(
                {
                    "filename": filename,
                    "status": "success",
                    "article_id": str(article.id),
                    "title": parsed["title"],
                    "category": final_category,
                }
            )
            success_count += 1

        except Exception as e:
            results.append(
                {
                    "filename": file.filename or "unknown",
                    "status": "error",
                    "message": str(e),
                }
            )
            error_count += 1

    await db.commit()

    return build_response(
        data={
            "results": results,
            "summary": {
                "total": len(files),
                "success": success_count,
                "error": error_count,
            },
        },
        message=f"导入完成：成功 {success_count} 篇，失败 {error_count} 篇",
    )


@knowledge_router.post(
    "/knowledge-articles/{article_id}/generate-card",
    response_model=SafetyKnowledgeGenerateCardApiResponse,
    summary="生成知识卡片",
)
async def generate_card(current_user: RequiredUser, article_id: uuid.UUID, db: AsyncSession = Depends(get_db)) -> Any:
    """使用 AI 从文章内容生成结构化知识卡片（委托给 KnowledgeService）

    TODO(H7): Consider async task pattern for large documents.
    """
    service = KnowledgeService(db)
    try:
        result = await service.generate_card(article_id)
        await db.commit()
        card = result.get("card", result)
        # 如果生成了知识卡片，更新文章字段
        if "card" in result:
            await service.update_article(
                article_id,
                type("U", (), {"model_dump": lambda self: {"knowledge_card": card}})(),
            )
            await db.commit()
        return build_response(data=card, message=result.get("message", "知识卡片生成成功"))
    except ValueError as e:
        if "不存在" in str(e):
            raise NotFoundException(resource="知识库文章", resource_id=str(article_id)) from e
        raise BadRequestException(str(e)) from e
    except Exception as e:
        logger.exception(
            "知识卡片生成失败: article_id=%s",
            article_id,
            extra={"biz_module": "safety", "article_id": str(article_id)},
        )
        raise AppException(status_code=500, message="知识卡片生成失败") from e


@knowledge_router.post(
    "/knowledge-articles/{article_id}/generate-ppt",
    response_model=AsyncJobAcceptedResponse,
    status_code=202,
    summary="提交生成 PPT 任务",
)
async def generate_ppt(
    current_user: RequiredUser,
    article_id: uuid.UUID,
    data: PptGenerateRequest = Body(default_factory=PptGenerateRequest),
) -> Any:
    """提交异步 PPT 生成任务（大文档生成可能超过 5 秒，改后台执行 + 轮询）"""
    from app.modules.safety.service.ppt_generator import PptGeneratorService

    template = data.template
    style = data.style

    async def _run(_job_id: str) -> dict[str, Any]:
        async with async_session_factory() as session:
            try:
                ppt_service = PptGeneratorService(session)
                result = await ppt_service.generate(article_id, template=template, style=style)
                await session.commit()
                return result
            except Exception:
                await session.rollback()
                raise

    try:
        job_id = start_job(_ppt_job_store, "safety.knowledge-ppt", _run)
    except ValueError as e:
        if "不存在" in str(e):
            raise NotFoundException(resource="知识库文章", resource_id=str(article_id)) from e
        raise BadRequestException(str(e)) from e
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=job_id))


@knowledge_router.get(
    "/knowledge-articles/ppt-jobs/{job_id}",
    response_model=AsyncJobStateResponse,
    summary="查询 PPT 生成任务状态",
)
async def get_ppt_job(current_user: RequiredUser, job_id: str) -> Any:
    """轮询 PPT 生成任务状态；完成后 data.result 包含 download_url"""
    return AsyncJobStateResponse(data=get_job_state_or_404(_ppt_job_store, job_id))


@knowledge_router.get(
    "/knowledge-articles/{article_id}/ppt-history",
    response_model=SafetyKnowledgePptHistoryApiResponse,
    summary="获取 PPT 生成历史",
)
async def get_ppt_history(
    current_user: RequiredUser,
    article_id: uuid.UUID,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """查询某文章的 PPT 生成历史记录（委托给 KnowledgeService）"""
    service = KnowledgeService(db)
    skip = (page - 1) * page_size
    items, total = await service.get_ppt_history(article_id, skip, page_size)

    records = []
    for item in items:
        records.append(
            {
                "id": str(item.id),
                "file_name": item.file_name,
                "template": item.template,
                "style": item.style,
                "page_count": item.page_count,
                "download_url": item.object_key,
                "created_at": item.created_at.isoformat() if item.created_at else None,
            }
        )

    return build_response(data={"records": records, "total": total})


@knowledge_router.post(
    "/knowledge-articles/{article_id}/generate-summary",
    response_model=SafetyKnowledgeGenerateSummaryApiResponse,
    summary="生成摘要",
)
async def generate_summary(
    current_user: RequiredUser, article_id: uuid.UUID, db: AsyncSession = Depends(get_db)
) -> Any:
    """使用 AI 从文章内容生成摘要（委托给 KnowledgeService）

    TODO(H7): Consider async task pattern for large documents.
    """
    service = KnowledgeService(db)
    try:
        result = await service.generate_summary(article_id)
        await db.commit()
        return build_response(data=result, message=result.get("message", "摘要生成成功"))
    except ValueError as e:
        if "不存在" in str(e):
            raise NotFoundException(resource="知识库文章", resource_id=str(article_id)) from e
        raise BadRequestException(str(e)) from e
    except Exception as e:
        logger.exception(
            "摘要生成失败: article_id=%s",
            article_id,
            extra={"biz_module": "safety", "article_id": str(article_id)},
        )
        raise AppException(status_code=500, message="摘要生成失败") from e
