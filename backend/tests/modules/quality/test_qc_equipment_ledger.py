"""QC 设备台账主流程、本班组 fail-closed 隔离、退役编号守卫与校准闭环清零测试."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import PermissionContext
from app.core.exceptions import BadRequestException, DuplicateException, ForbiddenException
from app.modules.equipment.models.equipment import Location
from app.modules.equipment.public_api import expand_location_subtree_ids
from app.modules.hr.models import HrDepartment
from app.modules.hr.public_api import expand_department_subtree_ids
from app.modules.quality.qc_equipment import repository as repo
from app.modules.quality.qc_equipment.models import (
    QcEquipment,
    QcEquipmentAuditLog,
    QcEquipmentReminderRecipient,
    QcEquipmentStatus,
)
from app.modules.quality.qc_equipment.schemas import (
    QcEquipmentBatchDeleteRequest,
    QcEquipmentCalibrationRecordRequest,
    QcEquipmentCreate,
    QcEquipmentReactivateRequest,
    QcEquipmentScheduleRequest,
    QcEquipmentSettingsUpdate,
    QcEquipmentUpdate,
    QcUserViewUpdate,
)
from app.modules.quality.qc_equipment.service import dashboard as dashboard_service
from app.modules.quality.qc_equipment.service import ledger as ledger_service
from app.modules.quality.qc_equipment.service import settings as settings_service
from app.modules.quality.qc_equipment.service import view as view_service
from app.modules.quality.qc_equipment.service.team_scope import (
    TeamEditScope,
    assert_can_edit_equipment,
    resolve_team_edit_scope,
)
from app.modules.quality.settings_model import QualityModuleSetting
from app.platform.identity.models import User


def test_add_months_and_cycle_deviation_warning() -> None:
    assert ledger_service.add_months(date(2026, 1, 31), 1) == date(2026, 2, 28)
    assert ledger_service.add_months(date(2026, 6, 10), 12) == date(2027, 6, 10)
    assert ledger_service.add_months(date(2026, 8, 27), 6) == date(2027, 2, 27)
    assert ledger_service.add_months(date(2026, 9, 24), 24) == date(2028, 9, 24)

    # 兼容证书减 1 天惯例（无告警）
    assert (
        ledger_service.check_cycle_deviation_warning(
            label="外部校准",
            last_date=date(2026, 6, 10),
            next_date=date(2027, 6, 9),
            cycle_months=12,
            warn_days=15,
        )
        is None
    )

    # 偏差超过阈值返回告警字符串（不拦截）
    warn = ledger_service.check_cycle_deviation_warning(
        label="外部校准",
        last_date=date(2026, 6, 10),
        next_date=date(2027, 8, 1),
        cycle_months=12,
        warn_days=15,
    )
    assert warn is not None
    assert "相差" in warn


def test_compute_calibration_state_physical_60_vs_regular_30() -> None:
    today = date(2026, 6, 1)

    # 距今 45 天：普通外校(30天) 为 normal，实物送外(60天) 为 due_soon
    days_reg, state_reg, _ = ledger_service.compute_calibration_state(
        status="normal",
        need_cal=True,
        next_cal_date=today + timedelta(days=45),
        lead_days=30,
        planned_cal_date=None,
        today=today,
    )
    assert days_reg == 45
    assert state_reg == "normal"

    days_phys, state_phys, _ = ledger_service.compute_calibration_state(
        status="normal",
        need_cal=True,
        next_cal_date=today + timedelta(days=45),
        lead_days=60,
        planned_cal_date=None,
        today=today,
    )
    assert days_phys == 45
    assert state_phys == "due_soon"

    # 维修状态照常计入超期（Q8）
    days_m, state_m, plan_m = ledger_service.compute_calibration_state(
        status="maintenance",
        need_cal=True,
        next_cal_date=today - timedelta(days=5),
        lead_days=30,
        planned_cal_date=today + timedelta(days=3),
        today=today,
    )
    assert days_m == -5
    assert state_m == "overdue"
    assert plan_m == "scheduled"

    # 退役设备不计入到期预警（Q8 / B-04：与 SQL 口径严格同构为 not_required）
    _, state_ret, plan_ret = ledger_service.compute_calibration_state(
        status="retired",
        need_cal=True,
        next_cal_date=today - timedelta(days=100),
        lead_days=30,
        planned_cal_date=today - timedelta(days=2),
        today=today,
    )
    assert state_ret == "not_required"
    assert plan_ret == "none"


def test_should_clear_planned_strict_closure_rules() -> None:
    planned_at = datetime(2026, 6, 1, 2, 0, tzinfo=UTC)  # Asia/Shanghai 2026-06-01 10:00

    # 阻断 #4 漏洞 A：修正历史 last_cal_date 笔误（早于 planned_at），next 未变 -> 不得误清零
    assert (
        ledger_service.should_clear_planned(
            old_last=date(2025, 5, 1),
            new_last=date(2025, 5, 2),
            old_next=date(2026, 5, 1),
            new_next=date(2026, 5, 1),
            old_planned_date=date(2026, 6, 15),
            old_planned_at=planned_at,
        )
        is False
    )

    # 阻断 #4 漏洞 B：短期周期实物送外设备，仅把 next_cal_date 向后推进 30 天（仍在 60 天窗口内）-> 必须清零
    assert (
        ledger_service.should_clear_planned(
            old_last=date(2026, 5, 1),
            new_last=date(2026, 5, 1),
            old_next=date(2026, 6, 1),
            new_next=date(2026, 7, 1),
            old_planned_date=date(2026, 6, 10),
            old_planned_at=planned_at,
        )
        is True
    )

    # 完成校准填入了 >= 安排当天的 last_cal_date -> 清零
    assert (
        ledger_service.should_clear_planned(
            old_last=date(2025, 6, 1),
            new_last=date(2026, 6, 5),
            old_next=date(2026, 6, 1),
            new_next=date(2026, 6, 1),
            old_planned_date=date(2026, 6, 10),
            old_planned_at=planned_at,
        )
        is True
    )


def test_team_edit_scope_fail_closed_and_cross_team_guard() -> None:
    dept_a = uuid.uuid4()
    dept_b = uuid.uuid4()

    # 无档案非管理员：fail-closed 403
    no_profile_scope = TeamEditScope(
        is_admin=False,
        has_active_profile=False,
        hr_department_ids=frozenset(),
        department_names=frozenset(),
    )
    eq_a = QcEquipment(equipment_code="QC-T1", name="天平", team_dept_id=dept_a, team_name="化测组")
    with pytest.raises(ForbiddenException):
        assert_can_edit_equipment(no_profile_scope, eq_a)

    # 本班组可编辑，跨班组 403，且禁止把本班组设备篡改到其他班组
    scope_a = TeamEditScope(
        is_admin=False,
        has_active_profile=True,
        hr_department_ids=frozenset({dept_a}),
        department_names=frozenset({"化测组"}),
    )
    assert scope_a.can_edit_equipment(eq_a) is True
    assert_can_edit_equipment(scope_a, eq_a)

    eq_b = QcEquipment(equipment_code="QC-T2", name="滴定仪", team_dept_id=dept_b, team_name="仪器组")
    assert scope_a.can_edit_equipment(eq_b) is False
    with pytest.raises(ForbiddenException):
        assert_can_edit_equipment(scope_a, eq_b)

    with pytest.raises(ForbiddenException):
        assert_can_edit_equipment(
            scope_a, eq_a, target_team_dept_id=dept_b, target_team_name="仪器组", team_changed=True
        )


async def test_ledger_crud_retired_code_lock_and_soft_delete_reuse(db_session: AsyncSession) -> None:
    admin_user = User(name="测试管理员", username=f"admin_{uuid.uuid4().hex[:8]}")
    db_session.add(admin_user)
    await db_session.flush()

    admin_scope = TeamEditScope(
        is_admin=True,
        has_active_profile=True,
        hr_department_ids=frozenset(),
        department_names=frozenset(),
    )
    suffix = uuid.uuid4().hex[:6].upper()
    code_retire = f"QC-RET-{suffix}"
    code_del = f"QC-DEL-{suffix}"

    # 1. 新增 -> 变更为退役 -> 禁止软删退役设备（Q16 守卫）-> 编号永久不可复用 -> 管理员重启用
    created = await ledger_service.create_equipment(
        db_session,
        payload=QcEquipmentCreate(
            equipment_code=code_retire,
            name="电子天平",
            status=QcEquipmentStatus.RUNNING,
            ext_cal_cycle_months=12,
            last_ext_cal_date=date(2026, 1, 1),
        ),
        operator_id=admin_user.id,
        operator_name=admin_user.name,
        scope=admin_scope,
    )
    assert created.next_ext_cal_date == date(2027, 1, 1)

    retired = await ledger_service.update_equipment(
        db_session,
        equipment_id=created.id,
        payload=QcEquipmentUpdate(status=QcEquipmentStatus.RETIRED),
        operator_id=admin_user.id,
        operator_name=admin_user.name,
        scope=admin_scope,
    )
    assert retired.status == "retired"

    with pytest.raises(BadRequestException, match="退役设备"):
        await ledger_service.soft_delete_equipment(
            db_session,
            equipment_id=created.id,
            operator_id=admin_user.id,
            operator_name=admin_user.name,
        )

    with pytest.raises(DuplicateException):
        await ledger_service.create_equipment(
            db_session,
            payload=QcEquipmentCreate(equipment_code=code_retire, name="重号设备"),
            operator_id=admin_user.id,
            operator_name=admin_user.name,
            scope=admin_scope,
        )

    reactivated = await ledger_service.reactivate_equipment(
        db_session,
        equipment_id=created.id,
        payload=QcEquipmentReactivateRequest(target_status="normal", reason="重新验收启用"),
        operator_id=admin_user.id,
        operator_name=admin_user.name,
        scope=admin_scope,
    )
    assert reactivated.status == "normal"

    # 2. 误录设备软删除 -> 释放编号可重新录入（Q16）
    wrong_eq = await ledger_service.create_equipment(
        db_session,
        payload=QcEquipmentCreate(equipment_code=code_del, name="误录设备"),
        operator_id=admin_user.id,
        operator_name=admin_user.name,
        scope=admin_scope,
    )
    await ledger_service.soft_delete_equipment(
        db_session,
        equipment_id=wrong_eq.id,
        operator_id=admin_user.id,
        operator_name=admin_user.name,
    )
    recreated = await ledger_service.create_equipment(
        db_session,
        payload=QcEquipmentCreate(equipment_code=code_del, name="正确设备"),
        operator_id=admin_user.id,
        operator_name=admin_user.name,
        scope=admin_scope,
    )
    assert recreated.equipment_code == code_del

    # 3. 校验 ALCOA+ 永久审计日志完整留痕
    audit_rows = list(
        (await db_session.execute(select(QcEquipmentAuditLog).where(QcEquipmentAuditLog.equipment_id == created.id)))
        .scalars()
        .all()
    )
    actions = {r.action for r in audit_rows}
    assert {"create", "retire", "reactivate"}.issubset(actions)

    # 4. 个人自定义显示列视图保存与恢复默认（Q17）
    saved_view = await view_service.save_user_view(
        db_session,
        admin_user.id,
        QcUserViewUpdate(visible_columns=["equipment_code", "name", "next_ext_cal_date"]),
    )
    assert saved_view.is_default is False
    assert saved_view.visible_columns == ["equipment_code", "name", "next_ext_cal_date"]
    await view_service.reset_user_view(db_session, admin_user.id)
    default_view = await view_service.get_user_view(db_session, admin_user.id)
    assert default_view.is_default is True


async def test_due_state_filters_not_required_unset_and_30_column_sort(db_session: AsyncSession) -> None:
    """ISS-02 / ISS-08 / B-04 / ISS-14(3)：验证 not_required/unset 退役同构筛选、30 列排序与 unset 聚合."""
    suffix = uuid.uuid4().hex[:6].upper()
    today = ledger_service.today_shanghai()

    eq_overdue = QcEquipment(
        equipment_code=f"QC-F1-{suffix}",
        name="超期设备",
        status=QcEquipmentStatus.NORMAL.value,
        need_ext_calibration=True,
        next_ext_cal_date=today - timedelta(days=5),
        ext_planned_cal_date=today - timedelta(days=1),
    )
    eq_unset = QcEquipment(
        equipment_code=f"QC-F2-{suffix}",
        name="未设日期设备",
        status=QcEquipmentStatus.NORMAL.value,
        need_ext_calibration=True,
        next_ext_cal_date=None,
    )
    eq_exempt = QcEquipment(
        equipment_code=f"QC-F3-{suffix}",
        name="免校设备",
        status=QcEquipmentStatus.NORMAL.value,
        need_ext_calibration=False,
        need_int_calibration=False,
    )
    eq_retired = QcEquipment(
        equipment_code=f"QC-F4-{suffix}",
        name="退役未填日期设备",
        status=QcEquipmentStatus.RETIRED.value,
        need_ext_calibration=True,
        next_ext_cal_date=None,
    )
    db_session.add_all([eq_overdue, eq_unset, eq_exempt, eq_retired])
    await db_session.flush()

    ids = [eq_overdue.id, eq_unset.id, eq_exempt.id, eq_retired.id]

    # not_required（含退役）应命中免校 + 退役设备
    rows_nr, _ = await repo.list_equipments(
        db_session,
        filters=repo.EquipmentListFilters(selected_ids=ids, include_retired=True, ext_due_state="not_required"),
        today=today,
        ext_remind_days=30,
        ext_physical_remind_days=60,
        int_remind_days=30,
    )
    assert {r.id for r in rows_nr} == {eq_exempt.id, eq_retired.id}

    # unset（含退役）绝不能命中退役设备
    rows_unset, _ = await repo.list_equipments(
        db_session,
        filters=repo.EquipmentListFilters(selected_ids=ids, include_retired=True, ext_due_state="unset"),
        today=today,
        ext_remind_days=30,
        ext_physical_remind_days=60,
        int_remind_days=30,
    )
    assert {r.id for r in rows_unset} == {eq_unset.id}

    # plan_overdue 筛选
    rows_po, _ = await repo.list_equipments(
        db_session,
        filters=repo.EquipmentListFilters(selected_ids=ids, ext_planned_state="plan_overdue"),
        today=today,
        ext_remind_days=30,
        ext_physical_remind_days=60,
        int_remind_days=30,
    )
    assert {r.id for r in rows_po} == {eq_overdue.id}

    # ext_due_state 5 态紧迫度排序：overdue < unset < not_required
    rows_sorted, _ = await repo.list_equipments(
        db_session,
        filters=repo.EquipmentListFilters(selected_ids=ids, include_retired=True),
        today=today,
        ext_remind_days=30,
        ext_physical_remind_days=60,
        int_remind_days=30,
        sort_by="ext_due_state",
        sort_order="asc",
    )
    assert rows_sorted[0].id == eq_overdue.id
    assert rows_sorted[1].id == eq_unset.id
    assert {rows_sorted[2].id, rows_sorted[3].id} == {eq_exempt.id, eq_retired.id}

    # 看板 stats 含 unset 计数
    stats = await repo.get_dashboard_stats(
        db_session,
        today=today,
        ext_remind_days=30,
        ext_physical_remind_days=60,
        int_remind_days=30,
    )
    assert stats["external"]["unset"] >= 1


async def test_schedule_permission_matrix_and_ex01_admin_resolution(
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """ISS-07 / EX-01 / B-06：覆盖 4 类角色鉴权矩阵与非超管 approve 管理员识别."""
    dept_qc = uuid.uuid4()
    u_admin = User(name="非超管管理员", username=f"qc_adm_{uuid.uuid4().hex[:6]}")
    u_team_read = User(name="只读同班组", username=f"qc_ro_{uuid.uuid4().hex[:6]}")
    u_team_edit = User(name="编辑同班组", username=f"qc_ed_{uuid.uuid4().hex[:6]}")
    u_eng_ext = User(name="工程外校接收人", username=f"eng_ext_{uuid.uuid4().hex[:6]}")
    db_session.add_all([u_admin, u_team_read, u_team_edit, u_eng_ext])
    await db_session.flush()

    eq = QcEquipment(
        equipment_code=f"QC-SCH-{uuid.uuid4().hex[:6].upper()}",
        name="气相色谱仪",
        status=QcEquipmentStatus.NORMAL.value,
        team_dept_id=dept_qc,
        team_name="化测组",
        need_ext_calibration=True,
        next_ext_cal_date=ledger_service.today_shanghai() + timedelta(days=5),
        need_int_calibration=True,
        next_int_cal_date=ledger_service.today_shanghai() + timedelta(days=5),
    )
    db_session.add(eq)
    await db_session.flush()

    # 仅给工程人员配置 external 方向接收人
    rec = QcEquipmentReminderRecipient(
        scope_type="global_engineering",
        cal_type="external",
        role_tag="engineering_calibrator",
        user_id=u_eng_ext.id,
        user_name=u_eng_ext.name,
        is_active=True,
    )
    db_session.add(rec)
    await db_session.flush()

    # 1. EX-01：非超管持有 quality:qc-equipment:approve 时 resolve_team_edit_scope 必须判定 is_admin=True
    async def _fake_is_super(_db: AsyncSession, _u: User) -> bool:
        return False

    async def _fake_codes(_db: AsyncSession, u: User) -> set[str]:
        if u.id == u_admin.id:
            return {"quality:qc-equipment:read", "quality:qc-equipment:approve"}
        return {"quality:qc-equipment:read"}

    monkeypatch.setattr("app.modules.quality.qc_equipment.service.team_scope.is_superuser_with_cache", _fake_is_super)
    monkeypatch.setattr("app.modules.quality.qc_equipment.service.team_scope.effective_permission_codes", _fake_codes)
    ctx_admin = PermissionContext(user=u_admin, permission_code="quality:qc-equipment:read", is_superuser=False)
    resolved_admin_scope = await resolve_team_edit_scope(db_session, user=u_admin, ctx=ctx_admin)
    assert resolved_admin_scope.is_admin is True
    assert resolved_admin_scope.has_update_permission is False

    future = ledger_service.today_shanghai() + timedelta(days=3)

    # 2. 仅 read 权限且非接收人的同班组成员 -> 必须 403
    scope_ro = TeamEditScope(
        is_admin=False,
        has_active_profile=True,
        hr_department_ids=frozenset({dept_qc}),
        department_names=frozenset({"化测组"}),
        has_update_permission=False,
    )
    with pytest.raises(ForbiddenException):
        await ledger_service.schedule_calibration_web(
            db_session,
            equipment_id=eq.id,
            payload=QcEquipmentScheduleRequest(cal_type="external", planned_date=future),
            operator_id=u_team_read.id,
            operator_name=u_team_read.name,
            scope=scope_ro,
        )

    # 3. 工程部外校接收人（无 QC 班组档案、无 update 权限）：外校看板 can_schedule=True，可标记外校，但不可越权标记内校
    scope_eng = TeamEditScope(
        is_admin=False,
        has_active_profile=False,
        hr_department_ids=frozenset(),
        department_names=frozenset(),
        has_update_permission=False,
    )
    dash_ext, _ = await dashboard_service.get_calibration_dashboard(
        db_session,
        scope=scope_eng,
        current_user_id=u_eng_ext.id,
        cal_type="external",
        keyword=eq.equipment_code,
    )
    assert len(dash_ext.items) == 1
    assert dash_ext.items[0].can_edit is False
    assert dash_ext.items[0].can_schedule is True

    scheduled_ext = await ledger_service.schedule_calibration_web(
        db_session,
        equipment_id=eq.id,
        payload=QcEquipmentScheduleRequest(cal_type="external", planned_date=future, note="工程部已安排"),
        operator_id=u_eng_ext.id,
        operator_name=u_eng_ext.name,
        scope=scope_eng,
    )
    assert scheduled_ext.ext_planned_cal_date == future

    with pytest.raises(ForbiddenException):
        await ledger_service.schedule_calibration_web(
            db_session,
            equipment_id=eq.id,
            payload=QcEquipmentScheduleRequest(cal_type="internal", planned_date=future),
            operator_id=u_eng_ext.id,
            operator_name=u_eng_ext.name,
            scope=scope_eng,
        )

    # 4. 持有 update 权限的同班组成员 -> 允许标记内校
    scope_ed = TeamEditScope(
        is_admin=False,
        has_active_profile=True,
        hr_department_ids=frozenset({dept_qc}),
        department_names=frozenset({"化测组"}),
        has_update_permission=True,
    )
    scheduled_int = await ledger_service.schedule_calibration_web(
        db_session,
        equipment_id=eq.id,
        payload=QcEquipmentScheduleRequest(cal_type="internal", planned_date=future),
        operator_id=u_team_edit.id,
        operator_name=u_team_edit.name,
        scope=scope_ed,
    )
    assert scheduled_int.int_planned_cal_date == future


async def test_settings_enum_validation_soft_delete_revive_and_audit(db_session: AsyncSession) -> None:
    """ISS-10：验证提前提醒天数严格白名单校验、软删行复活与 ALCOA+ 审计留痕."""
    with pytest.raises(ValidationError):
        QcEquipmentSettingsUpdate.model_validate(
            {
                "ext_remind_days": 45,
                "ext_physical_remind_days": 60,
                "int_remind_days": 30,
                "reminder_enabled": True,
                "daily_remind_time": "09:00",
                "overdue_repeat_freq": "weekly_mon",
                "cycle_deviation_warn_days": 15,
            }
        )

    admin_user = User(name="配置管理员", username=f"cfg_adm_{uuid.uuid4().hex[:6]}")
    db_session.add(admin_user)
    await db_session.flush()

    # 模拟某条设置被软删除后仍能无冲突更新复活
    existing = (
        (
            await db_session.execute(
                select(QualityModuleSetting).where(QualityModuleSetting.key == settings_service.KEY_EXT_REMIND_DAYS)
            )
        )
        .scalars()
        .first()
    )
    if existing is not None:
        existing.is_deleted = True
        await db_session.flush()

    saved = await settings_service.update_qc_equipment_settings(
        db_session,
        payload=QcEquipmentSettingsUpdate(
            ext_remind_days=15,
            ext_physical_remind_days=90,
            int_remind_days=7,
            reminder_enabled=True,
            daily_remind_time="08:30",
            overdue_repeat_freq="every_3_days",
            cycle_deviation_warn_days=20,
        ),
        operator_id=admin_user.id,
        operator_name=admin_user.name,
    )
    assert saved.ext_remind_days == 15
    assert saved.ext_physical_remind_days == 90
    assert saved.int_remind_days == 7
    assert saved.overdue_repeat_freq == "every_3_days"
    assert saved.cycle_deviation_warn_days == 20

    audits = list(
        (
            await db_session.execute(
                select(QcEquipmentAuditLog).where(
                    QcEquipmentAuditLog.action == "settings_updated",
                    QcEquipmentAuditLog.operator_id == admin_user.id,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(audits) == 1
    assert audits[0].changed_fields and len(audits[0].changed_fields) >= 1


async def test_alert_and_multi_due_states_filter_iss16(db_session: AsyncSession) -> None:
    """ISS-16：验证 alert（overdue OR due_soon）及 ext_due_states 多选并集筛选."""
    suffix = uuid.uuid4().hex[:6].upper()
    today = ledger_service.today_shanghai()

    eq_od = QcEquipment(
        equipment_code=f"QC-A1-{suffix}",
        name="超期台账设备",
        status=QcEquipmentStatus.NORMAL.value,
        need_ext_calibration=True,
        next_ext_cal_date=today - timedelta(days=3),
    )
    eq_soon = QcEquipment(
        equipment_code=f"QC-A2-{suffix}",
        name="临期台账设备",
        status=QcEquipmentStatus.NORMAL.value,
        need_ext_calibration=True,
        is_ext_physical_send=True,
        next_ext_cal_date=today + timedelta(days=45),  # 实物送外 60 天内 -> due_soon
    )
    eq_norm = QcEquipment(
        equipment_code=f"QC-A3-{suffix}",
        name="正常台账设备",
        status=QcEquipmentStatus.NORMAL.value,
        need_ext_calibration=True,
        is_ext_physical_send=False,
        next_ext_cal_date=today + timedelta(days=90),
    )
    eq_unset = QcEquipment(
        equipment_code=f"QC-A4-{suffix}",
        name="未设日期设备",
        status=QcEquipmentStatus.NORMAL.value,
        need_ext_calibration=True,
        next_ext_cal_date=None,
    )
    db_session.add_all([eq_od, eq_soon, eq_norm, eq_unset])
    await db_session.flush()
    ids = [eq_od.id, eq_soon.id, eq_norm.id, eq_unset.id]

    rows_alert, _ = await repo.list_equipments(
        db_session,
        filters=repo.EquipmentListFilters(selected_ids=ids, ext_due_state="alert"),
        today=today,
        ext_remind_days=30,
        ext_physical_remind_days=60,
        int_remind_days=30,
    )
    assert {r.id for r in rows_alert} == {eq_od.id, eq_soon.id}

    rows_multi, _ = await repo.list_equipments(
        db_session,
        filters=repo.EquipmentListFilters(selected_ids=ids, ext_due_states=["overdue", "unset"]),
        today=today,
        ext_remind_days=30,
        ext_physical_remind_days=60,
        int_remind_days=30,
    )
    assert {r.id for r in rows_multi} == {eq_od.id, eq_unset.id}


async def test_parent_dept_and_location_subtree_expansion_iss17(db_session: AsyncSession) -> None:
    """ISS-17：按上级部门或上级位置筛选时自动向下递归命中所有子孙节点设备."""
    suffix = uuid.uuid4().hex[:6]
    parent_fs_id = f"od_parent_{suffix}"
    child_fs_id = f"od_child_{suffix}"
    grand_fs_id = f"od_grand_{suffix}"

    dept_parent = HrDepartment(name=f"质量部_{suffix}", feishu_department_id=parent_fs_id)
    dept_child = HrDepartment(
        name=f"QC班组_{suffix}",
        feishu_department_id=child_fs_id,
        parent_feishu_department_id=parent_fs_id,
    )
    dept_grand = HrDepartment(
        name=f"化测小组_{suffix}",
        feishu_department_id=grand_fs_id,
        parent_feishu_department_id=child_fs_id,
    )
    # 孤立部门（无 feishu_department_id）不应被误连进任何父部门子树
    dept_blank = HrDepartment(name=f"孤立部门_{suffix}", feishu_department_id=None, parent_feishu_department_id="")
    db_session.add_all([dept_parent, dept_child, dept_grand, dept_blank])
    await db_session.flush()

    loc_parent = Location(name=f"质检楼_{suffix}", code=f"LOC-P-{suffix}")
    db_session.add(loc_parent)
    await db_session.flush()
    loc_child = Location(name=f"201天平室_{suffix}", code=f"LOC-C-{suffix}", parent_id=loc_parent.id)
    db_session.add(loc_child)
    await db_session.flush()

    dept_subtree = await expand_department_subtree_ids(db_session, dept_parent.id)
    assert set(dept_subtree) == {dept_parent.id, dept_child.id, dept_grand.id}
    assert dept_blank.id not in dept_subtree

    loc_subtree = await expand_location_subtree_ids(db_session, loc_parent.id)
    assert set(loc_subtree) == {loc_parent.id, loc_child.id}

    eq = QcEquipment(
        equipment_code=f"QC-TREE-{suffix.upper()}",
        name="子树天平",
        status=QcEquipmentStatus.NORMAL.value,
        team_dept_id=dept_grand.id,
        team_name=dept_grand.name,
        location_id=loc_child.id,
        location_name=loc_child.name,
    )
    db_session.add(eq)
    await db_session.flush()

    admin_scope = TeamEditScope(
        is_admin=True,
        has_active_profile=True,
        hr_department_ids=frozenset(),
        department_names=frozenset(),
    )
    payload, total = await ledger_service.list_equipments_service(
        db_session,
        filters=repo.EquipmentListFilters(team_dept_id=dept_parent.id, location_id=loc_parent.id),
        scope=admin_scope,
    )
    assert total == 1
    assert payload.items[0].id == eq.id


async def test_restricted_calibration_record_and_retired_readonly_iss18_iss20(
    db_session: AsyncSession,
) -> None:
    """ISS-18(方案A) + ISS-20：受限校准结果回填鉴权闭环与退役设备只读守卫."""
    u_eng = User(name="工程外校员", username=f"eng_rec_{uuid.uuid4().hex[:6]}")
    u_admin = User(name="台账管理员", username=f"adm_rec_{uuid.uuid4().hex[:6]}")
    db_session.add_all([u_eng, u_admin])
    await db_session.flush()

    today = ledger_service.today_shanghai()
    eq = QcEquipment(
        equipment_code=f"QC-CAL-{uuid.uuid4().hex[:6].upper()}",
        name="液相色谱仪",
        status=QcEquipmentStatus.NORMAL.value,
        need_ext_calibration=True,
        ext_cal_cycle_months=12,
        last_ext_cal_date=today - timedelta(days=360),
        next_ext_cal_date=today + timedelta(days=5),
        ext_planned_cal_date=today + timedelta(days=3),
        ext_planned_at=datetime.now(UTC),
        need_int_calibration=False,
    )
    db_session.add(eq)
    await db_session.flush()

    db_session.add(
        QcEquipmentReminderRecipient(
            scope_type="global_engineering",
            cal_type="external",
            role_tag="engineering_calibrator",
            user_id=u_eng.id,
            user_name=u_eng.name,
            is_active=True,
        )
    )
    await db_session.flush()

    eng_scope = TeamEditScope(
        is_admin=False,
        has_active_profile=False,
        hr_department_ids=frozenset(),
        department_names=frozenset(),
        has_update_permission=False,
    )
    admin_scope = TeamEditScope(
        is_admin=True,
        has_active_profile=True,
        hr_department_ids=frozenset(),
        department_names=frozenset(),
        has_update_permission=True,
    )

    # 1. 工程外校接收人（仅 read 权限）可回填外校结果，自动清零 planned 并记 calibration_update 审计
    new_next = today + timedelta(days=365)
    updated = await ledger_service.record_calibration_completion_web(
        db_session,
        equipment_id=eq.id,
        payload=QcEquipmentCalibrationRecordRequest(
            cal_type="external",
            last_cal_date=today,
            next_cal_date=new_next,
            cal_agency="广东省计量院",
        ),
        operator_id=u_eng.id,
        operator_name=u_eng.name,
        scope=eng_scope,
    )
    assert updated.last_ext_cal_date == today
    assert updated.next_ext_cal_date == new_next
    assert updated.ext_cal_agency == "广东省计量院"
    assert updated.ext_planned_cal_date is None

    audits = list(
        (
            await db_session.execute(
                select(QcEquipmentAuditLog).where(
                    QcEquipmentAuditLog.equipment_id == eq.id,
                    QcEquipmentAuditLog.action == "calibration_update",
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(audits) == 1

    # 2. 越权回填内校方向 -> 403；管理员对免内校设备回填内校 -> 400
    with pytest.raises(ForbiddenException):
        await ledger_service.record_calibration_completion_web(
            db_session,
            equipment_id=eq.id,
            payload=QcEquipmentCalibrationRecordRequest(cal_type="internal", last_cal_date=today),
            operator_id=u_eng.id,
            operator_name=u_eng.name,
            scope=eng_scope,
        )
    with pytest.raises(BadRequestException, match="免内部校准"):
        await ledger_service.record_calibration_completion_web(
            db_session,
            equipment_id=eq.id,
            payload=QcEquipmentCalibrationRecordRequest(cal_type="internal", last_cal_date=today),
            operator_id=u_admin.id,
            operator_name=u_admin.name,
            scope=admin_scope,
        )

    # 3. ISS-20：设备退役后只读，禁止 update_equipment 与 calibration-record 直接编辑
    await ledger_service.update_equipment(
        db_session,
        equipment_id=eq.id,
        payload=QcEquipmentUpdate(status=QcEquipmentStatus.RETIRED),
        operator_id=u_admin.id,
        operator_name=u_admin.name,
        scope=admin_scope,
    )
    with pytest.raises(BadRequestException, match="退役设备历史档案只读"):
        await ledger_service.update_equipment(
            db_session,
            equipment_id=eq.id,
            payload=QcEquipmentUpdate(remarks="试图修改已退役设备备注"),
            operator_id=u_admin.id,
            operator_name=u_admin.name,
            scope=admin_scope,
        )
    with pytest.raises(BadRequestException, match="退役设备历史档案只读"):
        await ledger_service.record_calibration_completion_web(
            db_session,
            equipment_id=eq.id,
            payload=QcEquipmentCalibrationRecordRequest(cal_type="external", last_cal_date=today),
            operator_id=u_eng.id,
            operator_name=u_eng.name,
            scope=eng_scope,
        )


async def test_update_and_record_calibration_auto_calc_next_date_iss26(db_session: AsyncSession) -> None:
    """ISS-26：编辑设备与受限回填更新上次日期且下次为空时自动按周期推算，单独清空不反写."""
    u_adm = User(name="推算管理员", username=f"calc_adm_{uuid.uuid4().hex[:6]}")
    db_session.add(u_adm)
    await db_session.flush()

    admin_scope = TeamEditScope(
        is_admin=True,
        has_active_profile=True,
        hr_department_ids=frozenset(),
        department_names=frozenset(),
        has_update_permission=True,
    )
    today = ledger_service.today_shanghai()
    eq = await ledger_service.create_equipment(
        db_session,
        payload=QcEquipmentCreate(
            equipment_code=f"QC-CALC-{uuid.uuid4().hex[:6].upper()}",
            name="紫外分光光度计",
            ext_cal_cycle_months=12,
            last_ext_cal_date=date(2025, 6, 1),
            next_ext_cal_date=date(2026, 6, 1),
        ),
        operator_id=u_adm.id,
        operator_name=u_adm.name,
        scope=admin_scope,
    )

    # 1. 编辑设备：更新上次外校日期并置空下次日期 -> 自动推算 +12 个月
    updated_auto = await ledger_service.update_equipment(
        db_session,
        equipment_id=eq.id,
        payload=QcEquipmentUpdate(last_ext_cal_date=date(2026, 6, 10), next_ext_cal_date=None),
        operator_id=u_adm.id,
        operator_name=u_adm.name,
        scope=admin_scope,
    )
    assert updated_auto.next_ext_cal_date == date(2027, 6, 10)

    # 2. 编辑设备：仅单独清空 next_ext_cal_date（未改动 last/cycle）-> 尊重有意留空，不反写
    updated_cleared = await ledger_service.update_equipment(
        db_session,
        equipment_id=eq.id,
        payload=QcEquipmentUpdate(next_ext_cal_date=None),
        operator_id=u_adm.id,
        operator_name=u_adm.name,
        scope=admin_scope,
    )
    assert updated_cleared.next_ext_cal_date is None

    # 3. 受限回填：传入新 last_cal_date 且 next_cal_date=None -> 自动推算 +12 个月
    recorded = await ledger_service.record_calibration_completion_web(
        db_session,
        equipment_id=eq.id,
        payload=QcEquipmentCalibrationRecordRequest(
            cal_type="external",
            last_cal_date=today,
            next_cal_date=None,
        ),
        operator_id=u_adm.id,
        operator_name=u_adm.name,
        scope=admin_scope,
    )
    assert recorded.next_ext_cal_date == ledger_service.add_months(today, 12)


async def test_dashboard_planned_state_normal_and_unset_isomorphism_iss27(db_session: AsyncSession) -> None:
    """ISS-27：normal 设备标记计划计入看板统计与筛选，unset/免校设备禁止标记."""
    u_adm = User(name="看板管理员", username=f"iso_adm_{uuid.uuid4().hex[:6]}")
    db_session.add(u_adm)
    await db_session.flush()

    today = ledger_service.today_shanghai()
    suffix = uuid.uuid4().hex[:6].upper()
    eq_norm = QcEquipment(
        equipment_code=f"QC-ISO1-{suffix}",
        name="正常期提前排期设备",
        status=QcEquipmentStatus.NORMAL.value,
        need_ext_calibration=True,
        next_ext_cal_date=today + timedelta(days=120),
    )
    eq_unset = QcEquipment(
        equipment_code=f"QC-ISO2-{suffix}",
        name="未设日期设备",
        status=QcEquipmentStatus.NORMAL.value,
        need_ext_calibration=True,
        next_ext_cal_date=None,
    )
    eq_exempt = QcEquipment(
        equipment_code=f"QC-ISO3-{suffix}",
        name="免校设备",
        status=QcEquipmentStatus.NORMAL.value,
        need_ext_calibration=False,
    )
    db_session.add_all([eq_norm, eq_unset, eq_exempt])
    await db_session.flush()

    # unset 与免校设备标记计划均被拒绝
    with pytest.raises(BadRequestException, match="下次外部校准日期"):
        await ledger_service.mark_calibration_scheduled(
            db_session,
            equipment_id=eq_unset.id,
            cal_type="external",
            planned_date=today + timedelta(days=5),
            note=None,
            operator_id=u_adm.id,
            operator_name=u_adm.name,
        )
    with pytest.raises(BadRequestException, match="免外部校准"):
        await ledger_service.mark_calibration_scheduled(
            db_session,
            equipment_id=eq_exempt.id,
            cal_type="external",
            planned_date=today + timedelta(days=5),
            note=None,
            operator_id=u_adm.id,
            operator_name=u_adm.name,
        )

    # normal 设备提前标记计划 -> 必须被 SQL 筛选命中且计入看板 planned 统计
    await ledger_service.mark_calibration_scheduled(
        db_session,
        equipment_id=eq_norm.id,
        cal_type="external",
        planned_date=today + timedelta(days=10),
        note="提前预约集中外校",
        operator_id=u_adm.id,
        operator_name=u_adm.name,
    )
    rows_sched, _ = await repo.list_equipments(
        db_session,
        filters=repo.EquipmentListFilters(selected_ids=[eq_norm.id, eq_unset.id], ext_planned_state="scheduled"),
        today=today,
        ext_remind_days=30,
        ext_physical_remind_days=60,
        int_remind_days=30,
    )
    assert [r.id for r in rows_sched] == [eq_norm.id]


async def test_id_only_relink_writes_readable_audit_log_iss29(db_session: AsyncSession) -> None:
    """ISS-29(4)：文本快照未变但补全系统档案 ID 时，写入可读中文审计记录且不暴露裸 UUID."""
    u_adm = User(name="审计管理员", username=f"aud_adm_{uuid.uuid4().hex[:6]}")
    u_owner = User(name="张三", username=f"aud_own_{uuid.uuid4().hex[:6]}")
    db_session.add_all([u_adm, u_owner])
    await db_session.flush()

    admin_scope = TeamEditScope(
        is_admin=True,
        has_active_profile=True,
        hr_department_ids=frozenset(),
        department_names=frozenset(),
        has_update_permission=True,
    )
    eq = QcEquipment(
        equipment_code=f"QC-LINK-{uuid.uuid4().hex[:6].upper()}",
        name="纯文本导入设备",
        status=QcEquipmentStatus.NORMAL.value,
        owner_user_id=None,
        owner_name="张三",
    )
    db_session.add(eq)
    await db_session.flush()

    await ledger_service.update_equipment(
        db_session,
        equipment_id=eq.id,
        payload=QcEquipmentUpdate(owner_user_id=u_owner.id, owner_name="张三"),
        operator_id=u_adm.id,
        operator_name=u_adm.name,
        scope=admin_scope,
    )
    audits = list(
        (await db_session.execute(select(QcEquipmentAuditLog).where(QcEquipmentAuditLog.equipment_id == eq.id)))
        .scalars()
        .all()
    )
    assert len(audits) == 1
    assert audits[0].changed_fields is not None
    assert audits[0].changed_fields[0]["field"] == "owner_user_id"
    assert audits[0].changed_fields[0]["label"] == "QC设备负责人档案关联"
    assert audits[0].changed_fields[0]["old"] == "未关联系统档案"
    assert audits[0].changed_fields[0]["new"] == "已关联系统档案（张三）"
    assert str(u_owner.id) not in str(audits[0].changed_fields)


def test_batch_delete_request_schema_bounds() -> None:
    """批量删除入参校验：禁止空列表、上限 200 条."""
    with pytest.raises(ValidationError):
        QcEquipmentBatchDeleteRequest(equipment_ids=[])

    with pytest.raises(ValidationError):
        QcEquipmentBatchDeleteRequest(equipment_ids=[uuid.uuid4() for _ in range(201)])

    valid = QcEquipmentBatchDeleteRequest(equipment_ids=[uuid.uuid4() for _ in range(200)])
    assert len(valid.equipment_ids) == 200


async def test_batch_soft_delete_equipments_atomic_and_audit(db_session: AsyncSession) -> None:
    """批量软删除：去重、按编号排序返回、同批 batch_id 审计、编号释放、退役/缺失全量原子拦截."""
    u_adm = User(name="批量删除管理员", username=f"bdel_adm_{uuid.uuid4().hex[:6]}")
    db_session.add(u_adm)
    await db_session.flush()

    admin_scope = TeamEditScope(
        is_admin=True,
        has_active_profile=True,
        hr_department_ids=frozenset(),
        department_names=frozenset(),
        has_update_permission=True,
    )
    suffix = uuid.uuid4().hex[:6].upper()
    code_b = f"QC-BDEL-B-{suffix}"
    code_a = f"QC-BDEL-A-{suffix}"
    code_retired = f"QC-BDEL-R-{suffix}"

    eq_b = QcEquipment(equipment_code=code_b, name="误录设备B", status=QcEquipmentStatus.NORMAL.value)
    eq_a = QcEquipment(equipment_code=code_a, name="误录设备A", status=QcEquipmentStatus.MAINTENANCE.value)
    eq_retired = QcEquipment(equipment_code=code_retired, name="退役设备", status=QcEquipmentStatus.RETIRED.value)
    db_session.add_all([eq_b, eq_a, eq_retired])
    await db_session.flush()

    # 1. 包含退役设备：整批原子拒绝，普通设备不被删除
    with pytest.raises(BadRequestException, match=code_retired):
        await ledger_service.batch_soft_delete_equipments(
            db_session,
            equipment_ids=[eq_a.id, eq_retired.id],
            operator_id=u_adm.id,
            operator_name=u_adm.name,
        )
    await db_session.refresh(eq_a)
    await db_session.refresh(eq_retired)
    assert eq_a.is_deleted is False
    assert eq_retired.is_deleted is False

    # 2. 包含不存在 ID：整批原子拒绝，普通设备不被删除
    with pytest.raises(BadRequestException, match="有 1 台设备不存在或已被删除"):
        await ledger_service.batch_soft_delete_equipments(
            db_session,
            equipment_ids=[eq_a.id, uuid.uuid4()],
            operator_id=u_adm.id,
            operator_name=u_adm.name,
        )
    await db_session.refresh(eq_a)
    assert eq_a.is_deleted is False

    # 3. 正常批量软删（传入重复 ID 自动去重）：编号升序返回、逐条写同批 batch_id 审计日志、释放编号可复用
    result = await ledger_service.batch_soft_delete_equipments(
        db_session,
        equipment_ids=[eq_b.id, eq_a.id, eq_b.id],
        operator_id=u_adm.id,
        operator_name=u_adm.name,
    )
    assert result.deleted_count == 2
    assert result.deleted_codes == [code_a, code_b]

    await db_session.refresh(eq_a)
    await db_session.refresh(eq_b)
    assert eq_a.is_deleted is True
    assert eq_b.is_deleted is True

    audits = list(
        (
            await db_session.execute(
                select(QcEquipmentAuditLog)
                .where(
                    QcEquipmentAuditLog.equipment_id.in_([eq_a.id, eq_b.id]),
                    QcEquipmentAuditLog.action == "soft_delete",
                )
                .order_by(QcEquipmentAuditLog.equipment_code.asc())
            )
        )
        .scalars()
        .all()
    )
    assert len(audits) == 2
    assert audits[0].batch_id is not None
    assert audits[0].batch_id == audits[1].batch_id
    assert "批量软删除" in (audits[0].summary or "")

    # 4. 释放后的编号可重新创建
    recreated = await ledger_service.create_equipment(
        db_session,
        payload=QcEquipmentCreate(equipment_code=code_a, name="重新录入设备A"),
        operator_id=u_adm.id,
        operator_name=u_adm.name,
        scope=admin_scope,
    )
    assert recreated.equipment_code == code_a

    # 5. 对已软删除的 ID 再次批量删除被拒绝
    with pytest.raises(BadRequestException, match="不存在或已被删除"):
        await ledger_service.batch_soft_delete_equipments(
            db_session,
            equipment_ids=[eq_b.id],
            operator_id=u_adm.id,
            operator_name=u_adm.name,
        )
