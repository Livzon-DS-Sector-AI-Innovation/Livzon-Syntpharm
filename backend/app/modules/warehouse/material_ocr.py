"""物料档案 OCR：上传图片/PDF → 后台识别 → 前端轮询结果预填表单。

只做表单预填：不保存原件、不写数据库；失败时返回可读原因，仍可手工录入。
识别管线复用 ``report_extraction.extract_document_payload``（视觉模型优先、
PaddleOCR + 文本模型兜底）。
"""

from __future__ import annotations

import logging
from typing import Any

from app.core.job_store import JobStore, start_job
from app.modules.warehouse.report_extraction import (
    extract_document_payload,
    load_report_limits,
    validate_upload,
)
from app.modules.warehouse.schemas import MaterialOcrResultPayload

logger = logging.getLogger(__name__)

MODULE = "warehouse"
JOB_NAME = "warehouse.material-ocr"

material_ocr_job_store = JobStore()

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


async def submit_material_ocr(
    *,
    data: bytes,
    file_name: str,
    content_type: str | None,
) -> str:
    """校验文件并提交后台识别任务，返回 job_id。"""
    max_mb, allowed = await load_report_limits()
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
