"""项目级报告「合并同类项」的聚合测试（纯逻辑，不碰数据库与 docx）。"""

from __future__ import annotations

from typing import Any

from app.modules.research.safety_assessment.service import project_aggregate as agg


def _mat(name: str, cas: str, role: str, eq: str = "1") -> dict[str, Any]:
    return {
        "name": name,
        "cas_number": cas,
        "role_label": role,
        "equivalents": eq,
        "mass": "10",
        "fire_class": "甲类",
        "physical_state": "液体",
    }


def _feed(desc: str, level: str, reason: str = "", suggestion: str = "") -> dict[str, Any]:
    return {
        "step_desc": desc,
        "risk_level": level,
        "risk_level_label": {"high": "高", "medium": "中", "low": "低"}[level],
        "reason": reason or f"{desc} 依据",
        "suggestion": suggestion or f"{desc} 建议",
    }


def _ctx(step_no: int, name: str, **overrides: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "step_no": step_no,
        "step_name": name,
        "materials": [],
        "feeding_risks": [],
        "wastes": [],
        "hazards": [],
        "regulatory_hits": [],
        "thermal_raw_params": {},
        "gbt_levels": {},
        "overall": {"grade_label": "低"},
        "equation_text": "A + B -> C",
        "is_balanced": True,
        "balance_message": "",
        "_images": {},
    }
    base.update(overrides)
    return base


def test_materials_merge_same_substance_across_steps() -> None:
    """同一物质跨步骤只保留一行，各步骤用量分别记录。"""
    contexts = [
        _ctx(1, "MN-IN1", materials=[_mat("甲醇", "67-56-1", "溶剂", "5")]),
        _ctx(2, "MN-IN2", materials=[_mat("甲醇", "67-56-1", "溶剂", "3"), _mat("水", "7732-18-5", "溶剂", "10")]),
    ]

    groups = agg.aggregate_materials(contexts)

    assert [item.name for item in groups] == ["甲醇", "水"]
    methanol = groups[0]
    assert methanol.steps == ["第1步 MN-IN1", "第2步 MN-IN2"]
    # 各步骤用量分别记录（渲染层再拼「步骤：用量」）
    assert methanol.usage_by_step["第1步 MN-IN1"].startswith("溶剂 5")
    assert methanol.usage_by_step["第2步 MN-IN2"].startswith("溶剂 3")


def test_feeding_merges_same_concern_and_takes_worst_level() -> None:
    """同一关注点合并为一条，等级取较严，依据按步骤并列。"""
    contexts = [
        _ctx(1, "MN-IN1", feeding_risks=[_feed("过滤 / 离心", "medium", "残留溶剂A")]),
        _ctx(2, "MN-IN2", feeding_risks=[_feed("过滤 / 离心", "high", "残留溶剂B")]),
    ]

    groups = agg.aggregate_feeding(contexts)

    assert len(groups) == 1
    group = groups[0]
    assert group.level == "high"
    assert group.level_label == "高"
    assert group.steps == ["第1步 MN-IN1", "第2步 MN-IN2"]
    # 两个步骤依据不同 → 并列展示，保证可追溯
    assert "MN-IN1" in group.reason and "MN-IN2" in group.reason


def test_feeding_sorted_by_level_desc() -> None:
    contexts = [
        _ctx(
            1,
            "MN-IN1",
            feeding_risks=[_feed("取样 / 中控", "low"), _feed("淬灭", "high"), _feed("干燥", "medium")],
        )
    ]

    assert [item.step_desc for item in agg.aggregate_feeding(contexts)] == ["淬灭", "干燥", "取样 / 中控"]


def test_wastes_merge_by_type_and_component() -> None:
    contexts = [
        _ctx(1, "MN-IN1", wastes=[{"type_label": "废液", "component": "甲醇", "amount": "5 L", "handling": "委外"}]),
        _ctx(2, "MN-IN2", wastes=[{"type_label": "废液", "component": "甲醇", "amount": "3 L", "handling": "委外"}]),
    ]

    groups = agg.aggregate_wastes(contexts)

    assert len(groups) == 1
    assert groups[0].steps == ["第1步 MN-IN1", "第2步 MN-IN2"]
    # 产生量按步骤并列，不能相加（不同步骤对应不同批次）
    assert "5 L（第1步 MN-IN1）" in groups[0].amount_text
    assert "3 L（第2步 MN-IN2）" in groups[0].amount_text


def test_no_amount_shows_unspecified() -> None:
    contexts = [_ctx(1, "MN-IN1", wastes=[{"type_label": "固废", "component": "滤饼", "amount": ""}])]

    assert agg.aggregate_wastes(contexts)[0].amount_text == "未估算"


def test_measures_group_by_category() -> None:
    """同一类措施（温度联锁）跨步骤合并为一组，组内按步骤列原文。"""
    params = {"mtt": 60.0, "mtsr": 80.0, "td24": 100.0, "tmrad": 5.0, "decomposition_heat": 500.0, "delta_tad": 90.0}
    contexts = [
        _ctx(1, "MN-IN1", thermal_raw_params=params, gbt_levels={"hazard": "3级"}),
        _ctx(2, "MN-IN2", thermal_raw_params=params, gbt_levels={"hazard": "3级"}),
    ]

    groups = agg.aggregate_measures(contexts)

    categories = [item.category for item in groups]
    assert categories[0] == "温度联锁与控制"
    assert "加料与监控" in categories
    temp_group = groups[0]
    assert temp_group.steps == ["第1步 MN-IN1", "第2步 MN-IN2"]
    assert len(temp_group.items) == 2


def test_measures_skip_step_without_thermal_params() -> None:
    contexts = [_ctx(1, "MN-IN1"), _ctx(2, "MN-IN2", thermal_raw_params={"mtt": 60.0, "mtsr": 80.0})]

    groups = agg.aggregate_measures(contexts)

    assert groups
    assert all("第1步 MN-IN1" not in item.steps for item in groups)


def test_equations_one_row_per_step() -> None:
    contexts = [
        _ctx(1, "MN-IN1", _images={"equation": b"PNG"}),
        _ctx(2, "MN-IN2", is_balanced=False),
    ]

    rows = agg.aggregate_equations(contexts)

    assert [row.step_label for row in rows] == ["第1步 MN-IN1", "第2步 MN-IN2"]
    assert rows[0].png == b"PNG"
    assert rows[0].balance_text == "已配平"
    assert rows[1].balance_text == "未配平"
    assert rows[1].png is None


def test_thermal_rows_marks_waived_step() -> None:
    contexts = [
        _ctx(
            1,
            "MN-IN1",
            thermal_raw_params={"mtsr": 88.6, "td24": 107.9},
            gbt_levels={"hazard": "3级", "matrix": "I"},
        ),
        _ctx(
            2,
            "MN-IN2",
            thermal_waived=True,
            thermal_waive_reason="低热风险",
            overall={"grade_label": "未评估"},
        ),
    ]

    rows = agg.thermal_rows(contexts)

    assert rows[0].grade_label == "低"
    assert rows[0].mtsr == "88.6"
    assert rows[1].grade_label == "免评估"


def test_regulation_sentences_group_by_list() -> None:
    contexts = [
        _ctx(1, "MN-IN1", regulatory_hits=[{"list_name": "易制毒化学品", "material_name": "哌啶"}]),
        _ctx(2, "MN-IN2", regulatory_hits=[{"list_name": "易制爆危险化学品", "material_name": "双氧水"}]),
    ]

    sentences = agg.regulation_sentences(contexts)

    assert sentences[0] == "本项目涉及《易制毒化学品》所列化学品：哌啶。"
    assert sentences[1] == "本项目涉及《易制爆危险化学品》所列化学品：双氧水。"


def test_regulation_sentences_empty_hit() -> None:
    assert agg.regulation_sentences([_ctx(1, "MN-IN1")]) == ["本项目物料未命中任何受管制化学品清单。"]
