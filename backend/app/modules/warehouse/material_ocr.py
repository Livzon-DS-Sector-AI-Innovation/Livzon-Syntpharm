"""物料档案 OCR：上传图片/PDF → 后台识别 → 前端轮询结果预填表单。

只做表单预填：不保存原件、不写数据库；失败时返回可读原因，仍可手工录入。
识别管线采用视觉模型优先、PaddleOCR / PDF 文本 + 文本模型兜底；视觉模型
返回全空字段时视为不可用，自动降级，避免把空白识别当成成功。
"""

from __future__ import annotations

import asyncio
import base64
import io
import logging
import os
import tempfile
import threading
from typing import Any

from pydantic import BaseModel

from app.core.exceptions import AppException
from app.core.job_store import JobStore, start_job
from app.core.llm.client import llm_client
from app.modules.warehouse.schemas import MaterialOcrResultPayload
from app.shared.config_reader import get_module_setting, get_module_setting_int
from app.shared.module_settings import resolve_feature_llm

logger = logging.getLogger(__name__)

MODULE = "warehouse"
JOB_NAME = "warehouse.material-ocr"
DEFAULT_MAX_MB = 20
DEFAULT_ALLOWED_MIME = "application/pdf,image/jpeg,image/png,image/webp"

material_ocr_job_store = JobStore()

# PaddleOCR 单例内部没有执行锁（shared/ocr_service.py 的 _ocr_lock 只保护初始化），
# 移入线程池后必须串行调用，避免多线程并发推断触发原生库崩溃。
_OCR_EXEC_LOCK = threading.Lock()


def _run_ocr_sync(path: str) -> str:
    """在线程池内执行 OCR；全局锁保证同一时刻只有一个推断任务。"""
    from app.shared.ocr_service import get_ocr_service

    with _OCR_EXEC_LOCK:
        return get_ocr_service().extract_text(path)


_MATERIAL_OCR_PROMPT = """你是原料药厂的仓储物料档案助手。
请从「物料入库验收单」「供应商报告单」或「物料标签」中提取物料档案字段，只返回 JSON：
{
  "name": "物料/产品名称",
  "material_code": "物料编码（没有则空字符串）",
  "spec": "规格",
  "unit": "单位（kg、L 等）",
  "supplier_name": "供应商名称",
  "producer_name": "生产商",
  "material_attribute": "物态/物料属性（固体、液体、气体等）",
  "confidence": 0.0
}
提取规则：
1. 物料编码取「物料编码」列，不要取物料单号、请验单号、批号；
2. 物料名称取「物料名称」列，保留括号内的等级说明；
3. 规格取「规格型号」或「规格」列，原样返回；
4. 单位取数量单位（如 kg、L、桶）；
5. 供应商取「供应商名称」列；只有单据明确标注「生产商/制造商」时才填 producer_name，否则留空；
6. 物态按物料名称/外观判断（粗品、粉末、固体→固体；液体→液体），无法判断留空；
7. 无法确认的字段留空字符串，禁止编造；
8. confidence 用 0~1 表示整体识别把握度。"""

_EXPECTED_KEYS = ["name", "material_code", "spec", "supplier_name"]


async def load_upload_limits() -> tuple[int, set[str]]:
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


def _payload_is_empty(payload: BaseModel) -> bool:
    """所有业务字段都为空视为「模型没看到内容」。"""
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
    """单据识别管线：视觉模型优先，OCR / PDF 文本 + 文本模型兜底。"""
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
            logger.exception(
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
            logger.exception(
                "pdf vision extraction unavailable, fallback to text",
                extra={"biz_module": MODULE, "error_type": exc.__class__.__name__},
            )
        text = await asyncio.to_thread(_pdf_text, data)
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
    choice = await resolve_feature_llm(
        "warehouse",
        "MATERIAL_OCR_VISION_AI_CONFIG",
        feature_label="物料单据视觉识别",
        expected_type="vision",
    )
    raw = await llm_client.chat_vision_json(
        prompt,
        [image_url],
        config_id=choice.config_id,
        model_name=choice.model_name,
        expected_keys=expected_keys,
        feature_name=choice.feature_name,
    )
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

    images = await asyncio.to_thread(
        convert_from_bytes,
        data,
        first_page=1,
        last_page=1,
        fmt="png",
        dpi=200,
    )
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
    choice = await resolve_feature_llm(
        "warehouse",
        "MATERIAL_OCR_TEXT_AI_CONFIG",
        feature_label="物料信息文本解析",
        expected_type="text",
    )
    raw = await llm_client.chat_json(
        messages,
        config_id=choice.config_id,
        model_name=choice.model_name,
        expected_keys=expected_keys,
        feature_name=choice.feature_name,
    )
    return payload_model.model_validate(raw)


def _pdf_text(data: bytes) -> str:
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
            logger.exception("temp pdf cleanup failed", extra={"biz_module": MODULE})


async def _ocr_text(data: bytes, file_name: str) -> str:
    suffix = os.path.splitext(file_name)[1] or ".png"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as handle:
        handle.write(data)
        temp_path = handle.name
    try:
        return await asyncio.to_thread(_run_ocr_sync, temp_path)
    except Exception as exc:  # noqa: BLE001 - OCR 失败转业务错误
        logger.exception("ocr extraction failed", extra={"biz_module": MODULE})
        raise AppException(message="文档 OCR 识别失败，请上传更清晰的原件或人工录入") from exc
    finally:
        try:
            os.unlink(temp_path)
        except OSError:
            logger.exception("temp image cleanup failed", extra={"biz_module": MODULE})


async def submit_material_ocr(
    *,
    data: bytes,
    file_name: str,
    content_type: str | None,
) -> str:
    """校验文件并提交后台识别任务，返回 job_id。"""
    max_mb, allowed = await load_upload_limits()
    mime = validate_upload(
        file_name=file_name,
        content_type=content_type,
        size=len(data),
        max_mb=max_mb,
        allowed=allowed,
    )
    job_id = start_job(
        material_ocr_job_store,
        JOB_NAME,
        lambda _job_id: _run_material_ocr(data=data, mime=mime, file_name=file_name),
    )
    logger.info(
        "material ocr submitted",
        extra={"biz_module": MODULE, "job_id": job_id},
    )
    return job_id


async def _run_material_ocr(*, data: bytes, mime: str, file_name: str) -> dict[str, Any]:
    payload = await extract_document_payload(
        data,
        mime,
        file_name,
        prompt=_MATERIAL_OCR_PROMPT,
        payload_model=MaterialOcrResultPayload,
        expected_keys=_EXPECTED_KEYS,
    )
    logger.info(
        "material ocr completed",
        extra={"biz_module": MODULE, "confidence": payload.confidence},
    )
    return payload.model_dump(mode="json")
