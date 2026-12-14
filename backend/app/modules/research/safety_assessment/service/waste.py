"""三废推断：按工序与物料做确定性推断，结果可复现。

原系统报告里三废是逐工序列的（「本项目共产生废料 12 项：（1）MN-IN1：1. 反应取样滤液…」），
平台此前只按物料角色给 2~3 条。这里改成两层：

1. **工序层**：淬灭→淬灭废液、分液→水相废液、过滤→废滤饼、浓缩→回收溶剂、
   结晶→结晶母液、干燥→干燥尾气、取样→取样残液；
2. **物料层**：溶剂/催化剂/过量反应物各自的废流，并做量级估算。

产生量用物料质量按经验系数估算，量纲统一克；没有投料质量时给 None（报告显示「未估算」），
不编造数字。
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from app.modules.research.safety_assessment.models import SaMaterial
from app.modules.research.safety_assessment.service.process_steps import ProcessStep, operations_of

_GAS_HINTS = ("尾气", "氯化氢", "hcl", "二氧化硫", "氨气", "放空")

#: 物料表没填投料质量时，从工艺描述里取「加入甲醇158.40 g」「钨酸钠1.01 g」这类数量
_MASS_IN_TEXT = r"{name}\s*(\d+(?:\.\d+)?)\s*(?:g|克|kg|千克)"


def _mass_from_text(name: str, text: str) -> float | None:
    """从工艺描述里抠出某物料的投料质量（克），仅用于估算，不回写物料表。"""
    if not name or not text:
        return None
    match = re.search(_MASS_IN_TEXT.format(name=re.escape(name[:8])), text)
    if match is None:
        return None
    try:
        value = float(match.group(1))
    except ValueError:
        return None
    # kg 单位要换算
    if re.search(rf"{re.escape(name[:8])}\s*{re.escape(match.group(1))}\s*(?:kg|千克)", text):
        value *= 1000
    return value


#: 由物料质量估算废液量的经验系数（都是"量级估算"，报告里不写系数、只写结果）
_RECOVER_RATIO = 0.8  # 浓缩回收的溶剂量
_MOTHER_LIQUOR_RATIO = 0.6  # 结晶母液残留
_AQUEOUS_RATIO = 1.0  # 分液水相


@dataclass
class WasteDraft:
    waste_type: str
    component: str
    amount: str | None
    handling: str


def _amount(mass: float | None, ratio: float = 1.0) -> str | None:
    if not mass:
        return None
    return f"≈{mass * ratio:.0f} g"


def _solvent_names(materials: list[SaMaterial]) -> str:
    names = [m.name for m in materials if m.role == "solvent" and m.name]
    return "、".join(names[:4]) if names else "有机溶剂"


def infer_waste_streams(
    materials: list[SaMaterial],
    process_description: str | None = None,
    steps: list[ProcessStep] | None = None,
) -> list[WasteDraft]:
    """按工序 + 物料推断三废清单。"""
    drafts: list[WasteDraft] = []
    step_list = steps or []
    operations = operations_of(step_list)
    solvents = [m for m in materials if m.role == "solvent"]
    text_for_mass = process_description or ""
    solvent_mass = (
        sum(m.mass or _mass_from_text(m.name, text_for_mass) or 0 for m in solvents) or None
    )
    solvent_label = _solvent_names(materials)

    # ---------------- 工序层
    if "取样" in operations:
        drafts.append(
            WasteDraft(
                waste_type="liquid",
                component=f"反应取样残液（含{solvent_label}与产物）",
                amount=None,
                handling="取样残液单独收集，按危废鉴别后处置，不得回用",
            )
        )
    if "淬灭" in operations:
        drafts.append(
            WasteDraft(
                waste_type="liquid",
                component=f"淬灭废液（含过量淬灭剂、{solvent_label}）",
                amount=_amount(solvent_mass, _AQUEOUS_RATIO),
                handling="中和至中性后按高浓度有机废液收集，交有资质单位处置",
            )
        )
    if "分液" in operations:
        drafts.append(
            WasteDraft(
                waste_type="liquid",
                component="分液水相（含盐与残余溶剂）",
                amount=None,
                handling="水相单独收集，检测 COD/特征污染物后送污水处理站",
            )
        )
    if "浓缩" in operations:
        drafts.append(
            WasteDraft(
                waste_type="liquid",
                component=f"回收溶剂（{solvent_label}）",
                amount=_amount(solvent_mass, _RECOVER_RATIO),
                handling="减压蒸馏回收套用；不能套用的按废溶剂委外处置",
            )
        )
    if "结晶" in operations:
        drafts.append(
            WasteDraft(
                waste_type="liquid",
                component=f"结晶母液（含产物与{solvent_label}）",
                amount=_amount(solvent_mass, _MOTHER_LIQUOR_RATIO),
                handling="母液集中收集，套用次数受限后按危废处置",
            )
        )
    if "过滤" in operations:
        catalyst = [m for m in materials if m.role == "catalyst" and m.name]
        component = (
            f"废滤饼（含{catalyst[0].name}）" if catalyst else "废滤饼 / 废活性炭（含残留溶剂）"
        )
        drafts.append(
            WasteDraft(
                waste_type="solid",
                component=component,
                amount=None,
                handling="过滤回收，含贵金属的交专业单位再生；其余按危废焚烧",
            )
        )
    if "干燥" in operations:
        drafts.append(
            WasteDraft(
                waste_type="gas",
                component=f"干燥尾气（{solvent_label}蒸气）",
                amount=None,
                handling="经冷凝回收 + 活性炭吸附后排放，定期更换吸附剂",
            )
        )

    # ---------------- 物料层（工序层没覆盖到的物料也补上，避免漏项）
    covered_solvent = operations & {"浓缩", "结晶", "淬灭"}
    if solvents and not covered_solvent:
        for material in solvents[:3]:
            drafts.append(
                WasteDraft(
                    waste_type="liquid",
                    component=f"{material.name} 废溶剂",
                    amount=_amount(material.mass),
                    handling="分类收集废溶剂，交有资质单位精馏回收或焚烧",
                )
            )

    for material in materials:
        if material.role == "catalyst" and "过滤" not in operations:
            drafts.append(
                WasteDraft(
                    waste_type="solid",
                    component=f"{material.name} 废催化剂",
                    amount=_amount(material.mass),
                    handling="过滤回收，含贵金属的交专业单位再生",
                )
            )
        elif material.role == "reactant" and (material.equivalents or 0) > 1.05:
            drafts.append(
                WasteDraft(
                    waste_type="liquid",
                    component=f"未反应 {material.name} 及母液",
                    amount=None,
                    handling="母液集中收集，按危废类别鉴别后处置",
                )
            )

    # ---------------- 尾气关键字（工艺描述里提到酸性/碱性气体时才列）
    text = (process_description or "").lower()
    if "干燥" not in operations and any(hint in text for hint in _GAS_HINTS):
        drafts.append(
            WasteDraft(
                waste_type="gas",
                component="工艺尾气（酸性/碱性气体）",
                amount=None,
                handling="经碱液/水吸收后排放，检测达标方可放空",
            )
        )

    if not drafts:
        drafts.append(
            WasteDraft(
                waste_type="liquid",
                component="反应残液",
                amount=None,
                handling="按危废属性鉴别，未检出危险特性可按一般废水处理",
            )
        )
    return drafts
