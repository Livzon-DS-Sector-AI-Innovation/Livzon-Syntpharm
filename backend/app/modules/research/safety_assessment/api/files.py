"""评估附件上传与代理下载接口。"""

from __future__ import annotations

import logging
import uuid
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory, get_db
from app.core.deps import PermissionContext, RequiredUser, require_permission
from app.core.exceptions import AppException
from app.core.jobs import submit_job
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment import schemas
from app.modules.research.safety_assessment.models import SaSdsFile
from app.modules.research.safety_assessment.service import files as file_service

logger = logging.getLogger(__name__)

router = APIRouter()

_PERM_READ = "research:safety-assessment:read"
_PERM_UPDATE = "research:safety-assessment:update"

SDS_PARSE_JOB = "safety_assessment_sds_parse"


@router.post(
    "/reactions/{reaction_id}/files/equation",
    response_model=schemas.SaUploadApiResponse,
    summary="上传反应结构文件（cdxml/cdx/int）",
)
async def upload_equation_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    file: UploadFile = File(..., description="ChemDraw 结构文件"),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaUploadApiResponse:
    result = await file_service.attach_structure_file(db, reaction_id, file, current_user.id)
    await db.commit()
    return schemas.SaUploadApiResponse(data=result)


@router.post(
    "/reactions/{reaction_id}/files/thermal-report",
    response_model=schemas.SaUploadApiResponse,
    summary="上传放热研究报告 PDF",
)
async def upload_thermal_report_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    file: UploadFile = File(..., description="放热研究报告 PDF"),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaUploadApiResponse:
    result = await file_service.attach_thermal_report(db, reaction_id, file, current_user.id)
    await db.commit()
    return schemas.SaUploadApiResponse(data=result)


@router.post(
    "/reactions/{reaction_id}/files/process-description",
    response_model=schemas.SaProcessDescriptionApiResponse,
    summary="上传工艺描述 docx 并抽取正文",
)
async def upload_process_description_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    file: UploadFile = File(..., description="工艺描述 .docx"),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaProcessDescriptionApiResponse:
    result, text = await file_service.attach_process_description(db, reaction_id, file, current_user.id)
    await db.commit()
    data = schemas.SaProcessDescriptionResult(**result.model_dump(), text=text)
    return schemas.SaProcessDescriptionApiResponse(data=data)


@router.post(
    "/reactions/{reaction_id}/files/sds",
    response_model=schemas.SaUploadApiResponse,
    summary="上传物质 SDS PDF",
)
async def upload_sds_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    file: UploadFile = File(..., description="SDS PDF"),
    cas_number: str | None = Query(default=None, description="对应的 CAS 号"),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaUploadApiResponse:
    result = await file_service.attach_sds_file(db, reaction_id, file, current_user.id, cas_number)
    await db.commit()

    # 自动解析：SDS 传上来就是为了抽危害信息，不该再让人手动点一次解析。
    # 注意顺序——先把文件记录提交，后台任务用独立会话才能查到它。
    rows = await repo.list_sds_of_reaction(db, reaction_id)
    latest = next((row for row in rows if row.object_key == result.object_key), None)
    job_id = None
    if latest is not None:
        job_id = await _submit_sds_parse(db, latest, str(current_user.id))

    # result 本身就是 SaUploadResult（已含 job_id 字段），不能再传一遍同名关键字
    return schemas.SaUploadApiResponse(data=result.model_copy(update={"job_id": job_id}))


@router.get("/files/download", summary="代理下载评估附件")
async def download_file_api(
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    object_key: str = Query(..., description="上传接口返回的对象键"),
    file_name: str | None = Query(default=None, description="下载显示的文件名"),
) -> Response:
    content, content_type = await file_service.load_object(object_key)
    download_name = file_name or object_key.rsplit("/", 1)[-1]
    # 文件下载需要直接控制响应头，属规范允许绕过 response_model 的场景
    return Response(
        content=content,
        media_type=content_type,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(download_name)}"},
    )


async def _submit_sds_parse(db: AsyncSession, row: Any, user_id: str) -> uuid.UUID:
    """把一条 SDS 的解析排进后台任务（上传后自动解析、批量解析都走这里）。"""
    from app.modules.research.safety_assessment import repository as _repo
    from app.modules.research.safety_assessment.service import sds_parser as _parser

    file_id = row.id
    row.parsed = {"status": "parsing"}
    row.parse_error = None
    await db.commit()

    async def _runner(job_id: uuid.UUID) -> dict[str, object]:
        async with async_session_factory() as session:
            target = await _repo.get_sds_file(session, file_id)
            if target is None:
                return {"file_id": str(file_id), "skipped": True}
            await _parser.parse_and_store(session, target, user_id)
        return {"file_id": str(file_id)}

    job_id = await submit_job(SDS_PARSE_JOB, _runner)
    logger.info(
        "sds parse submitted",
        extra={"biz_module": "research", "sds_file_id": str(file_id), "job_id": str(job_id)},
    )
    return job_id


def _to_read(row: SaSdsFile) -> schemas.SdsFileRead:
    """把 SDS 记录（含 parsed JSON）摊平成前端列表需要的字段。"""
    parsed = row.parsed or {}
    result = parsed.get("result") or {}
    physical = result.get("physical_properties") or {}
    status = parsed.get("status") or ("failed" if row.parse_error else "pending")
    return schemas.SdsFileRead(
        id=row.id,
        cas_number=row.cas_number,
        file_name=row.file_name,
        file_size=row.file_size,
        object_key=row.object_key,
        status=status,
        product_name=result.get("product_name"),
        signal_word=physical.get("signal_word"),
        ghs_codes=result.get("ghs_codes") or [],
        hazard_statements=result.get("hazard_statements") or [],
        physical_state=physical.get("physical_state"),
        is_flammable=physical.get("is_flammable"),
        is_toxic=physical.get("is_toxic"),
        is_corrosive=physical.get("is_corrosive"),
        is_explosive=physical.get("is_explosive"),
        flash_point=physical.get("flash_point"),
        boiling_point=physical.get("boiling_point"),
        lel=physical.get("lel"),
        uel=physical.get("uel"),
        error=parsed.get("error") or row.parse_error,
        created_at=row.created_at,
    )


@router.get(
    "/reactions/{reaction_id}/sds",
    response_model=schemas.SaSdsListApiResponse,
    summary="反应的 SDS 文件列表（含解析状态与危害摘要）",
)
async def list_sds_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_READ)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaSdsListApiResponse:
    rows = await repo.list_sds_of_reaction(db, reaction_id)
    return schemas.SaSdsListApiResponse(data=[_to_read(row) for row in rows])


@router.post(
    "/reactions/{reaction_id}/sds/{file_id}/parse",
    response_model=schemas.SaSdsParseApiResponse,
    summary="触发 SDS 解析（异步任务，避免占用请求）",
)
async def parse_sds_api(
    reaction_id: uuid.UUID,
    file_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaSdsParseApiResponse:
    row = await repo.get_sds_file(db, file_id)
    if row is None:
        raise AppException(status_code=404, message="SDS 文件不存在或已删除")

    job_id = await _submit_sds_parse(db, row, str(current_user.id))
    return schemas.SaSdsParseApiResponse(data=schemas.SdsParseResult(file_id=file_id, status="parsing", job_id=job_id))


@router.post(
    "/reactions/{reaction_id}/sds/parse-pending",
    response_model=schemas.SaSdsParsePendingApiResponse,
    summary="批量解析该反应下尚未解析/解析失败的 SDS",
)
async def parse_pending_sds_api(
    reaction_id: uuid.UUID,
    current_user: RequiredUser,
    ctx: PermissionContext = Depends(require_permission(_PERM_UPDATE)),
    db: AsyncSession = Depends(get_db),
) -> schemas.SaSdsParsePendingApiResponse:
    rows = await repo.list_sds_of_reaction(db, reaction_id)
    pending = [row for row in rows if (row.parsed or {}).get("status") not in ("done", "succeeded", "parsing")]
    submitted: list[schemas.SdsParsePendingItem] = []
    for row in pending:
        job_id = await _submit_sds_parse(db, row, str(current_user.id))
        submitted.append(schemas.SdsParsePendingItem(file_id=row.id, job_id=job_id, file_name=row.file_name))
    return schemas.SaSdsParsePendingApiResponse(
        data=schemas.SdsParsePendingResult(submitted=submitted, skipped=len(rows) - len(pending))
    )


__all__ = ["router"]
