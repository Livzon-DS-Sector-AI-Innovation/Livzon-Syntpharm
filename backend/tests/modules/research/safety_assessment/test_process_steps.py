"""工序拆分与按工序推断（投料风险 / 三废）的测试。"""

from __future__ import annotations

from typing import cast

from app.modules.research.safety_assessment.models import SaMaterial
from app.modules.research.safety_assessment.service import feeding, process_steps, waste


class _Material:
    """轻量物料替身，避免测推断时构造 ORM 对象。"""

    def __init__(self, name: str, role: str, mass: float | None = None, equivalents: float | None = None):
        self.name = name
        self.role = role
        self.mass = mass
        self.equivalents = equivalents


def _material(name: str, role: str, mass: float | None = None, equivalents: float | None = None) -> SaMaterial:
    """构造轻量物料替身；测试只用到 name/role/mass/equivalents 四个属性。"""
    return cast(SaMaterial, _Material(name, role, mass, equivalents))


# --------------------------------------------------------------- 工序拆分
def test_split_returns_empty_without_description() -> None:
    assert process_steps.split_process_steps(None) == []
    assert process_steps.split_process_steps("   ") == []


def test_split_by_lines_and_operations() -> None:
    text = """1.1 反应瓶中加入甲醇158.4 g
1.2 搅拌升温到50-55℃
1.3 分批滴加双氧水
1.4 保温反应2小时
1.5 加亚硫酸钠水溶液淬灭
1.6 分液，有机相浓缩
1.7 结晶，过滤，干燥"""

    steps = process_steps.split_process_steps(text)

    assert steps, "应拆出工序"
    operations = [step.operation for step in steps]
    assert "投料" in operations
    assert "反应" in operations
    assert "淬灭" in operations
    assert "分液" in operations
    assert "浓缩" in operations
    assert "干燥" in operations


def test_split_merges_same_operation() -> None:
    text = "加入甲醇\n加入钨酸钠\n升温反应"

    steps = process_steps.split_process_steps(text)

    assert [step.operation for step in steps] == ["投料", "反应"]
    assert "甲醇" in steps[0].passage and "钨酸钠" in steps[0].passage


def test_split_single_sentence_falls_back_to_sentence_split() -> None:
    text = "将原料加入反应釜并升温。滴加双氧水保温反应。加亚硫酸钠淬灭。分液浓缩结晶过滤干燥。"

    steps = process_steps.split_process_steps(text)

    assert len(steps) >= 3


def test_operation_priority_quench_before_reaction() -> None:
    """「淬灭反应」应判为淬灭，不能被「反应」抢走。"""
    steps = process_steps.split_process_steps("加水淬灭反应")

    assert steps[0].operation == "淬灭"


# --------------------------------------------------------------- 投料风险
def test_feeding_adds_quench_risk() -> None:
    steps = process_steps.split_process_steps("加亚硫酸钠水溶液淬灭")

    drafts = feeding.infer_feeding_risks([_material("亚硫酸钠", "reagent")], "淬灭", "low", steps)

    assert any("淬灭" in item.step_desc for item in drafts)
    quench = next(item for item in drafts if item.step_desc == "淬灭")
    assert quench.risk_level == "high"
    assert "终点" in (quench.suggestion or "")


def test_feeding_adds_drying_and_filtration() -> None:
    steps = process_steps.split_process_steps("过滤\n干燥")

    drafts = feeding.infer_feeding_risks([], "过滤干燥", "low", steps)
    descs = {item.step_desc for item in drafts}

    assert "过滤 / 离心" in descs
    assert "干燥" in descs


def test_feeding_without_steps_keeps_legacy_rules() -> None:
    drafts = feeding.infer_feeding_risks([_material("甲醇", "solvent", 100)], "分批滴加", "low")

    assert drafts, "无工序时仍需给出兜底结论"


# --------------------------------------------------------------- 三废
def test_waste_per_operation_covers_quench_and_concentration() -> None:
    steps = process_steps.split_process_steps("加亚硫酸钠淬灭\n浓缩\n结晶\n过滤\n干燥")
    materials = [_material("甲醇", "solvent", 158.4)]

    drafts = waste.infer_waste_streams(materials, "淬灭浓缩结晶过滤干燥", steps)
    components = " ".join(item.component for item in drafts)

    assert "淬灭废液" in components
    assert "回收溶剂" in components
    assert "结晶母液" in components
    assert "废滤饼" in components
    assert "干燥尾气" in components


def test_waste_amount_estimated_from_solvent_mass() -> None:
    steps = process_steps.split_process_steps("浓缩")
    materials = [_material("甲醇", "solvent", 158.4)]

    drafts = waste.infer_waste_streams(materials, "浓缩", steps)
    recovery = next(item for item in drafts if "回收溶剂" in item.component)

    # 158.4 × 0.8 ≈ 127 g
    assert recovery.amount is not None
    assert recovery.amount.startswith("≈127")


def test_waste_amount_none_without_mass() -> None:
    steps = process_steps.split_process_steps("浓缩")
    materials = [_material("甲醇", "solvent", None)]

    drafts = waste.infer_waste_streams(materials, "浓缩", steps)
    recovery = next(item for item in drafts if "回收溶剂" in item.component)

    assert recovery.amount is None


def test_waste_falls_back_without_steps() -> None:
    drafts = waste.infer_waste_streams([_material("甲醇", "solvent", 100)], None)

    assert drafts
    assert any("废溶剂" in item.component for item in drafts)


def test_waste_includes_sampling_when_present() -> None:
    steps = process_steps.split_process_steps("反应2小时后取样送检")

    drafts = waste.infer_waste_streams([], "取样送检", steps)

    assert any("取样残液" in item.component for item in drafts)


def test_drying_detected_before_filtration() -> None:
    """「滤饼在70℃真空干燥」应判为干燥，不能被「滤饼」抢成过滤。"""
    steps = process_steps.split_process_steps("滤饼在70℃真空干燥至水分≤10.0%")

    assert steps[0].operation == "干燥"


def test_digit_comma_not_split() -> None:
    """「2,4-二氨基」里的英文逗号不能当分隔符。"""
    steps = process_steps.split_process_steps("反应瓶中加入2,4-二氨基-6-氯嘧啶40 g")

    assert len(steps) == 1
    assert "2,4-二氨基" in steps[0].passage


def test_mass_from_description() -> None:
    text = "加入甲醇158.40 g（5 V）；加入钨酸钠1.01 g（0.011当量）"

    assert waste._mass_from_text("甲醇", text) == 158.4
    assert waste._mass_from_text("钨酸钠", text) == 1.01
    assert waste._mass_from_text("乙醇", text) is None


def test_waste_amount_uses_description_mass() -> None:
    """物料表没填质量时，用工艺描述里的投料量估算，而不是留空。"""
    steps = process_steps.split_process_steps("加亚硫酸钠淬灭")
    materials = [_material("甲醇", "solvent", None)]

    drafts = waste.infer_waste_streams(materials, "加入甲醇158.40 g；加亚硫酸钠淬灭", steps)
    quench = next(item for item in drafts if "淬灭废液" in item.component)

    assert quench.amount == "≈158 g"


def test_limit_counts_after_merge_not_raw_clauses() -> None:
    """上限按合并后的工序段计：描述后半段（打浆/过滤/干燥）不能被截掉。"""
    lines = [
        "加入甲醇265 g",
        "加入水224 g",
        "搅拌升温至40-50℃",
        "加入活性炭1.44 g",
        "保温1 h",
        "降温至20-30℃",
        "搅拌析晶1-2 h",
        "过滤",
        "滤饼于45℃真空干燥至≤0.5%",
    ]
    text = "\n".join(lines)

    steps = process_steps.split_process_steps(text)

    operations = [step.operation for step in steps]
    assert "干燥" in operations, f"末段干燥被截断，实际工序: {operations}"
    assert "结晶" in operations


def test_feeding_adds_crystallization_risk() -> None:
    steps = process_steps.split_process_steps("搅拌析晶1-2 h\n过滤")

    drafts = feeding.infer_feeding_risks([], "析晶过滤", "low", steps)
    descs = [item.step_desc for item in drafts]

    assert "结晶 / 打浆" in descs
