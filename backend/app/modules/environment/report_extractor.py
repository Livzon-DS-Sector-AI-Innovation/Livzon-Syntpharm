"""Dual-channel PDF detection report extraction (pdfplumber text + vision LLM fallback)."""

from __future__ import annotations

import asyncio
import base64
import io
import logging
import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Literal

from app.core.llm.client import llm_client
from app.core.llm.config import list_system_catalog
from app.core.llm.exceptions import LLMFeatureConfigError
from app.modules.environment.prompts import GAS_REPORT_PROMPT, LDAR_REPORT_PROMPT, WATER_REPORT_PROMPT
from app.shared.module_settings import resolve_feature_llm

logger = logging.getLogger(__name__)

_MIN_TEXT_CHARS = 80
_MAX_VISION_PAGES = 6

_BELOW_DETECTION_RE = re.compile(r"^\s*(?:<|＜|≤)\s*([0-9]+(?:\.[0-9]+)?)\s*$")
_PLAIN_NUM_RE = re.compile(r"^\s*(-?[0-9]+(?:\.[0-9]+)?)\s*$")
_LDAR_KEYWORDS = ("组件", "泄漏", "阀门", "法兰", "泵", "密封点", "排放量", "LDAR", "维修前", "维修后")
_GAS_WATER_KEYWORDS = ("检测结果", "监测结果", "排气筒", "排放口", "非甲烷总烃", "化学需氧量", "氨氮", "总磷", "检出限")


def parse_result_value(
    raw_value: str | None,
    detection_limit_raw: str | Decimal | None = None,
) -> tuple[Decimal | None, bool, Decimal | None]:
    """Parse raw result text into (numeric_value, is_below_detection, detection_limit).

    Examples:
      - "12.5" -> (Decimal("12.5"), False, None)
      - "<0.04" -> (None, True, Decimal("0.04"))
      - "ND" / "未检出" -> (None, True, parsed detection_limit if provided)
    """
    det_limit: Decimal | None = None
    if detection_limit_raw is not None and str(detection_limit_raw).strip():
        try:
            det_limit = Decimal(str(detection_limit_raw).strip())
        except InvalidOperation:
            det_limit = None

    if raw_value is None:
        return None, False, det_limit

    text = str(raw_value).strip()
    if not text:
        return None, False, det_limit

    lowered = text.lower()
    if lowered in {"nd", "n.d.", "未检出", "未测出", "低于检出限"} or "未检出" in text:
        return None, True, det_limit

    below_match = _BELOW_DETECTION_RE.match(text)
    if below_match:
        limit_val = Decimal(below_match.group(1))
        return None, True, det_limit if det_limit is not None else limit_val

    plain_match = _PLAIN_NUM_RE.match(text)
    if plain_match:
        return Decimal(plain_match.group(1)), False, det_limit

    return None, False, det_limit


def parse_date_safe(value: str | date | None) -> date | None:
    if value is None:
        return None
    if isinstance(value, date):
        return value
    text = str(value).strip().replace("/", "-").replace(".", "-")
    if not text:
        return None
    m = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", text)
    if not m:
        return None
    try:
        return datetime(int(m.group(1)), int(m.group(2)), int(m.group(3))).date()
    except ValueError:
        return None


def parse_decimal_safe(value: Any) -> Decimal | None:
    if value is None or value == "":
        return None
    try:
        return Decimal(str(value).strip().replace("%", ""))
    except (InvalidOperation, ValueError):
        return None


def extract_pdf_text_pages(data: bytes) -> list[str]:
    """Extract per-page text and flattened tables from PDF using pdfplumber."""
    import pdfplumber

    pages_out: list[str] = []
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for page in pdf.pages:
            chunks: list[str] = []
            text = page.extract_text() or ""
            if text.strip():
                chunks.append(text.strip())
            try:
                tables = page.extract_tables() or []
            except Exception:  # noqa: BLE001 — 个别坏表结构不得打断整份 PDF 提取
                tables = []
            for table in tables:
                rows_text: list[str] = []
                for row in table:
                    if not row:
                        continue
                    cleaned = [str(cell).replace("\n", " ").strip() if cell else "" for cell in row]
                    if any(cleaned):
                        rows_text.append(" | ".join(cleaned))
                if rows_text:
                    chunks.append("\n[TABLE]\n" + "\n".join(rows_text))
            pages_out.append("\n".join(chunks))
    return pages_out


def select_relevant_pages(pages: list[str], report_type: str) -> list[int]:
    """Return 1-indexed page numbers most likely to contain report data."""
    if not pages:
        return []
    keywords = _LDAR_KEYWORDS if report_type == "ldar" else _GAS_WATER_KEYWORDS
    scored: list[tuple[int, int]] = []
    for idx, content in enumerate(pages, start=1):
        score = sum(1 for kw in keywords if kw in content)
        scored.append((score, idx))
    hits = [idx for score, idx in scored if score > 0]
    if not hits:
        return list(range(1, min(len(pages), _MAX_VISION_PAGES) + 1))
    # 首页通常含报告编号和采样日期，确保纳入
    selected = sorted(set(([1] if 1 not in hits else []) + hits))
    return selected[:_MAX_VISION_PAGES]


def render_pdf_pages_to_data_urls(data: bytes, page_numbers: list[int]) -> list[str]:
    """Render selected 1-indexed PDF pages into base64 PNG data URLs."""
    from pdf2image import convert_from_bytes

    urls: list[str] = []
    for page_no in page_numbers[:_MAX_VISION_PAGES]:
        images = convert_from_bytes(data, first_page=page_no, last_page=page_no, fmt="png", dpi=180)
        if not images:
            continue
        buf = io.BytesIO()
        images[0].save(buf, format="PNG")
        encoded = base64.b64encode(buf.getvalue()).decode("ascii")
        urls.append(f"data:image/png;base64,{encoded}")
    return urls


def get_prompt_for_report_type(report_type: str) -> str:
    if report_type == "gas":
        return GAS_REPORT_PROMPT
    if report_type == "water":
        return WATER_REPORT_PROMPT
    if report_type == "ldar":
        return LDAR_REPORT_PROMPT
    raise ValueError(f"Unsupported report type: {report_type}")


def validate_pdf_bytes(data: bytes, mime_type: str | None) -> None:
    """Validate uploaded file looks like a non-empty PDF before storing/parsing."""
    if not data:
        raise ValueError("上传文件为空，无法识别")
    norm_mime = (mime_type or "").split(";")[0].strip().lower()
    if norm_mime and norm_mime not in {"application/pdf", "application/octet-stream"}:
        raise ValueError("仅支持上传 PDF 检测报告文件")
    if not data[:1024].lstrip().startswith(b"%PDF"):
        raise ValueError("文件内容不是有效的 PDF 检测报告，请检查文件格式")


async def resolve_env_llm(
    config_type: Literal["text", "vision"],
    setting_key: str,
    feature_label: str,
) -> tuple[str, str]:
    """Resolve ``(config_id, model_name)`` for environment AI tasks.

    Prefers explicit ``environment.module_settings`` feature selection, falling back
    to the first available model in the system LLM catalog for ``config_type``.
    """
    try:
        choice = await resolve_feature_llm(
            "environment",
            setting_key,
            feature_label=feature_label,
            expected_type=config_type,
        )
        return choice.config_id, choice.model_name
    except LLMFeatureConfigError:
        pass

    for item in await list_system_catalog(config_type):
        models = item.get("available_models")
        cid = str(item.get("id") or "").strip()
        if cid and isinstance(models, list) and models:
            return cid, str(models[0])

    if config_type == "vision":
        raise LLMFeatureConfigError.vision_not_configured(feature_label)
    raise LLMFeatureConfigError.not_configured(feature_label)


async def extract_report_json(data: bytes, report_type: str) -> tuple[dict[str, Any], str]:
    """Extract structured JSON from a detection report PDF.

    Returns (parsed_json_dict, channel) where channel is 'text' or 'vision'.
    """
    prompt = get_prompt_for_report_type(report_type)
    pages = await asyncio.to_thread(extract_pdf_text_pages, data)
    full_text = "\n\n--- PAGE BREAK ---\n\n".join(
        f"[第{idx}页]\n{content}" for idx, content in enumerate(pages, start=1) if content.strip()
    )
    total_chars = len(re.sub(r"\s+", "", "".join(pages)))

    if total_chars >= _MIN_TEXT_CHARS:
        try:
            config_id, model_name = await resolve_env_llm("text", "ENV_REPORT_TEXT_AI_CONFIG", "环保检测报告识别")
            messages: list[dict[str, Any]] = [
                {"role": "system", "content": prompt},
                {"role": "user", "content": f"以下是检测报告提取文本：\n\n{full_text[:30000]}"},
            ]
            parsed = await llm_client.chat_json(
                messages,
                config_id=config_id,
                model_name=model_name,
                expected_keys=["is_detection_report"],
                feature_name="环保检测报告识别",
            )
            return parsed, "text"
        except Exception as exc:  # noqa: BLE001 — 文本通道失败时尝试视觉通道兜底
            logger.warning(
                "environment report text extraction failed, fallback to vision",
                extra={"biz_module": "environment", "report_type": report_type, "error_type": type(exc).__name__},
            )

    page_nos = select_relevant_pages(pages, report_type)
    if not page_nos:
        page_nos = [1]
    image_urls = await asyncio.to_thread(render_pdf_pages_to_data_urls, data, page_nos)
    if not image_urls:
        raise ValueError("PDF 页面无法渲染为图像，无法识别")

    config_id, model_name = await resolve_env_llm("vision", "ENV_REPORT_VISION_AI_CONFIG", "环保检测报告视觉识别")
    parsed = await llm_client.chat_vision_json(
        prompt,
        image_urls,
        config_id=config_id,
        model_name=model_name,
        expected_keys=["is_detection_report"],
        feature_name="环保检测报告视觉识别",
    )
    return parsed, "vision"
