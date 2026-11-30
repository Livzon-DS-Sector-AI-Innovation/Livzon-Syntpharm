"""Domain vocabulary for the 离职流程 (需求文档-人事-002 离职流程接入平台).

本模块只放纯常量与纯函数：状态取值、审批/清退节点定义、工作日与停留时长
计算、飞书状态到平台状态的映射。不依赖数据库与网络，便于单元测试。
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Literal, cast, get_args

# ── 流程状态 ──────────────────────────────────────────────────────────

FlowStatus = Literal[
    "draft",
    "approving",
    "rejected",
    "withdrawn",
    "handover_pending",
    "clearance_in_progress",
    "closing",
    "closed",
    "archived",
]

FLOW_STATUSES: tuple[str, ...] = cast(tuple[str, ...], get_args(FlowStatus))

FLOW_STATUS_LABELS: dict[str, str] = {
    "draft": "草稿",
    "approving": "审批中",
    "rejected": "已驳回",
    "withdrawn": "已撤回",
    "handover_pending": "待交接",
    "clearance_in_progress": "清退中",
    "closing": "待办结",
    "closed": "已办结",
    "archived": "已归档",
}

#: 终态：不再随飞书同步推进
TERMINAL_FLOW_STATUSES: frozenset[str] = frozenset({"withdrawn", "archived"})

FlowType = Literal["approval", "paper_register"]
FlowSource = Literal["feishu_sync", "manual_backfill", "platform_created"]

# ── 审批节点定义（顺序即流程顺序） ────────────────────────────────────

ApprovalNodeCode = Literal[
    "apply",
    "dept_leader",
    "exec_leader",
    "ehss",
    "employee_confirm",
    "hr_admin",
    "gm",
]

APPROVAL_NODES: tuple[tuple[str, str], ...] = (
    ("apply", "员工发起申请"),
    ("dept_leader", "部门负责人"),
    ("exec_leader", "分管领导"),
    ("ehss", "安全环保部"),
    ("employee_confirm", "员工确认"),
    ("hr_admin", "人事行政部"),
    ("gm", "总经理"),
)

APPROVAL_NODE_NAMES: dict[str, str] = dict(APPROVAL_NODES)
APPROVAL_NODE_SEQ: dict[str, int] = {code: index + 1 for index, (code, _) in enumerate(APPROVAL_NODES)}

#: 仅主管级及以上适用，其余层级自动跳过
GM_APPLICABLE_POSITION_LEVELS: frozenset[str] = frozenset({"主管级", "经理级", "总监级", "副总经理级", "总经理级"})

NodeStatus = Literal["pending", "active", "approved", "rejected", "skipped", "signed"]
NodeType = Literal["start", "approval", "sign", "cc", "end", "unknown"]

# ── 物资清退节点（串行，未签字不得进入下一节点） ─────────────────────

ClearanceNodeCode = Literal[
    "dept_leader",
    "dept_attendance",
    "network_admin",
    "dorm_admin",
    "training_lead",
    "finance_cashier",
    "payroll_lead",
    "recruiting_lead",
    "employee_self",
    "hr_admin",
]

CLEARANCE_NODES: tuple[tuple[str, str], ...] = (
    ("dept_leader", "部门负责人"),
    ("dept_attendance", "部门考勤员"),
    ("network_admin", "网络管理员"),
    ("dorm_admin", "宿舍管理员"),
    ("training_lead", "培训主管"),
    ("finance_cashier", "财务出纳/财务经理"),
    ("payroll_lead", "薪酬主管"),
    ("recruiting_lead", "招聘主管"),
    ("employee_self", "员工或委托人"),
    ("hr_admin", "人事行政部"),
)

CLEARANCE_NODE_NAMES: dict[str, str] = dict(CLEARANCE_NODES)
CLEARANCE_NODE_SEQ: dict[str, int] = {code: index + 1 for index, (code, _) in enumerate(CLEARANCE_NODES)}

ClearanceStatus = Literal["waiting", "active", "done", "returned", "skipped"]

#: 清退完成后需要登记的账号停用系统，可按岗位裁剪
DEFAULT_ACCOUNT_SYSTEMS: tuple[str, ...] = ("门禁", "飞书", "企业微信", "ERP", "邮箱", "VPN", "OA", "报销", "共享盘")

# ── 离职后四项待办 ───────────────────────────────────────────────────

AfterActionType = Literal[
    "social_insurance_reduction",
    "housing_fund_seal",
    "archive_transfer",
    "certificate_filing",
]

AFTER_ACTIONS: tuple[tuple[str, str], ...] = (
    ("social_insurance_reduction", "社保减员"),
    ("housing_fund_seal", "公积金封存"),
    ("archive_transfer", "档案转移"),
    ("certificate_filing", "离职证明归档"),
)

AFTER_ACTION_LABELS: dict[str, str] = dict(AFTER_ACTIONS)

AfterActionStatus = Literal["pending", "processing", "done", "cancelled"]

# ── 催办 ─────────────────────────────────────────────────────────────

AlertType = Literal["node_timeout", "level2_escalation", "stuck_2_workdays", "manual_remind"]
AlertScope = Literal["approval", "clearance"]

DEFAULT_NODE_SLA_HOURS = 24
DEFAULT_STUCK_WORKDAYS = 2

#: 主动离职与实习生离职才承接流程；被动离职、退休返聘到期只登记结果
ACTIVE_LEAVE_CATEGORIES: frozenset[str] = frozenset({"主动离职", "实习生离职"})

# ── 飞书状态映射 ─────────────────────────────────────────────────────

FEISHU_STATUS_TO_FLOW_STATUS: dict[str, str] = {
    "PENDING": "approving",
    "APPROVED": "handover_pending",
    "REJECTED": "rejected",
    "CANCELED": "withdrawn",
    "DELETED": "withdrawn",
}

#: 允许出现的状态转换（其余回退一律视为异常，转入待核对）
ALLOWED_TRANSITIONS: dict[str, frozenset[str]] = {
    "draft": frozenset({"approving", "withdrawn"}),
    "approving": frozenset({"approving", "rejected", "withdrawn", "handover_pending"}),
    "rejected": frozenset({"approving", "withdrawn"}),
    "withdrawn": frozenset(),
    "handover_pending": frozenset({"clearance_in_progress", "withdrawn"}),
    "clearance_in_progress": frozenset({"closing", "withdrawn"}),
    "closing": frozenset({"closed", "clearance_in_progress"}),
    "closed": frozenset({"archived", "closed"}),
    "archived": frozenset(),
}


def can_transition(current: str, target: str) -> bool:
    """判断状态机是否允许从 current 转到 target（同状态视为幂等通过）。"""
    if current == target:
        return True
    return target in ALLOWED_TRANSITIONS.get(current, frozenset())


# ── 时间计算 ─────────────────────────────────────────────────────────


def elapsed_hours(entered_at: datetime | None, now: datetime | None = None) -> Decimal:
    """节点停留时长（小时，保留两位）。"""
    if entered_at is None:
        return Decimal("0.00")
    current = now or datetime.now(entered_at.tzinfo)
    seconds = (current - entered_at).total_seconds()
    return (Decimal(seconds) / Decimal(3600)).quantize(Decimal("0.01"))


def count_business_days(start: datetime, end: datetime, holidays: frozenset[date]) -> int:
    """统计 (start, end] 之间的工作日天数（周一至周五，排除节假日）。"""
    if end <= start:
        return 0
    days = 0
    cursor = start.date()
    end_date = end.date()
    while cursor <= end_date:
        if cursor.weekday() < 5 and cursor not in holidays and cursor > start.date():
            days += 1
        cursor += timedelta(days=1)
    return days


def is_stuck(started_at: datetime | None, threshold_workdays: int, holidays: frozenset[date]) -> bool:
    """节点停留是否超过阈值工作日。"""
    if started_at is None:
        return False
    return count_business_days(started_at, datetime.now(started_at.tzinfo), holidays) > threshold_workdays


def deadline_at(entered_at: datetime, sla_hours: int) -> datetime:
    return entered_at + timedelta(hours=sla_hours)
