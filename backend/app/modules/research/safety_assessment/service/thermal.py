"""GB/T 42300-2022 热风险五项指标与等级判定（纯函数，无 IO）。"""

from __future__ import annotations

from typing import Any

from app.modules.research.safety_assessment.constants import (
    GRADE_HIGH,
    GRADE_LABELS,
    GRADE_LOW,
    GRADE_MEDIUM,
    GRADE_ORDER,
    GRADE_UNKNOWN,
    THERMAL_DIRECTION,
    THERMAL_INDICATOR_LABELS,
    THERMAL_INDICATORS,
    THERMAL_THRESHOLDS,
)
from app.modules.research.safety_assessment.schemas import IndicatorGrade, ThermalGrading


def _num(value: Any) -> float | None:
    """把 None / 空串 / 非法值统一收敛为 None，避免脏数据导致评级漂移。"""
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def compute_indicators(params: dict[str, Any]) -> dict[str, float | None]:
    """由 8 个放热参数派生 5 项判定指标。"""
    tp = _num(params.get("tp"))
    td24 = _num(params.get("td24"))
    mtt = _num(params.get("mtt"))
    mtsr = _num(params.get("mtsr"))

    return {
        "tp_td24": None if tp is None or td24 is None else round(td24 - tp, 2),
        "tmrad": _num(params.get("tmrad")),
        "delta_tad": _num(params.get("delta_tad")),
        "mtsr_mtt": None if mtt is None or mtsr is None else round(mtt - mtsr, 2),
        "decomposition_heat": _num(params.get("decomposition_heat")),
    }


def _threshold_hint(key: str) -> str:
    rule = THERMAL_THRESHOLDS[key]
    if THERMAL_DIRECTION[key] == "higher_safer":
        return f"≥{rule['low']:g} 低，≥{rule['medium']:g} 中，否则高"
    return f"≤{rule['low']:g} 低，≤{rule['medium']:g} 中，否则高"


def grade_indicator(key: str, value: float | None) -> str:
    """单项判定：缺值返回 unknown，不参与最终取最严重。"""
    if value is None:
        return GRADE_UNKNOWN
    rule = THERMAL_THRESHOLDS[key]
    if THERMAL_DIRECTION[key] == "higher_safer":
        if value >= rule["low"]:
            return GRADE_LOW
        if value >= rule["medium"]:
            return GRADE_MEDIUM
        return GRADE_HIGH
    if value <= rule["low"]:
        return GRADE_LOW
    if value <= rule["medium"]:
        return GRADE_MEDIUM
    return GRADE_HIGH


def worst_grade(grades: list[str]) -> str:
    known = [g for g in grades if g != GRADE_UNKNOWN]
    if not known:
        return GRADE_UNKNOWN
    return max(known, key=lambda g: GRADE_ORDER[g])


def grade_thermal(params: dict[str, Any] | None) -> ThermalGrading:
    """五项指标入参，返回各指标判定与最终等级（综合评级 = 热释放评级，无 HAZOP）。"""
    payload = params or {}
    values = compute_indicators(payload)
    indicators: list[IndicatorGrade] = []
    missing: list[str] = []

    for key in THERMAL_INDICATORS:
        value = values.get(key)
        grade = grade_indicator(key, value)
        if value is None:
            missing.append(key)
        indicators.append(
            IndicatorGrade(
                key=key,
                label=THERMAL_INDICATOR_LABELS[key],
                value=value,
                grade=grade,
                threshold_hint=_threshold_hint(key),
            )
        )

    grade = worst_grade([item.grade for item in indicators])
    mtt = _num(payload.get("mtt"))
    mtsr = _num(payload.get("mtsr"))

    return ThermalGrading(
        grade=grade,
        grade_label=GRADE_LABELS[grade],
        indicators=indicators,
        missing=[THERMAL_INDICATOR_LABELS.get(key, key) for key in missing],
        mtsr_over_mtt=bool(mtt is not None and mtsr is not None and mtsr > mtt),
    )
