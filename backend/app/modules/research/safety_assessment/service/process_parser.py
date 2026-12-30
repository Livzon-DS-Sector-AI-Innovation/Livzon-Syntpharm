"""工艺描述解析：从正文里抽取溶剂 / 催化剂 / 试剂，补进物料清单。

对应原 safety-assessment 系统的 `process_parser.extract_substances_with_llm`，
本期只做「物质提取」；工序步骤表与三废推断属于后续阶段。

设计取舍：
- 抽取结果**直接追加**到 `sa_materials`（与 InDraw 结构解析行为一致），
  按「角色 + 名称」去重、绝不覆盖人工录入的条目；
- 工艺描述来自文档，属于不可信输入，因此先做注入过滤与长度截断再送模型；
- 每类最多写 20 条，防止模型输出跑偏时把物料表灌满。
"""

from __future__ import annotations

import logging
import re
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.core.llm import llm_client
from app.core.llm.exceptions import LLMError
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment.models import SaMaterial, SaReaction
from app.modules.research.safety_assessment.service import llm_config

logger = logging.getLogger(__name__)

#: 送模型的正文上限（与原系统一致）
MAX_TEXT_CHARS = 10000
#: 每类物质最多写入条数，防止模型跑偏
MAX_ITEMS_PER_ROLE = 20
#: 单个名称最大长度，与 sa_materials.name 列宽一致
MAX_NAME_CHARS = 200

#: 模型输出的键 → 物料角色
ROLE_BY_KEY: dict[str, str] = {"solvents": "solvent", "catalysts": "catalyst", "reagents": "reagent"}
#: 键 → 中文名（用于日志与前端提示）
LABEL_BY_KEY: dict[str, str] = {"solvents": "溶剂", "catalysts": "催化剂", "reagents": "试剂"}

#: 明显不是化学物质的占位词，模型偶尔会吐出来
_NOISE = {"无", "无。", "不适用", "n/a", "na", "none", "null", "-", "—", "未知", "未提及"}

#: 提示注入过滤（移植原系统，保留常用模式）
_INJECTION_PATTERNS = (
    r"ignore\s+(all\s+)?previous\s+instructions",
    r"you\s+are\s+now",
    r"act\s+as",
    r"pretend\s+you\s+are",
    r"forget\s+(all\s+)?instructions",
    r"new\s+instructions?",
    r"system\s*:",
    r"assistant\s*:",
    r"user\s*:",
)

SYSTEM_PROMPT = (
    "你是一个化学工艺分析助手。任务是从工艺描述中提取溶剂、催化剂和试剂。"
    "只返回 JSON，不要返回其他内容；没有提到的类别返回空数组。"
)

USER_PROMPT_TEMPLATE = """请从下面的工艺描述中提取溶剂、催化剂和试剂，返回 JSON：

{{"solvents": ["溶剂名称"], "catalysts": ["催化剂名称"], "reagents": ["试剂名称"]}}

要求：
1) 只提取描述中**明确出现**的物质，不要补充、不要推测；
2) 每项使用描述里的原始名称（中文或英文均可），不要加括号说明；
3) 同一物质只出现一次；
4) 反应物与产物不要放进这三个类别（它们由化学方程式解析得到）；
5) 没有提到的类别返回空数组。

工艺描述：
{text}
"""


def sanitize_text(text: str) -> str:
    """去掉提示注入片段并截断长度，避免文档内容劫持模型指令。"""
    sanitized = text
    for pattern in _INJECTION_PATTERNS:
        sanitized = re.sub(pattern, "", sanitized, flags=re.IGNORECASE)
    return sanitized[:MAX_TEXT_CHARS].strip()


def _clean_names(values: Any) -> list[str]:
    """把模型给的列表收敛成干净、去重、限长的名称列表。"""
    if not isinstance(values, list):
        return []

    cleaned: list[str] = []
    seen: set[str] = set()
    for item in values:
        if not isinstance(item, (str, int, float)):
            continue
        name = re.sub(r"\s+", " ", str(item)).strip()
        if not name or len(name) < 1:
            continue
        if name.lower() in _NOISE:
            continue
        name = name[:MAX_NAME_CHARS]
        key = name.lower()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append(name)
        if len(cleaned) >= MAX_ITEMS_PER_ROLE:
            break
    return cleaned


def normalize_result(raw: dict[str, Any]) -> dict[str, list[str]]:
    """只保留三类键，丢弃模型多给的字段。"""
    return {key: _clean_names(raw.get(key)) for key in ROLE_BY_KEY}


def _merge_counts(groups: dict[str, list[str]]) -> int:
    return sum(len(items) for items in groups.values())


async def extract_substances(text: str) -> dict[str, list[str]]:
    """调用 LLM 抽取三类物质；模型不可用时抛 AppException 供上层降级。"""
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": USER_PROMPT_TEMPLATE.format(text=sanitize_text(text))},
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
        logger.warning(
            "process llm failed",
            extra={"biz_module": "research", "reason": str(error)[:200]},
        )
        raise AppException(status_code=502, message=f"AI 提取暂时不可用：{error}") from error
    return normalize_result(raw)


async def extract_and_store(
    db: AsyncSession,
    reaction: SaReaction,
    user_id: str | None = None,
) -> dict[str, Any]:
    """解析工艺描述并把识别到的物质追加进物料清单。

    返回值只用于日志/前端提示：新增多少条、跳过了多少重复项。
    """
    text = (reaction.process_description or "").strip()
    if not text:
        raise AppException(
            status_code=400,
            message="该反应还没有工艺描述。请先在「概览」或「文件」页签录入工艺描述，再点提取",
        )

    groups = await extract_substances(text)

    existing = await repo.list_materials(db, reaction.id)
    seen = {(row.role, row.name) for row in existing}
    order = len(existing)
    added = 0
    skipped = 0

    for key, role in ROLE_BY_KEY.items():
        for name in groups.get(key, []):
            if (role, name) in seen:
                skipped += 1
                continue
            db.add(
                SaMaterial(
                    reaction_id=reaction.id,
                    role=role,
                    name=name,
                    sort_order=order,
                    notes=f"由工艺描述自动提取（{LABEL_BY_KEY[key]}）",
                    created_by=user_id,
                    updated_by=user_id,
                )
            )
            seen.add((role, name))
            order += 1
            added += 1

    await db.flush()
    logger.info(
        "process substances extracted",
        extra={
            "biz_module": "research",
            "reaction_id": str(reaction.id),
            "added": added,
            "skipped": skipped,
            "recognized": _merge_counts(groups),
        },
    )
    return {
        "reaction_id": str(reaction.id),
        "recognized": groups,
        "added": added,
        "skipped": skipped,
    }
