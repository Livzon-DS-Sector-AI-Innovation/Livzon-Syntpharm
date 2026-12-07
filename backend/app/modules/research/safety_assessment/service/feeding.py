"""投料风险：先按工艺描述关键词与当量规则给结论，LLM 结果可覆盖。"""

from __future__ import annotations

from dataclasses import dataclass

from app.modules.research.safety_assessment.models import SaMaterial

_BATCH_HINTS = ("分批", "滴加", "缓慢加入", "滴入", "分次")
_ONESHOT_HINTS = ("一次性加入", "一次性投入", "一次投料", "全量加入")


@dataclass
class FeedingDraft:
    step_desc: str
    risk_level: str
    reason: str | None
    suggestion: str | None
    source: str = "rule"


def infer_feeding_risks(
    materials: list[SaMaterial],
    process_description: str | None,
    thermal_grade: str | None,
) -> list[FeedingDraft]:
    text = process_description or ""
    drafts: list[FeedingDraft] = []

    big_equivalents = [m for m in materials if (m.equivalents or 0) > 1.2]
    for material in big_equivalents:
        drafts.append(
            FeedingDraft(
                step_desc=f"投加 {material.name}",
                risk_level="medium",
                reason=f"当量 {material.equivalents:g} 偏大，累积放热风险上升",
                suggestion="降低单批当量或延长滴加时间，投料过程监控温度",
            )
        )

    if any(hint in text for hint in _ONESHOT_HINTS):
        drafts.append(
            FeedingDraft(
                step_desc="投料方式",
                risk_level="high",
                reason="工艺描述为一次性投料，放热集中且难以通过加料速度控温",
                suggestion="改为分批/滴加投料，并设置温度联锁与冷却余量",
            )
        )
    elif any(hint in text for hint in _BATCH_HINTS):
        drafts.append(
            FeedingDraft(
                step_desc="投料方式",
                risk_level="low",
                reason="工艺描述已采用分批/滴加，累积量可控",
                suggestion="保持滴加速度与搅拌，确认冷却能力满足峰值放热",
            )
        )

    if not any(m.role == "solvent" for m in materials):
        drafts.append(
            FeedingDraft(
                step_desc="反应体系",
                risk_level="low",
                reason="物料清单中未见溶剂/稀释剂",
                suggestion="确认是否需要溶剂稀释以提升移热能力",
            )
        )

    if thermal_grade == "high":
        drafts.append(
            FeedingDraft(
                step_desc="控温要求",
                risk_level="high",
                reason="热风险等级为高，投料阶段温度偏离即可能触发失控",
                suggestion="按工艺卡设定投料温度上限，配置超温报警与紧急冷却",
            )
        )

    if not drafts:
        drafts.append(
            FeedingDraft(
                step_desc="投料方式",
                risk_level="low",
                reason="未识别到明显投料风险特征",
                suggestion="按常规工艺卡执行，保持温度记录",
            )
        )
    return drafts
