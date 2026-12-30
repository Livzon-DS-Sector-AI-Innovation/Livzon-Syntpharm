"""QC 设备校准到期汇总看板服务（外部/内部双页签统计与明细）."""

from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qc_equipment import repository as repo
from app.modules.quality.qc_equipment.schemas import (
    CalibrationType,
    QcCalibrationDashboardConfigSnapshot,
    QcCalibrationDashboardItem,
    QcCalibrationDashboardPayload,
    QcCalibrationSideStats,
)
from app.modules.quality.qc_equipment.service.ledger import (
    compute_calibration_state,
    expand_tree_filters,
    today_shanghai,
)
from app.modules.quality.qc_equipment.service.reminder import (
    load_recipient_dept_subtree_map,
    resolve_recipients_for_equipment,
)
from app.modules.quality.qc_equipment.service.settings import load_qc_equipment_settings
from app.modules.quality.qc_equipment.service.team_scope import TeamEditScope


async def get_calibration_dashboard(
    db: AsyncSession,
    *,
    scope: TeamEditScope,
    current_user_id: uuid.UUID,
    cal_type: CalibrationType = "external",
    due_state: str | None = None,
    planned_state: str | None = None,
    keyword: str | None = None,
    team_dept_id: uuid.UUID | None = None,
    is_ext_physical_send: bool | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[QcCalibrationDashboardPayload, int]:
    settings = await load_qc_equipment_settings(db)
    today = today_shanghai()

    stats_raw = await repo.get_dashboard_stats(
        db,
        today=today,
        ext_remind_days=settings.ext_remind_days,
        ext_physical_remind_days=settings.ext_physical_remind_days,
        int_remind_days=settings.int_remind_days,
    )

    filters = repo.EquipmentListFilters(
        keyword=keyword,
        include_retired=False,
        team_dept_id=team_dept_id,
        need_ext_calibration=True if cal_type == "external" else None,
        need_int_calibration=True if cal_type == "internal" else None,
        is_ext_physical_send=is_ext_physical_send if cal_type == "external" else None,
        ext_due_state=due_state if cal_type == "external" else None,
        int_due_state=due_state if cal_type == "internal" else None,
        ext_planned_state=planned_state if cal_type == "external" else None,
        int_planned_state=planned_state if cal_type == "internal" else None,
    )
    await expand_tree_filters(db, filters)

    sort_col = "next_ext_cal_date" if cal_type == "external" else "next_int_cal_date"
    rows, total = await repo.list_equipments(
        db,
        filters=filters,
        today=today,
        ext_remind_days=settings.ext_remind_days,
        ext_physical_remind_days=settings.ext_physical_remind_days,
        int_remind_days=settings.int_remind_days,
        page=page,
        page_size=page_size,
        sort_by=sort_col,
        sort_order="asc",
    )

    # 批量预加载启用的提醒接收人规则与部门子树映射（零 N+1），按每行计算 can_schedule
    active_recipients = await repo.list_recipients(db, active_only=True)
    dept_subtree_map = await load_recipient_dept_subtree_map(db, active_recipients)

    items: list[QcCalibrationDashboardItem] = []
    for eq in rows:
        can_edit_row = scope.has_update_permission and scope.can_edit_equipment(eq)
        resolved_ids = resolve_recipients_for_equipment(
            eq,
            cal_type=cal_type,
            active_recipients=active_recipients,
            dept_subtree_map=dept_subtree_map,
        )
        can_schedule_row = can_edit_row or (current_user_id in resolved_ids)

        if cal_type == "external":
            lead_days = settings.ext_physical_remind_days if eq.is_ext_physical_send else settings.ext_remind_days
            days_rem, state, plan_state = compute_calibration_state(
                status=eq.status,
                need_cal=eq.need_ext_calibration,
                next_cal_date=eq.next_ext_cal_date,
                lead_days=lead_days,
                planned_cal_date=eq.ext_planned_cal_date,
                today=today,
            )
            items.append(
                QcCalibrationDashboardItem(
                    equipment_id=eq.id,
                    equipment_code=eq.equipment_code,
                    name=eq.name,
                    status=eq.status,
                    team_dept_id=eq.team_dept_id,
                    team_name=eq.team_name,
                    location_name=eq.location_name,
                    owner_user_id=eq.owner_user_id,
                    owner_name=eq.owner_name,
                    cal_type="external",
                    is_ext_physical_send=eq.is_ext_physical_send,
                    cal_cycle_months=eq.ext_cal_cycle_months,
                    last_cal_date=eq.last_ext_cal_date,
                    next_cal_date=eq.next_ext_cal_date,
                    days_remaining=days_rem,
                    due_state=state,
                    lead_days=lead_days,
                    cal_agency=eq.ext_cal_agency,
                    cal_basis=eq.ext_cal_basis,
                    cal_params=eq.ext_cal_params,
                    planned_cal_date=eq.ext_planned_cal_date,
                    planned_by_name=eq.ext_planned_by_name,
                    planned_note=eq.ext_planned_note,
                    planned_state=plan_state,
                    last_reminded_at=eq.ext_last_reminded_at,
                    can_edit=can_edit_row,
                    can_schedule=can_schedule_row,
                )
            )
        else:
            lead_days = settings.int_remind_days
            days_rem, state, plan_state = compute_calibration_state(
                status=eq.status,
                need_cal=eq.need_int_calibration,
                next_cal_date=eq.next_int_cal_date,
                lead_days=lead_days,
                planned_cal_date=eq.int_planned_cal_date,
                today=today,
            )
            items.append(
                QcCalibrationDashboardItem(
                    equipment_id=eq.id,
                    equipment_code=eq.equipment_code,
                    name=eq.name,
                    status=eq.status,
                    team_dept_id=eq.team_dept_id,
                    team_name=eq.team_name,
                    location_name=eq.location_name,
                    owner_user_id=eq.owner_user_id,
                    owner_name=eq.owner_name,
                    cal_type="internal",
                    is_ext_physical_send=False,
                    cal_cycle_months=eq.int_cal_cycle_months,
                    last_cal_date=eq.last_int_cal_date,
                    next_cal_date=eq.next_int_cal_date,
                    days_remaining=days_rem,
                    due_state=state,
                    lead_days=lead_days,
                    cal_agency=None,
                    cal_basis=eq.int_cal_basis,
                    cal_params=eq.int_cal_params,
                    planned_cal_date=eq.int_planned_cal_date,
                    planned_by_name=eq.int_planned_by_name,
                    planned_note=eq.int_planned_note,
                    planned_state=plan_state,
                    last_reminded_at=eq.int_last_reminded_at,
                    can_edit=can_edit_row,
                    can_schedule=can_schedule_row,
                )
            )

    payload = QcCalibrationDashboardPayload(
        today=today,
        external_stats=QcCalibrationSideStats(**stats_raw["external"]),
        internal_stats=QcCalibrationSideStats(**stats_raw["internal"]),
        config=QcCalibrationDashboardConfigSnapshot(
            ext_remind_days=settings.ext_remind_days,
            ext_physical_remind_days=settings.ext_physical_remind_days,
            int_remind_days=settings.int_remind_days,
            reminder_enabled=settings.reminder_enabled,
            daily_remind_time=settings.daily_remind_time,
            overdue_repeat_freq=settings.overdue_repeat_freq,
        ),
        cal_type=cal_type,
        items=items,
    )
    return payload, total
