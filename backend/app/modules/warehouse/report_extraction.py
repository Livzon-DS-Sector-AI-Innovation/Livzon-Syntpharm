"""供应商报告单上传与 AI 识别。

链路：上传（MIME/大小校验）→ MinIO 存档 → ``core/jobs`` 异步识别
→ 视觉模型优先、PaddleOCR + 文本模型兜底 → 结构化落库 → 人工校对确认。

识别在后台任务里进行，绝不占用 HTTP 请求线程；任何失败都会把记录置为
``failed`` 并写入可读的中文原因，不会静默丢失。
"""

from __future__ import annotations

import base64
import io
import json
import logging
import os
import tempfile
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import storage
from app.core.database import async_session_factory
from app.core.exceptions import AppException, NotFoundException
from app.core.jobs import submit_job
from app.core.llm.client import llm_client
from app.modules.warehouse.models import SupplierReportExtraction
from app.shared.config_reader import get_module_setting, get_module_setting_int

logger = logging.getLogger(__name__)

MODULE = "warehouse"
JOB_NAME = "warehouse.supplier-report-extract"
OBJECT_PREFIX = "supplier-reports"
MAX_FILE_NAME_LENGTH = 255
DEFAULT_MAX_MB = 20
DEFAULT_ALLOWED_MIME = "application/pdf,image/jpeg,image/png,image/webp"
MIME_EXTENSIONS = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
STATUS_PENDING = "pending"
STATUS_PROCESSING = "processing"
STATUS_EXTRACTED = "extracted"
STATUS_CONFIRMED = "confirmed"
STATUS_WRITTEN = "written_to_excel"
STATUS_FAILED = "failed"

_EXTRACTION_PROMPT = """你是原料药厂的仓储单据识别助手。请从供应商检验报告单中提取以下字段，并只返回 JSON：
{
  "material_name": "物料/产品名称",
  "material_code": "物料编码（没有则空字符串）",
  "supplier_name": "供应商名称",
  "supplier_batch_no": "供应商批号",
  "spec": "规格",
  "quantity": "数量（只保留数字）",
  "unit": "单位（kg、L 等）",
  "production_date": "生产日期 YYYY-MM-DD（没有则空字符串）",
  "expiry_date": "有效期至 YYYY-MM-DD（没有则空字符串）",
  "confidence": 0.0
}
要求：
1. 只输出 JSON，不要解释、不要 markdown 代码块；
2. 无法确认的字段留空字符串，禁止编造；
3. confidence 用 0~1 表示整体识别把握度。"""


class SupplierReportExtractionPayload(BaseModel):
    """识别结果的结构化载体。"""

    model_config = ConfigDict(extra="ignore")

    material_name: str | None = None
    material_code: str | None = None
    supplier_name: str | None = None
    supplier_batch_no: str | None = None
    spec: str | None = None
    quantity: Decimal | None = None
    unit: str | None = None
    production_date: date | None = None
    expiry_date: date | None = None
    confidence: float = 0.0

    @field_validator(
        "material_name",
        "material_code",
        "supplier_name",
        "supplier_batch_no",
        "spec",
        "unit",
        mode="before",
    )
    @classmethod
    def _clean_text(cls, value: Any) -> str | None:
        if value is None:
            return None
        text = str(value).strip()
        return text or None

    @field_validator("quantity", mode="before")
    @classmethod
    def _clean_quantity(cls, value: Any) -> Any:
        if value is None or value == "":
            return None
        if isinstance(value, int | float | Decimal):
            return value
        text = str(value).strip().replace(",", "").replace("，", "")
        digits = "".join(ch for ch in text if ch.isdigit() or ch in ".-")
        if not digits:
            return None
        try:
            return Decimal(digits)
        except InvalidOperation:
            return None

    @field_validator("production_date", "expiry_date", mode="before")
    @classmethod
    def _clean_date(cls, value: Any) -> Any:
        if value is None or value == "":
            return None
        if isinstance(value, date | datetime):
            return value
        if isinstance(value, int | float):
            try:
                return datetime.fromtimestamp(float(value) / 1000).date()
            except (OverflowError, OSError, ValueError):
                return None
        text = str(value).strip().replace("/", "-").replace(".", "-")
        for fmt in ("%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%Y%m%d", "%Y-%m"):
            try:
                return datetime.strptime(text, fmt).date()
            except ValueError:
                continue
        return None

    @field_validator("confidence", mode="before")
    @classmethod
    def _clean_confidence(cls, value: Any) -> float:
        try:
            number = float(value)
        except (TypeError, ValueError):
            return 0.0
        if number > 1:
            number = number / 100 if number <= 100 else 1.0
        return round(max(0.0, min(1.0, number)), 4)


async def load_report_limits() -> tuple[int, set[str]]:
    """读取上传限制：最大 MB 与允许的 MIME 列表。"""
    max_mb = await get_module_setting_int(MODULE, "WAREHOUSE_REPORT_MAX_MB", DEFAULT_MAX_MB)
    if max_mb <= 0:
        max_mb = DEFAULT_MAX_MB
    raw_mime = await get_module_setting(MODULE, "WAREHOUSE_REPORT_ALLOWED_MIME", DEFAULT_ALLOWED_MIME)
    allowed = {item.strip().lower() for item in raw_mime.split(",") if item.strip()}
    if not allowed:
        allowed = {item.strip() for item in DEFAULT_ALLOWED_MIME.split(",")}
    return max_mb, allowed


def validate_upload(*, file_name: str, content_type: str | None, size: int, max_mb: int, allowed: set[str]) -> str:
    """校验上传文件，返回规范化后的 MIME。"""
    if not file_name or not file_name.strip():
        raise AppException(message="文件名不能为空")
    mime = (content_type or "").split(";")[0].strip().lower()
    if mime not in allowed:
        raise AppException(message="不支持的文件类型，仅支持 PDF、JPG、PNG、WEBP")
    if size <= 0:
        raise AppException(message="上传文件为空")
    if size > max_mb * 1024 * 1024:
        raise AppException(message=f"文件超过 {max_mb}MB 限制，请压缩后重试")
    return mime


def _object_key(file_name: str, mime: str) -> str:
    suffix = MIME_EXTENSIONS.get(mime, os.path.splitext(file_name)[1].lower() or ".bin")
    return f"{OBJECT_PREFIX}/{uuid4().hex}{suffix}"


async def create_extraction(
    session: AsyncSession,
    *,
    file_name: str,
    data: bytes,
    content_type: str | None,
    created_by: UUID | None,
) -> SupplierReportExtraction:
    """校验并上传报告单，创建识别记录并提交异步任务。"""
    max_mb, allowed = await load_report_limits()
    mime = validate_upload(
        file_name=file_name,
        content_type=content_type,
        size=len(data),
        max_mb=max_mb,
        allowed=allowed,
    )
    if not storage.is_enabled():
        raise AppException(message="文件存储未启用，请联系管理员配置 MinIO")

    object_key = _object_key(file_name, mime)
    try:
        storage.upload_object(MODULE, object_key, data, len(data), content_type=mime)
    except Exception as exc:  # noqa: BLE001 - 统一转为业务错误
        logger.exception("supplier report upload failed")
        raise AppException(message="报告单上传失败，请稍后重试") from exc

    record = SupplierReportExtraction(
        file_name=file_name.strip()[:MAX_FILE_NAME_LENGTH],
        file_object_key=object_key,
        file_mime_type=mime,
        status=STATUS_PENDING,
        created_by=created_by,
    )
    session.add(record)
    await session.flush()
    record_id = record.id
    # 先提交再提交任务：后台任务用独立会话读记录，未提交会读不到而永久停在 pending
    await session.commit()

    job_id = await submit_job(JOB_NAME, lambda jid: run_extraction(jid, record_id))
    stored = await session.get(SupplierReportExtraction, record_id)
    if stored is None:
        raise AppException(message="报告单记录已丢失，请重新上传")
    stored.job_id = job_id
    await session.flush()
    logger.info(
        "supplier report extraction submitted",
        extra={"biz_module": MODULE, "extraction_id": str(record_id), "job_id": str(job_id)},
    )
    return stored


async def run_extraction(job_id: UUID, extraction_id: UUID) -> dict[str, Any]:
    """后台识别任务：视觉模型优先，OCR + 文本模型兜底。"""
    async with async_session_factory() as session:
        record = await session.get(SupplierReportExtraction, extraction_id)
        if record is None or record.is_deleted:
            logger.warning(
                "extraction record missing, skip job",
                extra={"biz_module": MODULE, "extraction_id": str(extraction_id), "job_id": str(job_id)},
            )
            return {"status": "skipped"}
        record.status = STATUS_PROCESSING
        record.job_id = job_id
        record.error_message = None
        await session.commit()
        object_key = record.file_object_key
        mime = record.file_mime_type or ""
        file_name = record.file_name

    try:
        file_bytes = _load_object_bytes(object_key)
        payload = await _extract_payload(file_bytes, mime, file_name)
        extracted = payload.model_dump(mode="json")
    except Exception as exc:  # noqa: BLE001 - 后台任务必须兜住所有异常
        logger.exception(
            "supplier report extraction failed",
            extra={"biz_module": MODULE, "extraction_id": str(extraction_id), "job_id": str(job_id)},
        )
        message = _readable_error(exc)
        async with async_session_factory() as session:
            record = await session.get(SupplierReportExtraction, extraction_id)
            if record is not None:
                record.status = STATUS_FAILED
                record.error_message = message
                await session.commit()
        return {"status": "failed", "message": message}

    async with async_session_factory() as session:
        record = await session.get(SupplierReportExtraction, extraction_id)
        if record is None:
            return {"status": "skipped"}
        record.status = STATUS_EXTRACTED
        record.extracted_data = extracted
        record.error_message = None
        await session.commit()

    logger.info(
        "supplier report extracted",
        extra={"biz_module": MODULE, "extraction_id": str(extraction_id), "job_id": str(job_id)},
    )
    return {"status": "extracted"}


def _load_object_bytes(object_key: str) -> bytes:
    result = storage.get_object(MODULE, object_key)
    if result is None:
        raise AppException(message="报告单原件不存在，可能已被清理，请重新上传")
    return result[0]


def _readable_error(exc: Exception) -> str:
    message = getattr(exc, "message", None)
    if isinstance(message, str) and message:
        return message
    if isinstance(exc, AppException):
        return str(exc.detail)
    return f"识别失败：{exc.__class__.__name__}，请重试或人工录入"


async def _extract_payload(data: bytes, mime: str, file_name: str) -> SupplierReportExtractionPayload:
    return await extract_document_payload(
        data,
        mime,
        file_name,
        prompt=_EXTRACTION_PROMPT,
        payload_model=SupplierReportExtractionPayload,
        expected_keys=["material_name", "supplier_batch_no", "quantity", "supplier_name"],
    )


def _payload_is_empty(payload: BaseModel) -> bool:
    """所有业务字段都为空视为「模型没看到内容」。

    视觉模型不支持图片时可能仍返回 200 + 全空 JSON（不抛异常），
    必须在管线里识别出来并降级，否则前端会拿到「识别成功但全是空」。
    """
    for key, value in payload.model_dump().items():
        if key == "confidence":
            continue
        if value not in (None, "", [], {}):
            return False
    return True


def _reject_empty[T: BaseModel](payload: T) -> T:
    if _payload_is_empty(payload):
        raise AppException(message="未识别到有效字段，请上传更清晰的原件或手工录入")
    return payload


async def extract_document_payload[T: BaseModel](
    data: bytes,
    mime: str,
    file_name: str,
    *,
    prompt: str,
    payload_model: type[T],
    expected_keys: list[str],
) -> T:
    """单据识别通用管线：视觉模型优先，OCR + 文本模型兜底。

    报告单识别与物料档案 OCR 共用；prompt 与输出模型由调用方传入。
    视觉返回全空字段时视为不可用，继续走 OCR + 文本模型。
    """
    if mime.startswith("image/"):
        try:
            vision_payload = await _extract_by_vision(
                data,
                mime,
                prompt=prompt,
                payload_model=payload_model,
                expected_keys=expected_keys,
            )
            if not _payload_is_empty(vision_payload):
                return vision_payload
            logger.warning(
                "vision extraction returned empty payload, fallback to ocr",
                extra={"biz_module": MODULE},
            )
        except Exception as exc:  # noqa: BLE001 - 视觉不可用时降级 OCR
            logger.warning(
                "vision extraction unavailable, fallback to ocr",
                extra={"biz_module": MODULE, "error_type": exc.__class__.__name__},
            )
        text = await _ocr_text(data, file_name)
        return _reject_empty(
            await _extract_by_text(
                text,
                prompt=prompt,
                payload_model=payload_model,
                expected_keys=expected_keys,
            )
        )

    if mime == "application/pdf":
        try:
            vision_payload = await _vision_from_pdf(
                data,
                prompt=prompt,
                payload_model=payload_model,
                expected_keys=expected_keys,
            )
            if not _payload_is_empty(vision_payload):
                return vision_payload
            logger.warning(
                "pdf vision extraction returned empty payload, fallback to text",
                extra={"biz_module": MODULE},
            )
        except Exception as exc:  # noqa: BLE001 - 视觉不可用时回退文本/OCR
            logger.warning(
                "pdf vision extraction unavailable, fallback to text",
                extra={"biz_module": MODULE, "error_type": exc.__class__.__name__},
            )
        text = _pdf_text(data, file_name)
        if text.strip():
            return _reject_empty(
                await _extract_by_text(
                    text,
                    prompt=prompt,
                    payload_model=payload_model,
                    expected_keys=expected_keys,
                )
            )
        text = await _ocr_text(data, file_name)
        return _reject_empty(
            await _extract_by_text(
                text,
                prompt=prompt,
                payload_model=payload_model,
                expected_keys=expected_keys,
            )
        )

    raise AppException(message="不支持的文件类型，请上传 PDF 或图片")


async def _extract_by_vision[T: BaseModel](
    data: bytes,
    mime: str,
    *,
    prompt: str,
    payload_model: type[T],
    expected_keys: list[str],
) -> T:
    encoded = base64.b64encode(data).decode("ascii")
    image_url = f"data:{mime};base64,{encoded}"
    raw = await llm_client.chat_vision_json(prompt, [image_url], expected_keys=expected_keys)
    return payload_model.model_validate(raw)


async def _vision_from_pdf[T: BaseModel](
    data: bytes,
    *,
    prompt: str,
    payload_model: type[T],
    expected_keys: list[str],
) -> T:
    """扫描版 PDF：首页转图片后走视觉模型。"""
    from pdf2image import convert_from_bytes

    images = convert_from_bytes(data, first_page=1, last_page=1, fmt="png", dpi=200)
    if not images:
        raise AppException(message="PDF 无法渲染为图片")
    buffer = io.BytesIO()
    images[0].save(buffer, format="PNG")
    return await _extract_by_vision(
        buffer.getvalue(),
        "image/png",
        prompt=prompt,
        payload_model=payload_model,
        expected_keys=expected_keys,
    )


async def _extract_by_text[T: BaseModel](
    text: str,
    *,
    prompt: str,
    payload_model: type[T],
    expected_keys: list[str],
) -> T:
    if not text.strip():
        raise AppException(message="未能从文档中提取到文字，请上传更清晰的原件")
    messages = [
        {"role": "system", "content": prompt},
        {"role": "user", "content": f"以下是文档识别出的文本：\n{text[:12000]}"},
    ]
    raw = await llm_client.chat_json(messages, expected_keys=expected_keys)
    return payload_model.model_validate(raw)


def _pdf_text(data: bytes, file_name: str) -> str:
    from app.platform.integrations.ai.document_parser import DocumentParser

    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as handle:
        handle.write(data)
        temp_path = handle.name
    try:
        return DocumentParser.extract_text(temp_path)
    except Exception:
        logger.warning("pdf text extraction failed", extra={"biz_module": MODULE}, exc_info=True)
        return ""
    finally:
        try:
            os.unlink(temp_path)
        except OSError:
            logger.debug("temp pdf cleanup failed", extra={"biz_module": MODULE})


async def _ocr_text(data: bytes, file_name: str) -> str:
    from app.shared.ocr_service import get_ocr_service

    suffix = os.path.splitext(file_name)[1] or ".png"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as handle:
        handle.write(data)
        temp_path = handle.name
    try:
        return get_ocr_service().extract_text(temp_path)
    except Exception as exc:  # noqa: BLE001 - OCR 失败转业务错误
        logger.exception("ocr extraction failed", extra={"biz_module": MODULE})
        raise AppException(message="文档 OCR 识别失败，请上传更清晰的原件或人工录入") from exc
    finally:
        try:
            os.unlink(temp_path)
        except OSError:
            logger.debug("temp image cleanup failed", extra={"biz_module": MODULE})


async def get_extraction(session: AsyncSession, extraction_id: UUID) -> SupplierReportExtraction:
    record = await session.get(SupplierReportExtraction, extraction_id)
    if record is None or record.is_deleted:
        raise NotFoundException("报告单识别记录", str(extraction_id))
    return record


async def list_extractions(
    session: AsyncSession,
    *,
    status: str | None = None,
    keyword: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[SupplierReportExtraction], int]:
    conditions: list[Any] = [SupplierReportExtraction.is_deleted.is_(False)]
    if status:
        conditions.append(SupplierReportExtraction.status == status)
    if keyword:
        conditions.append(SupplierReportExtraction.file_name.ilike(f"%{keyword.strip()}%"))

    total = await session.scalar(select(func.count()).select_from(SupplierReportExtraction).where(*conditions))
    result = await session.execute(
        select(SupplierReportExtraction)
        .where(*conditions)
        .order_by(SupplierReportExtraction.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return list(result.scalars().all()), int(total or 0)


async def confirm_extraction(
    session: AsyncSession,
    extraction_id: UUID,
    payload: SupplierReportExtractionPayload,
) -> SupplierReportExtraction:
    """人工校对保存：只允许从 extracted/confirmed 状态进入 confirmed。"""
    record = await get_extraction(session, extraction_id)
    if record.status not in (STATUS_EXTRACTED, STATUS_CONFIRMED, STATUS_WRITTEN):
        raise AppException(message="当前状态不允许校对，请等待识别完成")
    record.confirmed_data = payload.model_dump(mode="json")
    record.status = STATUS_CONFIRMED
    record.error_message = None
    await session.flush()
    await session.refresh(record)
    return record


async def mark_written_to_excel(
    session: AsyncSession,
    extraction_id: UUID,
    *,
    row_ref: str,
) -> SupplierReportExtraction:
    record = await get_extraction(session, extraction_id)
    record.status = STATUS_WRITTEN
    record.excel_write_status = "success"
    record.excel_row_ref = row_ref
    await session.flush()
    await session.refresh(record)
    return record


def confirmed_values(record: SupplierReportExtraction) -> dict[str, Any]:
    """取校对后（无则识别结果）的字段，供写 Excel 使用。"""
    data = record.confirmed_data or record.extracted_data or {}
    try:
        payload = SupplierReportExtractionPayload.model_validate(data)
    except Exception:  # noqa: BLE001 - 历史脏数据兜底
        logger.warning(
            "extraction payload invalid, use raw json",
            extra={"biz_module": MODULE, "extraction_id": str(record.id)},
        )
        return {key: value for key, value in data.items() if isinstance(value, str | int | float)}
    dumped = payload.model_dump(mode="json")
    return {key: value for key, value in dumped.items() if value not in (None, "")}


def serialize_extraction_data(data: dict[str, Any] | None) -> str:
    """调试用：安全序列化（不输出文件内容）。"""
    return json.dumps(data or {}, ensure_ascii=False)[:2000]


EXCEL_WRITE_JOB_NAME = "warehouse.report-write-excel"


async def run_excel_write(
    job_id: UUID,
    extraction_id: UUID,
    row_key: str | None,
) -> dict[str, Any]:
    """后台写请验表：避免在 HTTP 请求内操作共享盘文件。"""
    import asyncio

    from app.modules.warehouse import excel_adapter
    from app.modules.warehouse.inbound_config import load_excel_config

    async with async_session_factory() as session:
        record = await session.get(SupplierReportExtraction, extraction_id)
        if record is None or record.is_deleted:
            return {"status": "skipped"}
        if record.status not in (STATUS_CONFIRMED, STATUS_WRITTEN):
            return {"status": "skipped", "reason": "not_confirmed"}
        record.excel_write_status = "running"
        record.error_message = None
        values = confirmed_values(record)
        values.setdefault("inbound_date", datetime.now().date())
        await session.commit()

    config = await load_excel_config()
    try:
        result = await asyncio.to_thread(
            excel_adapter.write_confirmed_values,
            config,
            values,
            row_key_value=row_key,
        )
    except Exception as exc:  # noqa: BLE001 - 失败原因要回写给页面
        logger.exception(
            "excel write failed",
            extra={"biz_module": MODULE, "extraction_id": str(extraction_id), "job_id": str(job_id)},
        )
        message = _readable_error(exc)
        async with async_session_factory() as session:
            record = await session.get(SupplierReportExtraction, extraction_id)
            if record is not None:
                record.excel_write_status = "failed"
                record.error_message = message
                await session.commit()
        return {"status": "failed", "message": message}

    async with async_session_factory() as session:
        record = await session.get(SupplierReportExtraction, extraction_id)
        if record is not None:
            record.status = STATUS_WRITTEN
            record.excel_write_status = "success"
            record.excel_row_ref = str(result.row_number)
            record.error_message = None
            await session.commit()
    return {"status": "success", "row": result.row_number, "backup": result.backup_path}
