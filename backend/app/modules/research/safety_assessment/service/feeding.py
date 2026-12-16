"""投料风险：先按工艺描述关键词与当量规则给结论，LLM 结果可覆盖。"""

from __future__ import annotations

from dataclasses import dataclass

from app.modules.research.safety_assessment.models import SaMaterial
from app.modules.research.safety_assessment.service.process_steps import ProcessStep, operations_of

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
    steps: list[ProcessStep] | None = None,
) -> list[FeedingDraft]:
    text = process_description or ""
    drafts: list[FeedingDraft] = []
    step_list = steps or []
    operations = operations_of(step_list)

    # ---------------- 工序层：每种操作类型的固有风险
    if "淬灭" in operations:
        quench = [m for m in materials if m.role in ("reagent", "solvent") and m.name]
        quench_name = quench[0].name if quench else "淬灭剂"
        drafts.append(
            FeedingDraft(
                step_desc="淬灭",
                risk_level="high",
                reason=f"淬灭剂（{quench_name}）用量不足或加入过快时，未反应的氧化剂/活性中间体残留，"
                "可能在下游工序继续放热",
                suggestion="按检测终点（如淀粉碘化钾试纸、中控含量）确认淬灭完全；"
                "淬灭剂分批加入并控制内温，禁止一次性倒入",
            )
        )
    if "浓缩" in operations:
        drafts.append(
            FeedingDraft(
                step_desc="浓缩 / 蒸馏",
                risk_level="medium",
                reason="浓缩后期溶剂减少、移热能力下降，易出现局部过热或蒸干",
                suggestion="设置最低液位与温度联锁，禁止蒸干；减压蒸馏并监控釜内温度",
            )
        )
    if "过滤" in operations:
        drafts.append(
            FeedingDraft(
                step_desc="过滤 / 离心",
                risk_level="medium",
                reason="滤饼中残留溶剂，敞口操作存在可燃蒸气与静电积累",
                suggestion="密闭过滤或局部排风，设备接地，滤饼及时洗涤并控制停留时间",
            )
        )
    if "干燥" in operations:
        drafts.append(
            FeedingDraft(
                step_desc="干燥",
                risk_level="medium",
                reason="干燥尾气含可燃溶剂蒸气，粉尘与静电可能引发燃爆",
                suggestion="真空/惰性气体干燥，控制氧含量，尾气冷凝回收并接地跨接",
            )
        )
    if "结晶" in operations:
        drafts.append(
            FeedingDraft(
                step_desc="结晶 / 打浆",
                risk_level="medium",
                reason="析晶与打浆阶段固液共存，搅拌阻力与局部过热会让溶剂蒸气逸出，"
                "残留溶剂也带易燃性",
                suggestion="控制打浆温度上限并保证搅拌有效，设备接地；打浆用溶剂计量加入，"
                "避免一次性倒入造成局部过浓",
            )
        )
    if "取样" in operations:
        drafts.append(
            FeedingDraft(
                step_desc="取样 / 中控",
                risk_level="low",
                reason="取样时开盖使体系暴露，高温或含氧化剂体系存在喷溅风险",
                suggestion="采用密闭取样器，取样前降温至安全温度并佩戴防护",
            )
        )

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
