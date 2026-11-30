"""飞书审批节点 → 平台内部节点码映射。

飞书侧节点名称可被 HR 调整，因此：
1. 运行时配置 `hr.offboarding.node_mapping` 优先（{"飞书节点名或 custom_node_id": "内部码"}）；
2. 未配置时按内置关键词兜底；
3. 都不命中 → `unknown_<slug>`，流程照常展示并在详情页/待核对标记映射缺失，不丢数据。
"""

from __future__ import annotations

import re

from app.modules.hr.offboarding_domain import (
    APPROVAL_NODE_NAMES,
    APPROVAL_NODE_SEQ,
    CLEARANCE_NODE_NAMES,
    CLEARANCE_NODE_SEQ,
)

#: 内置关键词兜底，顺序敏感（先匹配到的先用）
_NODE_KEYWORDS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("ehss", ("安全环保", "EHS", "职业危害", "离岗体检")),
    ("employee_confirm", ("员工确认", "本人确认", "在线签字")),
    ("hr_admin", ("人事行政", "人事", "HR")),
    ("exec_leader", ("分管", "副总经理", "总监")),
    ("dept_leader", ("部门负责人", "直属上级", "部门经理")),
    ("gm", ("总经理",)),
    ("apply", ("发起", "申请", "提交")),
)

_SLUG_RE = re.compile(r"[^0-9A-Za-z\u4e00-\u9fff]+")


def _slug(value: str) -> str:
    cleaned = _SLUG_RE.sub("_", value.strip())[:24].strip("_")
    return cleaned or "node"


def resolve_approval_node_code(
    node_name: str,
    custom_node_id: str = "",
    mapping: dict[str, str] | None = None,
) -> str:
    """返回内部审批节点码；未命中返回 unknown_<slug>。"""
    config = mapping or {}
    for key in (custom_node_id, node_name):
        if key and key in config and config[key] in APPROVAL_NODE_NAMES:
            return config[key]
    for code, keywords in _NODE_KEYWORDS:
        if any(keyword in node_name for keyword in keywords):
            return code
    return f"unknown_{_slug(node_name or custom_node_id)}"


def resolve_clearance_node_code(
    node_name: str,
    mapping: dict[str, str] | None = None,
) -> str | None:
    """清退节点由平台固定 10 步维护，映射只用于把飞书回传/导入的名称对齐。"""
    config = mapping or {}
    if node_name in config and config[node_name] in CLEARANCE_NODE_NAMES:
        return config[node_name]
    for code, label in CLEARANCE_NODE_NAMES.items():
        if label and (label in node_name or node_name in label):
            return code
    return None


def approval_node_sort_key(code: str) -> int:
    """未知节点排到已知节点之后，避免打乱时间线顺序。"""
    return APPROVAL_NODE_SEQ.get(code, 99)


def clearance_node_sort_key(code: str) -> int:
    return CLEARANCE_NODE_SEQ.get(code, 99)
