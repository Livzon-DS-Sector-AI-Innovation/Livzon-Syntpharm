"""报告正文起草：把「项目介绍」与「结论」两段交给模型写。

原系统这两段是 LLM 起草的多段叙述（模板里叫 PROSE_KEYS），平台此前是模板拼装的一句话，
读起来像数据罗列。这里按原系统的骨架补上，并遵守两条硬约束：

1. **只准用给定事实**：事实清单里没有的数字、车间名、文号一律不许出现；
2. **失败不影响出报告**：模型不可用时返回 None，模板退回规则文案（prose 是增强，不是门槛）。

草稿落到 `sa_reactions.intro_draft / conclusion_draft`：导出时没有才生成，避免每次导出
都等十几秒并重复消耗 token。
"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.llm import LLMError, llm_client
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment.constants import GRADE_LABELS, GRADE_UNKNOWN

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = (
    "你是化工工艺安全评估报告的起草助手。你只能基于给定事实清单起草两段文字，"
    "绝对不得编造任何事实。只返回 JSON 格式的结果。"
)

USER_TEMPLATE = """请基于下面的事实清单，起草报告的「项目介绍」和「结论」两段文字。

事实清单：
{facts}

【项目介绍】的骨架（按此顺序成文，括号内为需要替换的内容）：
本报告为「产品名」原料药生产工艺及安全评估报告，目的是从安全角度评估该工艺在小试研究及中试放大过程中可能产生的风险，并对其进行分析评估。
（1）项目开发情况：技术部拟开发「产品名」（原料药），满足制剂部自研仿制制剂的研发和上市申报需求。
（2）项目实施：在技术部进行小试研发。
（3）风险与法规概况：涉及（易燃/有毒物质名）等危险化学品；法规辨识结果：（辨识结论）。

规则：
- 骨架中产品名两侧的「」是必须保留的格式标记，输出时写成「产品名」，不要加引号或加粗。
- 物质名、法规名必须照抄事实清单；法规名连同书名号《》一起照抄。
- 只写上面（1）（2）（3）三条，不得出现产能、车间名、中试地点、文号——这些没有数据来源。
- 不得复述反应步骤与工艺路线（步骤名、"以…得到…"等），那些在报告其他章节已有。

【结论】的骨架（按"点出危害 → 风险评级及依据 → 具体建议（编号）→ 总体裁决"写）：
本项目涉及（物质名）等易燃、有毒物料，存在火灾爆炸风险；其中（化学品）属《（法规名）》所列（易制毒/易制爆）化学品。
风险评估结果：（逐工序叙述工艺危险度与风险矩阵；不给结论来源的不要写）。综合评级：（综合等级）。
建议：①（反应热风险措施，温度与等级照抄事实清单）；②（工艺安全措施：避免局部过热、干锅、杂质残留）；③（易燃与有毒物料防护：可燃气体报警、密闭投料或局部排风、防静电接地、个体防护、控制现场储存量）；④（法规义务：办理购买/运输备案、专库储存、双人双锁、建立出入库台账）。
综合评估：在落实上述措施的前提下，项目总体风险（可控/需整改后评估）。

规则：
- 评级只能取自事实清单的「反应热风险」「HAZOP 分析」「综合评级」三处；标"未评估"的不得给出评级。
- 建议必须写明针对哪个工序或物质、做什么、怎么做，关键参数（温度、等级、类别）照抄不得改动。
- 禁止"办理相关手续"、"完善管理制度"这类没有落点的概括。

只返回 JSON，两个键都要有：
{{"项目介绍": "...", "结论": "..."}}
"""


def _format_facts(facts: dict[str, Any]) -> str:
    """事实清单转成「键：值」文本，空值不输出（避免模型编造）。"""
    lines: list[str] = []
    for key, value in facts.items():
        text = str(value).strip() if value is not None else ""
        if not text or text == "—":
            continue
        lines.append(f"{key}：{text}")
    return "\n".join(lines)


async def build_facts(db: AsyncSession, reaction_id: uuid.UUID) -> dict[str, Any]:
    """收集起草所需的事实；只放确有的数据，缺的留空。"""
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        return {}
    project = await repo.get_project(db, reaction.project_id)
    materials = list(await repo.list_materials(db, reaction_id))
    thermal = await repo.get_thermal_study(db, reaction_id)
    nodes = list(await repo.list_hazop_nodes(db, reaction_id))

    # 法规命中
    cas_list = [m.cas_number for m in materials if m.cas_number]
    hits = await repo.list_hits_by_cas(db, cas_list) if cas_list else []
    list_names = {item.id: item.name for item in await repo.list_regulatory_lists(db)}
    hit_texts: list[str] = []
    for hit in hits:
        list_name = list_names.get(hit.list_id, "")
        if not list_name:
            continue
        text = f"{hit.material_name}属《{list_name}》"
        if text not in hit_texts:
            hit_texts.append(text)

    roles: dict[str, list[str]] = {}
    seen_material: set[str] = set()
    unique_materials = 0
    for material in materials:
        # 与报告表1 同口径：产物不算「原料及助剂」
        if (material.role or "") == "product":
            continue
        key = (material.cas_number or "").strip() or f"name:{material.name}"
        if key not in seen_material:
            seen_material.add(key)
            unique_materials += 1
        names = roles.setdefault(material.role, [])
        if material.name not in names:
            names.append(material.name)
    role_text = "、".join(
        f"{name} {'、'.join(roles.get(name, [])[:8])}"
        for name in ("solvent", "reagent", "catalyst")
        if roles.get(name)
    )

    from app.modules.research.safety_assessment.service import overall as overall_service

    overall = await overall_service.compute(db, reaction_id)
    params = (thermal.params or {}) if thermal else {}
    param_text = "、".join(
        f"{label} {params.get(key):g}"
        for key, label in (
            ("tp", "Tp"),
            ("mtt", "MTT"),
            ("mtsr", "MTSR"),
            ("td24", "TD24"),
            ("tmrad", "TMRad"),
            ("delta_tad", "ΔTad"),
            ("delta_h", "ΔH"),
            ("decomposition_heat", "分解热"),
        )
        if isinstance(params.get(key), (int, float))
    )

    counts = overall.get("hazop_counts") or {}
    hazop_text = (
        f"{len(nodes)} 个节点、档位分布 "
        + " · ".join(f"{band} {counts.get(band, 0)}" for band in ("很高", "高", "中", "低"))
        + f"，最高档位 {overall.get('hazop_top_band') or '—'}"
        if nodes
        else ""
    )

    grade = overall.get("overall_grade")
    return {
        "项目名称": project.name if project else "",
        "品种/API": (project.api_name if project else "") or "",
        "CAS 号": (project.cas_number if project else "") or "",
        "工序": f"第{reaction.step_no}步 {reaction.step_name}",
        "物料数量": unique_materials,
        "主要溶剂/试剂/催化剂": role_text,
        "法规辨识结果": "；".join(hit_texts[:8]),
        "反应热风险": param_text,
        "热释放等级": GRADE_LABELS.get(overall.get("heat_grade") or "", "未评估"),
        "工艺危险度": overall.get("hazard_level") or "",
        "HAZOP 分析": hazop_text,
        "HAZOP 评级": GRADE_LABELS.get(overall.get("hazop_grade") or "", "未评估"),
        "综合评级": GRADE_LABELS.get(grade or GRADE_UNKNOWN, "未评估"),
        "报告编号": (thermal.study_ref if thermal else "") or "",
        "报告页码": (thermal.report_page if thermal else "") or "",
    }


async def draft_prose(facts: dict[str, Any]) -> dict[str, str] | None:
    """调模型起草两段；失败返回 None（不阻断出报告）。"""
    if not facts:
        return None
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": USER_TEMPLATE.format(facts=_format_facts(facts))},
    ]
    try:
        raw = await llm_client.chat_json(messages, expected_keys=None, temperature=0.3)
    except LLMError as error:
        logger.warning(
            "report prose draft failed",
            extra={"biz_module": "research", "reason": str(error)[:200]},
        )
        return None

    intro = raw.get("项目介绍")
    conclusion = raw.get("结论")
    if not isinstance(intro, str) or not isinstance(conclusion, str):
        return None
    intro = intro.strip()
    conclusion = conclusion.strip()
    if not intro or not conclusion:
        return None
    return {"intro": intro, "conclusion": conclusion}


async def ensure_prose(
    db: AsyncSession, reaction_id: uuid.UUID, force: bool = False
) -> dict[str, str] | None:
    """确保该反应有正文草稿：已存在直接返回，否则生成并落库。"""
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        return None
    if not force and reaction.intro_draft and reaction.conclusion_draft:
        return {"intro": reaction.intro_draft, "conclusion": reaction.conclusion_draft}

    facts = await build_facts(db, reaction_id)
    drafted = await draft_prose(facts)
    if drafted is None:
        # 起草失败保留旧草稿（若有），让报告继续用上一次的文字
        if reaction.intro_draft and reaction.conclusion_draft:
            return {"intro": reaction.intro_draft, "conclusion": reaction.conclusion_draft}
        return None

    reaction.intro_draft = drafted["intro"]
    reaction.conclusion_draft = drafted["conclusion"]
    reaction.draft_at = datetime.now(UTC)
    await db.flush()
    logger.info(
        "report prose drafted",
        extra={"biz_module": "research", "reaction_id": str(reaction_id), "chars": len(drafted["intro"])},
    )
    return drafted


async def invalidate(db: AsyncSession, reaction_id: uuid.UUID) -> None:
    """数据变了就作废旧草稿，下次导出重新起草。

    评估跑完、放热参数改动、HAZOP 内容更新都会让结论变化，若不失效，
    报告里会留下与新数据矛盾的旧叙述。
    """
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        return
    if reaction.intro_draft or reaction.conclusion_draft:
        reaction.intro_draft = None
        reaction.conclusion_draft = None
        reaction.draft_at = None
        await db.flush()
