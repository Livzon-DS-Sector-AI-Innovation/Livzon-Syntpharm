"""QC 设备台账主流程、本班组 fail-closed 隔离、退役编号守卫与校准闭环清零测试."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, DuplicateException, ForbiddenException
from app.modules.quality.qc_equipment.models import QcEquipment, QcEquipmentAuditLog, QcEquipmentStatus
from app.modules.quality.qc_equipment.schemas import (
    QcEquipmentCreate,
    QcEquipmentReactivateRequest,
    QcEquipmentUpdate,
    QcUserViewUpdate,
)
from app.modules.quality.qc_equipment.service import ledger as ledger_service
from app.modules.quality.qc_equipment.service import view as view_service
from app.modules.quality.qc_equipment.service.team_scope import TeamEditScope, assert_can_edit_equipment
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

    # 退役设备不计入到期预警（Q8）
    _, state_ret, plan_ret = ledger_service.compute_calibration_state(
        status="retired",
        need_cal=True,
        next_cal_date=today - timedelta(days=100),
        lead_days=30,
        planned_cal_date=today - timedelta(days=2),
        today=today,
    )
    assert state_ret == "normal"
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
