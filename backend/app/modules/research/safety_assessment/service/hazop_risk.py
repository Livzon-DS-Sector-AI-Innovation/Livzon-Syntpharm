"""HAZOP 风险模型：严重度 A–E × 可能性 1–5 → 得分 → 档位（低/中/高/很高）。

与原 safety-assessment 的 `hazop_risk.py` 同一套口径：

- 得分表照抄客户报告 Table 7-1；
- 分档阈值 低 ≤9 / 中 10–22 / 高 23–45 / 很高 ≥46；
- **只存判断（L, S），得分与档位现算**，存储的数据不可能与表打架；
- 三阶段：原有（无措施）→ 削减后（计入现有措施）→ 建议后（计入建议措施）。

`gate_judgment` 是安全门：模型提出的削减后/建议后判断必须**两个维度都不比上一阶段差**
且**有文字依据**，否则拒收（返回 None，该阶段留空）。宁可空白，也不编造安全改善。
"""

from __future__ import annotations

from typing import Any, TypeGuard

SEVERITIES = ("A", "B", "C", "D", "E")

#: Table 7-1：行=严重度，列=可能性 1..5
_SCORES: dict[str, tuple[int, int, int, int, int]] = {
    "A": (3, 5, 7, 10, 15),
    "B": (5, 7, 10, 15, 23),
    "C": (7, 11, 16, 23, 35),
    "D": (17, 25, 37, 55, 81),
    "E": (22, 32, 46, 68, 100),
}

#: 档位上限，超过「高」的上限即「很高」
_BANDS: tuple[tuple[str, int], ...] = (("低", 9), ("中", 22), ("高", 45))

#: 四档，按严重程度从高到低
BANDS = ("很高", "高", "中", "低")

#: 三个阶段
STAGES = ("original", "reduced", "suggested")

STAGE_LABELS: dict[str, str] = {"original": "原有", "reduced": "削减后", "suggested": "建议后"}

SEVERITY_INDEX = {letter: index for index, letter in enumerate(SEVERITIES, start=1)}


def is_valid_likelihood(value: Any) -> TypeGuard[int]:
    """bool 在 Python 里是 int，JSON 的 true 不能当作可能性 1。"""
    return isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= 5


def is_valid_severity(value: Any) -> TypeGuard[str]:
    return isinstance(value, str) and value in SEVERITY_INDEX


def is_valid_pair(likelihood: Any, severity: Any) -> bool:
    return is_valid_likelihood(likelihood) and is_valid_severity(severity)


def score_for(likelihood: Any, severity: Any) -> int | None:
    """矩阵得分；任一判断缺失或越界时返回 None。"""
    if not is_valid_pair(likelihood, severity):
        return None
    return _SCORES[severity][likelihood - 1]


def band_for(score: int | None) -> str | None:
    """低 / 中 / 高 / 很高。"""
    if score is None:
        return None
    for band, upper in _BANDS:
        if score <= upper:
            return band
    return "很高"


def severity_letter(number: Any) -> str | None:
    """把 1~5 的严重度序号映射成 A~E（1 最轻）。"""
    if not is_valid_likelihood(number):
        return None
    return SEVERITIES[number - 1]


def stage_assessment(likelihood: Any, severity: Any) -> dict[str, Any]:
    """一个阶段的评估结果：判断 + 由此推导的得分与档位。"""
    score = score_for(likelihood, severity)
    return {
        "likelihood": likelihood,
        "severity": severity,
        "score": score,
        "band": band_for(score),
    }


def gate_judgment(judgment: Any, baseline: tuple[int, str] | None, grounding: str | None) -> tuple[int, str] | None:
    """校验（并放行）模型提出的降级判断。

    三个条件同时满足才接受：
    1. 判断本身合法（L 为 1~5 整数且非 bool，S 为 A~E）；
    2. 所依附的上一阶段基线合法；
    3. 有非空的文字依据（现有措施 / 建议措施），且**两个维度都不比基线差**。
    """
    if not isinstance(judgment, dict):
        return None
    likelihood = judgment.get("likelihood")
    severity = judgment.get("severity")
    if not is_valid_pair(likelihood, severity):
        return None
    if not (isinstance(baseline, tuple) and len(baseline) == 2 and is_valid_pair(*baseline)):
        return None
    if not grounding or not str(grounding).strip():
        return None

    # is_valid_pair 只是运行时校验，这里显式收窄类型，供后续比较使用
    if not isinstance(likelihood, int) or isinstance(likelihood, bool) or not isinstance(severity, str):
        return None
    baseline_likelihood, baseline_severity = baseline
    if likelihood > baseline_likelihood:
        return None
    if SEVERITY_INDEX[severity] > SEVERITY_INDEX[baseline_severity]:
        return None
    return likelihood, severity


#: 中文关键词 → 可能性修正（原系统用的是英文词，中文参数全落默认值，这里修正）
_LIKELIHOOD_HINTS: tuple[tuple[tuple[str, ...], int], ...] = (
    (("无 / 空白", "无"), 2),  # 完全断供，概率相对低
    (("更多", "过量"), 4),  # 过量是最常见的偏差
    (("更少", "不足"), 3),
    (("相反",), 2),
    (("其他",), 2),
    (("过早", "过晚", "时机"), 4),  # 时机关联偏差发生频繁
    (("伴随",), 3),
    (("部分",), 3),
)

#: 中文关键词 → 严重度修正（1 最轻，5 最重）
_SEVERITY_HINTS: tuple[tuple[tuple[str, ...], int], ...] = (
    (("温度",), 5),  # 温度偏差可能引发失控反应
    (("压力",), 5),  # 压力偏差可能引发爆炸
    (("搅拌",), 4),  # 搅拌失效会造成局部热点
    (("加入量", "投料", "加料"), 4),  # 配比错误可能失控
    (("气氛", "惰化"), 4),
    (("浓度", "pH"), 3),
    (("时间", "冷却", "加热"), 3),
)

DEFAULT_LIKELIHOOD = 3
DEFAULT_SEVERITY = 3


def baseline_judgment(parameter: str | None, guide_word: str | None) -> tuple[int, str]:
    """原有阶段（无保护措施）的启发式基线：返回 (可能性, 严重度字母)。

    原系统这里匹配的是英文关键词，而参数/引导词都是中文，实际全部落到默认值
    (3, C)，所有偏差风险一样、失去区分度。平台改为中文关键词匹配。
    """
    parameter_text = parameter or ""
    guide_text = guide_word or ""

    likelihood = DEFAULT_LIKELIHOOD
    for words, value in _LIKELIHOOD_HINTS:
        if any(word in guide_text for word in words):
            likelihood = value
            break

    severity_number = DEFAULT_SEVERITY
    for words, value in _SEVERITY_HINTS:
        if any(word in parameter_text for word in words):
            severity_number = value
            break

    return likelihood, severity_letter(severity_number) or "C"
