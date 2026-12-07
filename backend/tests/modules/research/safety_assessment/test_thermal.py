"""GB/T 42300 五项指标判定的表驱动测试。"""

import pytest

from app.modules.research.safety_assessment.constants import GRADE_HIGH, GRADE_LOW, GRADE_MEDIUM, GRADE_UNKNOWN
from app.modules.research.safety_assessment.service.thermal import (
    compute_indicators,
    grade_indicator,
    grade_thermal,
    worst_grade,
)


def test_compute_indicators_derives_differences() -> None:
    params = {"tp": 80.0, "td24": 150.0, "mtt": 200.0, "mtsr": 120.0}
    result = compute_indicators(params)
    assert result["tp_td24"] == 70.0
    assert result["mtsr_mtt"] == 80.0
    assert result["tmrad"] is None


@pytest.mark.parametrize(
    ("key", "value", "expected"),
    [
        ("tmrad", 24.0, GRADE_LOW),
        ("tmrad", 23.9, GRADE_MEDIUM),
        ("tmrad", 8.0, GRADE_MEDIUM),
        ("tmrad", 7.9, GRADE_HIGH),
        ("tp_td24", 50.0, GRADE_LOW),
        ("tp_td24", 20.0, GRADE_MEDIUM),
        ("tp_td24", 19.9, GRADE_HIGH),
        ("delta_tad", 50.0, GRADE_LOW),
        ("delta_tad", 200.0, GRADE_MEDIUM),
        ("delta_tad", 200.1, GRADE_HIGH),
        ("decomposition_heat", 400.0, GRADE_LOW),
        ("decomposition_heat", 1000.0, GRADE_MEDIUM),
        ("decomposition_heat", 1000.1, GRADE_HIGH),
        ("mtsr_mtt", 50.0, GRADE_LOW),
        ("mtsr_mtt", None, GRADE_UNKNOWN),
    ],
)
def test_grade_indicator_table(key: str, value: float | None, expected: str) -> None:
    assert grade_indicator(key, value) == expected


def test_worst_grade_ignores_unknown() -> None:
    assert worst_grade([GRADE_LOW, GRADE_UNKNOWN, GRADE_MEDIUM]) == GRADE_MEDIUM
    assert worst_grade([GRADE_UNKNOWN, GRADE_UNKNOWN]) == GRADE_UNKNOWN


def test_grade_thermal_all_safe() -> None:
    grading = grade_thermal(
        {
            "tp": 60.0,
            "td24": 200.0,
            "mtt": 250.0,
            "mtsr": 100.0,
            "tmrad": 48.0,
            "delta_tad": 20.0,
            "decomposition_heat": 100.0,
        }
    )
    assert grading.grade == GRADE_LOW
    assert grading.missing == []
    assert grading.mtsr_over_mtt is False


def test_grade_thermal_high_risk() -> None:
    grading = grade_thermal(
        {
            "tp": 120.0,
            "td24": 130.0,
            "mtt": 150.0,
            "mtsr": 180.0,
            "tmrad": 1.0,
            "delta_tad": 320.0,
            "decomposition_heat": 1500.0,
        }
    )
    assert grading.grade == GRADE_HIGH
    assert grading.mtsr_over_mtt is True
    assert len(grading.indicators) == 5


def test_grade_thermal_missing_params() -> None:
    grading = grade_thermal({"tp": 80.0})
    assert grading.grade == GRADE_UNKNOWN
    assert set(grading.missing) >= {"最大反应速率到达时间", "绝热温升"}


def test_grade_thermal_tolerates_dirty_values() -> None:
    grading = grade_thermal({"tp": "", "td24": "abc", "tmrad": "12", "delta_tad": None})
    tmrad_item = next(item for item in grading.indicators if item.key == "tmrad")
    assert tmrad_item.value == 12.0
    assert tmrad_item.grade == GRADE_MEDIUM
