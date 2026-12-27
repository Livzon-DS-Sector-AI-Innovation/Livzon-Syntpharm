"""CQA 趋势分析：大模型生成结论与建议，失败回退规则文本。

复用平台全局 `llm_client`（安全模块已在用），不新增密钥配置。
每次调用都是即时生成，不做库缓存，避免重复计费与脏数据。
"""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from datetime import UTC, date, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.llm import llm_client
from app.core.llm.exceptions import LLMError, LLMOutputError
from app.modules.quality.cpv.schemas.cpv_cqa import CpvCqaAiAnalysis
from app.modules.quality.cpv.service.cpv_cqa import analyze

logger = logging.getLogger(__name__)

LLM_TIMEOUT_SECONDS = 60
RECENT_POINTS = 20

GRADE_ADVICE = {
    "优": "过程能力充足，可维持当前控制策略，按季度回顾即可。",
    "良": "过程能力良好，建议保持监控频次并关注均值漂移。",
    "一般": "过程能力勉强达标，建议缩小波动来源并加密监测。",
    "需改进": "过程能力不足，建议排查关键工艺参数并制定纠正措施。",
    "不足": "过程能力严重不足，建议立即启动偏差调查与工艺优化。",
}


def _fmt(value: float | None) -> str:
    if value is None:
        return "—"
    return str(round(value, 2))


def _rule_based(result: object) -> list[str]:
    """规则文本兜底，与前端 `buildAiParagraphs` 保持同一口径。"""
    stats = getattr(result, "stats", None)
    cqa_name = getattr(result, "cqa_name", "")
    batch_count = getattr(result, "batch_count", 0)
    if stats is None:
        return [
            f"「{cqa_name}」为定性符合性项目，不做趋势与过程能力分析。当前范围 {batch_count} 批，结果见上方汇总表。"
        ]

    item = getattr(result, "item")
    series = getattr(result, "series", [])
    unit = item.unit or ""
    over_internal = [point for point in series if point.judge in ("超内控", "超法定")]
    over_legal = [point for point in series if point.judge == "超法定"]

    paragraphs = [
        (
            f"本次分析纳入 {stats.sample_count} 批，项目「{item.name}」。"
            f"均值 {_fmt(stats.mean)} {unit}，标准差 {_fmt(stats.std_dev)}，"
            f"实测范围 {_fmt(stats.minimum)} ～ {_fmt(stats.maximum)} {unit}。"
        )
    ]

    if stats.grade and stats.grade != "不评级":
        advice = GRADE_ADVICE.get(stats.grade, "")
        paragraphs.append(f"过程能力 Cp {_fmt(stats.cp)}，Cpk {_fmt(stats.cpk)}。评级「{stats.grade}」。{advice}")
    else:
        paragraphs.append(f"过程能力 Cpk {_fmt(stats.cpk)}。不评级：{stats.grade_reason or '限值或样本不足'}。")

    if over_internal:
        names = "、".join(point.batch_no for point in over_internal[:8])
        tail = " 等" if len(over_internal) > 8 else ""
        paragraphs.append(
            f"超出内控限 {len(over_internal)} 批（{names}{tail}），其中超法定标准 {len(over_legal)} 批。"
            "建议逐批回顾检验记录与生产条件。"
        )
    else:
        paragraphs.append("范围内无超出内控限批次，超法定标准 0 批，批次一致性良好。")

    trend = stats.trend_direction
    if trend == "平稳":
        detail = "批次值围绕均值随机波动，未见明显漂移。"
    elif trend == "上升":
        detail = "批次值呈持续上行态势，建议排查该时段设备状态、环境条件与物料变更。"
    else:
        detail = "批次值呈持续下行态势，建议确认检验方法与工艺参数是否有调整。"
    paragraphs.append(f"趋势方向：{trend}。{detail}（数值样本 {len(series)} 个）")
    return paragraphs


def _build_prompt(result: object) -> list[dict[str, str]]:
    stats = getattr(result, "stats")
    item = getattr(result, "item")
    series = getattr(result, "series", [])
    recent = series[-RECENT_POINTS:]
    payload = {
        "cqa_name": getattr(result, "cqa_name", ""),
        "item": item.name,
        "unit": item.unit,
        "sample_count": stats.sample_count,
        "minimum": stats.minimum,
        "maximum": stats.maximum,
        "median": stats.median,
        "mean": stats.mean,
        "std_dev": stats.std_dev,
        "cp": stats.cp,
        "cpk": stats.cpk,
        "grade": stats.grade,
        "over_internal_count": stats.over_internal_count,
        "over_legal_count": stats.over_legal_count,
        "trend_direction": stats.trend_direction,
        "recent_batches": [
            {"batch_no": point.batch_no, "value": point.value, "judge": point.judge} for point in recent
        ],
    }
    system = (
        "你是制药行业持续工艺确认（CPV）的质量统计专家。"
        "只能依据用户给出的统计量与批次数据进行分析，禁止编造批次号或未提供的数值。"
        "输出必须是 JSON 对象，键为 summary（总体结论，1-2 句）、"
        "conclusion（过程能力与趋势判断，2-3 句）、"
        "suggestions（改进建议，字符串数组，2-4 条）。"
        "语言使用简体中文，语气客观、可执行。"
    )
    return [
        {"role": "system", "content": system},
        {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
    ]


async def generate_analysis(
    db: AsyncSession,
    cpv_product_id: uuid.UUID,
    cqa_name: str,
    standard_id: uuid.UUID | None = None,
    item_id: uuid.UUID | None = None,
    batch_from: str | None = None,
    batch_to: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> CpvCqaAiAnalysis:
    """生成分析文本：优先大模型，任何异常都回退到规则文本。"""
    result = await analyze(
        db,
        cpv_product_id,
        cqa_name,
        standard_id=standard_id,
        item_id=item_id,
        batch_from=batch_from,
        batch_to=batch_to,
        date_from=date_from,
        date_to=date_to,
    )

    base = {
        "cqa_name": result.cqa_name,
        "item_name": result.item.name,
        "generated_at": datetime.now(UTC),
    }

    if result.stats is None or result.stats.sample_count < 2:
        return CpvCqaAiAnalysis(
            **base,
            source="rule",
            degraded=False,
            reason="样本不足，使用规则分析",
            paragraphs=_rule_based(result),
        )

    from app.core.llm.exceptions import LLMFeatureConfigError
    from app.shared.module_settings import resolve_feature_llm

    choice = await resolve_feature_llm(
        "quality",
        "CPV_CQA_AI_CONFIG",
        feature_label="CPV 关键质量属性分析",
        expected_type="text",
        db=db,
    )

    try:
        payload = await asyncio.wait_for(
            llm_client.chat_json(
                _build_prompt(result),
                config_id=choice.config_id,
                model_name=choice.model_name,
                feature_name=choice.feature_name,
            ),
            timeout=LLM_TIMEOUT_SECONDS,
        )
        paragraphs = _from_llm(payload)
        if not paragraphs:
            raise LLMOutputError("大模型返回内容为空")
        logger.info(
            "cpv cqa ai generated",
            extra={"cpv_product_id": str(cpv_product_id), "cqa_name": cqa_name, "source": "llm"},
        )
        return CpvCqaAiAnalysis(**base, source="llm", degraded=False, reason=None, paragraphs=paragraphs)
    except LLMFeatureConfigError:
        raise
    except TimeoutError:
        logger.exception(
            "cpv cqa ai timeout, fallback to rule",
            extra={"cpv_product_id": str(cpv_product_id), "cqa_name": cqa_name},
        )
        return CpvCqaAiAnalysis(
            **base,
            source="rule",
            degraded=True,
            reason="AI 服务超时，已回退为规则分析",
            paragraphs=_rule_based(result),
        )
    except (LLMError, LLMOutputError, ValueError, KeyError, TypeError) as exc:
        logger.exception(
            "cpv cqa ai failed, fallback to rule: %s",
            type(exc).__name__,
            extra={"cpv_product_id": str(cpv_product_id), "cqa_name": cqa_name},
        )
        return CpvCqaAiAnalysis(
            **base,
            source="rule",
            degraded=True,
            reason="AI 服务暂不可用，已回退为规则分析",
            paragraphs=_rule_based(result),
        )


def _from_llm(payload: dict[str, object]) -> list[str]:
    """把大模型的 JSON 拼成段落；缺字段时返回空，触发降级。"""
    summary = str(payload.get("summary") or "").strip()
    conclusion = str(payload.get("conclusion") or "").strip()
    raw_suggestions = payload.get("suggestions")
    suggestions: list[str] = []
    if isinstance(raw_suggestions, list):
        suggestions = [str(item).strip() for item in raw_suggestions if str(item).strip()]
    elif isinstance(raw_suggestions, str) and raw_suggestions.strip():
        suggestions = [raw_suggestions.strip()]

    paragraphs: list[str] = []
    if summary:
        paragraphs.append(summary)
    if conclusion:
        paragraphs.append(conclusion)
    if suggestions:
        paragraphs.append("改进建议：" + "；".join(suggestions[:4]))
    return paragraphs


__all__ = ["generate_analysis", "llm_client"]
