"""GB/T 42300 五项指标判定的表驱动测试。"""

import pytest

from app.modules.research.safety_assessment.constants import (
    GBT_RATINGS,
    GRADE_HIGH,
    GRADE_LOW,
    GRADE_MEDIUM,
    GRADE_UNKNOWN,
    THERMAL_PARAM_KEYS,
)
from app.modules.research.safety_assessment.service.thermal import (
    compute_indicators,
    derive_gbt_ratings,
    gbt_decomposition_level,
    gbt_hazard_level,
    gbt_likelihood_level,
    gbt_matrix_level,
    gbt_severity_level,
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


# ---------------------------------------------------------------- 国标五项评级


@pytest.mark.parametrize(
    ("delta_h", "expected"),
    [
        (0.0, 1),
        (399.9, 1),
        (400.0, 2),
        (1200.0, 2),
        (1200.1, 3),
        (2999.9, 3),
        (3000.0, 4),
        (None, None),
    ],
)
def test_gbt_decomposition_level(delta_h: float | None, expected: int | None) -> None:
    assert gbt_decomposition_level(delta_h) == expected


@pytest.mark.parametrize(
    ("delta_tad", "expected"),
    [
        (0.0, 1),
        (50.0, 1),
        (50.1, 2),
        (199.9, 2),
        (200.0, 3),
        (399.9, 3),
        (400.0, 4),
        (None, None),
    ],
)
def test_gbt_severity_level(delta_tad: float | None, expected: int | None) -> None:
    assert gbt_severity_level(delta_tad) == expected


@pytest.mark.parametrize(
    ("tmrad", "expected"),
    [
        (48.0, 1),
        (24.0, 1),
        (23.9, 2),
        (8.1, 2),
        (8.0, 3),
        (1.1, 3),
        (1.0, 4),
        (0.5, 4),
        (None, None),
    ],
)
def test_gbt_likelihood_level(tmrad: float | None, expected: int | None) -> None:
    assert gbt_likelihood_level(tmrad) == expected


@pytest.mark.parametrize(
    ("severity", "likelihood", "expected"),
    [
        (1, 1, "I"),
        (1, 4, "II"),
        (2, 2, "II"),
        (2, 4, "III"),
        (3, 3, "III"),
        (4, 1, "II"),
        (4, 4, "III"),
        (None, 2, None),
        (2, None, None),
    ],
)
def test_gbt_matrix_level(severity: int | None, likelihood: int | None, expected: str | None) -> None:
    assert gbt_matrix_level(severity, likelihood) == expected


@pytest.mark.parametrize(
    ("tp", "mtt", "mtsr", "td24", "expected"),
    [
        # 1级：MTSR < MTT
        (25.0, 100.0, 90.0, 150.0, 1),
        # 2级：MTT ≤ MTSR < TD24，且低于中点 (100+200)/2=150
        (25.0, 100.0, 120.0, 200.0, 2),
        # 3级：同上区间，但达到中点
        (25.0, 100.0, 160.0, 200.0, 3),
        # 4级：MTT ≤ TD24 ≤ MTSR
        (25.0, 100.0, 200.0, 150.0, 4),
        # 5级：TD24 < MTT ≤ MTSR
        (25.0, 100.0, 120.0, 90.0, 5),
        # 缺参数
        (None, 100.0, 120.0, 90.0, None),
    ],
)
def test_gbt_hazard_level(
    tp: float | None,
    mtt: float | None,
    mtsr: float | None,
    td24: float | None,
    expected: int | None,
) -> None:
    assert gbt_hazard_level(tp, mtt, mtsr, td24) == expected


def test_derive_gbt_ratings_full_params() -> None:
    result = derive_gbt_ratings(
        {
            "tp": 25.0,
            "mtt": 100.0,
            "mtsr": 90.0,
            "td24": 150.0,
            "tmrad": 30.0,
            "delta_tad": 40.0,
            "delta_h": 500.0,
            "decomposition_heat": 300.0,
        }
    )

    assert result.has_params is True
    assert result.missing == []
    assert [item.key for item in result.ratings] == list(GBT_RATINGS)

    by_key = {item.key: item for item in result.ratings}
    assert by_key["decomposition"].level == "1级"
    assert by_key["severity"].level == "1级"
    assert by_key["likelihood"].level == "1级"
    assert by_key["matrix"].level == "I"
    assert by_key["matrix"].level_index == 1
    assert by_key["hazard"].level == "1级"
    # 严重度 1 × 可能性 1 → I → 低风险
    assert result.risk_grade == "low"
    assert result.mtsr_over_mtt is False


def test_derive_gbt_ratings_marks_mtsr_over_mtt() -> None:
    result = derive_gbt_ratings(
        {
            "tp": 25.0,
            "mtt": 78.0,
            "mtsr": 95.0,
            "td24": 110.0,
            "tmrad": 12.5,
            "delta_tad": 70.0,
            "decomposition_heat": 120.0,
        }
    )
    assert result.mtsr_over_mtt is True
    # 78 ≤ 95 < 110，中点 (78+110)/2=94，95 ≥ 94 → 3级
    assert next(item for item in result.ratings if item.key == "hazard").level == "3级"


def test_derive_gbt_ratings_without_params() -> None:
    result = derive_gbt_ratings(None)

    assert result.has_params is False
    assert result.risk_grade is None
    assert result.mtsr_over_mtt is False
    assert all(item.level is None for item in result.ratings)
    # 五项都因为缺参数而无法评级，且矩阵项同时缺严重度与可能性
    matrix_item = next(item for item in result.ratings if item.key == "matrix")
    assert set(matrix_item.missing_params) == {"delta_tad", "tmrad"}
    assert len(result.missing) == len(THERMAL_PARAM_KEYS)


def test_derive_gbt_ratings_partial_params() -> None:
    result = derive_gbt_ratings({"delta_tad": 250.0, "decomposition_heat": 500.0})

    by_key = {item.key: item for item in result.ratings}
    assert by_key["severity"].level == "3级"
    assert by_key["decomposition"].level == "2级"
    # 可能性缺失 → 矩阵评不出
    assert by_key["likelihood"].level is None
    assert by_key["matrix"].level is None
    assert by_key["hazard"].level is None
    assert by_key["matrix"].missing_params == ["tmrad"]
    assert result.risk_grade is None
