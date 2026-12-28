"""综合评价的纯逻辑测试（综合等级口径、HAZOP 汇总、当前判断选择）。

HAZOP 已按需求 #255 剔除，但代码与表保留（方案 A），相关函数仍在这里被覆盖；
其中「综合评级只取热释放」由 `test_overall_grade_equals_heat_grade_only` 钉住。
"""

from types import SimpleNamespace
from typing import cast

from app.modules.research.safety_assessment.constants import (
    GRADE_HIGH,
    GRADE_LOW,
    GRADE_MEDIUM,
    GRADE_UNKNOWN,
)
from app.modules.research.safety_assessment.models import SaHazopDeviation
from app.modules.research.safety_assessment.service import overall


def test_overall_grade_equals_heat_grade_only() -> None:
    """需求 #255：综合评级 = 热释放评级，不再与 HAZOP 取更差。"""
    assert overall.overall_from_heat(GRADE_LOW) == GRADE_LOW
    assert overall.overall_from_heat(GRADE_HIGH) == GRADE_HIGH
    # 没有热释放参数 → 未评估（不能当成低风险）
    assert overall.overall_from_heat(None) == GRADE_UNKNOWN
    # 对照：「取更差」函数仍在（HAZOP 代码保留），但综合评级已不再调用它
    assert overall.worst_grade(GRADE_LOW, GRADE_HIGH) == GRADE_HIGH


def _dev(**kwargs: object) -> SaHazopDeviation:
    """构造一个只带判断字段的偏差替身。"""
    base: dict[str, object] = {
        "applicable": True,
        "edited": True,
        "original_likelihood": None,
        "original_severity": None,
        "reduced_likelihood": None,
        "reduced_severity": None,
        "suggested_likelihood": None,
        "suggested_severity": None,
    }
    base.update(kwargs)
    return cast(SaHazopDeviation, SimpleNamespace(**base))


def test_worst_grade_picks_severe() -> None:
    assert overall.worst_grade(GRADE_LOW, GRADE_HIGH) == GRADE_HIGH
    assert overall.worst_grade(GRADE_MEDIUM, GRADE_LOW) == GRADE_MEDIUM
    assert overall.worst_grade(None, GRADE_LOW) == GRADE_LOW


def test_worst_grade_all_none_is_none() -> None:
    """全缺不能当成"低风险"，必须返回 None。"""
    assert overall.worst_grade(None, None) is None
    assert overall.worst_grade() is None


def test_current_judgment_prefers_reduced() -> None:
    dev = _dev(original_likelihood=4, original_severity="D", reduced_likelihood=2, reduced_severity="C")

    assert overall.current_judgment(dev) == (2, "C")


def test_current_judgment_falls_back_to_original() -> None:
    dev = _dev(original_likelihood=4, original_severity="D")

    assert overall.current_judgment(dev) == (4, "D")


def test_current_judgment_rejects_half_pair() -> None:
    dev = _dev(reduced_likelihood=2)  # 缺 severity

    assert overall.current_judgment(dev) is None


def test_hazop_rollup_maps_bands_to_three_levels() -> None:
    """很高与高都折叠为「高」（ALARP 口径）。"""
    deviations = [
        _dev(original_likelihood=2, original_severity="C"),  # 16 分 → 中
        _dev(original_likelihood=3, original_severity="D"),  # 37 分 → 高
        _dev(original_likelihood=5, original_severity="E"),  # 100 分 → 很高
    ]
    rollup = overall.hazop_rollup(deviations)

    assert rollup["rating"] == GRADE_HIGH
    assert rollup["top_band"] == "很高"
    assert rollup["counts"]["很高"] == 1
    assert rollup["counts"]["高"] == 1
    assert rollup["counts"]["中"] == 1


def test_hazop_rollup_skips_inapplicable_and_unjudged() -> None:
    deviations = [
        _dev(applicable=False, original_likelihood=5, original_severity="E"),
        _dev(),
        _dev(original_likelihood=1, original_severity="A"),  # 3 分 → 低
    ]
    rollup = overall.hazop_rollup(deviations)

    assert rollup["rating"] == GRADE_LOW
    assert rollup["top_band"] == "低"
    assert rollup["counts"]["低"] == 1
    assert sum(rollup["counts"].values()) == 1


def test_hazop_rollup_empty_is_none() -> None:
    rollup = overall.hazop_rollup([])

    assert rollup["rating"] is None
    assert rollup["top_band"] is None


def test_hazop_rollup_uses_reduced_when_available() -> None:
    """削减后一旦存在，就以它为准（反映现场的实时风险）。"""
    deviations = [
        _dev(
            original_likelihood=5,
            original_severity="E",  # 原有 100 分 → 很高
            reduced_likelihood=1,
            reduced_severity="A",  # 削减后 3 分 → 低
        )
    ]
    rollup = overall.hazop_rollup(deviations)

    assert rollup["rating"] == GRADE_LOW
    assert rollup["top_band"] == "低"
