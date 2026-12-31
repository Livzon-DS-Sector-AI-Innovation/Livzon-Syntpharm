"""QC 设备台账核心主流程（CRUD、退役/重启用、校准闭环清零、Web 安排校准）."""

from __future__ import annotations

import calendar
import uuid
from datetime import UTC, date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, DuplicateException, ForbiddenException, NotFoundException
from app.modules.equipment import public_api as equipment_public_api
from app.modules.hr import public_api as hr_public_api
from app.modules.quality.qc_equipment import repository as repo
from app.modules.quality.qc_equipment.models import QcEquipment, QcEquipmentStatus
from app.modules.quality.qc_equipment.schemas import (
    CalibrationDueState,
    CalibrationType,
    PlannedState,
    QcEquipmentBatchDeletePayload,
    QcEquipmentCalibrationRecordRequest,
    QcEquipmentCreate,
    QcEquipmentItem,
    QcEquipmentListPayload,
    QcEquipmentReactivateRequest,
    QcEquipmentScheduleRequest,
    QcEquipmentStatusSummary,
    QcEquipmentUpdate,
)
from app.modules.quality.qc_equipment.service.audit import (
    compute_changed_fields,
    record_audit_log,
    snapshot_equipment_fields,
)
from app.modules.quality.qc_equipment.service.settings import QcEquipmentSettings, load_qc_equipment_settings
from app.modules.quality.qc_equipment.service.team_scope import (
    TeamEditScope,
    assert_can_edit_equipment,
    assert_can_edit_target_team,
)

SHANGHAI_TZ = ZoneInfo("Asia/Shanghai")


def today_shanghai() -> date:
    """统一业务基准日（Asia/Shanghai），避免 UTC 零点偏差."""
    return datetime.now(SHANGHAI_TZ).date()


def add_months(base_date: date, months: int) -> date:
    """自然月推算（支持任意月数，月末自动截断到目标月最后一天）."""
    total_months = (base_date.year * 12 + (base_date.month - 1)) + months
    year, month0 = divmod(total_months, 12)
    month = month0 + 1
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, min(base_date.day, last_day))


def check_cycle_deviation_warning(
    *,
    label: str,
    last_date: date | None,
    next_date: date | None,
    cycle_months: int | None,
    warn_days: int,
) -> str | None:
    """Q10：校验下次校准日期与周期推算值的偏差，超阈值仅返回提示不拦截."""
    if last_date is None or next_date is None:
        return None
    if next_date < last_date:
        return f"{label}下次校准日期（{next_date.isoformat()}）早于上次校准日期（{last_date.isoformat()}），请核对"
    if cycle_months is None or cycle_months <= 0:
        return None
    expected = add_months(last_date, cycle_months)
    # 兼容证书「减 1 天」惯例（如 2026-06-10 + 12个月 -> 2027-06-09）
    diff = min(abs((next_date - expected).days), abs((next_date - date.fromordinal(expected.toordinal() - 1)).days))
    if diff > warn_days:
        return (
            f"{label}下次校准日期（{next_date.isoformat()}）与按 {cycle_months} 个月推算日期"
            f"（{expected.isoformat()}）相差 {diff} 天"
        )
    return None


def compute_calibration_state(
    *,
    status: str,
    need_cal: bool,
    next_cal_date: date | None,
    lead_days: int,
    planned_cal_date: date | None,
    today: date,
) -> tuple[int | None, CalibrationDueState, PlannedState]:
    if status == QcEquipmentStatus.RETIRED.value or not need_cal:
        return None, "not_required", "none"
    if next_cal_date is None:
        return None, "unset", "none"

    days_remaining = (next_cal_date - today).days

    if days_remaining < 0:
        due_state: CalibrationDueState = "overdue"
    elif days_remaining <= lead_days:
        due_state = "due_soon"
    else:
        due_state = "normal"

    if planned_cal_date is None:
        planned_state: PlannedState = "none"
    elif planned_cal_date >= today:
        planned_state = "scheduled"
    else:
        planned_state = "plan_overdue"

    return days_remaining, due_state, planned_state


def should_clear_planned(
    *,
    old_last: date | None,
    new_last: date | None,
    old_next: date | None,
    new_next: date | None,
    old_planned_date: date | None,
    old_planned_at: datetime | None,
) -> bool:
    """严格校准闭环清零判定（避免修改历史笔误误清零 & 短期周期死锁）."""
    if old_planned_date is None and old_planned_at is None:
        return False

    # 条件 1：下次校准日期严格向后推进
    if new_next is not None and (old_next is None or new_next > old_next):
        return True

    # 条件 2：上次校准日期严格向后推进且发生在标记安排当日或之后
    if new_last is not None and (old_last is None or new_last > old_last):
        if old_planned_at is None:
            return True
        planned_biz_date = old_planned_at.astimezone(SHANGHAI_TZ).date()
        if new_last >= planned_biz_date:
            return True

    return False


def to_equipment_item(
    eq: QcEquipment,
    *,
    settings: QcEquipmentSettings,
    scope: TeamEditScope,
    today: date,
    warnings: list[str] | None = None,
) -> QcEquipmentItem:
    ext_lead = settings.ext_physical_remind_days if eq.is_ext_physical_send else settings.ext_remind_days
    int_lead = settings.int_remind_days

    ext_days, ext_due, ext_plan = compute_calibration_state(
        status=eq.status,
        need_cal=eq.need_ext_calibration,
        next_cal_date=eq.next_ext_cal_date,
        lead_days=ext_lead,
        planned_cal_date=eq.ext_planned_cal_date,
        today=today,
    )
    int_days, int_due, int_plan = compute_calibration_state(
        status=eq.status,
        need_cal=eq.need_int_calibration,
        next_cal_date=eq.next_int_cal_date,
        lead_days=int_lead,
        planned_cal_date=eq.int_planned_cal_date,
        today=today,
    )

    item = QcEquipmentItem.model_validate(eq)
    item.ext_days_remaining = ext_days
    item.ext_due_state = ext_due
    item.ext_lead_days = ext_lead
    item.ext_planned_state = ext_plan
    item.int_days_remaining = int_days
    item.int_due_state = int_due
    item.int_lead_days = int_lead
    item.int_planned_state = int_plan
    item.can_edit = scope.can_edit_equipment(eq)
    item.warnings = warnings or []
    return item


async def expand_tree_filters(db: AsyncSession, filters: repo.EquipmentListFilters) -> None:
    """将父级班组与存放位置筛选展开为自身及全部后代节点 UUID 列表（ISS-17）."""
    if filters.team_dept_id is not None and not filters.team_dept_ids:
        filters.team_dept_ids = list(await hr_public_api.expand_department_subtree_ids(db, filters.team_dept_id))
    if filters.location_id is not None and not filters.location_ids:
        filters.location_ids = list(await equipment_public_api.expand_location_subtree_ids(db, filters.location_id))


async def list_equipments_service(
    db: AsyncSession,
    *,
    filters: repo.EquipmentListFilters,
    scope: TeamEditScope,
    page: int = 1,
    page_size: int = 20,
    sort_by: str | None = None,
    sort_order: str = "asc",
) -> tuple[QcEquipmentListPayload, int]:
    settings = await load_qc_equipment_settings(db)
    today = today_shanghai()
    await expand_tree_filters(db, filters)

    rows, total = await repo.list_equipments(
        db,
        filters=filters,
        today=today,
        ext_remind_days=settings.ext_remind_days,
        ext_physical_remind_days=settings.ext_physical_remind_days,
        int_remind_days=settings.int_remind_days,
        page=page,
        page_size=page_size,
        sort_by=sort_by,
        sort_order=sort_order,
    )
    counts = await repo.get_status_counts(db)
    summary = QcEquipmentStatusSummary(
        normal=counts.get("normal", 0),
        running=counts.get("running", 0),
        maintenance=counts.get("maintenance", 0),
        other=counts.get("other", 0),
        retired=counts.get("retired", 0),
        total_active=(
            counts.get("normal", 0) + counts.get("running", 0) + counts.get("maintenance", 0) + counts.get("other", 0)
        ),
    )
    items = [to_equipment_item(row, settings=settings, scope=scope, today=today) for row in rows]
    return QcEquipmentListPayload(items=items, status_summary=summary), total


async def get_equipment_detail(
    db: AsyncSession,
    *,
    equipment_id: uuid.UUID,
    scope: TeamEditScope,
) -> QcEquipmentItem:
    eq = await repo.get_equipment_by_id(db, equipment_id)
    if eq is None:
        raise NotFoundException("QC设备", str(equipment_id))
    settings = await load_qc_equipment_settings(db)
    return to_equipment_item(eq, settings=settings, scope=scope, today=today_shanghai())


async def create_equipment(
    db: AsyncSession,
    *,
    payload: QcEquipmentCreate,
    operator_id: uuid.UUID,
    operator_name: str,
    scope: TeamEditScope,
) -> QcEquipmentItem:
    assert_can_edit_target_team(
        scope,
        team_dept_id=payload.team_dept_id,
        team_name=payload.team_name,
        action_label="新增",
    )

    existing = await repo.get_equipment_by_code(db, payload.equipment_code)
    if existing is not None:
        raise DuplicateException("设备编号", payload.equipment_code)

    settings = await load_qc_equipment_settings(db)
    warnings: list[str] = []
    ext_next = payload.next_ext_cal_date
    if ext_next is None and payload.last_ext_cal_date and payload.ext_cal_cycle_months:
        ext_next = add_months(payload.last_ext_cal_date, payload.ext_cal_cycle_months)
    if w := check_cycle_deviation_warning(
        label="外部校准",
        last_date=payload.last_ext_cal_date,
        next_date=ext_next,
        cycle_months=payload.ext_cal_cycle_months,
        warn_days=settings.cycle_deviation_warn_days,
    ):
        warnings.append(w)

    int_next = payload.next_int_cal_date
    if int_next is None and payload.last_int_cal_date and payload.int_cal_cycle_months:
        int_next = add_months(payload.last_int_cal_date, payload.int_cal_cycle_months)
    if w := check_cycle_deviation_warning(
        label="内部校准",
        last_date=payload.last_int_cal_date,
        next_date=int_next,
        cycle_months=payload.int_cal_cycle_months,
        warn_days=settings.cycle_deviation_warn_days,
    ):
        warnings.append(w)

    data = payload.model_dump()
    data["status"] = payload.status.value
    data["next_ext_cal_date"] = ext_next
    data["next_int_cal_date"] = int_next
    data["created_by"] = operator_id
    data["updated_by"] = operator_id

    eq = QcEquipment(**data)
    db.add(eq)
    await db.flush()

    record_audit_log(
        db,
        action="create",
        operator_id=operator_id,
        operator_name=operator_name,
        source="web",
        equipment=eq,
        summary=f"新增设备 {eq.equipment_code}（{eq.name}）",
    )
    await db.flush()
    await db.refresh(eq)
    return to_equipment_item(eq, settings=settings, scope=scope, today=today_shanghai(), warnings=warnings)


async def update_equipment(
    db: AsyncSession,
    *,
    equipment_id: uuid.UUID,
    payload: QcEquipmentUpdate,
    operator_id: uuid.UUID,
    operator_name: str,
    scope: TeamEditScope,
) -> QcEquipmentItem:
    eq = await repo.get_equipment_by_id(db, equipment_id, for_update=True)
    if eq is None:
        raise NotFoundException("QC设备", str(equipment_id))

    updates = payload.model_dump(exclude_unset=True)
    team_changed = ("team_dept_id" in updates and updates["team_dept_id"] != eq.team_dept_id) or (
        "team_name" in updates and updates["team_name"] != eq.team_name
    )
    assert_can_edit_equipment(
        scope,
        eq,
        target_team_dept_id=updates.get("team_dept_id", eq.team_dept_id),
        target_team_name=updates.get("team_name", eq.team_name),
        team_changed=team_changed,
    )

    # ISS-20：退役设备历史档案严格只读，禁止通过 PUT 直接篡改任何字段，必须先经管理员 /reactivate 重新启用
    if eq.status == QcEquipmentStatus.RETIRED.value:
        raise BadRequestException("退役设备历史档案只读，禁止直接修改；如需调整请先由管理员重新启用")

    if "equipment_code" in updates and updates["equipment_code"] and updates["equipment_code"] != eq.equipment_code:
        dup = await repo.get_equipment_by_code(db, updates["equipment_code"], exclude_id=eq.id)
        if dup is not None:
            raise DuplicateException("设备编号", updates["equipment_code"])

    before = snapshot_equipment_fields(eq)
    old_status = eq.status
    old_ext_last, old_ext_next = eq.last_ext_cal_date, eq.next_ext_cal_date
    old_ext_cycle = eq.ext_cal_cycle_months
    old_ext_plan_date, old_ext_plan_at = eq.ext_planned_cal_date, eq.ext_planned_at
    old_int_last, old_int_next = eq.last_int_cal_date, eq.next_int_cal_date
    old_int_cycle = eq.int_cal_cycle_months
    old_int_plan_date, old_int_plan_at = eq.int_planned_cal_date, eq.int_planned_at

    for key, val in updates.items():
        if key == "status" and isinstance(val, QcEquipmentStatus):
            val = val.value
        setattr(eq, key, val)

    # ISS-26：编辑设备时，仅当上次校准日期或周期相对原值实质变更且更新后下次日期为空时自动自然月推算
    ext_basis_changed = ("last_ext_cal_date" in updates and eq.last_ext_cal_date != old_ext_last) or (
        "ext_cal_cycle_months" in updates and eq.ext_cal_cycle_months != old_ext_cycle
    )
    if (
        ext_basis_changed
        and eq.need_ext_calibration
        and eq.next_ext_cal_date is None
        and eq.last_ext_cal_date is not None
        and eq.ext_cal_cycle_months
    ):
        eq.next_ext_cal_date = add_months(eq.last_ext_cal_date, eq.ext_cal_cycle_months)

    int_basis_changed = ("last_int_cal_date" in updates and eq.last_int_cal_date != old_int_last) or (
        "int_cal_cycle_months" in updates and eq.int_cal_cycle_months != old_int_cycle
    )
    if (
        int_basis_changed
        and eq.need_int_calibration
        and eq.next_int_cal_date is None
        and eq.last_int_cal_date is not None
        and eq.int_cal_cycle_months
    ):
        eq.next_int_cal_date = add_months(eq.last_int_cal_date, eq.int_cal_cycle_months)

    # 校准闭环自动清零判定（阻断 #4 修复）
    ext_cleared = should_clear_planned(
        old_last=old_ext_last,
        new_last=eq.last_ext_cal_date,
        old_next=old_ext_next,
        new_next=eq.next_ext_cal_date,
        old_planned_date=old_ext_plan_date,
        old_planned_at=old_ext_plan_at,
    )
    if ext_cleared:
        eq.ext_planned_cal_date = None
        eq.ext_planned_by_id = None
        eq.ext_planned_by_name = None
        eq.ext_planned_at = None
        eq.ext_planned_note = None

    int_cleared = should_clear_planned(
        old_last=old_int_last,
        new_last=eq.last_int_cal_date,
        old_next=old_int_next,
        new_next=eq.next_int_cal_date,
        old_planned_date=old_int_plan_date,
        old_planned_at=old_int_plan_at,
    )
    if int_cleared:
        eq.int_planned_cal_date = None
        eq.int_planned_by_id = None
        eq.int_planned_by_name = None
        eq.int_planned_at = None
        eq.int_planned_note = None

    eq.updated_by = operator_id
    await db.flush()

    # ISS-19：校准完成自动闭环清零时，同步作废对应方向残留的 pending 飞书提醒卡片
    if ext_cleared or int_cleared:
        from app.platform.identity.repository import FeishuCardActionRepository

        card_repo = FeishuCardActionRepository()
        if ext_cleared:
            await card_repo.supersede_qc_equipment_pending_actions(
                db,
                equipment_id=str(eq.id),
                cal_type="external",
                summary=f"已由 {operator_name} 更新外部校准时间，本轮校准已闭环",
            )
        if int_cleared:
            await card_repo.supersede_qc_equipment_pending_actions(
                db,
                equipment_id=str(eq.id),
                cal_type="internal",
                summary=f"已由 {operator_name} 更新内部校准时间，本轮校准已闭环",
            )

    after = snapshot_equipment_fields(eq)
    changes = compute_changed_fields(before, after)

    if changes:
        cal_fields = {
            "last_ext_cal_date",
            "next_ext_cal_date",
            "last_int_cal_date",
            "next_int_cal_date",
        }
        changed_names = {c["field"] for c in changes}
        if eq.status == QcEquipmentStatus.RETIRED.value and old_status != QcEquipmentStatus.RETIRED.value:
            action = "retire"
            summary = f"将设备 {eq.equipment_code} 状态变更为退役"
        elif changed_names & cal_fields:
            action = "calibration_update"
            notes = []
            if ext_cleared:
                notes.append("外部校准计划已自动闭环清零")
            if int_cleared:
                notes.append("内部校准计划已自动闭环清零")
            suffix = f"（{'；'.join(notes)}）" if notes else ""
            summary = f"更新设备 {eq.equipment_code} 校准时间{suffix}"
        elif "status" in changed_names:
            action = "status_change"
            summary = f"变更设备 {eq.equipment_code} 状态"
        else:
            action = "update"
            summary = f"编辑设备 {eq.equipment_code}（变更 {len(changes)} 项字段）"

        record_audit_log(
            db,
            action=action,
            operator_id=operator_id,
            operator_name=operator_name,
            source="web",
            equipment=eq,
            changed_fields=changes,
            summary=summary,
        )
        await db.flush()

    settings = await load_qc_equipment_settings(db)
    warnings: list[str] = []
    if w := check_cycle_deviation_warning(
        label="外部校准",
        last_date=eq.last_ext_cal_date,
        next_date=eq.next_ext_cal_date,
        cycle_months=eq.ext_cal_cycle_months,
        warn_days=settings.cycle_deviation_warn_days,
    ):
        warnings.append(w)
    if w := check_cycle_deviation_warning(
        label="内部校准",
        last_date=eq.last_int_cal_date,
        next_date=eq.next_int_cal_date,
        cycle_months=eq.int_cal_cycle_months,
        warn_days=settings.cycle_deviation_warn_days,
    ):
        warnings.append(w)

    await db.refresh(eq)
    return to_equipment_item(eq, settings=settings, scope=scope, today=today_shanghai(), warnings=warnings)


async def reactivate_equipment(
    db: AsyncSession,
    *,
    equipment_id: uuid.UUID,
    payload: QcEquipmentReactivateRequest,
    operator_id: uuid.UUID,
    operator_name: str,
    scope: TeamEditScope,
) -> QcEquipmentItem:
    eq = await repo.get_equipment_by_id(db, equipment_id, for_update=True)
    if eq is None:
        raise NotFoundException("QC设备", str(equipment_id))
    if eq.status != QcEquipmentStatus.RETIRED.value:
        raise BadRequestException("仅处于「退役」状态的设备需要重新启用")

    before = snapshot_equipment_fields(eq)
    eq.status = payload.target_status
    eq.updated_by = operator_id
    await db.flush()

    changes = compute_changed_fields(before, snapshot_equipment_fields(eq))
    reason_text = f"；原因：{payload.reason}" if payload.reason else ""
    record_audit_log(
        db,
        action="reactivate",
        operator_id=operator_id,
        operator_name=operator_name,
        source="web",
        equipment=eq,
        changed_fields=changes,
        summary=f"管理员重新启用退役设备 {eq.equipment_code}{reason_text}",
    )
    await db.flush()
    await db.refresh(eq)
    settings = await load_qc_equipment_settings(db)
    return to_equipment_item(eq, settings=settings, scope=scope, today=today_shanghai())


async def soft_delete_equipment(
    db: AsyncSession,
    *,
    equipment_id: uuid.UUID,
    operator_id: uuid.UUID,
    operator_name: str,
) -> None:
    eq = await repo.get_equipment_by_id(db, equipment_id, for_update=True)
    if eq is None:
        raise NotFoundException("QC设备", str(equipment_id))
    # Q16 硬守卫：禁止软删除退役设备，防止释放退役编号
    if eq.status == QcEquipmentStatus.RETIRED.value:
        raise BadRequestException("退役设备历史数据永久保留且编号不可复用，禁止删除")

    eq.is_deleted = True
    eq.updated_by = operator_id
    await db.flush()

    record_audit_log(
        db,
        action="soft_delete",
        operator_id=operator_id,
        operator_name=operator_name,
        source="web",
        equipment=eq,
        summary=f"管理员软删除误录设备 {eq.equipment_code}（{eq.name}），编号已释放",
    )
    await db.flush()


async def batch_soft_delete_equipments(
    db: AsyncSession,
    *,
    equipment_ids: list[uuid.UUID],
    operator_id: uuid.UUID,
    operator_name: str,
) -> QcEquipmentBatchDeletePayload:
    unique_ids = list(dict.fromkeys(equipment_ids))
    if not unique_ids:
        raise BadRequestException("请至少选择一台需要删除的设备")

    equipments = await repo.get_equipments_by_ids(db, unique_ids, for_update=True)
    if len(equipments) != len(unique_ids):
        missing_count = len(unique_ids) - len(equipments)
        raise BadRequestException(f"有 {missing_count} 台设备不存在或已被删除，请刷新列表后重试")

    retired_codes = sorted(eq.equipment_code for eq in equipments if eq.status == QcEquipmentStatus.RETIRED.value)
    if retired_codes:
        preview = "、".join(retired_codes[:5])
        if len(retired_codes) > 5:
            preview = f"{preview} 等 {len(retired_codes)} 台"
        raise BadRequestException(
            f"选中的设备包含退役设备（{preview}），退役设备历史数据永久保留且编号不可复用，禁止删除，请取消勾选退役设备后重试"
        )

    ordered = sorted(equipments, key=lambda eq: eq.equipment_code)
    batch_id = uuid.uuid4()
    for eq in ordered:
        eq.is_deleted = True
        eq.updated_by = operator_id
    await db.flush()

    for eq in ordered:
        record_audit_log(
            db,
            action="soft_delete",
            operator_id=operator_id,
            operator_name=operator_name,
            source="web",
            equipment=eq,
            batch_id=batch_id,
            summary=f"管理员批量软删除误录设备 {eq.equipment_code}（{eq.name}），编号已释放",
        )
    await db.flush()

    deleted_codes = [eq.equipment_code for eq in ordered]
    return QcEquipmentBatchDeletePayload(
        deleted_count=len(deleted_codes),
        deleted_codes=deleted_codes,
        message=f"已软删除 {len(deleted_codes)} 台误录设备，编号已释放可复用",
    )


async def mark_calibration_scheduled(
    db: AsyncSession,
    *,
    equipment_id: uuid.UUID,
    cal_type: CalibrationType,
    planned_date: date,
    note: str | None,
    operator_id: uuid.UUID,
    operator_name: str,
    source: str = "web",
    scope: TeamEditScope | None = None,
) -> tuple[QcEquipment, list[dict[str, Any]]]:
    """标记「已安排校准」并填计划时间（Web 与飞书卡片共用核心逻辑，带行锁与审计）."""
    today = today_shanghai()
    if planned_date < today:
        raise BadRequestException(f"计划校准日期不能早于今日（{today.isoformat()}）")

    eq = await repo.get_equipment_by_id(db, equipment_id, for_update=True)
    if eq is None:
        raise NotFoundException("QC设备", str(equipment_id))
    if eq.status == QcEquipmentStatus.RETIRED.value:
        raise BadRequestException("退役设备无需安排校准")

    # ISS-27：与 compute_calibration_state / 看板 SQL 谓词同构，拦截免校与未设下次日期设备
    if cal_type == "external":
        if not eq.need_ext_calibration:
            raise BadRequestException("该设备为免外部校准状态，无需安排校准")
        if eq.next_ext_cal_date is None:
            raise BadRequestException("请先维护下次外部校准日期后再标记已安排校准")
    else:
        if not eq.need_int_calibration:
            raise BadRequestException("该设备为免内部校准状态，无需安排校准")
        if eq.next_int_cal_date is None:
            raise BadRequestException("请先维护下次内部校准日期后再标记已安排校准")

    if scope is not None:
        assert_can_edit_equipment(scope, eq)

    before = snapshot_equipment_fields(eq)
    now_utc = datetime.now(UTC)
    cleaned_note = (note or "").strip() or None

    if cal_type == "external":
        eq.ext_planned_cal_date = planned_date
        eq.ext_planned_by_id = operator_id
        eq.ext_planned_by_name = operator_name
        eq.ext_planned_at = now_utc
        eq.ext_planned_note = cleaned_note
        cal_label = "外部校准"
    else:
        eq.int_planned_cal_date = planned_date
        eq.int_planned_by_id = operator_id
        eq.int_planned_by_name = operator_name
        eq.int_planned_at = now_utc
        eq.int_planned_note = cleaned_note
        cal_label = "内部校准"

    eq.updated_by = operator_id
    await db.flush()

    changes = compute_changed_fields(before, snapshot_equipment_fields(eq))
    record_audit_log(
        db,
        action="schedule_marked",
        operator_id=operator_id,
        operator_name=operator_name,
        source=source,
        equipment=eq,
        changed_fields=changes,
        summary=f"标记{cal_label}已安排，计划日期：{planned_date.isoformat()}",
    )
    await db.flush()
    return eq, changes


async def schedule_calibration_web(
    db: AsyncSession,
    *,
    equipment_id: uuid.UUID,
    payload: QcEquipmentScheduleRequest,
    operator_id: uuid.UUID,
    operator_name: str,
    scope: TeamEditScope,
) -> QcEquipmentItem:
    from app.modules.quality.qc_equipment.service.reminder import (
        load_recipient_dept_subtree_map,
        resolve_recipients_for_equipment,
    )
    from app.platform.identity.repository import FeishuCardActionRepository

    eq_preview = await repo.get_equipment_by_id(db, equipment_id)
    if eq_preview is None:
        raise NotFoundException("QC设备", str(equipment_id))

    active_recipients = await repo.list_recipients(db, active_only=True)
    dept_subtree_map = await load_recipient_dept_subtree_map(db, active_recipients)
    can_via_ledger = scope.has_update_permission and scope.can_edit_equipment(eq_preview)
    can_via_recipient = operator_id in resolve_recipients_for_equipment(
        eq_preview,
        cal_type=payload.cal_type,
        active_recipients=active_recipients,
        dept_subtree_map=dept_subtree_map,
    )
    if not (can_via_ledger or can_via_recipient):
        raise ForbiddenException("仅本班组维护人、管理员或该方向校准提醒接收人可标记已安排校准")

    eq, _ = await mark_calibration_scheduled(
        db,
        equipment_id=equipment_id,
        cal_type=payload.cal_type,
        planned_date=payload.planned_date,
        note=payload.note,
        operator_id=operator_id,
        operator_name=operator_name,
        source="web",
        scope=None,
    )
    # 同步作废该设备该校准类型未处理的飞书卡片动作
    await FeishuCardActionRepository().supersede_qc_equipment_pending_actions(
        db,
        equipment_id=str(eq.id),
        cal_type=payload.cal_type,
        summary=f"已由 {operator_name} 在系统标记已安排校准（{payload.planned_date.isoformat()}）",
    )
    await db.refresh(eq)
    settings = await load_qc_equipment_settings(db)
    return to_equipment_item(eq, settings=settings, scope=scope, today=today_shanghai())


async def record_calibration_completion_web(
    db: AsyncSession,
    *,
    equipment_id: uuid.UUID,
    payload: QcEquipmentCalibrationRecordRequest,
    operator_id: uuid.UUID,
    operator_name: str,
    scope: TeamEditScope,
) -> QcEquipmentItem:
    """ISS-18 选项 A：受限校准结果回填（允许对应 cal_type 提醒接收人跨班组仅更新校准白名单字段）."""
    from app.modules.quality.qc_equipment.service.reminder import (
        load_recipient_dept_subtree_map,
        resolve_recipients_for_equipment,
    )
    from app.platform.identity.repository import FeishuCardActionRepository

    eq = await repo.get_equipment_by_id(db, equipment_id, for_update=True)
    if eq is None:
        raise NotFoundException("QC设备", str(equipment_id))

    active_recipients = await repo.list_recipients(db, active_only=True)
    dept_subtree_map = await load_recipient_dept_subtree_map(db, active_recipients)
    can_via_ledger = scope.has_update_permission and scope.can_edit_equipment(eq)
    can_via_recipient = operator_id in resolve_recipients_for_equipment(
        eq,
        cal_type=payload.cal_type,
        active_recipients=active_recipients,
        dept_subtree_map=dept_subtree_map,
    )
    if not (can_via_ledger or can_via_recipient):
        raise ForbiddenException("仅本班组维护人、管理员或该方向校准提醒接收人可回填校准记录")

    if eq.status == QcEquipmentStatus.RETIRED.value:
        raise BadRequestException("退役设备历史档案只读，禁止更新校准记录")

    if payload.cal_type == "external" and not eq.need_ext_calibration:
        raise BadRequestException("该设备为免外部校准状态，无法回填外部校准记录")
    if payload.cal_type == "internal" and not eq.need_int_calibration:
        raise BadRequestException("该设备为免内部校准状态，无法回填内部校准记录")

    before = snapshot_equipment_fields(eq)
    provided = payload.model_dump(exclude_unset=True)
    cleared = False

    if payload.cal_type == "external":
        old_last, old_next = eq.last_ext_cal_date, eq.next_ext_cal_date
        old_plan_date, old_plan_at = eq.ext_planned_cal_date, eq.ext_planned_at
        if "last_cal_date" in provided:
            eq.last_ext_cal_date = payload.last_cal_date
        if "next_cal_date" in provided:
            eq.next_ext_cal_date = payload.next_cal_date
        if "cal_agency" in provided:
            eq.ext_cal_agency = (payload.cal_agency or "").strip() or None
        if "cal_basis" in provided:
            eq.ext_cal_basis = (payload.cal_basis or "").strip() or None
        if "cal_params" in provided:
            eq.ext_cal_params = (payload.cal_params or "").strip() or None

        # ISS-26：受限回填提供非空上次校准日期且未提供非空下次日期（或原下次日期过期）时自动按周期推算
        if "last_cal_date" in provided and eq.last_ext_cal_date is not None and eq.ext_cal_cycle_months:
            should_auto_next = ("next_cal_date" in provided and payload.next_cal_date is None) or (
                "next_cal_date" not in provided
                and eq.last_ext_cal_date != old_last
                and (old_next is None or old_next <= eq.last_ext_cal_date)
            )
            if should_auto_next:
                eq.next_ext_cal_date = add_months(eq.last_ext_cal_date, eq.ext_cal_cycle_months)

        cleared = should_clear_planned(
            old_last=old_last,
            new_last=eq.last_ext_cal_date,
            old_next=old_next,
            new_next=eq.next_ext_cal_date,
            old_planned_date=old_plan_date,
            old_planned_at=old_plan_at,
        )
        if cleared:
            eq.ext_planned_cal_date = None
            eq.ext_planned_by_id = None
            eq.ext_planned_by_name = None
            eq.ext_planned_at = None
            eq.ext_planned_note = None
    else:
        old_last, old_next = eq.last_int_cal_date, eq.next_int_cal_date
        old_plan_date, old_plan_at = eq.int_planned_cal_date, eq.int_planned_at
        if "last_cal_date" in provided:
            eq.last_int_cal_date = payload.last_cal_date
        if "next_cal_date" in provided:
            eq.next_int_cal_date = payload.next_cal_date
        if "cal_basis" in provided:
            eq.int_cal_basis = (payload.cal_basis or "").strip() or None
        if "cal_params" in provided:
            eq.int_cal_params = (payload.cal_params or "").strip() or None

        # ISS-26：受限回填内校自动推算下次日期
        if "last_cal_date" in provided and eq.last_int_cal_date is not None and eq.int_cal_cycle_months:
            should_auto_next = ("next_cal_date" in provided and payload.next_cal_date is None) or (
                "next_cal_date" not in provided
                and eq.last_int_cal_date != old_last
                and (old_next is None or old_next <= eq.last_int_cal_date)
            )
            if should_auto_next:
                eq.next_int_cal_date = add_months(eq.last_int_cal_date, eq.int_cal_cycle_months)

        cleared = should_clear_planned(
            old_last=old_last,
            new_last=eq.last_int_cal_date,
            old_next=old_next,
            new_next=eq.next_int_cal_date,
            old_planned_date=old_plan_date,
            old_planned_at=old_plan_at,
        )
        if cleared:
            eq.int_planned_cal_date = None
            eq.int_planned_by_id = None
            eq.int_planned_by_name = None
            eq.int_planned_at = None
            eq.int_planned_note = None

    eq.updated_by = operator_id
    await db.flush()

    cal_label = "外部校准" if payload.cal_type == "external" else "内部校准"
    if cleared:
        await FeishuCardActionRepository().supersede_qc_equipment_pending_actions(
            db,
            equipment_id=str(eq.id),
            cal_type=payload.cal_type,
            summary=f"已由 {operator_name} 回填{cal_label}完成时间，本轮校准已闭环",
        )

    changes = compute_changed_fields(before, snapshot_equipment_fields(eq))
    if changes:
        suffix = f"（{cal_label}计划已自动闭环清零）" if cleared else ""
        record_audit_log(
            db,
            action="calibration_update",
            operator_id=operator_id,
            operator_name=operator_name,
            source="web",
            equipment=eq,
            changed_fields=changes,
            summary=f"回填设备 {eq.equipment_code} {cal_label}记录{suffix}",
        )
        await db.flush()

    settings = await load_qc_equipment_settings(db)
    warnings: list[str] = []
    if payload.cal_type == "external":
        if w := check_cycle_deviation_warning(
            label="外部校准",
            last_date=eq.last_ext_cal_date,
            next_date=eq.next_ext_cal_date,
            cycle_months=eq.ext_cal_cycle_months,
            warn_days=settings.cycle_deviation_warn_days,
        ):
            warnings.append(w)
    else:
        if w := check_cycle_deviation_warning(
            label="内部校准",
            last_date=eq.last_int_cal_date,
            next_date=eq.next_int_cal_date,
            cycle_months=eq.int_cal_cycle_months,
            warn_days=settings.cycle_deviation_warn_days,
        ):
            warnings.append(w)

    await db.refresh(eq)
    return to_equipment_item(eq, settings=settings, scope=scope, today=today_shanghai(), warnings=warnings)
