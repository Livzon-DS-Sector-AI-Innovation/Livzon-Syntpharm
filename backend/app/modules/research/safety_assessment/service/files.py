"""评估附件（结构文件、放热报告、工艺描述、SDS）的存取。

存储策略：MinIO 可用时写对象存储，否则退回本地 ``UPLOAD_DIR/research``（与 research 现有附件一致）。
对象键统一为 ``safety-assessment/{project_id}/{reaction_id}/{uuid}{ext}``，两种后端共用同一键。
"""

from __future__ import annotations

import asyncio
import logging
import re
import uuid
from pathlib import Path
from typing import Any

from fastapi import UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import storage
from app.core.config import get_settings
from app.core.database import async_session_factory
from app.core.exceptions import AppException
from app.core.jobs import submit_job
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment.constants import EQUATION_FORMATS
from app.modules.research.safety_assessment.models import SaMaterial, SaReaction, SaSdsFile, SaThermalStudy
from app.modules.research.safety_assessment.schemas import SaUploadResult
from app.modules.research.safety_assessment.service import equation as equation_service
from app.modules.research.safety_assessment.service import heat_parser

logger = logging.getLogger(__name__)

MODULE = "research"
#: 放热报告上传后的自动识别任务名
HEAT_PARSE_JOB = "safety_assessment_heat_report_parse"
#: 结构文件上传/重新解析任务名
STRUCTURE_PARSE_JOB = "safety_assessment_equation_parse"

KEY_PREFIX = "safety-assessment"

MAX_BYTES = 50 * 1024 * 1024
STRUCTURE_EXTS = frozenset({".cdxml", ".cdx", ".int"})
PDF_EXTS = frozenset({".pdf"})
DOCX_EXTS = frozenset({".docx"})
#: SDS 支持 PDF 与 Word（企业给的 SDS 常是 docx）
SDS_EXTS = PDF_EXTS | DOCX_EXTS

_SAFE_NAME = re.compile(r"[^A-Za-z0-9._-]+")


def _suffix(filename: str | None) -> str:
    return Path(filename or "").suffix.lower()


def _require_ext(filename: str | None, allowed: frozenset[str], hint: str) -> str:
    suffix = _suffix(filename)
    if suffix not in allowed:
        allowed_text = " / ".join(sorted(allowed))
        raise AppException(status_code=400, message=f"仅支持 {allowed_text} 格式，{hint}")
    return suffix


def build_object_key(project_id: uuid.UUID, reaction_id: uuid.UUID, filename: str | None) -> str:
    safe_ext = _SAFE_NAME.sub("", _suffix(filename)) or ".bin"
    return f"{KEY_PREFIX}/{project_id}/{reaction_id}/{uuid.uuid4().hex}{safe_ext}"


def _local_path(object_key: str) -> Path:
    base = Path(get_settings().UPLOAD_DIR) / MODULE
    return base / object_key


def _write(object_key: str, content: bytes, content_type: str) -> None:
    if storage.is_enabled():
        storage.upload_object(MODULE, object_key, content, len(content), content_type)
        return
    path = _local_path(object_key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)


def _read(object_key: str) -> tuple[bytes, str] | None:
    if storage.is_enabled():
        return storage.get_object(MODULE, object_key)
    path = _local_path(object_key)
    if not path.exists():
        return None
    return path.read_bytes(), "application/octet-stream"


async def store_object(object_key: str, content: bytes, content_type: str) -> None:
    """按对象键写存储（报告、模板等由服务端生成的文件用）。"""
    await asyncio.to_thread(_write, object_key, content, content_type)


async def save_upload(
    file: UploadFile,
    project_id: uuid.UUID,
    reaction_id: uuid.UUID,
    allowed: frozenset[str],
    hint: str,
) -> tuple[SaUploadResult, bytes]:
    """校验并落盘，返回（上传结果, 内容），内容留给调用方解析。"""
    _require_ext(file.filename, allowed, hint)
    content = await file.read()
    if not content:
        raise AppException(status_code=400, message="文件是空的")
    if len(content) > MAX_BYTES:
        raise AppException(status_code=400, message=f"文件超过 {MAX_BYTES // (1024 * 1024)}MB 上限")

    object_key = build_object_key(project_id, reaction_id, file.filename)
    content_type = file.content_type or "application/octet-stream"
    await asyncio.to_thread(_write, object_key, content, content_type)
    logger.info(
        "safety assessment file stored",
        extra={"reaction_id": str(reaction_id), "object_key": object_key, "biz_module": "research"},
    )
    result = SaUploadResult(
        object_key=object_key,
        file_name=file.filename or object_key.rsplit("/", 1)[-1],
        file_size=len(content),
        content_type=content_type,
    )
    return result, content


async def load_object(object_key: str) -> tuple[bytes, str]:
    if not object_key.startswith(f"{KEY_PREFIX}/"):
        raise AppException(status_code=400, message="非法的文件键")
    found = await asyncio.to_thread(_read, object_key)
    if found is None:
        raise AppException(status_code=404, message="文件不存在或已被清理")
    return found


def guess_equation_format(filename: str | None) -> str:
    suffix = _suffix(filename).lstrip(".")
    return suffix if suffix in EQUATION_FORMATS else "manual"


async def attach_structure_file(
    db: AsyncSession,
    reaction_id: uuid.UUID,
    file: UploadFile,
    user_id: uuid.UUID | None,
) -> SaUploadResult:
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")

    result, content = await save_upload(
        file, reaction.project_id, reaction_id, STRUCTURE_EXTS, "请把 ChemDraw 文件另存为 .cdxml 后再上传"
    )
    reaction.equation_object_key = result.object_key
    reaction.equation_format = guess_equation_format(result.file_name)
    reaction.updated_by = user_id
    await db.flush()
    # 先提交再派发后台任务：解析在独立会话里读反应行，只 flush 会读不到。
    await db.commit()

    async def _runner(job_id: uuid.UUID) -> dict[str, object]:
        async with async_session_factory() as session:
            target = await repo.get_reaction(session, reaction_id)
            if target is None:
                return {"reaction_id": str(reaction_id), "skipped": True}
            parsed = _apply_equation_result(target, target.equation_format, content, reaction_id)
            backfilled = 0
            if parsed is not None and parsed.substances:
                backfilled = await _sync_materials_from_equation(session, reaction_id, parsed.substances, user_id)
            await session.commit()
            return {
                "reaction_id": str(reaction_id),
                "substances": len(parsed.substances) if parsed is not None else 0,
                "materials_backfilled": backfilled,
            }

    job_id = await submit_job(STRUCTURE_PARSE_JOB, _runner)
    logger.info(
        "safety assessment equation parse submitted",
        extra={
            "biz_module": "research",
            "reaction_id": str(reaction_id),
            "job_id": str(job_id),
            "object_key": result.object_key,
        },
    )
    return result.model_copy(update={"job_id": job_id})


async def reparse_equation(db: AsyncSession, reaction_id: uuid.UUID, user_id: uuid.UUID | None) -> dict[str, Any]:
    """重新解析已上传的结构文件，补齐方程式与物料结构式。

    用途：早先上传的文件是在"保存 SMILES"功能之前解析的，库里没有结构式；
    重新解析一次即可回填，不必让人再传一遍文件。
    """
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")
    key = (reaction.equation_object_key or "").strip()
    if not key:
        raise AppException(status_code=400, message="该反应还没有上传结构文件，请先在「文件」页签上传")

    content, _content_type = await load_object(key)
    parsed = _apply_equation_result(reaction, reaction.equation_format, content, reaction_id)
    if parsed is None:
        await db.flush()
        raise AppException(status_code=400, message=f"结构文件重新解析失败：{reaction.balance_message or '未知原因'}")

    backfilled = 0
    if parsed.substances:
        backfilled = await _sync_materials_from_equation(db, reaction_id, parsed.substances, user_id)
    reaction.updated_by = user_id
    await db.flush()
    logger.info(
        "safety assessment equation reparsed",
        extra={
            "biz_module": "research",
            "reaction_id": str(reaction_id),
            "substances": len(parsed.substances),
            "materials_backfilled": backfilled,
        },
    )
    return {
        "reaction_id": str(reaction_id),
        "equation_text": reaction.equation_text,
        "is_balanced": reaction.is_balanced,
        "substances": len(parsed.substances),
        "materials_backfilled": backfilled,
    }


async def submit_reparse_equation(reaction_id: uuid.UUID, user_id: uuid.UUID | None) -> uuid.UUID:
    """把「重新解析结构文件」提交为后台任务，返回任务 id。"""
    async with async_session_factory() as session:
        reaction = await repo.get_reaction(session, reaction_id)
        if reaction is None:
            raise AppException(status_code=404, message="反应评估不存在或已删除")
        if not (reaction.equation_object_key or "").strip():
            raise AppException(status_code=400, message="该反应还没有上传结构文件，请先在「文件」页签上传")

    async def _runner(job_id: uuid.UUID) -> dict[str, object]:
        async with async_session_factory() as session:
            data = await reparse_equation(session, reaction_id, user_id)
            await session.commit()
            return data

    return await submit_job(STRUCTURE_PARSE_JOB, _runner)


async def _sync_materials_from_equation(
    db: AsyncSession,
    reaction_id: uuid.UUID,
    substances: list[dict[str, Any]],
    user_id: uuid.UUID | None,
) -> int:
    """把解析出的反应物/产物补进物料清单。

    只追加、不删改已有行：物料可能已经人工维护过，自动解析不能覆盖人的输入。
    按「角色 + 名称」去重，重复上传同一文件不会产生重复物料。
    """
    backfilled = 0
    existing = await repo.list_materials(db, reaction_id)
    seen = {(row.role, row.name) for row in existing}
    #: 名称 → 已有物料：结构文件给出的 SMILES 比 CAS 查询更权威，回填到已有行
    by_name: dict[str, Any] = {row.name: row for row in existing}
    order = len(existing)

    for item in substances:
        role = item.get("role")
        if role not in ("reactant", "product"):
            continue
        name = (item.get("name") or item.get("formula") or item.get("smiles") or "").strip()
        if not name:
            continue
        name = name[:200]
        smiles = item.get("smiles")

        # 物料已存在时不新增，但要把结构式补上——否则手工建的物料永远没有结构图
        if (role, name) in seen:
            row = by_name.get(name)
            if row is not None:
                if smiles and not (row.smiles or "").strip():
                    row.smiles = smiles[:1000]
                    backfilled += 1
                if not row.molecular_formula and item.get("formula"):
                    row.molecular_formula = str(item["formula"])[:200]
                row.updated_by = user_id
            continue

        db.add(
            SaMaterial(
                reaction_id=reaction_id,
                role=role,
                name=name,
                molecular_formula=(item.get("formula") or None),
                smiles=(smiles[:1000] if smiles else None),
                # 备注留空给人工填写：结构式已存在 smiles 字段（表格「结构」列渲染），
                # 再往备注里写一份 SMILES 只会占掉业务人员的备注位置
                sort_order=order,
                created_by=user_id,
                updated_by=user_id,
            )
        )
        seen.add((role, name))
        order += 1

    return backfilled


def _equation_text(reactants: list[str], products: list[str]) -> str | None:
    """把解析出的物质清单拼成 `A + B -> C` 形式的方程式文本。"""
    if not reactants and not products:
        return None
    left = " + ".join(reactants) or "?"
    right = " + ".join(products) or "?"
    return f"{left} -> {right}"


def _equation_smiles(substances: list[dict[str, object]]) -> dict[str, list[str]] | None:
    """从解析明细里抽出两侧 SMILES，供概览页画「反应物 → 产物」结构图。

    没有 SMILES（例如通用 MDL 解析）时返回 None：宁可不画，也不要画错。
    """
    reactants: list[str] = []
    products: list[str] = []
    for item in substances:
        smiles = str(item.get("smiles") or "").strip()
        if not smiles:
            continue
        bucket = reactants if item.get("role") == "reactant" else products
        if smiles not in bucket:
            bucket.append(smiles)
    if not reactants or not products:
        return None
    return {"reactants": reactants, "products": products}


def _apply_equation_result(
    reaction: SaReaction,
    equation_format: str | None,
    content: bytes,
    reaction_id: uuid.UUID,
) -> equation_service.EquationResult | None:
    """调用方程式解析并把结论写回反应；任何失败都降级为提示，不抛给上传接口。"""
    try:
        parsed = equation_service.assess_equation(equation_format, content)
    except AppException as error:
        # 本次文件解析不了，旧文件的方程式文本必须清掉，否则会张冠李戴。
        reaction.equation_text = None
        reaction.is_balanced = None
        reaction.balance_message = f"自动解析失败：{error.message}"
        logger.warning(
            "safety assessment equation parse rejected",
            extra={"reaction_id": str(reaction_id), "biz_module": "research", "reason": error.message},
        )
        return None
    except Exception:
        reaction.equation_text = None
        reaction.is_balanced = None
        reaction.balance_message = "自动解析失败，请手工核对方程式"
        logger.exception(
            "safety assessment equation parse crashed",
            extra={"reaction_id": str(reaction_id), "biz_module": "research"},
        )
        return None

    reaction.equation_text = _equation_text(parsed.reactants, parsed.products)
    reaction.is_balanced = parsed.is_balanced
    reaction.balance_message = parsed.message
    reaction.equation_smiles = _equation_smiles(parsed.substances)
    return parsed


async def attach_thermal_report(
    db: AsyncSession,
    reaction_id: uuid.UUID,
    file: UploadFile,
    user_id: uuid.UUID | None,
) -> SaUploadResult:
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")

    result, content = await save_upload(file, reaction.project_id, reaction_id, PDF_EXTS, "放热报告请上传 PDF")
    study = SaThermalStudy(
        reaction_id=reaction_id,
        file_name=result.file_name,
        object_key=result.object_key,
        file_size=result.file_size,
        source="pdf",
        notes="已上传，正在自动识别放热参数…",
        created_by=user_id,
        updated_by=user_id,
    )
    db.add(study)
    await db.flush()
    study_id = study.id

    # 上传即识别：用户不必再跑一趟「热释放」页签点按钮。
    # 先 commit 再派发后台任务——后台在另一个会话里读这行，只 flush 会读不到
    # （HAZOP 那次卡死就是踩了这个坑）。
    await db.commit()

    owner_id = str(user_id) if user_id else None

    async def _runner(job_id: uuid.UUID) -> dict[str, object]:
        async with async_session_factory() as session:
            target = await repo.get_reaction(session, reaction_id)
            row = await session.get(SaThermalStudy, study_id)
            if target is None or row is None:
                return {"reaction_id": str(reaction_id), "skipped": True}
            try:
                summary = await heat_parser.parse_and_store(
                    session,
                    target,
                    row,
                    content,
                    result.file_name,
                    result.object_key,
                    result.file_size,
                    owner_id,
                )
            except AppException as error:
                row.notes = f"放热报告自动识别失败：{error.message}"
                await session.commit()
                raise
            await session.commit()
        return summary

    await submit_job(HEAT_PARSE_JOB, _runner)
    logger.info(
        "thermal report auto parse submitted",
        extra={"reaction_id": str(reaction_id), "object_key": result.object_key, "biz_module": "research"},
    )
    return result


async def attach_sds_file(
    db: AsyncSession,
    reaction_id: uuid.UUID,
    file: UploadFile,
    user_id: uuid.UUID | None,
    cas_number: str | None,
) -> SaUploadResult:
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")

    result, _content = await save_upload(
        file, reaction.project_id, reaction_id, SDS_EXTS, "SDS 请上传 PDF 或 DOCX（.doc 请先另存为 docx）"
    )
    hazard = await repo.get_hazard_by_cas(db, cas_number) if cas_number else None
    db.add(
        SaSdsFile(
            hazard_id=hazard.id if hazard else None,
            cas_number=cas_number,
            file_name=result.file_name,
            object_key=result.object_key,
            file_size=result.file_size,
            content_type=result.content_type,
            created_by=user_id,
            updated_by=user_id,
        )
    )
    await db.flush()
    return result


def extract_docx_text(content: bytes) -> str:
    """抽取 .docx 正文，供工艺描述使用；失败返回空串由调用方提示。"""
    from io import BytesIO

    from docx import Document

    document = Document(BytesIO(content))
    return "\n".join(p.text for p in document.paragraphs if p.text.strip())


async def attach_process_description(
    db: AsyncSession,
    reaction_id: uuid.UUID,
    file: UploadFile,
    user_id: uuid.UUID | None,
) -> tuple[SaUploadResult, str]:
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")

    result, content = await save_upload(
        file, reaction.project_id, reaction_id, DOCX_EXTS, "请上传 .docx（.doc 请先另存为 docx）"
    )
    text = await asyncio.to_thread(extract_docx_text, content)
    if not text.strip():
        raise AppException(status_code=400, message="未能从文档中读到正文，请确认为可复制的 .docx")
    reaction.process_description = text
    reaction.process_object_key = result.object_key
    reaction.process_file_name = result.file_name
    reaction.updated_by = user_id
    await db.flush()
    return result, text
