"""把工艺描述拆成工序段，供投料风险与三废推断按工序给结论。

原系统报告里投料风险与三废是**逐工序**列的（「（1）MN-IN1：1. 反应取样滤液…」），
平台此前按物料角色一次性推，条目少且与工序脱节。这里用确定性规则拆段，不调模型：

- 按换行与编号（1. / 1.1 / （1） / ①）切分；
- 每段按关键词判定操作类型（投料/反应/淬灭/分液/浓缩/结晶/过滤/干燥/取样）；
- 判不出类型的段归为「后处理」，不影响后续规则（只是没有专项提示）。

拆得粗一点没关系：宁可少一条提示，也不要给错的工序名。
"""

from __future__ import annotations

import re
from dataclasses import dataclass

#: 操作类型判定关键词，按优先级排列（先匹配淬灭再匹配反应，避免"淬灭反应"被当成反应）
_OPERATION_HINTS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("淬灭", ("淬灭", "淬灭剂", "终止", "亚硫酸钠", "硫代硫酸钠")),
    ("分液", ("分液", "分层", "萃取", "水相")),
    ("干燥", ("干燥", "烘干", "真空干", "鼓风")),
    ("过滤", ("过滤", "抽滤", "压滤", "离心", "滤饼", "滤去", "洗涤")),
    ("结晶", ("结晶", "析晶", "打浆", "重结晶")),
    ("浓缩", ("浓缩", "蒸馏", "减压蒸", "蒸干", "脱溶", "回收溶剂")),
    ("取样", ("取样", "送检", "中控", "检测终点", "监测")),
    ("投料", ("加入", "投料", "滴加", "分批", "加料", "配制")),
    ("反应", ("保温", "反应", "控温", "内温", "升温", "降温", "熟化", "搅拌")),
)

#: 行首编号：1.6 / 1、/（1）/ ① / 第一步（小数点段要整体吃掉，不能只剥成「1.」）
_STEP_NO = re.compile(
    r"^\s*(?:第[一二三四五六七八九十]+步|[（(]?\d+(?:[.．]\d+)*[)）.、]?|[①-⑩])\s*"
)
#: 子句分隔：句号/分号/逗号（顿号是并列名词，不能拆，否则「甲醇、水」会被切碎）
_CLAUSE = re.compile(r"[。；;，,]")
#: 数字里的英文逗号（2,4-二氨基）不能当分隔符，切之前先替换成占位符
_DIGIT_COMMA = re.compile(r"(?<=\d),(?=\d)")
_DIGIT_COMMA_HOLD = "\x00"


@dataclass(frozen=True)
class ProcessStep:
    """一个工序段。"""

    index: int
    operation: str
    passage: str


def _operation_of(text: str) -> str:
    lowered = text
    for operation, hints in _OPERATION_HINTS:
        if any(hint in lowered for hint in hints):
            return operation
    return "后处理"


def split_process_steps(process_description: str | None, limit: int = 40) -> list[ProcessStep]:
    """把工艺描述拆成工序段；没有描述时返回空列表（调用方退回单工序推断）。"""
    text = (process_description or "").strip()
    if not text:
        return []

    # 1) 先按行，再把每行按子句切开——真实工艺描述常把多道工序写在同一行
    #    （「分液，有机相浓缩」「结晶，过滤，干燥」），不切就看不出后面的工序
    clauses: list[str] = []
    for line in text.splitlines():
        guarded = _DIGIT_COMMA.sub(_DIGIT_COMMA_HOLD, line)
        for part in _CLAUSE.split(guarded):
            passage = _STEP_NO.sub("", part).replace(_DIGIT_COMMA_HOLD, ",").strip()
            if len(passage) < 2:
                continue
            operation = _operation_of(passage)
            # 判不出操作的碎句（「备用」「收料35 g」）不进工序表：它们没有专项规则，
            # 留着只会把真正的工序挤出上限
            if operation == "后处理" and len(passage) < 8:
                continue
            clauses.append(passage)
    if not clauses:
        clauses = [_STEP_NO.sub("", text).strip()]

    # 先把全部子句建成工序段，合并完再按 limit 截断。
    # 早期版本是先截断再合并：limit 按「原始子句」计数，实际段数被合并压到 20 出头，
    # 描述后半段（打浆 / 过滤 / 真空干燥）就被整段丢掉了——这才是"工序缺失"的真正原因。
    steps = [
        ProcessStep(index=index + 1, operation=_operation_of(passage), passage=passage[:120])
        for index, passage in enumerate(clauses)
    ]

    if not steps:
        return []
    # 2) 相邻同类型工序合并（"加入 A；加入 B" 属于同一次投料）
    merged: list[ProcessStep] = []
    for step in steps:
        if merged and merged[-1].operation == step.operation:
            previous = merged[-1]
            merged[-1] = ProcessStep(
                index=previous.index,
                operation=previous.operation,
                passage=(previous.passage + "；" + step.passage)[:200],
            )
            continue
        merged.append(ProcessStep(index=len(merged) + 1, operation=step.operation, passage=step.passage))
    return merged[:limit]


def operations_of(steps: list[ProcessStep]) -> set[str]:
    """出现过的操作类型集合（规则判断用）。"""
    return {step.operation for step in steps}
