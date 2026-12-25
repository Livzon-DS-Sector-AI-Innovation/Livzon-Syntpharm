"""Domain logic, constants, state machine, and runtime config for HR offboarding workflow."""

from __future__ import annotations

import json
import logging
from collections.abc import Set as AbstractSet
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any, Literal, Protocol
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config_model import ModuleSetting

logger = logging.getLogger(__name__)

SHANGHAI_TZ = ZoneInfo("Asia/Shanghai")

OffboardingStatus = Literal[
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

ALL_STATUSES: frozenset[str] = frozenset(
    {
        "draft",
        "approving",
        "rejected",
        "withdrawn",
        "handover_pending",
        "clearance_in_progress",
        "closing",
        "closed",
        "archived",
    }
)

ACTIVE_IN_PROGRESS_STATUSES: frozenset[str] = frozenset(
    {
        "approving",
        "handover_pending",
        "clearance_in_progress",
        "closing",
    }
)

TERMINAL_STATUSES: frozenset[str] = frozenset({"withdrawn", "archived"})

ALLOWED_TRANSITIONS: dict[str, frozenset[str]] = {
    "draft": frozenset({"approving", "withdrawn"}),
    "approving": frozenset({"rejected", "withdrawn", "handover_pending"}),
    "rejected": frozenset({"approving", "withdrawn"}),
    "handover_pending": frozenset({"clearance_in_progress", "withdrawn"}),
    "clearance_in_progress": frozenset({"closing", "withdrawn"}),
    "closing": frozenset({"closed", "clearance_in_progress"}),
    "closed": frozenset({"archived"}),
    "withdrawn": frozenset(),
    "archived": frozenset(),
}

GM_REQUIRED_LEVELS: frozenset[str] = frozenset({"主管级", "经理级", "总监级", "副总经理级", "总经理级"})

ACTIVE_LEAVE_CATEGORIES: frozenset[str] = frozenset({"主动离职", "实习生离职"})

# 7 approval nodes (seq, node_code, node_name, node_type)
APPROVAL_NODES: tuple[tuple[int, str, str, str], ...] = (
    (1, "apply", "员工发起申请", "start"),
    (2, "dept_leader", "部门负责人", "approval"),
    (3, "exec_leader", "分管领导", "approval"),
    (4, "ehss", "安全环保部", "approval"),
    (5, "employee_confirm", "员工确认", "confirm"),
    (6, "hr_admin", "人事行政部", "approval"),
    (7, "gm", "总经理", "approval"),
)

APPROVAL_NODE_SEQ_BY_CODE: dict[str, int] = {code: seq for seq, code, _, _ in APPROVAL_NODES}
APPROVAL_NODE_NAME_BY_CODE: dict[str, str] = {code: name for _, code, name, _ in APPROVAL_NODES}

# 10 sequential clearance nodes (seq, node_code, node_name, supports_account_disable)
CLEARANCE_NODES: tuple[tuple[int, str, str, bool], ...] = (
    (1, "dept_leader", "部门负责人", False),
    (2, "dept_attendance", "部门考勤员", False),
    (3, "network_admin", "网络管理员", True),
    (4, "dorm_admin", "宿舍管理员", False),
    (5, "training_lead", "培训主管", False),
    (6, "finance_cashier", "财务出纳/财务经理", False),
    (7, "payroll_lead", "薪酬主管", False),
    (8, "recruiting_lead", "招聘主管", False),
    (9, "employee_self", "员工或委托人", False),
    (10, "hr_admin", "人事行政部", False),
)

# 4 post-closing actions
AFTER_ACTION_TYPES: tuple[tuple[str, str], ...] = (
    ("social_insurance_reduction", "社保减员"),
    ("housing_fund_seal", "公积金封存"),
    ("archive_transfer", "档案转递"),
    ("certificate_filing", "离职证明归档"),
)
AFTER_ACTION_LABELS: dict[str, str] = dict(AFTER_ACTION_TYPES)

CLOSE_REQUIRED_FIELDS: tuple[tuple[str, str], ...] = (
    ("leave_category", "离职类别"),
    ("name", "姓名"),
    ("gender", "性别"),
    ("department_level1", "一级部门"),
    ("position", "岗位"),
    ("hire_date", "入职日期"),
    ("leave_date", "离职日期"),
    ("education", "学历"),
    ("age", "年龄"),
    ("position_level", "岗位层级"),
    ("personnel_identity", "人员身份"),
    ("group_classification", "集团月报表人员分类"),
    ("id_card_no_enc", "身份证号"),
)

DEFAULT_ACCOUNT_SYSTEMS: list[str] = ["门禁", "飞书", "企业微信", "ERP"]


class AccountDisableProvider(Protocol):
    """Protocol for future external account disablement integrations."""

    system_name: str

    async def disable_account(
        self,
        *,
        open_id: str,
        operator_id: UUID,
        reason: str,
    ) -> tuple[bool, str]: ...


def is_transition_allowed(current: str, target: str) -> bool:
    """Return True when state transition is idempotent or explicitly permitted."""
    if current == target:
        return True
    return target in ALLOWED_TRANSITIONS.get(current, frozenset())


def should_skip_gm(position_level: str | None) -> bool:
    """GM approval only applies to supervisor+ levels."""
    if not position_level:
        return False
    return position_level.strip() not in GM_REQUIRED_LEVELS


def utc_now() -> datetime:
    return datetime.now(UTC)


def to_shanghai_date(dt: datetime) -> date:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(SHANGHAI_TZ).date()


def workdays_between(
    start_date: date,
    end_date: date,
    holidays: AbstractSet[date],
    makeups: AbstractSet[date],
) -> int:
    """Count workdays in the half-open interval ``(start_date, end_date]``."""
    if end_date <= start_date:
        return 0
    count = 0
    cursor = start_date + timedelta(days=1)
    while cursor <= end_date:
        if cursor in makeups:
            count += 1
        elif cursor.weekday() < 5 and cursor not in holidays:
            count += 1
        cursor += timedelta(days=1)
    return count


def compute_elapsed_hours(
    entered_at: datetime | None,
    finished_at: datetime | None,
    *,
    now: datetime | None = None,
) -> Decimal | None:
    if entered_at is None:
        return None
    start = entered_at if entered_at.tzinfo else entered_at.replace(tzinfo=UTC)
    end = finished_at or now or utc_now()
    if end.tzinfo is None:
        end = end.replace(tzinfo=UTC)
    seconds = max(0.0, (end - start).total_seconds())
    return Decimal(str(seconds / 3600.0)).quantize(Decimal("0.01"))


def compute_deadline(entered_at: datetime, sla_hours: int) -> datetime:
    base = entered_at if entered_at.tzinfo else entered_at.replace(tzinfo=UTC)
    return base + timedelta(hours=max(1, sla_hours))


def is_node_stuck(
    entered_at: datetime | None,
    *,
    now: datetime,
    threshold_workdays: int,
    holidays: AbstractSet[date],
    makeups: AbstractSet[date],
    sla_paused_reason: str | None = None,
) -> tuple[bool, int]:
    """Return ``(is_stuck, stuck_workdays)`` respecting SLA pause reasons."""
    if entered_at is None:
        return False, 0
    days = workdays_between(to_shanghai_date(entered_at), to_shanghai_date(now), holidays, makeups)
    if (sla_paused_reason or "").strip():
        return False, days
    return days > threshold_workdays, days


def mask_id_card(plain: str | None) -> str | None:
    """Mask ID card number keeping first 6 and last 4 characters."""
    if not plain:
        return None
    cleaned = plain.strip()
    if not cleaned:
        return None
    if len(cleaned) <= 10:
        return "****"
    return f"{cleaned[:6]}{'*' * (len(cleaned) - 10)}{cleaned[-4:]}"


def notice_days_hint(personnel_identity: str | None) -> int:
    """Return statutory notice lead days hint: probation/intern 3, regular 30."""
    if personnel_identity in {"实习生", "试用期"}:
        return 3
    return 30


@dataclass(frozen=True)
class OffboardingRuntimeConfig:
    enabled: bool = True
    approval_code: str = ""
    feishu_apply_url: str = ""
    node_mapping: dict[str, str] = field(default_factory=dict)
    node_sla_hours: int = 24
    stuck_threshold_workdays: int = 2
    sync_interval_minutes: int = 5
    account_systems: list[str] = field(default_factory=lambda: list(DEFAULT_ACCOUNT_SYSTEMS))
    require_all_accounts_disabled_before_sign: bool = True
    clearance_default_owners: dict[str, dict[str, str]] = field(default_factory=dict)
    after_action_owners: dict[str, dict[str, str]] = field(default_factory=dict)
    certificate_template: str = "offboarding_certificate.docx"
    alert_target_fallback_open_id: str = ""


def _parse_bool(raw: str | None, default: bool) -> bool:
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in {"true", "1", "yes", "on"}


def _parse_int(raw: str | None, default: int, *, minimum: int = 1) -> int:
    if raw is None or raw.strip() == "":
        return default
    try:
        val = int(raw.strip())
    except ValueError:
        return default
    return max(minimum, val)


def _parse_json_dict(raw: str | None) -> dict[str, Any]:
    if not raw or not raw.strip():
        return {}
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        logger.warning("invalid JSON dict in offboarding module setting", extra={"biz_module": "hr"})
        return {}
    return parsed if isinstance(parsed, dict) else {}


def _parse_str_list(raw: str | None, default: list[str]) -> list[str]:
    if not raw or not raw.strip():
        return list(default)
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        return list(default)
    if not isinstance(parsed, list):
        return list(default)
    items = [str(item).strip() for item in parsed if str(item).strip()]
    return items or list(default)


async def load_offboarding_config(session: AsyncSession) -> OffboardingRuntimeConfig:
    """Load HR offboarding runtime configuration from ``core.module_settings``."""
    stmt = select(ModuleSetting.key, ModuleSetting.value).where(
        ModuleSetting.module == "hr",
        ModuleSetting.key.like("offboarding.%"),
        ModuleSetting.is_deleted.is_(False),
    )
    rows = (await session.execute(stmt)).all()
    values: dict[str, str] = {str(k): str(v) for k, v in rows}

    raw_node_map = _parse_json_dict(values.get("offboarding.node_mapping"))
    node_mapping = {str(k).strip(): str(v).strip() for k, v in raw_node_map.items() if str(k).strip()}

    raw_clearance_owners = _parse_json_dict(values.get("offboarding.clearance_default_owners"))
    clearance_owners: dict[str, dict[str, str]] = {}
    for code, entry in raw_clearance_owners.items():
        if isinstance(entry, dict):
            clearance_owners[str(code)] = {
                "open_id": str(entry.get("open_id") or "").strip(),
                "name": str(entry.get("name") or "").strip(),
            }

    raw_after_owners = _parse_json_dict(values.get("offboarding.after_action_owners"))
    after_owners: dict[str, dict[str, str]] = {}
    for code, entry in raw_after_owners.items():
        if isinstance(entry, dict):
            after_owners[str(code)] = {
                "open_id": str(entry.get("open_id") or "").strip(),
                "name": str(entry.get("name") or "").strip(),
            }

    return OffboardingRuntimeConfig(
        enabled=_parse_bool(values.get("offboarding.enabled"), True),
        approval_code=values.get("offboarding.approval_code", "").strip(),
        feishu_apply_url=values.get("offboarding.feishu_apply_url", "").strip(),
        node_mapping=node_mapping,
        node_sla_hours=_parse_int(values.get("offboarding.node_sla_hours"), 24),
        stuck_threshold_workdays=_parse_int(values.get("offboarding.stuck_threshold_workdays"), 2),
        sync_interval_minutes=_parse_int(values.get("offboarding.sync_interval_minutes"), 5),
        account_systems=_parse_str_list(values.get("offboarding.account_systems"), DEFAULT_ACCOUNT_SYSTEMS),
        require_all_accounts_disabled_before_sign=_parse_bool(
            values.get("offboarding.require_all_accounts_disabled_before_sign"),
            True,
        ),
        clearance_default_owners=clearance_owners,
        after_action_owners=after_owners,
        certificate_template=(
            values.get("offboarding.certificate_template", "offboarding_certificate.docx").strip()
            or "offboarding_certificate.docx"
        ),
        alert_target_fallback_open_id=values.get("offboarding.alert_target_fallback_open_id", "").strip(),
    )
