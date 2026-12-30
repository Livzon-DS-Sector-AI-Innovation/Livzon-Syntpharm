"""HAZOP 分析：节点抽取 → 偏差网格 → LLM 内容生成 → 三阶段评级。

与原 safety-assessment 一致的两段式：

1. **网格是确定性的**（`hazop_data` 的引导词/参数/适用性矩阵），不调用模型，
   同样的工艺描述每次得到同样的单元格，便于复算与对比；
2. **内容才用模型**（原因/后果/现有措施/建议措施 + 削减后/建议后判断），
   逐批生成，失败的批次跳过，不整体失败。

安全门：模型给出的「削减后 / 建议后」必须两个维度都不比上一阶段差，且有文字依据，
否则该阶段留空（`hazop_risk.gate_judgment`）。
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.core.llm import llm_client
from app.core.llm.exceptions import LLMError
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment.models import SaHazopDeviation, SaHazopJob, SaHazopNode, SaReaction
from app.modules.research.safety_assessment.service import hazop_data, hazop_risk, llm_config

logger = logging.getLogger(__name__)

#: 允许的工序操作类型（决定参数分组）
OPERATIONS = ("投料", "反应", "淬灭", "后处理", "蒸馏", "过滤", "干燥")

#: 单次送给模型的偏差条数，太多会超上下文、太少请求次数过多
CHUNK_SIZE = 10

#: 同时在跑的模型请求数（模型网关并发有限，别开太大）
MAX_CONCURRENCY = 5

#: 工艺描述上限
MAX_TEXT_CHARS = 8000

NODE_SYSTEM_PROMPT = (
    "你是化工 HAZOP 分析专家。请把工艺描述拆成工序步骤。"
    "只返回 JSON，不要解释。operation 只能取：投料、反应、淬灭、后处理、蒸馏、过滤、干燥；"
    "拿不准时归入最接近的一类，不要编造描述里没有的操作。"
)

NODE_USER_PROMPT = """请把下面的工艺描述拆成工序步骤，返回 JSON：

{{"steps": [
  {{"step_index": 1, "operation": "投料", "design_intent": "该步骤想达到的目的", "source_passage": "对应的原文片段"}}
]}}

要求：
1) 按描述中的先后顺序拆分，不要合并不同操作；
2) design_intent 用一句话概括（例如「将原料溶解于溶剂」）；
3) source_passage 必须摘自原文，不要改写。

工艺描述：
{text}
"""

CONTENT_SYSTEM_PROMPT = """你是化工过程安全分析专家，做 HAZOP 分析。
为每个偏差生成：causes（原因）、consequences（后果）、existing_safeguards（现有安全措施）、
recommendation（建议措施），以及分阶段风险判定（likelihood 为 1-5 整数，severity 为 A-E，A 最轻）：
- reduced：计入 existing_safeguards 之后的判定
- suggested：在 reduced 基础上再计入 recommendation 之后的判定
风险只能保持或降低，任何维度都不得比上一阶段更差；existing_safeguards 为空则 reduced 必须为 null，
recommendation 为空则 suggested 必须为 null；不确定时宁可为 null，不要臆造安全改善。
只返回 JSON。"""

CONTENT_USER_PROMPT = """请为下列 HAZOP 偏差生成内容，返回 JSON：

{{"items": [
  {{"deviation_id": "偏差id", "causes": "...", "consequences": "...",
    "existing_safeguards": "...", "recommendation": "...",
    "reduced": {{"likelihood": 2, "severity": "C"}} 或 null,
    "suggested": {{"likelihood": 1, "severity": "C"}} 或 null}}
]}}

所属工序：
{node_context}

偏差列表：
{deviation_context}
"""


async def extract_nodes(text: str) -> list[dict[str, Any]]:
    """用模型把工艺描述拆成工序步骤；失败时退回按句切分。"""
    messages = [
        {"role": "system", "content": NODE_SYSTEM_PROMPT},
        {"role": "user", "content": NODE_USER_PROMPT.format(text=text[:MAX_TEXT_CHARS])},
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
        logger.warning("hazop node llm failed", extra={"biz_module": "research", "reason": str(error)[:200]})
        return _fallback_nodes(text)

    steps = raw.get("steps") if isinstance(raw, dict) else None
    if not isinstance(steps, list) or not steps:
        return _fallback_nodes(text)

    nodes: list[dict[str, Any]] = []
    for index, item in enumerate(steps, start=1):
        if not isinstance(item, dict):
            continue
        passage = str(item.get("source_passage") or "").strip()
        intent = str(item.get("design_intent") or "").strip()
        if not passage and not intent:
            continue
        operation = str(item.get("operation") or "").strip()
        nodes.append(
            {
                "step_index": index,
                "operation": operation if operation in OPERATIONS else _guess_operation(passage or intent),
                "design_intent": intent[:500] or None,
                "source_passage": passage[:1000] or None,
            }
        )
    return nodes or _fallback_nodes(text)


def _guess_operation(text: str) -> str:
    """按关键词猜操作类型（模型不可用或类型越界时兜底）。"""
    rules: tuple[tuple[tuple[str, ...], str], ...] = (
        (("滴加", "加入", "投料", "溶于", "溶解"), "投料"),
        (("淬灭", "终止", "中和"), "淬灭"),
        (("蒸馏", "浓缩", "减压", "蒸出"), "蒸馏"),
        (("过滤", "抽滤", "离心", "洗涤"), "过滤"),
        (("干燥", "真空干燥", "烘干"), "干燥"),
        (("萃取", "分液", "结晶", "打浆", "后处理"), "后处理"),
        (("反应", "保温", "升温", "搅拌"), "反应"),
    )
    for words, operation in rules:
        if any(word in text for word in words):
            return operation
    return "反应"


def _fallback_nodes(text: str) -> list[dict[str, Any]]:
    """模型不可用时按句子切分为工序，保证功能不中断。"""
    import re

    sentences = [part.strip() for part in re.split(r"[。；;！!？?\n]", text) if part.strip()]
    nodes: list[dict[str, Any]] = []
    for index, sentence in enumerate(sentences[:20], start=1):
        nodes.append(
            {
                "step_index": index,
                "operation": _guess_operation(sentence),
                "design_intent": sentence[:100],
                "source_passage": sentence[:1000],
            }
        )
    return nodes


async def generate_grid(db: AsyncSession, reaction: SaReaction, user_id: str | None = None) -> dict[str, Any]:
    """生成（或覆盖）该反应的 HAZOP 网格。"""
    text = (reaction.process_description or "").strip()
    if not text:
        raise AppException(status_code=400, message="该反应还没有工艺描述，请先录入后再生成 HAZOP 网格")

    nodes_data = await extract_nodes(text)
    if not nodes_data:
        raise AppException(status_code=400, message="工艺描述里没有可拆分的工序")

    await repo.delete_hazop_of_reaction(db, reaction.id)

    run_id = uuid.uuid4()
    total = 0
    applicable_total = 0

    for order, data in enumerate(nodes_data):
        node = SaHazopNode(
            reaction_id=reaction.id,
            run_id=run_id,
            step_index=data["step_index"],
            operation=data["operation"],
            design_intent=data["design_intent"],
            source_passage=data["source_passage"],
            sort_order=order,
            created_by=user_id,
            updated_by=user_id,
        )
        db.add(node)
        await db.flush()

        parameters = hazop_data.parameters_for_operation(data["operation"])
        dev_order = 0
        for parameter in parameters:
            for guide_word in hazop_data.GUIDE_WORDS:
                applicable = hazop_data.is_applicable(parameter, guide_word)
                deviation = SaHazopDeviation(
                    node_id=node.id,
                    parameter=parameter,
                    guide_word=guide_word,
                    deviation_text=f"{guide_word} {parameter}",
                    applicable=applicable,
                    sort_order=dev_order,
                    created_by=user_id,
                    updated_by=user_id,
                )
                if applicable:
                    # 原有阶段（无措施）基线由规则给出，模型只负责削减后/建议后
                    likelihood, severity = hazop_risk.baseline_judgment(parameter, guide_word)
                    deviation.original_likelihood = likelihood
                    deviation.original_severity = severity
                    applicable_total += 1
                db.add(deviation)
                dev_order += 1
                total += 1

    await db.flush()
    logger.info(
        "hazop grid generated",
        extra={
            "biz_module": "research",
            "reaction_id": str(reaction.id),
            "nodes": len(nodes_data),
            "deviations": total,
            "applicable": applicable_total,
        },
    )
    return {
        "run_id": str(run_id),
        "node_count": len(nodes_data),
        "deviation_count": total,
        "applicable_count": applicable_total,
    }


async def load_grid(db: AsyncSession, reaction_id: uuid.UUID) -> list[tuple[SaHazopNode, list[SaHazopDeviation]]]:
    """读网格：节点 + 其偏差（按展示顺序）。"""
    nodes = await repo.list_hazop_nodes(db, reaction_id)
    deviations = await repo.list_hazop_deviations(db, [node.id for node in nodes])
    grouped: dict[uuid.UUID, list[SaHazopDeviation]] = {}
    for deviation in deviations:
        grouped.setdefault(deviation.node_id, []).append(deviation)
    return [(node, grouped.get(node.id, [])) for node in nodes]


def _pack(items: list[SaHazopDeviation], size: int) -> list[list[SaHazopDeviation]]:
    return [items[index : index + size] for index in range(0, len(items), size)]


def _chunk_prompt(node: SaHazopNode, chunk: list[SaHazopDeviation]) -> list[dict[str, Any]]:
    """拼出这一批偏差的对话消息（纯函数，便于并发调用）。"""
    node_context = {
        "序号": node.step_index,
        "操作类型": node.operation,
        "设计意图": node.design_intent,
        "原文片段": node.source_passage,
    }
    deviation_context = [
        {
            "deviation_id": str(item.id),
            "偏差": item.deviation_text,
            "参数": item.parameter,
            "引导词": item.guide_word,
        }
        for item in chunk
    ]
    return [
        {"role": "system", "content": CONTENT_SYSTEM_PROMPT},
        {
            "role": "user",
            "content": CONTENT_USER_PROMPT.format(
                node_context=node_context,
                deviation_context=deviation_context,
            ),
        },
    ]


async def _call_chunk(node: SaHazopNode, chunk: list[SaHazopDeviation]) -> list[dict[str, Any]]:
    """只发一次模型请求，返回原始条目（不碰数据库对象，可安全并发）。"""
    try:
        config_id, model_name = await llm_config.resolve_llm_choice()
        raw = await llm_client.chat_json(
            _chunk_prompt(node, chunk),
            config_id=config_id,
            model_name=model_name,
            expected_keys=None,
            feature_name=llm_config.FEATURE_LABEL,
        )
    except LLMError as error:
        logger.warning("hazop content llm failed", extra={"biz_module": "research", "reason": str(error)[:200]})
        return []
    items = raw.get("items") if isinstance(raw, dict) else None
    return [item for item in items if isinstance(item, dict)] if isinstance(items, list) else []


def _apply_items(chunk: list[SaHazopDeviation], items: list[dict[str, Any]]) -> int:
    """把模型结果写回偏差对象（串行执行，避免同一会话并发写）。"""
    by_id = {str(item.id): item for item in chunk}
    done = 0
    for entry in items:
        deviation = by_id.get(str(entry.get("deviation_id") or ""))
        if deviation is None:
            continue

        deviation.causes = str(entry.get("causes") or "").strip() or None
        deviation.consequences = str(entry.get("consequences") or "").strip() or None
        deviation.existing_safeguards = str(entry.get("existing_safeguards") or "").strip() or None
        deviation.recommendation = str(entry.get("recommendation") or "").strip() or None

        # is_valid_pair 只是运行时校验，这里显式构造带类型的基线元组
        baseline: tuple[int, str] | None = None
        if hazop_risk.is_valid_pair(deviation.original_likelihood, deviation.original_severity):
            baseline = (int(deviation.original_likelihood or 0), str(deviation.original_severity or ""))
        reduced = hazop_risk.gate_judgment(entry.get("reduced"), baseline, deviation.existing_safeguards)
        if reduced is not None:
            deviation.reduced_likelihood, deviation.reduced_severity = reduced

        suggested_baseline = reduced or baseline
        suggested = hazop_risk.gate_judgment(entry.get("suggested"), suggested_baseline, deviation.recommendation)
        if suggested is not None:
            deviation.suggested_likelihood, deviation.suggested_severity = suggested

        done += 1
    return done


async def generate_content(db: AsyncSession, job_row: SaHazopJob, user_id: str | None = None) -> None:
    """跑完整的内容生成（供后台任务调用）；失败只记录原因，不抛给调用方。"""
    try:
        nodes = await repo.list_hazop_nodes(db, job_row.reaction_id)
        if not nodes:
            job_row.status = "failed"
            job_row.error = "没有 HAZOP 网格，请先生成网格"
            job_row.finished_at = datetime.now(UTC)
            await db.commit()
            return

        deviations = await repo.list_hazop_deviations(db, [node.id for node in nodes])
        applicable = [item for item in deviations if item.applicable]
        job_row.total = len(applicable)
        await db.commit()

        if not applicable:
            job_row.status = "succeeded"
            job_row.finished_at = datetime.now(UTC)
            await db.commit()
            return

        by_node: dict[uuid.UUID, list[SaHazopDeviation]] = {}
        for item in applicable:
            by_node.setdefault(item.node_id, []).append(item)

        # 并发上限：模型网关对并发敏感，3 路足够把 20+ 批从"串行几十分钟"压到几分钟，
        # 又不会把网关打满。写库仍在 gather 之后串行执行。
        semaphore = asyncio.Semaphore(MAX_CONCURRENCY)
        done = 0

        async def _run(node: SaHazopNode, chunk: list[SaHazopDeviation]) -> list[dict[str, Any]]:
            async with semaphore:
                return await _call_chunk(node, chunk)

        for node in nodes:
            items = by_node.get(node.id, [])
            if not items:
                continue
            chunks = _pack(items, CHUNK_SIZE)
            results = await asyncio.gather(*(_run(node, chunk) for chunk in chunks))
            for chunk, result in zip(chunks, results, strict=True):
                done += _apply_items(chunk, result)
            job_row.done = done
            await db.commit()

        job_row.status = "succeeded"
        job_row.finished_at = datetime.now(UTC)
        await db.commit()
        logger.info(
            "hazop content generated",
            extra={
                "biz_module": "research",
                "reaction_id": str(job_row.reaction_id),
                "total": job_row.total,
                "done": done,
            },
        )
    except Exception as error:  # noqa: BLE001 - 后台任务必须兜住所有异常
        logger.exception("hazop content crashed", extra={"biz_module": "research"})
        job_row.status = "failed"
        job_row.error = str(error)[:500]
        job_row.finished_at = datetime.now(UTC)
        await db.commit()


async def update_deviation(
    db: AsyncSession,
    deviation_id: uuid.UUID,
    payload: dict[str, Any],
    user_id: str | None = None,
) -> SaHazopDeviation:
    """人工修订偏差内容或某一阶段的判断。"""
    deviation = await repo.get_hazop_deviation(db, deviation_id)
    if deviation is None:
        raise AppException(status_code=404, message="HAZOP 偏差不存在")

    for field in ("causes", "consequences", "existing_safeguards", "recommendation"):
        if field in payload:
            value = payload.get(field)
            setattr(deviation, field, (str(value).strip() or None) if value is not None else None)

    for stage in hazop_risk.STAGES:
        likelihood_key = f"{stage}_likelihood"
        severity_key = f"{stage}_severity"
        if likelihood_key not in payload and severity_key not in payload:
            continue
        likelihood = payload.get(likelihood_key)
        severity = payload.get(severity_key)
        if likelihood is None and severity is None:
            setattr(deviation, likelihood_key, None)
            setattr(deviation, severity_key, None)
            continue
        # TypeGuard 版本的校验：既给出可读提示，也让 mypy 收窄类型供下面的比较使用
        if not (hazop_risk.is_valid_likelihood(likelihood) and hazop_risk.is_valid_severity(severity)):
            raise AppException(
                status_code=400,
                message=f"{hazop_risk.STAGE_LABELS[stage]}阶段判断不合法：可能性须为 1~5 的整数，严重度须为 A~E",
            )
        # 阶段间单调：不得比上一阶段更差
        likelihood_value = likelihood
        severity_value = severity
        previous = _previous_stage(deviation, stage)
        if previous is not None:
            prev_likelihood, prev_severity = previous
            worse_likelihood = likelihood_value > prev_likelihood
            worse_severity = hazop_risk.SEVERITY_INDEX[severity_value] > hazop_risk.SEVERITY_INDEX[prev_severity]
            if worse_likelihood or worse_severity:
                raise AppException(
                    status_code=400,
                    message=f"{hazop_risk.STAGE_LABELS[stage]}阶段的风险不能高于上一阶段",
                )
        setattr(deviation, likelihood_key, likelihood_value)
        setattr(deviation, severity_key, severity_value)

    deviation.edited = True
    deviation.updated_by = uuid.UUID(user_id) if user_id else None
    await db.flush()
    return deviation


def _previous_stage(deviation: SaHazopDeviation, stage: str) -> tuple[int, str] | None:
    order = list(hazop_risk.STAGES)
    index = order.index(stage)
    for previous in reversed(order[:index]):
        likelihood = getattr(deviation, f"{previous}_likelihood")
        severity = getattr(deviation, f"{previous}_severity")
        if hazop_risk.is_valid_pair(likelihood, severity):
            return likelihood, severity
    return None


def stage_view(deviation: SaHazopDeviation) -> dict[str, Any]:
    """把一棵偏差的三阶段摊平成接口需要的结构（得分与档位现算）。"""
    return {
        stage: hazop_risk.stage_assessment(
            getattr(deviation, f"{stage}_likelihood"),
            getattr(deviation, f"{stage}_severity"),
        )
        for stage in hazop_risk.STAGES
    }
