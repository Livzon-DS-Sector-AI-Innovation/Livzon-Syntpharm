"""SDS（化学品安全技术说明书）解析：PDF 抽文本 → LLM 提取危害 → 写危害档案。

与原 safety-assessment 系统保持一致的关键点：

- 危害标志（易燃/有毒/腐蚀/易爆）**由 GHS 代码推导**，不采信 LLM 直接给的布尔值，
  避免模型判断漂移；
- GHS 代码缺失时，从 H/P 语句里反正则回收，组合码（`P305+P351`）保持原样；
- 物理性质保留 SDS 原文（闪点、沸点等），本期不做单位换算，避免引入额外依赖与换算误差。

与原系统的差异：不调用 pint 做摄氏/开尔文标准化，因此 `flash_point` 等字段存的是
原文文本；需要数值时由人工按 notes 里的条件判断。
"""

from __future__ import annotations

import asyncio
import logging
import re
import uuid
from datetime import UTC, datetime
from io import BytesIO
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.core.llm import llm_client
from app.core.llm.exceptions import LLMError
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment.models import SaMaterialHazard, SaSdsFile
from app.modules.research.safety_assessment.service import llm_config

logger = logging.getLogger(__name__)

#: 送给模型的正文上限：SDS 通常 10~30 页，只取前半部分即可覆盖 1~9 章关键数据
MAX_TEXT_CHARS = 24000

#: 急性毒性 1~3 级的 H 码（H302/H312/H332 属「有害」级，不算「有毒」）
TOXIC_ACUTE_CODES = frozenset({"H300", "H301", "H310", "H311", "H330", "H331"})

#: H/P 代码（含 `H301 + H311` 这类组合）
_CODE_PATTERN = re.compile(r"[HP]\d{3}(?:\s*\+\s*[HP]\d{3})*")

SYSTEM_PROMPT = "你是一个化学品安全技术说明书(SDS)分析专家。只返回 JSON，不要返回其他内容。找不到的字段用 null。"

USER_PROMPT_TEMPLATE = """请从以下 SDS 文本中提取信息，返回 JSON。提取前先在 reasoning 里逐步说明依据。

规则：
1) SDS 未注明测量条件时，按标准条件理解（沸点=1 atm，蒸气压=25℃，闪点=常压）；
2) SDS 明确注明非标准条件（如减压蒸馏、压强≠101.325 kPa）时，对应字段返回 null，并在 notes 里原文记录条件；
3) 不要混合不同测量的条件（例如不要把 A 的压强条件写到 B 的闪点上）；
4) 1013 hPa = 101.325 kPa = 1 atm，属于标准大气压，不要当成非标准；
5) 物理性质字段逐字保留 SDS 原文表述（如 "11 °C"、"284 K"、"不适用"），不要换算单位。

{{
  "reasoning": "逐步分析过程",
  "product_name": "产品/物质名称（SDS 第 1 章）",
  "signal_word": "危险 / 警告 / 或 null",
  "ghs_codes": ["只填 H 码与 P 码（如 H225、P210、P305+P351），不要填「易燃液体 类别2」这类中文危险性类别"],
  "hazard_statements": ["H 码 + 中文描述，如 H315 造成皮肤刺激"],
  "precautionary_statements": ["P 码 + 中文描述"],
  "flash_point": "闪点原文，或 null",
  "boiling_point": "沸点原文，非标准压强时返回 null 并写入 notes",
  "melting_point": "熔点原文，或 null",
  "autoignition_temp": "自燃温度原文，或 null",
  "vapor_pressure": "蒸气压原文，非标准温度时返回 null 并写入 notes",
  "lel": "爆炸下限（数字，单位 %），或 null",
  "uel": "爆炸上限（数字，单位 %），或 null",
  "ld50_oral": "LD50 经口原文，或 null",
  "lc50_inhalation": "LC50 吸入原文，或 null",
  "physical_state": "按「外观与性状」判断：固体 / 液体 / 气体，判断不了返回 null",
  "notes": "只记录 SDS 中明确写出的条件，如 沸点: 110°C at 150 kPa"
}}

SDS 文本：
{text}"""


def extract_docx_text(content: bytes) -> str:
    """抽取 .docx 正文与表格。

    SDS 的第 9 节理化特性经常是表格（外观/闪点/沸点分两列），只读段落会漏掉，
    所以段落与表格都读，表格按「单元格 | 单元格」拼成一行。
    """
    from docx import Document

    try:
        document = Document(BytesIO(content))
    except Exception as error:  # noqa: BLE001 - 损坏或非 docx
        raise AppException(status_code=400, message=f"SDS 文件读取失败：{error}") from error

    lines = [paragraph.text.strip() for paragraph in document.paragraphs if paragraph.text.strip()]
    for table in document.tables:
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells]
            if any(cells):
                lines.append(" | ".join(cells))
    text = "\n".join(lines)
    if not text.strip():
        raise AppException(status_code=400, message="SDS 文档里没有可提取的文字")
    return text[:MAX_TEXT_CHARS]


def extract_sds_text(content: bytes, file_name: str | None, content_type: str | None = None) -> str:
    """按后缀（缺失时按 content_type）选 PDF / DOCX 抽取。"""
    suffix = (file_name or "").lower().rsplit(".", 1)[-1] if "." in (file_name or "") else ""
    if suffix == "docx" or (content_type or "").endswith("wordprocessingml.document"):
        return extract_docx_text(content)
    return extract_pdf_text(content)


def extract_pdf_text(content: bytes) -> str:
    """抽取 PDF 正文（pdfplumber）；解析不出文本时给出可读提示。"""
    import pdfplumber

    try:
        with pdfplumber.open(BytesIO(content)) as pdf:
            pages = [page.extract_text() or "" for page in pdf.pages]
    except Exception as error:  # noqa: BLE001 - pdfplumber 抛的异常类型不稳定
        raise AppException(status_code=400, message=f"SDS 文件读取失败：{error}") from error

    text = "\n".join(pages).strip()
    if not text:
        raise AppException(status_code=400, message="SDS 文件里没有可提取的文字（可能是扫描件，需要 OCR）")
    return text[:MAX_TEXT_CHARS]


_FLASH_IN_NOTE = re.compile(r"闪点[：:]?\s*(-?\d+(?:\.\d+)?)\s*(?:°\s*C|℃|摄氏度)?", re.I)


def flash_point_from_notes(physical: dict[str, Any]) -> str | None:
    """闪点字段为空时，从 notes 里再捞一次。

    模型有时把「闪点: 9.7 °C (10 百帕)」写进 notes、把 flash_point 留空，
    结果火险分类判成「不适用」——甲醇明明是甲类。
    """
    existing = str(physical.get("flash_point") or "").strip()
    if existing and re.search(r"-?\d", existing):
        return existing
    notes = str(physical.get("notes") or "")
    match = _FLASH_IN_NOTE.search(notes)
    if match:
        return f"{match.group(1)} °C"
    return None


def _h_codes_of(code: str) -> list[str]:
    """把 `H301 + H311 + H331` 拆成单个 H 码。"""
    return [part.strip() for part in code.split("+") if part.strip().startswith("H")]


def split_codes(statements: list[str], precautions: list[str]) -> list[str]:
    """LLM 没给 ghs_codes 时，从 H/P 语句里回收代码。"""
    found: set[str] = set()
    for statement in [*statements, *precautions]:
        if not isinstance(statement, str):
            continue
        for match in _CODE_PATTERN.findall(statement):
            found.add(re.sub(r"\s*\+\s*", "+", match))
    return sorted(found)


def derive_flags(ghs_codes: list[str]) -> dict[str, bool]:
    """由 GHS 代码推导危害标志（UN GHS 编号区间），不采信模型给的是/否。"""
    parts = [part for code in ghs_codes for part in _h_codes_of(code)]
    return {
        "is_explosive": any("H200" <= code <= "H209" for code in parts),
        "is_flammable": any("H220" <= code <= "H229" for code in parts),
        "is_toxic": any(code in TOXIC_ACUTE_CODES or "H340" <= code <= "H373" for code in parts),
        "is_corrosive": any(code in ("H314", "H318") for code in parts),
    }


def _clean(value: Any, limit: int = 200) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text[:limit] if text else None


def _is_code(value: str) -> bool:
    """判断是否真的是 H/P 代码（模型有时会把中文危险性类别塞进 ghs_codes）。"""
    return bool(_CODE_PATTERN.fullmatch(value.replace(" ", "")))


def normalize_result(raw: dict[str, Any]) -> dict[str, Any]:
    """把模型返回整理成落库结构：补代码、推导标志、收敛空值。"""
    statements = [str(item) for item in (raw.get("hazard_statements") or []) if item]
    precautions = [str(item) for item in (raw.get("precautionary_statements") or []) if item]
    # 只保留真正的 H/P 代码：模型可能返回「易燃液体 类别2」这类中文类别名，
    # 直接拿去做危害标志推导会把「高度易燃」误判成不易燃。
    declared = [str(item).strip() for item in (raw.get("ghs_codes") or []) if item]
    ghs_codes = [item for item in declared if _is_code(item)]
    if not ghs_codes:
        ghs_codes = split_codes(statements, precautions)

    flags = derive_flags(ghs_codes)

    physical = {
        "signal_word": _clean(raw.get("signal_word"), 50),
        "flash_point": _clean(raw.get("flash_point"), 100),
        "boiling_point": _clean(raw.get("boiling_point"), 100),
        "melting_point": _clean(raw.get("melting_point"), 100),
        "autoignition_temp": _clean(raw.get("autoignition_temp"), 100),
        "vapor_pressure": _clean(raw.get("vapor_pressure"), 100),
        "lel": _clean(raw.get("lel"), 50),
        "uel": _clean(raw.get("uel"), 50),
        "ld50_oral": _clean(raw.get("ld50_oral"), 100),
        "lc50_inhalation": _clean(raw.get("lc50_inhalation"), 100),
        "physical_state": _clean(raw.get("physical_state"), 50),
        "notes": _clean(raw.get("notes"), 500),
        **flags,
    }

    return {
        "product_name": _clean(raw.get("product_name"), 200),
        "ghs_codes": ghs_codes,
        "hazard_statements": statements,
        "precautionary_statements": precautions,
        "physical_properties": physical,
        "reasoning": _clean(raw.get("reasoning"), 2000),
    }


async def parse_sds_text(text: str) -> dict[str, Any]:
    """调用 LLM 解析 SDS 正文；LLM 不可用时抛 AppException（由上层转成解析失败）。"""
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": USER_PROMPT_TEMPLATE.format(text=text)},
    ]
    try:
        config_id, model_name = await llm_config.resolve_llm_choice()
        raw = await llm_client.chat_json(
            messages,
            config_id=config_id,
            model_name=model_name,
            expected_keys=None,
            feature_name=llm_config.FEATURE_LABEL,
        )
    except LLMError as error:
        logger.warning("sds llm failed", extra={"biz_module": "research", "reason": str(error)[:200]})
        raise AppException(status_code=502, message=f"AI 解析暂时不可用：{error}") from error
    return normalize_result(raw)


async def parse_and_store(db: AsyncSession, sds_file: SaSdsFile, user_id: str | None = None) -> None:
    """解析单个 SDS 并把结果写入危害档案；失败只记录原因，不抛给调用方。"""
    from app.modules.research.safety_assessment.service import files as file_service

    sds_file.parsed = {"status": "parsing", "started_at": datetime.now(UTC).isoformat()}
    await db.commit()

    try:
        # 读对象存储偶发瞬时失败（后端刚启动、并发读同一批文件），重试一次再判失败；
        # 否则一份 SDS 会因一次抖动被标成 failed，用户只能手动重解析。
        try:
            content, _ = await file_service.load_object(sds_file.object_key)
        except AppException:
            await asyncio.sleep(3)
            content, _ = await file_service.load_object(sds_file.object_key)
        text = extract_sds_text(content, sds_file.file_name, sds_file.content_type)
        normalized = await parse_sds_text(text)
    except AppException as error:
        sds_file.parsed = {"status": "failed", "error": error.message}
        sds_file.parse_error = error.message
        await db.commit()
        logger.warning(
            "sds parse failed",
            extra={"biz_module": "research", "sds_file_id": str(sds_file.id), "reason": error.message[:200]},
        )
        return
    except Exception:
        message = "SDS 解析失败，请检查文件是否完整"
        sds_file.parsed = {"status": "failed", "error": message}
        sds_file.parse_error = message
        await db.commit()
        logger.exception(
            "sds parse crashed",
            extra={"biz_module": "research", "sds_file_id": str(sds_file.id)},
        )
        return

    cas_number = (sds_file.cas_number or "").strip() or None
    hazard_written = False
    if cas_number:
        hazard = await repo.get_hazard_by_cas(db, cas_number)
        if hazard is None:
            hazard = SaMaterialHazard(
                cas_number=cas_number,
                name=normalized.get("product_name") or cas_number,
                source="sds",
                created_by=user_id,
                updated_by=user_id,
            )
            db.add(hazard)
        else:
            hazard.name = normalized.get("product_name") or hazard.name
            hazard.updated_by = uuid.UUID(user_id) if user_id else None
        hazard.ghs_codes = normalized["ghs_codes"]
        hazard.hazard_statements = normalized["hazard_statements"]
        hazard.physical_properties = normalized["physical_properties"]
        hazard.raw_payload = normalized
        hazard.source = "sds"
        hazard.fetched_at = datetime.now(UTC)
        await db.flush()
        sds_file.hazard_id = hazard.id
        hazard_written = True

    sds_file.parsed = {
        "status": "done",
        "finished_at": datetime.now(UTC).isoformat(),
        "hazard_written": hazard_written,
        "missing_cas": cas_number is None,
        "result": normalized,
    }
    sds_file.parse_error = None
    await db.commit()
    logger.info(
        "sds parsed",
        extra={
            "biz_module": "research",
            "sds_file_id": str(sds_file.id),
            "cas_number": cas_number,
            "hazard_written": hazard_written,
        },
    )
