"""综合评价的纯逻辑测试（取更差、HAZOP 汇总、当前判断选择）。"""

from types import SimpleNamespace

from app.modules.research.safety_assessment.constants import GRADE_HIGH, GRADE_LOW, GRADE_MEDIUM
from app.modules.research.safety_assessment.service import overall


def _dev(**kwargs):
    """构造一个只带判断字段的偏差替身。"""
    base = {
        "applicable": True,
        # 默认视为「已人工确认」：HAZOP 评级只统计确认过的偏差，
        # 未确认的场景由单独用例覆盖
        "edited": True,
        "original_likelihood": None,
        "original_severity": None,
        "reduced_likelihood": None,
        "reduced_severity": None,
        "suggested_likelihood": None,
        "suggested_severity": None,
    }
    base.update(kwargs)
    return SimpleNamespace(**base)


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


def test_hazop_rollup_ignores_unconfirmed() -> None:
    """模型给的建议判据在人工确认前不计入评级，只作为 unconfirmed 计数。"""
    confirmed = _dev(original_likelihood=2, original_severity="D")
    unconfirmed = _dev(original_likelihood=2, original_severity="D", edited=False)

    rollup = overall.hazop_rollup([confirmed, unconfirmed])

    assert rollup["confirmed_total"] == 1
    assert rollup["unconfirmed"] == 1
    # 两条都按同一判据算出来的参考评级
    assert rollup["rating"] == rollup["suggested_rating"]


def test_hazop_rollup_all_unconfirmed_has_no_rating() -> None:
    rows = [_dev(original_likelihood=2, original_severity="D", edited=False) for _ in range(3)]

    rollup = overall.hazop_rollup(rows)

    assert rollup["rating"] is None
    assert rollup["unconfirmed"] == 3
    assert rollup["suggested_rating"] is not None
