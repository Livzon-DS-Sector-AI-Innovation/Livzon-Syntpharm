"""HAZOP 引导词、参数分组与适用性矩阵（数据表，勿随意改动）。

与原 safety-assessment 系统的 `hazop_grid_service.py` 保持一致：
- 8 个引导词取自 IEC 61882 标准词的中文表达；
- 参数按工序操作类型分组（投料/反应/淬灭/后处理/蒸馏/过滤/干燥/通用）；
- `APPLICABILITY` 是「参数 × 引导词」的适用性矩阵，False 表示该组合在
  工艺上不成立（例如「加料时机」不存在「更多」），生成网格时直接置为不适用，
  避免把无意义的偏差推给分析人员。

这些是分析口径，改动会直接影响所有历史分析的可比性，因此单列成数据模块。
"""

from __future__ import annotations

GUIDE_WORDS = [
    "无 / 空白",
    "更多",
    "更少",
    "伴随",
    "部分",
    "相反",
    "其他",
    "过早 / 过晚",
]

# Parameters grouped by process step type
PARAMETERS_BY_OPERATION = {
    "投料": [
        "物料加入量",
        "溶剂加入量",
        "加料顺序",
        "加料时机",
        "催化剂 / 晶种 / 添加剂",
    ],
    "反应": [
        "反应体系温度",
        "搅拌",
        "压力",
        "浓度",
        "pH 值",
        "气氛 / 惰化",
        "冷却 / 加热公用工程",
        "反应时间",
    ],
    "淬灭": [
        "淬灭",
    ],
    "后处理": [
        "分相",
        "结晶 / 固体",
    ],
    "蒸馏": [
        "蒸馏",
        "压力",
        "Temperature",
    ],
    "过滤": [
        "过滤",
        "压力",
    ],
    "干燥": [
        "干燥",
        "Temperature",
        "气氛 / 惰化",
    ],
    "Common": [
        "操作 / 人为因素",
        "泄压 / 围堵",
        "气体产生 / 排放",
    ],
}

# Applicability matrix: which guide words apply to which parameters
# True = applicable, False = not applicable (dismissed)
# Based on research/hazop-deviation-catalogue.md §3
APPLICABILITY = {
    "物料加入量": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": True,
        "相反": False,
        "其他": True,
        "过早 / 过晚": True,
    },
    "溶剂加入量": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": True,
        "相反": False,
        "其他": True,
        "过早 / 过晚": True,
    },
    "加料顺序": {
        "无 / 空白": False,
        "更多": False,
        "更少": False,
        "伴随": True,
        "部分": True,
        "相反": True,
        "其他": True,
        "过早 / 过晚": True,
    },
    "加料时机": {
        "无 / 空白": False,
        "更多": False,
        "更少": False,
        "伴随": False,
        "部分": False,
        "相反": False,
        "其他": False,
        "过早 / 过晚": True,
    },
    "催化剂 / 晶种 / 添加剂": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": False,
        "相反": False,
        "其他": True,
        "过早 / 过晚": True,
    },
    "反应体系温度": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": False,
        "相反": True,
        "其他": True,
        "过早 / 过晚": True,
    },
    "搅拌": {
        "无 / 空白": True,
        "更多": False,
        "更少": True,
        "伴随": True,
        "部分": False,
        "相反": False,
        "其他": True,
        "过早 / 过晚": True,
    },
    "压力": {
        "无 / 空白": False,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": False,
        "相反": True,
        "其他": True,
        "过早 / 过晚": True,
    },
    "浓度": {
        "无 / 空白": False,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": False,
        "相反": False,
        "其他": True,
        "过早 / 过晚": False,
    },
    "pH 值": {
        "无 / 空白": False,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": False,
        "相反": False,
        "其他": True,
        "过早 / 过晚": True,
    },
    "气氛 / 惰化": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": True,
        "相反": True,
        "其他": True,
        "过早 / 过晚": True,
    },
    "冷却 / 加热公用工程": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": False,
        "相反": True,
        "其他": True,
        "过早 / 过晚": True,
    },
    "反应时间": {
        "无 / 空白": True,
        "更多": False,
        "更少": True,
        "伴随": True,
        "部分": False,
        "相反": False,
        "其他": False,
        "过早 / 过晚": True,
    },
    "淬灭": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": True,
        "相反": True,
        "其他": True,
        "过早 / 过晚": True,
    },
    "分相": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": True,
        "相反": True,
        "其他": True,
        "过早 / 过晚": True,
    },
    "结晶 / 固体": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": True,
        "相反": False,
        "其他": True,
        "过早 / 过晚": True,
    },
    "蒸馏": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": True,
        "相反": True,
        "其他": True,
        "过早 / 过晚": True,
    },
    "过滤": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": True,
        "相反": True,
        "其他": True,
        "过早 / 过晚": True,
    },
    "干燥": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": True,
        "相反": False,
        "其他": True,
        "过早 / 过晚": True,
    },
    "操作 / 人为因素": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": True,
        "相反": True,
        "其他": True,
        "过早 / 过晚": True,
    },
    "泄压 / 围堵": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": True,
        "相反": True,
        "其他": True,
        "过早 / 过晚": True,
    },
    "气体产生 / 排放": {
        "无 / 空白": True,
        "更多": True,
        "更少": True,
        "伴随": True,
        "部分": True,
        "相反": True,
        "其他": True,
        "过早 / 过晚": True,
    },
}


def parameters_for_operation(operation: str | None) -> list[str]:
    """按工序操作类型取参数；匹配不到时退回通用参数。"""
    if not operation:
        return list(PARAMETERS_BY_OPERATION["Common"])
    for key, params in PARAMETERS_BY_OPERATION.items():
        if key in operation or operation in key:
            return list(params)
    return list(PARAMETERS_BY_OPERATION["Common"])


def is_applicable(parameter: str, guide_word: str) -> bool:
    """该参数与引导词的组合在工艺上是否成立。"""
    return APPLICABILITY.get(parameter, {}).get(guide_word, False)
