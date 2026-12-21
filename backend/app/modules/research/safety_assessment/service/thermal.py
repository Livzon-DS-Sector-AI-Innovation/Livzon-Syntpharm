"""GB/T 42300-2022 热风险五项指标与等级判定（纯函数，无 IO）。"""

from __future__ import annotations

from typing import Any

from app.modules.research.safety_assessment.constants import (
    GBT_DECOMPOSITION_THRESHOLDS,
    GBT_LEVEL_LABELS,
    GBT_LIKELIHOOD_THRESHOLDS,
    GBT_MATRIX_SEVERITY,
    GBT_RATING_DECOMPOSITION,
    GBT_RATING_HAZARD,
    GBT_RATING_HINTS,
    GBT_RATING_LABELS,
    GBT_RATING_LIKELIHOOD,
    GBT_RATING_MATRIX,
    GBT_RATING_PARAMS,
    GBT_RATING_SEVERITY,
    GBT_RATING_UNITS,
    GBT_RATINGS,
    GBT_RISK_MATRIX,
    GBT_SEVERITY_THRESHOLDS,
    GRADE_HIGH,
    GRADE_LABELS,
    GRADE_LOW,
    GRADE_MEDIUM,
    GRADE_ORDER,
    GRADE_UNKNOWN,
    THERMAL_DIRECTION,
    THERMAL_INDICATOR_LABELS,
    THERMAL_INDICATORS,
    THERMAL_PARAM_KEYS,
    THERMAL_PARAM_LABELS,
    THERMAL_THRESHOLDS,
)
from app.modules.research.safety_assessment.schemas import (
    GbtRatingItem,
    GbtThermalResult,
    IndicatorGrade,
    ThermalGrading,
)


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


# ------------------------------------------------------------ GB/T 42300 五项评级
# 下面四个判级函数直接对应国标表 2.3 / 2.4 / 2.5 与图 2.2 / 2.3，
# 与上面的三档判定口径不同（三档是内部综合等级，这里是国标原始等级），不要合并。

def gbt_decomposition_level(value: float | None) -> int | None:
    """物质分解热：ΔH <400 → 1级，≤1200 → 2级，<3000 → 3级，其余 4级。"""
    if value is None:
        return None
    low, mid, high = GBT_DECOMPOSITION_THRESHOLDS
    if value < low:
        return 1
    if value <= mid:
        return 2
    if value < high:
        return 3
    return 4


def gbt_severity_level(value: float | None) -> int | None:
    """失控严重度：ΔTad ≤50 → 1级，<200 → 2级，<400 → 3级，其余 4级。"""
    if value is None:
        return None
    low, mid, high = GBT_SEVERITY_THRESHOLDS
    if value <= low:
        return 1
    if value < mid:
        return 2
    if value < high:
        return 3
    return 4


def gbt_likelihood_level(value: float | None) -> int | None:
    """失控可能性：TMRad ≥24h → 1级，>8h → 2级，>1h → 3级，其余 4级。"""
    if value is None:
        return None
    high, mid, low = GBT_LIKELIHOOD_THRESHOLDS
    if value >= high:
        return 1
    if value > mid:
        return 2
    if value > low:
        return 3
    return 4


def gbt_matrix_level(severity: int | None, likelihood: int | None) -> str | None:
    """风险矩阵：严重度 × 可能性 查图 2.2，得 I / II / III。"""
    if severity is None or likelihood is None:
        return None
    return GBT_RISK_MATRIX.get((likelihood, severity))


def gbt_hazard_level(
    tp: float | None,
    mtt: float | None,
    mtsr: float | None,
    td24: float | None,
) -> int | None:
    """工艺危险度：按 Tp、MTT、MTSR、TD24 的大小关系判 1~5 级（图 2.3，2/3 级取中点）。"""
    if tp is None or mtt is None or mtsr is None or td24 is None:
        return None
    if mtsr < mtt:
        return 1
    if mtt <= mtsr < td24:
        return 2 if mtsr < (mtt + td24) / 2 else 3
    if mtt <= td24 <= mtsr:
        return 4
    if td24 < mtt <= mtsr:
        return 5
    # tp 未参与图 2.3 的判级，仅作为「该评级的必要参数」保留
    return None


def _format_num(value: float | None) -> str:
    if value is None:
        return "—"
    return f"{value:g}"


def _basis_text(key: str, values: dict[str, float | None], extra: str | None = None) -> str:
    """拼出「依据哪个参数的什么值」，让使用者能自己复核评级。"""
    if key == GBT_RATING_DECOMPOSITION:
        return f"分解热 ΔH = {_format_num(values['decomposition_heat'])} J/g"
    if key == GBT_RATING_SEVERITY:
        return f"绝热温升 ΔTad = {_format_num(values['delta_tad'])} K"
    if key == GBT_RATING_LIKELIHOOD:
        return f"TMRad = {_format_num(values['tmrad'])} h"
    if key == GBT_RATING_MATRIX:
        return extra or "缺严重度或可能性等级"
    return (
        f"Tp={_format_num(values['tp'])}，MTT={_format_num(values['mtt'])}，"
        f"MTSR={_format_num(values['mtsr'])}，TD24={_format_num(values['td24'])}（℃）"
    )


def derive_gbt_ratings(params: dict[str, Any] | None) -> GbtThermalResult:
    """由放热参数派生国标五项评级；参数不足的项返回空等级并注明缺哪个参数。"""
    payload = params or {}
    values: dict[str, float | None] = {key: _num(payload.get(key)) for key in THERMAL_PARAM_KEYS}

    decomposition = gbt_decomposition_level(values["decomposition_heat"])
    severity = gbt_severity_level(values["delta_tad"])
    likelihood = gbt_likelihood_level(values["tmrad"])
    matrix = gbt_matrix_level(severity, likelihood)
    hazard = gbt_hazard_level(values["tp"], values["mtt"], values["mtsr"], values["td24"])

    level_by_key: dict[str, tuple[str | None, int | None, float | None]] = {
        GBT_RATING_DECOMPOSITION: (
            _level_text(decomposition),
            decomposition,
            values["decomposition_heat"],
        ),
        GBT_RATING_SEVERITY: (
            _level_text(severity),
            severity,
            values["delta_tad"],
        ),
        GBT_RATING_LIKELIHOOD: (
            _level_text(likelihood),
            likelihood,
            values["tmrad"],
        ),
        GBT_RATING_MATRIX: (
            matrix,
            {"I": 1, "II": 2, "III": 3}.get(matrix or ""),
            None,
        ),
        GBT_RATING_HAZARD: (
            _level_text(hazard),
            hazard,
            None,
        ),
    }

    ratings: list[GbtRatingItem] = []
    for key in GBT_RATINGS:
        level_text, level_index, value = level_by_key[key]
        missing = [param for param in GBT_RATING_PARAMS[key] if values.get(param) is None]
        extra = None
        if key == GBT_RATING_MATRIX and severity is not None and likelihood is not None:
            extra = f"严重度 {severity} 级 × 可能性 {likelihood} 级"
        ratings.append(
            GbtRatingItem(
                key=key,
                label=GBT_RATING_LABELS[key],
                level=level_text,
                level_index=level_index,
                value=value,
                unit=GBT_RATING_UNITS[key] or None,
                hint=GBT_RATING_HINTS[key],
                basis=_basis_text(key, values, extra),
                missing_params=missing,
            )
        )

    missing_all = [
        THERMAL_PARAM_LABELS.get(key, key) for key in THERMAL_PARAM_KEYS if values.get(key) is None
    ]
    mtt_value = values["mtt"]
    mtsr_value = values["mtsr"]

    return GbtThermalResult(
        has_params=any(value is not None for value in values.values()),
        params={key: value for key, value in values.items() if value is not None},
        ratings=ratings,
        risk_grade=GBT_MATRIX_SEVERITY.get(matrix or ""),
        mtsr_over_mtt=bool(mtt_value is not None and mtsr_value is not None and mtsr_value > mtt_value),
        missing=missing_all,
    )


def _level_text(level: int | None) -> str | None:
    """数值等级转国标文案（1级…5级）；None 表示参数不足，无法评级。"""
    if level is None:
        return None
    index = level - 1
    return GBT_LEVEL_LABELS[index] if 0 <= index < len(GBT_LEVEL_LABELS) else None


# ---------------------------------------------------------------- 报告判据与建议
def build_judgement(step_name: str, params: dict[str, float], levels: dict[str, str]) -> str:
    """生成「工艺危险度 X级（…），判据为 …」这句话。

    原系统报告里这句话是评审最常看的一行：它把等级和原始温度关系放在一起，
    评审不用回翻表格就能判断结论是否站得住。等级仍来自 GB/T 计算，这里只负责表述。
    """
    mtt = params.get("mtt")
    mtsr = params.get("mtsr")
    td24 = params.get("td24")
    hazard = levels.get("hazard") or "—"
    severity = levels.get("severity") or "—"
    likelihood = levels.get("likelihood") or "—"
    matrix = levels.get("matrix") or "—"
    # 风险矩阵是罗马数字（I/II/III），报告里习惯写「I级」，缺了统一补上
    if matrix in {"I", "II", "III", "IV"}:
        matrix = f"{matrix}级"

    head = (
        f"{step_name} 工艺危险度 {hazard}（失控严重度 {severity}、失控可能性 {likelihood}、"
        f"风险矩阵 {matrix}）"
    )

    if mtt is None or mtsr is None or td24 is None:
        return head + "；缺少 MTT / MTSR / TD24 数据，无法给出判据。"

    def fmt(value: float) -> str:
        return f"{value:g}℃"

    if mtsr < mtt:
        relation = f"MTSR（{fmt(mtsr)}）< MTT（{fmt(mtt)}）"
        tail = "，冷却失效后温度不会达到 MTT。"
    elif mtsr < td24:
        relation = f"MTT（{fmt(mtt)}）≤ MTSR（{fmt(mtsr)}）< TD24（{fmt(td24)}）"
        tail = "，冷却失效后体系可能因溶剂汽化或高能物质分解发生冲料。"
    elif mtt <= td24 <= mtsr:
        relation = f"MTT（{fmt(mtt)}）≤ TD24（{fmt(td24)}）≤ MTSR（{fmt(mtsr)}）"
        tail = "，冷却失效后可达分解温度，存在二次分解与超压风险。"
    else:
        relation = f"TD24（{fmt(td24)}）< MTT（{fmt(mtt)}）≤ MTSR（{fmt(mtsr)}）"
        tail = "，工艺温度窗口落进分解区，风险最高。"

    margin = td24 - mtsr
    if margin < 50:
        tail += f"MTSR 与 TD24 的裕量仅 {margin:g}℃，需重点核对二次分解。"

    return f"{head}，判据为 {relation}{tail}"


#: 措施类别（项目级报告按类别合并同类项时使用）
MEASURE_TEMPERATURE = "温度联锁与控制"
MEASURE_FEEDING = "加料与监控"
MEASURE_DECOMPOSITION = "二次分解与泄放"
MEASURE_EMERGENCY = "冷却失效应急"
MEASURE_ROUTINE = "常规控制"


def build_measure_items(params: dict[str, float], levels: dict[str, str]) -> list[tuple[str, str]]:
    """按参数生成（措施类别, 措施原文）。

    每条都带具体数值，避免「应加强管理」这种没有落点的建议；没有触发的规则不输出，
    宁少不滥。类别用于项目级报告把同类措施合并成一条。
    """
    items: list[tuple[str, str]] = []
    mtt = params.get("mtt")
    mtsr = params.get("mtsr")
    td24 = params.get("td24")
    tmrad = params.get("tmrad")
    decomposition_heat = params.get("decomposition_heat")
    delta_tad = params.get("delta_tad")

    if mtt is not None and mtsr is not None and mtsr >= mtt:
        items.append(
            (
                MEASURE_TEMPERATURE,
                f"应设置反应温度超温报警与冷却系统联锁，联锁参考值不高于 MTT（{mtt:g}℃）；"
                "加料速率应与冷却能力匹配，避免热量累积。",
            )
        )

    if tmrad is not None:
        if tmrad <= 8:
            items.append(
                (
                    MEASURE_FEEDING,
                    f"TMRad 为 {tmrad:g} h，绝热条件下温升较快，滴加过程应控制单批累积量并实时监控温度，"
                    "必要时采用慢速滴加与分段保温。",
                )
            )
        elif tmrad <= 24:
            items.append(
                (
                    MEASURE_FEEDING,
                    f"TMRad 为 {tmrad:g} h，处于需关注区间，应保证冷却与搅拌有效，滴加期间不得中断温度监控。",
                )
            )

    if decomposition_heat is not None:
        if decomposition_heat >= 1200:
            items.append(
                (
                    MEASURE_DECOMPOSITION,
                    f"物质分解热为 {decomposition_heat:g} J/g，二次分解风险较高，应评估紧急泄放与急冷措施，"
                    "并确认起始分解温度与工艺温度的裕量。",
                )
            )
        elif decomposition_heat >= 400:
            items.append(
                (
                    MEASURE_DECOMPOSITION,
                    f"物质分解热为 {decomposition_heat:g} J/g，应确认起始分解温度高于 MTSR，"
                    "并避免局部过热与长时间高温停留。",
                )
            )

    if td24 is not None and mtsr is not None and (td24 - mtsr) < 50:
        items.append(
            (
                MEASURE_EMERGENCY,
                f"MTSR（{mtsr:g}℃）与 TD24（{td24:g}℃）裕量较小，应制定冷却失效后的应急方案"
                "（急冷、泄放或转移物料），并定期演练。",
            )
        )

    if delta_tad is not None and delta_tad >= 200:
        items.append(
            (
                MEASURE_TEMPERATURE,
                f"绝热温升 ΔTad 为 {delta_tad:g} K，一旦失控升温幅度大，应设置紧急冷却与超温联锁，"
                "并核实反应釜的耐压能力。",
            )
        )

    if not items:
        items.append(
            (
                MEASURE_ROUTINE,
                "当前参数未触发专项措施；仍应按操作规程控制温度与加料速率，并保留温度记录以备复核。",
            )
        )
    return items


def build_measures(params: dict[str, float], levels: dict[str, str]) -> list[str]:
    """按参数生成建议措施文本（规则，不调模型）。

    顺序按重要性：超温联锁 → 加料控制 → 二次分解 → 应急措施。
    需要类别信息（项目级报告合并同类项）时用 `build_measure_items()`。
    """
    return [text for _category, text in build_measure_items(params, levels)]
