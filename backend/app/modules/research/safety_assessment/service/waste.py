"""三废推断：按物料角色与工艺描述给 deterministic 建议，后续可换成 LLM。"""

from __future__ import annotations

from dataclasses import dataclass

from app.modules.research.safety_assessment.models import SaMaterial

_GAS_HINTS = ("尾气", "氯化氢", "hcl", "二氧化硫", "氨气", "放空")


@dataclass
class WasteDraft:
    waste_type: str
    component: str
    amount: str | None
    handling: str


def infer_waste_streams(materials: list[SaMaterial], process_description: str | None) -> list[WasteDraft]:
    """规则化推断，保证同一输入结果稳定（报告可复现）。"""
    drafts: list[WasteDraft] = []

    for material in materials:
        if material.role == "solvent":
            drafts.append(
                WasteDraft(
                    waste_type="liquid",
                    component=f"{material.name} 废溶剂",
                    amount=f"{material.mass:g} g" if material.mass else None,
                    handling="分类收集废溶剂，交有资质单位精馏回收或焚烧",
                )
            )
        elif material.role == "catalyst":
            drafts.append(
                WasteDraft(
                    waste_type="solid",
                    component=f"{material.name} 废催化剂",
                    amount=f"{material.mass:g} g" if material.mass else None,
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

    text = (process_description or "").lower()
    for hint in _GAS_HINTS:
        if hint in text:
            drafts.append(
                WasteDraft(
                    waste_type="gas",
                    component=f"工艺尾气（涉及{hint}）",
                    amount=None,
                    handling="经碱液/水吸收后排放，检测达标方可放空",
                )
            )
            break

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
