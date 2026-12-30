"""HAZOP 风险模型与网格数据的纯逻辑测试（矩阵、分档、安全门、适用性）。"""

import pytest

from app.modules.research.safety_assessment.service import hazop_data, hazop_risk


@pytest.mark.parametrize(
    ("likelihood", "severity", "score"),
    [
        (1, "A", 3),
        (5, "A", 15),
        (1, "C", 7),
        (3, "C", 16),
        (2, "D", 25),
        (5, "E", 100),
    ],
)
def test_score_matches_matrix(likelihood: int, severity: str, score: int) -> None:
    assert hazop_risk.score_for(likelihood, severity) == score


def test_score_rejects_invalid_input() -> None:
    assert hazop_risk.score_for(None, "C") is None
    assert hazop_risk.score_for(0, "C") is None
    assert hazop_risk.score_for(6, "C") is None
    assert hazop_risk.score_for(3, "F") is None
    assert hazop_risk.score_for(True, "C") is None  # bool 不算合法整数


@pytest.mark.parametrize(
    ("score", "band"),
    [
        (None, None),
        (3, "低"),
        (9, "低"),
        (10, "中"),
        (22, "中"),
        (23, "高"),
        (45, "高"),
        (46, "很高"),
        (100, "很高"),
    ],
)
def test_band_thresholds(score: int | None, band: str | None) -> None:
    assert hazop_risk.band_for(score) == band


def test_severity_letter_mapping() -> None:
    assert hazop_risk.severity_letter(1) == "A"
    assert hazop_risk.severity_letter(5) == "E"
    assert hazop_risk.severity_letter(0) is None


def test_gate_accepts_valid_reduction() -> None:
    assert hazop_risk.gate_judgment({"likelihood": 2, "severity": "C"}, (3, "C"), "已加联锁") == (2, "C")


def test_gate_rejects_worse_likelihood() -> None:
    assert hazop_risk.gate_judgment({"likelihood": 4, "severity": "C"}, (3, "C"), "已加联锁") is None


def test_gate_rejects_worse_severity() -> None:
    assert hazop_risk.gate_judgment({"likelihood": 2, "severity": "D"}, (3, "C"), "已加联锁") is None


def test_gate_requires_grounding() -> None:
    assert hazop_risk.gate_judgment({"likelihood": 2, "severity": "C"}, (3, "C"), "") is None
    assert hazop_risk.gate_judgment({"likelihood": 2, "severity": "C"}, (3, "C"), None) is None


def test_gate_requires_valid_baseline() -> None:
    assert hazop_risk.gate_judgment({"likelihood": 2, "severity": "C"}, None, "已加联锁") is None


def test_stage_assessment_derives_score_and_band() -> None:
    stage = hazop_risk.stage_assessment(3, "C")

    assert stage == {"likelihood": 3, "severity": "C", "score": 16, "band": "中"}


def test_baseline_uses_chinese_keywords() -> None:
    """原系统按英文关键词匹配中文参数，实际恒为 (3, C)；这里修正后应有区分度。"""
    temperature = hazop_risk.baseline_judgment("反应体系温度", "更多")
    amount = hazop_risk.baseline_judgment("物料加入量", "更少")

    assert temperature == (4, "E")  # 「更多」→ 可能性 4；「温度」→ 严重度 E
    assert amount == (3, "D")  # 「更少」→ 3；「加入量」→ D
    assert temperature != amount


def test_guide_words_and_parameters_shape() -> None:
    assert len(hazop_data.GUIDE_WORDS) == 8
    assert "物料加入量" in hazop_data.parameters_for_operation("投料")
    # 未知操作类型退回通用参数
    assert hazop_data.parameters_for_operation("外星工序") == hazop_data.PARAMETERS_BY_OPERATION["Common"]


def test_applicability_matrix_rules() -> None:
    # 加料时机只适用「过早 / 过晚」
    assert hazop_data.is_applicable("加料时机", "过早 / 过晚") is True
    assert hazop_data.is_applicable("加料时机", "更多") is False
    # 未登记的参数一律不适用
    assert hazop_data.is_applicable("不存在的参数", "更多") is False
