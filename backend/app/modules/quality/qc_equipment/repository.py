"""QC 设备台账数据访问层（严格参数化查询，审计日志只增不改）."""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

from sqlalchemy import ColumnElement, and_, case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qc_equipment.models import (
    QcEquipment,
    QcEquipmentAuditLog,
    QcEquipmentExportTask,
    QcEquipmentImportBatch,
    QcEquipmentImportRow,
    QcEquipmentReminderLog,
    QcEquipmentReminderRecipient,
    QcEquipmentStatus,
)

# 允许直接排序的字段白名单（杜绝动态 SQL 注入，覆盖全部 28 个物理列 + 2 个计算列 ext_due_state/int_due_state）
SORTABLE_COLUMNS: dict[str, Any] = {
    "equipment_code": QcEquipment.equipment_code,
    "name": QcEquipment.name,
    "status": QcEquipment.status,
    "team_name": QcEquipment.team_name,
    "location_name": QcEquipment.location_name,
    "owner_name": QcEquipment.owner_name,
    "manufacturer": QcEquipment.manufacturer,
    "model_spec": QcEquipment.model_spec,
    "serial_no": QcEquipment.serial_no,
    "asset_no": QcEquipment.asset_no,
    "commissioning_date": QcEquipment.commissioning_date,
    "need_ext_calibration": QcEquipment.need_ext_calibration,
    "is_ext_physical_send": QcEquipment.is_ext_physical_send,
    "ext_cal_cycle_months": QcEquipment.ext_cal_cycle_months,
    "last_ext_cal_date": QcEquipment.last_ext_cal_date,
    "next_ext_cal_date": QcEquipment.next_ext_cal_date,
    "ext_cal_agency": QcEquipment.ext_cal_agency,
    "ext_cal_basis": QcEquipment.ext_cal_basis,
    "ext_cal_params": QcEquipment.ext_cal_params,
    "ext_planned_cal_date": QcEquipment.ext_planned_cal_date,
    "need_int_calibration": QcEquipment.need_int_calibration,
    "int_cal_cycle_months": QcEquipment.int_cal_cycle_months,
    "last_int_cal_date": QcEquipment.last_int_cal_date,
    "next_int_cal_date": QcEquipment.next_int_cal_date,
    "int_cal_basis": QcEquipment.int_cal_basis,
    "int_cal_params": QcEquipment.int_cal_params,
    "int_planned_cal_date": QcEquipment.int_planned_cal_date,
    "remarks": QcEquipment.remarks,
    "created_at": QcEquipment.created_at,
    "updated_at": QcEquipment.updated_at,
}


@dataclass
class EquipmentListFilters:
    keyword: str | None = None
    include_retired: bool = False
    statuses: list[str] = field(default_factory=list)
    equipment_code: str | None = None
    name: str | None = None
    manufacturer: str | None = None
    model_spec: str | None = None
    serial_no: str | None = None
    asset_no: str | None = None
    ext_cal_agency: str | None = None
    ext_cal_basis: str | None = None
    ext_cal_params: str | None = None
    int_cal_basis: str | None = None
    int_cal_params: str | None = None
    remarks: str | None = None
    team_dept_id: uuid.UUID | None = None
    team_dept_ids: list[uuid.UUID] = field(default_factory=list)
    location_id: uuid.UUID | None = None
    location_ids: list[uuid.UUID] = field(default_factory=list)
    owner_user_id: uuid.UUID | None = None
    need_ext_calibration: bool | None = None
    is_ext_physical_send: bool | None = None
    need_int_calibration: bool | None = None
    ext_cal_cycle_months: int | None = None
    int_cal_cycle_months: int | None = None
    ext_due_state: str | None = None
    ext_due_states: list[str] = field(default_factory=list)
    int_due_state: str | None = None
    int_due_states: list[str] = field(default_factory=list)
    ext_planned_state: str | None = None
    int_planned_state: str | None = None
    commissioning_from: date | None = None
    commissioning_to: date | None = None
    last_ext_from: date | None = None
    last_ext_to: date | None = None
    ext_next_from: date | None = None
    ext_next_to: date | None = None
    ext_planned_from: date | None = None
    ext_planned_to: date | None = None
    last_int_from: date | None = None
    last_int_to: date | None = None
    int_next_from: date | None = None
    int_next_to: date | None = None
    int_planned_from: date | None = None
    int_planned_to: date | None = None
    selected_ids: list[uuid.UUID] = field(default_factory=list)


def _escape_like(text_val: str) -> str:
    return text_val.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _build_ext_state_predicates(
    *,
    today: date,
    ext_remind_days: int,
    ext_physical_remind_days: int,
) -> dict[str, ColumnElement[bool]]:
    ext_cutoff_normal = today + timedelta(days=ext_remind_days)
    ext_cutoff_phys = today + timedelta(days=ext_physical_remind_days)
    not_retired = QcEquipment.status != QcEquipmentStatus.RETIRED.value
    ext_active = and_(
        not_retired,
        QcEquipment.need_ext_calibration.is_(True),
        QcEquipment.next_ext_cal_date.is_not(None),
    )
    overdue = and_(ext_active, QcEquipment.next_ext_cal_date < today)
    due_soon = and_(
        ext_active,
        or_(
            and_(
                QcEquipment.is_ext_physical_send.is_(True),
                QcEquipment.next_ext_cal_date >= today,
                QcEquipment.next_ext_cal_date <= ext_cutoff_phys,
            ),
            and_(
                QcEquipment.is_ext_physical_send.is_(False),
                QcEquipment.next_ext_cal_date >= today,
                QcEquipment.next_ext_cal_date <= ext_cutoff_normal,
            ),
        ),
    )
    normal = and_(
        ext_active,
        or_(
            and_(
                QcEquipment.is_ext_physical_send.is_(True),
                QcEquipment.next_ext_cal_date > ext_cutoff_phys,
            ),
            and_(
                QcEquipment.is_ext_physical_send.is_(False),
                QcEquipment.next_ext_cal_date > ext_cutoff_normal,
            ),
        ),
    )
    unset = and_(
        not_retired,
        QcEquipment.need_ext_calibration.is_(True),
        QcEquipment.next_ext_cal_date.is_(None),
    )
    not_required = or_(
        QcEquipment.status == QcEquipmentStatus.RETIRED.value,
        QcEquipment.need_ext_calibration.is_(False),
    )
    alert = or_(overdue, due_soon)
    # ISS-27：计划状态与 compute_calibration_state 同构（含 overdue/due_soon/normal，排 retired/免校/unset）
    scheduled = and_(
        ext_active,
        QcEquipment.ext_planned_cal_date.is_not(None),
        QcEquipment.ext_planned_cal_date >= today,
    )
    plan_overdue = and_(
        ext_active,
        QcEquipment.ext_planned_cal_date.is_not(None),
        QcEquipment.ext_planned_cal_date < today,
    )
    return {
        "overdue": overdue,
        "due_soon": due_soon,
        "alert": alert,
        "normal": normal,
        "unset": unset,
        "not_required": not_required,
        "scheduled": scheduled,
        "plan_overdue": plan_overdue,
    }


def _build_int_state_predicates(
    *,
    today: date,
    int_remind_days: int,
) -> dict[str, ColumnElement[bool]]:
    int_cutoff = today + timedelta(days=int_remind_days)
    not_retired = QcEquipment.status != QcEquipmentStatus.RETIRED.value
    int_active = and_(
        not_retired,
        QcEquipment.need_int_calibration.is_(True),
        QcEquipment.next_int_cal_date.is_not(None),
    )
    overdue = and_(int_active, QcEquipment.next_int_cal_date < today)
    due_soon = and_(
        int_active,
        QcEquipment.next_int_cal_date >= today,
        QcEquipment.next_int_cal_date <= int_cutoff,
    )
    normal = and_(int_active, QcEquipment.next_int_cal_date > int_cutoff)
    unset = and_(
        not_retired,
        QcEquipment.need_int_calibration.is_(True),
        QcEquipment.next_int_cal_date.is_(None),
    )
    not_required = or_(
        QcEquipment.status == QcEquipmentStatus.RETIRED.value,
        QcEquipment.need_int_calibration.is_(False),
    )
    alert = or_(overdue, due_soon)
    # ISS-27：计划状态与 compute_calibration_state 同构（含 overdue/due_soon/normal，排 retired/免校/unset）
    scheduled = and_(
        int_active,
        QcEquipment.int_planned_cal_date.is_not(None),
        QcEquipment.int_planned_cal_date >= today,
    )
    plan_overdue = and_(
        int_active,
        QcEquipment.int_planned_cal_date.is_not(None),
        QcEquipment.int_planned_cal_date < today,
    )
    return {
        "overdue": overdue,
        "due_soon": due_soon,
        "alert": alert,
        "normal": normal,
        "unset": unset,
        "not_required": not_required,
        "scheduled": scheduled,
        "plan_overdue": plan_overdue,
    }


def build_equipment_conditions(
    filters: EquipmentListFilters,
    *,
    today: date,
    ext_remind_days: int,
    ext_physical_remind_days: int,
    int_remind_days: int,
) -> list[ColumnElement[bool]]:
    conds: list[ColumnElement[bool]] = [QcEquipment.is_deleted.is_(False)]

    if filters.selected_ids:
        conds.append(QcEquipment.id.in_(filters.selected_ids))

    if filters.statuses:
        conds.append(QcEquipment.status.in_(filters.statuses))
    elif not filters.include_retired:
        conds.append(QcEquipment.status != QcEquipmentStatus.RETIRED.value)

    if filters.keyword and filters.keyword.strip():
        pat = f"%{_escape_like(filters.keyword.strip())}%"
        conds.append(
            or_(
                QcEquipment.equipment_code.ilike(pat, escape="\\"),
                QcEquipment.name.ilike(pat, escape="\\"),
                QcEquipment.model_spec.ilike(pat, escape="\\"),
                QcEquipment.serial_no.ilike(pat, escape="\\"),
                QcEquipment.asset_no.ilike(pat, escape="\\"),
                QcEquipment.manufacturer.ilike(pat, escape="\\"),
                QcEquipment.team_name.ilike(pat, escape="\\"),
                QcEquipment.location_name.ilike(pat, escape="\\"),
                QcEquipment.owner_name.ilike(pat, escape="\\"),
                QcEquipment.ext_cal_agency.ilike(pat, escape="\\"),
                QcEquipment.ext_cal_basis.ilike(pat, escape="\\"),
                QcEquipment.ext_cal_params.ilike(pat, escape="\\"),
                QcEquipment.int_cal_basis.ilike(pat, escape="\\"),
                QcEquipment.int_cal_params.ilike(pat, escape="\\"),
                QcEquipment.remarks.ilike(pat, escape="\\"),
            )
        )

    for attr_name, col in (
        ("equipment_code", QcEquipment.equipment_code),
        ("name", QcEquipment.name),
        ("manufacturer", QcEquipment.manufacturer),
        ("model_spec", QcEquipment.model_spec),
        ("serial_no", QcEquipment.serial_no),
        ("asset_no", QcEquipment.asset_no),
        ("ext_cal_agency", QcEquipment.ext_cal_agency),
        ("ext_cal_basis", QcEquipment.ext_cal_basis),
        ("ext_cal_params", QcEquipment.ext_cal_params),
        ("int_cal_basis", QcEquipment.int_cal_basis),
        ("int_cal_params", QcEquipment.int_cal_params),
        ("remarks", QcEquipment.remarks),
    ):
        val = getattr(filters, attr_name)
        if val and val.strip():
            conds.append(col.ilike(f"%{_escape_like(val.strip())}%", escape="\\"))

    if filters.team_dept_ids:
        conds.append(QcEquipment.team_dept_id.in_(filters.team_dept_ids))
    elif filters.team_dept_id is not None:
        conds.append(QcEquipment.team_dept_id == filters.team_dept_id)
    if filters.location_ids:
        conds.append(QcEquipment.location_id.in_(filters.location_ids))
    elif filters.location_id is not None:
        conds.append(QcEquipment.location_id == filters.location_id)
    if filters.owner_user_id is not None:
        conds.append(QcEquipment.owner_user_id == filters.owner_user_id)
    if filters.need_ext_calibration is not None:
        conds.append(QcEquipment.need_ext_calibration.is_(filters.need_ext_calibration))
    if filters.is_ext_physical_send is not None:
        conds.append(QcEquipment.is_ext_physical_send.is_(filters.is_ext_physical_send))
    if filters.need_int_calibration is not None:
        conds.append(QcEquipment.need_int_calibration.is_(filters.need_int_calibration))
    if filters.ext_cal_cycle_months is not None:
        conds.append(QcEquipment.ext_cal_cycle_months == filters.ext_cal_cycle_months)
    if filters.int_cal_cycle_months is not None:
        conds.append(QcEquipment.int_cal_cycle_months == filters.int_cal_cycle_months)

    if filters.commissioning_from is not None:
        conds.append(QcEquipment.commissioning_date >= filters.commissioning_from)
    if filters.commissioning_to is not None:
        conds.append(QcEquipment.commissioning_date <= filters.commissioning_to)
    if filters.last_ext_from is not None:
        conds.append(QcEquipment.last_ext_cal_date >= filters.last_ext_from)
    if filters.last_ext_to is not None:
        conds.append(QcEquipment.last_ext_cal_date <= filters.last_ext_to)
    if filters.ext_next_from is not None:
        conds.append(QcEquipment.next_ext_cal_date >= filters.ext_next_from)
    if filters.ext_next_to is not None:
        conds.append(QcEquipment.next_ext_cal_date <= filters.ext_next_to)
    if filters.ext_planned_from is not None:
        conds.append(QcEquipment.ext_planned_cal_date >= filters.ext_planned_from)
    if filters.ext_planned_to is not None:
        conds.append(QcEquipment.ext_planned_cal_date <= filters.ext_planned_to)
    if filters.last_int_from is not None:
        conds.append(QcEquipment.last_int_cal_date >= filters.last_int_from)
    if filters.last_int_to is not None:
        conds.append(QcEquipment.last_int_cal_date <= filters.last_int_to)
    if filters.int_next_from is not None:
        conds.append(QcEquipment.next_int_cal_date >= filters.int_next_from)
    if filters.int_next_to is not None:
        conds.append(QcEquipment.next_int_cal_date <= filters.int_next_to)
    if filters.int_planned_from is not None:
        conds.append(QcEquipment.int_planned_cal_date >= filters.int_planned_from)
    if filters.int_planned_to is not None:
        conds.append(QcEquipment.int_planned_cal_date <= filters.int_planned_to)

    valid_due_states = ("overdue", "due_soon", "alert", "normal", "unset", "not_required")

    ext_states = list(
        dict.fromkeys([*(filters.ext_due_states or []), *([filters.ext_due_state] if filters.ext_due_state else [])])
    )
    if ext_states or filters.ext_planned_state:
        ext_pred = _build_ext_state_predicates(
            today=today,
            ext_remind_days=ext_remind_days,
            ext_physical_remind_days=ext_physical_remind_days,
        )
        matched_ext = [ext_pred[s] for s in ext_states if s in valid_due_states]
        if matched_ext:
            conds.append(or_(*matched_ext))
        if filters.ext_planned_state in ("scheduled", "plan_overdue"):
            conds.append(ext_pred[filters.ext_planned_state])

    int_states = list(
        dict.fromkeys([*(filters.int_due_states or []), *([filters.int_due_state] if filters.int_due_state else [])])
    )
    if int_states or filters.int_planned_state:
        int_pred = _build_int_state_predicates(today=today, int_remind_days=int_remind_days)
        matched_int = [int_pred[s] for s in int_states if s in valid_due_states]
        if matched_int:
            conds.append(or_(*matched_int))
        if filters.int_planned_state in ("scheduled", "plan_overdue"):
            conds.append(int_pred[filters.int_planned_state])

    return conds


async def list_equipments(
    db: AsyncSession,
    *,
    filters: EquipmentListFilters,
    today: date,
    ext_remind_days: int,
    ext_physical_remind_days: int,
    int_remind_days: int,
    page: int = 1,
    page_size: int = 20,
    sort_by: str | None = None,
    sort_order: str = "asc",
) -> tuple[list[QcEquipment], int]:
    conds = build_equipment_conditions(
        filters,
        today=today,
        ext_remind_days=ext_remind_days,
        ext_physical_remind_days=ext_physical_remind_days,
        int_remind_days=int_remind_days,
    )
    count_stmt = select(func.count(QcEquipment.id)).where(*conds)
    total = int((await db.execute(count_stmt)).scalar() or 0)

    order_clauses: list[Any]
    if sort_by == "ext_due_state":
        ext_pred = _build_ext_state_predicates(
            today=today,
            ext_remind_days=ext_remind_days,
            ext_physical_remind_days=ext_physical_remind_days,
        )
        rank_expr = case(
            (ext_pred["overdue"], 0),
            (ext_pred["due_soon"], 1),
            (ext_pred["normal"], 2),
            (ext_pred["unset"], 3),
            else_=4,
        )
        order_clauses = [
            rank_expr.desc() if sort_order == "desc" else rank_expr.asc(),
            QcEquipment.next_ext_cal_date.desc().nulls_last()
            if sort_order == "desc"
            else QcEquipment.next_ext_cal_date.asc().nulls_last(),
            QcEquipment.equipment_code.asc(),
        ]
    elif sort_by == "int_due_state":
        int_pred = _build_int_state_predicates(today=today, int_remind_days=int_remind_days)
        rank_expr = case(
            (int_pred["overdue"], 0),
            (int_pred["due_soon"], 1),
            (int_pred["normal"], 2),
            (int_pred["unset"], 3),
            else_=4,
        )
        order_clauses = [
            rank_expr.desc() if sort_order == "desc" else rank_expr.asc(),
            QcEquipment.next_int_cal_date.desc().nulls_last()
            if sort_order == "desc"
            else QcEquipment.next_int_cal_date.asc().nulls_last(),
            QcEquipment.equipment_code.asc(),
        ]
    else:
        sort_col = SORTABLE_COLUMNS.get(sort_by or "", QcEquipment.equipment_code)
        order_expr = sort_col.desc().nulls_last() if sort_order == "desc" else sort_col.asc().nulls_last()
        order_clauses = [order_expr, QcEquipment.equipment_code.asc()]

    stmt = select(QcEquipment).where(*conds).order_by(*order_clauses).offset((page - 1) * page_size).limit(page_size)
    rows = list((await db.execute(stmt)).scalars().all())
    return rows, total


async def get_status_counts(db: AsyncSession) -> dict[str, int]:
    stmt = (
        select(QcEquipment.status, func.count(QcEquipment.id))
        .where(QcEquipment.is_deleted.is_(False))
        .group_by(QcEquipment.status)
    )
    rows = (await db.execute(stmt)).all()
    return {str(status): int(cnt) for status, cnt in rows}


async def get_equipment_by_id(
    db: AsyncSession,
    equipment_id: uuid.UUID,
    *,
    for_update: bool = False,
) -> QcEquipment | None:
    stmt = select(QcEquipment).where(
        QcEquipment.id == equipment_id,
        QcEquipment.is_deleted.is_(False),
    )
    if for_update:
        stmt = stmt.with_for_update()
    return (await db.execute(stmt)).scalars().first()


async def get_equipments_by_ids(
    db: AsyncSession,
    equipment_ids: list[uuid.UUID],
    *,
    for_update: bool = False,
) -> list[QcEquipment]:
    if not equipment_ids:
        return []
    stmt = (
        select(QcEquipment)
        .where(
            QcEquipment.id.in_(equipment_ids),
            QcEquipment.is_deleted.is_(False),
        )
        .order_by(QcEquipment.id.asc())
    )
    if for_update:
        stmt = stmt.with_for_update()
    return list((await db.execute(stmt)).scalars().all())


async def get_equipment_by_code(
    db: AsyncSession,
    equipment_code: str,
    *,
    exclude_id: uuid.UUID | None = None,
) -> QcEquipment | None:
    conds: list[ColumnElement[bool]] = [
        QcEquipment.equipment_code == equipment_code,
        QcEquipment.is_deleted.is_(False),
    ]
    if exclude_id is not None:
        conds.append(QcEquipment.id != exclude_id)
    return (await db.execute(select(QcEquipment).where(*conds))).scalars().first()


async def find_existing_codes(db: AsyncSession, codes: list[str]) -> set[str]:
    if not codes:
        return set()
    res = await db.execute(
        select(QcEquipment.equipment_code).where(
            QcEquipment.equipment_code.in_(codes),
            QcEquipment.is_deleted.is_(False),
        )
    )
    return {str(row[0]) for row in res.all()}


async def get_dashboard_stats(
    db: AsyncSession,
    *,
    today: date,
    ext_remind_days: int,
    ext_physical_remind_days: int,
    int_remind_days: int,
) -> dict[str, dict[str, int]]:
    """SQL 单次聚合统计外/内校 4 态（含 unset）与已安排数（≥5000 条毫秒级返回）."""
    ext_pred = _build_ext_state_predicates(
        today=today,
        ext_remind_days=ext_remind_days,
        ext_physical_remind_days=ext_physical_remind_days,
    )
    int_pred = _build_int_state_predicates(today=today, int_remind_days=int_remind_days)

    stmt = select(
        func.coalesce(func.sum(case((ext_pred["overdue"], 1), else_=0)), 0),
        func.coalesce(func.sum(case((ext_pred["due_soon"], 1), else_=0)), 0),
        func.coalesce(func.sum(case((ext_pred["normal"], 1), else_=0)), 0),
        func.coalesce(func.sum(case((ext_pred["unset"], 1), else_=0)), 0),
        func.coalesce(func.sum(case((ext_pred["scheduled"], 1), else_=0)), 0),
        func.coalesce(func.sum(case((ext_pred["plan_overdue"], 1), else_=0)), 0),
        func.coalesce(func.sum(case((int_pred["overdue"], 1), else_=0)), 0),
        func.coalesce(func.sum(case((int_pred["due_soon"], 1), else_=0)), 0),
        func.coalesce(func.sum(case((int_pred["normal"], 1), else_=0)), 0),
        func.coalesce(func.sum(case((int_pred["unset"], 1), else_=0)), 0),
        func.coalesce(func.sum(case((int_pred["scheduled"], 1), else_=0)), 0),
        func.coalesce(func.sum(case((int_pred["plan_overdue"], 1), else_=0)), 0),
    ).where(
        QcEquipment.is_deleted.is_(False),
        QcEquipment.status != QcEquipmentStatus.RETIRED.value,
    )
    row = (await db.execute(stmt)).one()
    return {
        "external": {
            "overdue": int(row[0]),
            "due_soon": int(row[1]),
            "normal": int(row[2]),
            "unset": int(row[3]),
            "planned": int(row[4]),
            "plan_overdue": int(row[5]),
        },
        "internal": {
            "overdue": int(row[6]),
            "due_soon": int(row[7]),
            "normal": int(row[8]),
            "unset": int(row[9]),
            "planned": int(row[10]),
            "plan_overdue": int(row[11]),
        },
    }


async def list_audit_logs(
    db: AsyncSession,
    *,
    equipment_id: uuid.UUID | None = None,
    action: str | None = None,
    keyword: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[QcEquipmentAuditLog], int]:
    """永久审计日志只读查询（无 update/delete 方法）."""
    conds: list[ColumnElement[bool]] = []
    if equipment_id is not None:
        conds.append(QcEquipmentAuditLog.equipment_id == equipment_id)
    if action:
        conds.append(QcEquipmentAuditLog.action == action)
    if keyword and keyword.strip():
        pat = f"%{_escape_like(keyword.strip())}%"
        conds.append(
            or_(
                QcEquipmentAuditLog.equipment_code.ilike(pat, escape="\\"),
                QcEquipmentAuditLog.equipment_name.ilike(pat, escape="\\"),
                QcEquipmentAuditLog.operator_name.ilike(pat, escape="\\"),
                QcEquipmentAuditLog.summary.ilike(pat, escape="\\"),
            )
        )

    total = int((await db.execute(select(func.count(QcEquipmentAuditLog.id)).where(*conds))).scalar() or 0)
    rows = list(
        (
            await db.execute(
                select(QcEquipmentAuditLog)
                .where(*conds)
                .order_by(QcEquipmentAuditLog.created_at.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        )
        .scalars()
        .all()
    )
    return rows, total


async def list_reminder_logs(
    db: AsyncSession,
    *,
    equipment_id: uuid.UUID | None = None,
    cal_type: str | None = None,
    trigger_type: str | None = None,
    status: str | None = None,
    keyword: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[QcEquipmentReminderLog], int]:
    conds: list[ColumnElement[bool]] = []
    if equipment_id is not None:
        conds.append(QcEquipmentReminderLog.equipment_id == equipment_id)
    if cal_type:
        conds.append(QcEquipmentReminderLog.cal_type == cal_type)
    if trigger_type:
        conds.append(QcEquipmentReminderLog.trigger_type == trigger_type)
    if status:
        conds.append(QcEquipmentReminderLog.status == status)
    if keyword and keyword.strip():
        pat = f"%{_escape_like(keyword.strip())}%"
        conds.append(
            or_(
                QcEquipmentReminderLog.equipment_code.ilike(pat, escape="\\"),
                QcEquipmentReminderLog.equipment_name.ilike(pat, escape="\\"),
                QcEquipmentReminderLog.recipient_name.ilike(pat, escape="\\"),
            )
        )

    total = int((await db.execute(select(func.count(QcEquipmentReminderLog.id)).where(*conds))).scalar() or 0)
    rows = list(
        (
            await db.execute(
                select(QcEquipmentReminderLog)
                .where(*conds)
                .order_by(QcEquipmentReminderLog.created_at.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        )
        .scalars()
        .all()
    )
    return rows, total


async def list_recipients(
    db: AsyncSession,
    *,
    scope_type: str | None = None,
    team_dept_id: uuid.UUID | None = None,
    active_only: bool = False,
) -> list[QcEquipmentReminderRecipient]:
    conds: list[ColumnElement[bool]] = [QcEquipmentReminderRecipient.is_deleted.is_(False)]
    if scope_type:
        conds.append(QcEquipmentReminderRecipient.scope_type == scope_type)
    if team_dept_id is not None:
        conds.append(QcEquipmentReminderRecipient.team_dept_id == team_dept_id)
    if active_only:
        conds.append(QcEquipmentReminderRecipient.is_active.is_(True))
    res = await db.execute(
        select(QcEquipmentReminderRecipient)
        .where(*conds)
        .order_by(
            QcEquipmentReminderRecipient.scope_type.asc(),
            QcEquipmentReminderRecipient.team_name.asc().nulls_last(),
            QcEquipmentReminderRecipient.created_at.desc(),
        )
    )
    return list(res.scalars().all())


async def get_import_batch(db: AsyncSession, batch_id: uuid.UUID) -> QcEquipmentImportBatch | None:
    return (
        (await db.execute(select(QcEquipmentImportBatch).where(QcEquipmentImportBatch.id == batch_id)))
        .scalars()
        .first()
    )


async def list_import_rows(
    db: AsyncSession,
    batch_id: uuid.UUID,
    *,
    status: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[QcEquipmentImportRow], int]:
    conds: list[ColumnElement[bool]] = [QcEquipmentImportRow.batch_id == batch_id]
    if status:
        conds.append(QcEquipmentImportRow.status == status)
    total = int((await db.execute(select(func.count(QcEquipmentImportRow.id)).where(*conds))).scalar() or 0)
    rows = list(
        (
            await db.execute(
                select(QcEquipmentImportRow)
                .where(*conds)
                .order_by(QcEquipmentImportRow.row_no.asc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        )
        .scalars()
        .all()
    )
    return rows, total


async def get_export_task(db: AsyncSession, export_id: uuid.UUID) -> QcEquipmentExportTask | None:
    return (
        (await db.execute(select(QcEquipmentExportTask).where(QcEquipmentExportTask.id == export_id))).scalars().first()
    )
