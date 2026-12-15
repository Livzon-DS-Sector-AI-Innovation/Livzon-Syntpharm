"""Safety API — long-running export jobs (submit + poll + download).

Exports can exceed the 5-second HTTP budget (`backend/AGENTS.md`「异步任务」),
so they follow the `app/core/job_store.py` submit/poll pattern instead of
running inside the request.
"""

from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Any
from urllib.parse import quote
from uuid import uuid4

from fastapi import APIRouter, Response

from app.core.database import async_session_factory
from app.core.deps import RequiredUser
from app.core.exceptions import NotFoundException
from app.core.job_store import JobStore, get_job_state_or_404, start_job
from app.core.storage import get_object, upload_object
from app.modules.safety.schemas import HazardLedgerExportRequest, LedgerExportRequest
from app.modules.safety.service import SafetyService, SpecialOperationReportService
from app.shared.schemas import AsyncJobAccepted, AsyncJobAcceptedResponse, AsyncJobStateResponse

safety_export_jobs_router = APIRouter()

export_job_store = JobStore()

_HAZARD_PDF_MEDIA_TYPE = "application/pdf"
_EXCEL_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
_EXPORT_OBJECT_PREFIX = "safety-exports"


async def _store_artifact(
    content: bytes, filename_stem: str, ascii_stem: str, suffix: str, media_type: str
) -> dict[str, Any]:
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    object_key = f"{_EXPORT_OBJECT_PREFIX}/{uuid4()}{suffix}"
    await asyncio.to_thread(upload_object, "safety", object_key, content, len(content), media_type)
    return {
        "object_key": object_key,
        "filename": f"{filename_stem}_{timestamp}{suffix}",
        "ascii_filename": f"{ascii_stem}_{timestamp}{suffix}",
        "media_type": media_type,
    }


@safety_export_jobs_router.post(
    "/hazard-identifications/export-jobs",
    response_model=AsyncJobAcceptedResponse,
    status_code=202,
    summary="提交危险源辨识台账 PDF 导出任务（异步）",
)
async def submit_hazard_ledger_export(
    current_user: RequiredUser, data: HazardLedgerExportRequest
) -> AsyncJobAcceptedResponse:
    filters = data.model_dump()

    async def _run(_job_id: str) -> dict[str, Any]:
        async with async_session_factory() as job_db:
            content = await SafetyService(job_db).export_hazard_ledger_pdf(**filters)
        return await _store_artifact(
            content,
            "危险源辨识台账",
            "hazard_ledger",
            ".pdf",
            _HAZARD_PDF_MEDIA_TYPE,
        )

    job_id = start_job(export_job_store, "safety.hazard-ledger-export", _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=job_id))


@safety_export_jobs_router.get(
    "/hazard-identifications/export-jobs/{job_id}",
    response_model=AsyncJobStateResponse,
    summary="查询危险源辨识台账 PDF 导出任务状态",
)
async def get_hazard_ledger_export_state(current_user: RequiredUser, job_id: str) -> AsyncJobStateResponse:
    return AsyncJobStateResponse(data=get_job_state_or_404(export_job_store, job_id))


@safety_export_jobs_router.get(
    "/hazard-identifications/export-jobs/{job_id}/download",
    response_class=Response,
    summary="下载危险源辨识台账 PDF",
)
async def download_hazard_ledger_export(current_user: RequiredUser, job_id: str) -> Response:
    state = get_job_state_or_404(export_job_store, job_id)
    if state.status != "done":
        raise NotFoundException(resource="导出文件", resource_id=job_id)
    result = state.result or {}
    return await _artifact_response(result)


@safety_export_jobs_router.post(
    "/special-operation-ledger/export-jobs",
    response_model=AsyncJobAcceptedResponse,
    status_code=202,
    summary="提交特殊作业台账 Excel 导出任务（异步）",
)
async def submit_special_operation_ledger_export(
    current_user: RequiredUser, data: LedgerExportRequest
) -> AsyncJobAcceptedResponse:
    filters = data.model_dump()

    async def _run(_job_id: str) -> dict[str, Any]:
        async with async_session_factory() as job_db:
            service = SpecialOperationReportService(job_db)
            resolved_filters = dict(filters)
            natural_query = resolved_filters.pop("natural_query", None)
            if natural_query:
                parsed = await service.parse_natural_query(natural_query)
                resolved_filters.update({k: v for k, v in parsed.items() if k != "explanation" and v is not None})
            resolved_filters = {k: v for k, v in resolved_filters.items() if v is not None}
            content = await service.export_ledger_excel(**resolved_filters)
        return await _store_artifact(
            content,
            "特殊作业台账",
            "special_operation_ledger",
            ".xlsx",
            _EXCEL_MEDIA_TYPE,
        )

    job_id = start_job(export_job_store, "safety.special-operation-ledger-export", _run)
    return AsyncJobAcceptedResponse(data=AsyncJobAccepted(job_id=job_id))


@safety_export_jobs_router.get(
    "/special-operation-ledger/export-jobs/{job_id}",
    response_model=AsyncJobStateResponse,
    summary="查询特殊作业台账 Excel 导出任务状态",
)
async def get_special_operation_ledger_export_state(current_user: RequiredUser, job_id: str) -> AsyncJobStateResponse:
    return AsyncJobStateResponse(data=get_job_state_or_404(export_job_store, job_id))


@safety_export_jobs_router.get(
    "/special-operation-ledger/export-jobs/{job_id}/download",
    response_class=Response,
    summary="下载特殊作业台账 Excel",
)
async def download_special_operation_ledger_export(current_user: RequiredUser, job_id: str) -> Response:
    state = get_job_state_or_404(export_job_store, job_id)
    if state.status != "done":
        raise NotFoundException(resource="导出文件", resource_id=job_id)
    result = state.result or {}
    return await _artifact_response(result)


async def _artifact_response(result: dict[str, Any]) -> Response:
    object_key = result.get("object_key")
    filename = result.get("filename")
    ascii_filename = result.get("ascii_filename")
    media_type = result.get("media_type")
    if not (
        isinstance(object_key, str)
        and isinstance(filename, str)
        and isinstance(ascii_filename, str)
        and isinstance(media_type, str)
    ):
        raise NotFoundException(resource="导出文件")
    artifact = await asyncio.to_thread(get_object, "safety", object_key)
    if artifact is None:
        raise NotFoundException(resource="导出文件")
    data, content_type = artifact
    disposition = f"attachment; filename=\"{ascii_filename}\"; filename*=UTF-8''{quote(filename)}"
    return Response(
        content=data,
        media_type=content_type or media_type,
        headers={"Content-Disposition": disposition},
    )
