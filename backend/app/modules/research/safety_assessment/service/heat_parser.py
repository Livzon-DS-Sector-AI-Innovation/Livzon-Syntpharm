"""放热研究报告 PDF → 8 个放热参数。

原 safety-assessment 用的是「按固定报表版式」的正则定位（依赖「物质分解热评估表」
「工艺危险度评估汇总表」等标题行），换一家 CRO、换一版模板就失效。这里改成 LLM
结构化抽取：对版式不敏感，同时把「报告原文片段」一起返回，便于人工核对数值来源。

约定：
- 只填报告里能直接读到的数，读不到就是 null（不猜、不换算外推）；
- 温度统一摄氏度，TMRad 统一小时（报告给分钟时换算），热量单位 J/g；
- 抽出的数值要过合理性区间，越界视为误读丢弃；
- 解析完与平台按 GB/T 42300 算出的等级对比，差异写进备注，避免"报告说 II 级、系统算出 III 级"没人发现。
"""

from __future__ import annotations

import logging
import re
import uuid
from collections.abc import Mapping
from io import BytesIO
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.core.llm import llm_client
from app.core.llm.exceptions import LLMError
from app.modules.research.safety_assessment.constants import THERMAL_PARAM_KEYS
from app.modules.research.safety_assessment.models import SaReaction, SaThermalStudy
from app.modules.research.safety_assessment.service import llm_config
from app.modules.research.safety_assessment.service import thermal as thermal_service

logger = logging.getLogger(__name__)

#: 送进模型的正文上限（RC1 报告通常 20~60 页，关键表格在中后段，留足空间）
MAX_TEXT_CHARS = 20000

SYSTEM_PROMPT = """你是化工反应热安全评估的数据抽取助手。
从放热研究报告（RC1/DSC/ARC 测试报告）的正文里抽取评估需要的数值，只返回 JSON。

规则：
1. 只填报告里**明确写出**的数值，读不到就填 null，绝不猜测、不按公式反推；
2. 温度一律摄氏度（报告用开尔文时换算成摄氏度），热量单位 J/g；
3. TMRad 统一小时：报告给分钟就除以 60，给秒就除以 3600；
4. 分解热若报告给了多个温度下的值，取**最大值**；
5. 每个数值附上它所在的原文片段（一句话即可），便于人工核对；
6. 报告自称的评级（严重度/可能性/风险矩阵/工艺危险度）原样抄，不要按自己的判断改写。"""

USER_PROMPT = """请从下面的放热研究报告正文中抽取数据，返回 JSON：

{{
  "params": {{
    "tp": 工艺温度 Tp（℃）,
    "mtt": 最大技术温度 MTT（℃）,
    "mtsr": 最高合成反应温度 MTSR（℃）,
    "td24": T_D24（℃）,
    "tmrad": TMRad（小时）,
    "delta_tad": 绝热温升 ΔTad（K）,
    "delta_h": 反应热（J/g，报告里常称"比放热量"）,
    "decomposition_heat": 物质分解热（J/g）
  }},
  "reported": {{
    "severity": 报告自称的失控反应严重度（如 "2级"）,
    "likelihood": 报告自称的失控反应可能性（如 "3级"）,
    "matrix": 报告自称的风险矩阵等级（如 "II" 或 "II级"）,
    "hazard": 报告自称的工艺危险度（如 "4级"）,
    "ref": 报告编号（没有就 null）,
    "page": "这些参数所在页码，格式「第23、25页」（正文里有 [[第N页]] 标记，按标记填写；不确定就 null）
  }},
  "evidence": {{
    "tp": "原文片段（含该数值的那句话）"
  }},
  "notes": "抽取过程中需要提示人工注意的点（如数值单位异常、表格缺失），没有就 null"
}}

只返回 JSON，不要解释。

报告正文：
{text}
"""

#: 各数值的合理区间（越界视为误读，丢弃）
_RANGES: dict[str, tuple[float, float]] = {
    "tp": (-100.0, 600.0),
    "mtt": (-100.0, 600.0),
    "mtsr": (-100.0, 600.0),
    "td24": (-100.0, 600.0),
    "tmrad": (0.0, 10000.0),
    "delta_tad": (0.0, 1000.0),
    "delta_h": (0.0, 10000.0),
    "decomposition_heat": (0.0, 10000.0),
}

_NUMBER = re.compile(r"-?\d+(?:\.\d+)?")


def extract_pdf_text(content: bytes) -> str:
    """抽取 PDF 正文；扫描件给出可读提示。"""
    import pdfplumber

    try:
        with pdfplumber.open(BytesIO(content)) as pdf:
            # 每页加标记：报告里要填「评估报告页码」，模型必须知道数值出自第几页
            pages = [f"[[第{index}页]]\n{page.extract_text() or ''}" for index, page in enumerate(pdf.pages, start=1)]
    except Exception as error:  # noqa: BLE001 - pdfplumber 异常类型不稳定
        raise AppException(status_code=400, message=f"放热报告读取失败：{error}") from error

    text = "\n".join(pages).strip()
    if not text:
        raise AppException(
            status_code=400,
            message="放热报告里没有可提取的文字（可能是扫描件，需要 OCR 后再上传）",
        )
    return text[:MAX_TEXT_CHARS]


def _to_number(value: Any) -> float | None:
    """把模型给的数值/带单位的字符串转成 float；范围值取第一个数。"""
    if value is None:
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    matched = _NUMBER.search(str(value).replace("，", ",").replace(",", ""))
    return float(matched.group(0)) if matched else None


def _normalize_tmrad(raw: Any, notes: list[str]) -> float | None:
    """TMRad 统一成小时：模型偶尔会把分钟原样带过来。"""
    text = str(raw or "")
    value = _to_number(raw)
    if value is None:
        return None
    lowered = text.lower()
    if "min" in lowered or "分钟" in text:
        notes.append("TMRad 报告给的是分钟，已换算为小时")
        return round(value / 60, 2)
    if "s" in lowered and "h" not in lowered and "小时" not in text:
        notes.append("TMRad 报告给的是秒，已换算为小时")
        return round(value / 3600, 3)
    return value


def normalize_result(raw: dict[str, Any]) -> dict[str, Any]:
    """清洗模型输出：数值化 + 区间校验 + 等级文案统一。"""
    # 先取值再判断：isinstance(raw.get(...)) 这种写法 mypy 无法收窄同一次表达式
    _params = raw.get("params")
    _reported = raw.get("reported")
    _evidence = raw.get("evidence")
    params_raw = _params if isinstance(_params, Mapping) else {}
    reported_raw = _reported if isinstance(_reported, Mapping) else {}
    evidence_raw = _evidence if isinstance(_evidence, Mapping) else {}

    notes: list[str] = []
    if isinstance(raw.get("notes"), str) and raw["notes"].strip():
        notes.append(raw["notes"].strip())

    params: dict[str, float] = {}
    for key in THERMAL_PARAM_KEYS:
        value = _normalize_tmrad(params_raw.get(key), notes) if key == "tmrad" else _to_number(params_raw.get(key))
        if value is None:
            continue
        low, high = _RANGES[key]
        if not low <= value <= high:
            notes.append(f"{key} = {value} 超出合理区间（{low}~{high}），已丢弃")
            continue
        params[key] = round(value, 3)

    reported: dict[str, str] = {}
    for key in ("severity", "likelihood", "matrix", "hazard", "ref", "page"):
        value = reported_raw.get(key)
        if isinstance(value, str) and value.strip():
            reported[key] = value.strip()[:50]

    evidence = {
        key: str(value)[:200]
        for key, value in evidence_raw.items()
        if isinstance(key, str) and isinstance(value, str) and value.strip()
    }

    return {"params": params, "reported": reported, "evidence": evidence, "notes": notes}


async def parse_report_text(text: str) -> dict[str, Any]:
    """调用模型抽取；失败时抛 LLMError 由调用方转成任务失败。"""
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": USER_PROMPT.format(text=text)},
    ]
    config_id, model_name = await llm_config.resolve_llm_choice()
    raw = await llm_client.chat_json(
        messages,
        config_id=config_id,
        model_name=model_name,
        expected_keys=["params", "reported"],
        feature_name=llm_config.FEATURE_LABEL,
    )
    return normalize_result(raw if isinstance(raw, dict) else {})


def _compare_levels(params: dict[str, float], reported: dict[str, str]) -> list[str]:
    """报告自称等级 vs 平台按 GB/T 计算的等级，差异写进备注。"""
    grading = thermal_service.derive_gbt_ratings(params)
    lines: list[str] = []
    pairs = (
        ("matrix", "matrix", "风险矩阵"),
        ("hazard", "hazard", "工艺危险度"),
        ("severity", "severity", "失控严重度"),
        ("likelihood", "likelihood", "失控可能性"),
    )
    computed = {item.key: item.level for item in grading.ratings}
    for report_key, compute_key, label in pairs:
        said = reported.get(report_key)
        mine = computed.get(compute_key)
        if said and mine and said.rstrip("级") != mine.rstrip("级"):
            lines.append(f"{label}：报告「{said}」，系统按抽取参数算得「{mine}」")
    return lines


async def parse_and_store(
    db: AsyncSession,
    reaction: SaReaction,
    study: SaThermalStudy | None,
    content: bytes,
    file_name: str,
    object_key: str,
    file_size: int,
    user_id: str | None = None,
) -> dict[str, Any]:
    """解析报告并写入放热记录；返回摘要。"""
    text = extract_pdf_text(content)
    try:
        parsed = await parse_report_text(text)
    except LLMError as error:
        logger.warning(
            "heat report llm failed",
            extra={"biz_module": "research", "reason": str(error)[:200]},
        )
        raise AppException(status_code=502, message="模型调用失败，请稍后重试") from error

    params = parsed["params"]
    if not params:
        raise AppException(
            status_code=400,
            message="没有从报告里识别出放热参数，请确认上传的是 RC1/DSC 测试报告正文（扫描件需先 OCR）",
        )

    if study is None:
        study = SaThermalStudy(reaction_id=reaction.id, created_by=user_id, updated_by=user_id)
        db.add(study)
        await db.flush()

    # 合并而不是覆盖：报告里没提到的项，保留用户之前手工填的值
    merged = {**(study.params or {}), **params}
    study.params = merged
    study.source = "pdf"
    study.file_name = file_name
    study.object_key = object_key
    study.file_size = file_size
    study.updated_by = uuid.UUID(user_id) if user_id else None
    if parsed["reported"].get("ref"):
        study.study_ref = parsed["reported"]["ref"]
        study.report_page = parsed["reported"].get("page")

    notes = list(parsed["notes"])
    differences = _compare_levels(merged, parsed["reported"])
    if differences:
        notes.extend(differences)
    if notes:
        study.notes = "；".join(dict.fromkeys(notes))[:2000]

    await db.flush()
    logger.info(
        "heat report parsed",
        extra={
            "biz_module": "research",
            "reaction_id": str(reaction.id),
            "parsed_keys": sorted(params.keys()),
            "differences": len(differences),
        },
    )
    return {
        "reaction_id": str(reaction.id),
        "parsed": params,
        "reported": parsed["reported"],
        "evidence": parsed["evidence"],
        "notes": study.notes,
    }
