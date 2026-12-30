"""ALCOA+ 永久业务审计日志工具（只增不改，强一致随业务事务写入）."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qc_equipment.models import QcEquipment, QcEquipmentAuditLog

AUDITED_FIELD_LABELS: dict[str, str] = {
    "equipment_code": "设备编号",
    "name": "设备名称",
    "manufacturer": "生产厂家",
    "model_spec": "规格型号",
    "serial_no": "出厂编号/序列号",
    "asset_no": "固定资产编号",
    "commissioning_date": "启用日期",
    "team_name": "归属班组",
    "location_name": "存放位置",
    "owner_name": "QC设备负责人",
    "status": "设备状态",
    "remarks": "备注",
    "need_ext_calibration": "是否需要外部校准",
    "is_ext_physical_send": "是否实物送外校准",
    "ext_cal_cycle_months": "外部校准周期(月)",
    "last_ext_cal_date": "上次外部校准时间",
    "next_ext_cal_date": "下次外部校准时间",
    "ext_cal_agency": "外部校准机构",
    "ext_cal_basis": "外部校准依据",
    "ext_cal_params": "外部校准参数",
    "ext_planned_cal_date": "外部计划校准日期",
    "ext_planned_note": "外部计划备注",
    "need_int_calibration": "是否需要内部校准",
    "int_cal_cycle_months": "内部校准周期(月)",
    "last_int_cal_date": "上次内部校准时间",
    "next_int_cal_date": "下次内部校准时间",
    "int_cal_basis": "内部校准依据",
    "int_cal_params": "内部校准参数",
    "int_planned_cal_date": "内部计划校准日期",
    "int_planned_note": "内部计划备注",
}

STATUS_LABELS: dict[str, str] = {
    "normal": "正常",
    "running": "运行",
    "maintenance": "维修",
    "retired": "退役",
    "other": "其他",
}


def _format_audit_value(field: str, value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return "是" if value else "否"
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if field == "status":
        return STATUS_LABELS.get(str(value), str(value))
    return str(value)


_AUDITED_REF_ID_SPECS: tuple[tuple[str, str, str], ...] = (
    ("team_dept_id", "team_name", "归属班组档案关联"),
    ("location_id", "location_name", "存放位置档案关联"),
    ("owner_user_id", "owner_name", "QC设备负责人档案关联"),
)


def snapshot_equipment_fields(eq: QcEquipment) -> dict[str, Any]:
    snap = {field: getattr(eq, field) for field in AUDITED_FIELD_LABELS}
    for id_field, _name_field, _label in _AUDITED_REF_ID_SPECS:
        snap[id_field] = getattr(eq, id_field)
    return snap


def compute_changed_fields(before: dict[str, Any], after: dict[str, Any]) -> list[dict[str, Any]]:
    changes: list[dict[str, Any]] = []
    for field, label in AUDITED_FIELD_LABELS.items():
        old_val = before.get(field)
        new_val = after.get(field)
        if old_val != new_val:
            changes.append(
                {
                    "field": field,
                    "label": label,
                    "old": _format_audit_value(field, old_val),
                    "new": _format_audit_value(field, new_val),
                }
            )
    # ISS-29(4)：文本快照未变但系统档案关联 ID 变化时，记录可读中文变更（不暴露裸 UUID）
    for id_field, name_field, label in _AUDITED_REF_ID_SPECS:
        if before.get(name_field) == after.get(name_field) and before.get(id_field) != after.get(id_field):
            old_name = before.get(name_field) or "未命名"
            new_name = after.get(name_field) or "未命名"
            old_text = "未关联系统档案" if before.get(id_field) is None else f"已关联原档案（{old_name}）"
            new_text = "已解除系统档案关联" if after.get(id_field) is None else f"已关联系统档案（{new_name}）"
            changes.append(
                {
                    "field": id_field,
                    "label": label,
                    "old": old_text,
                    "new": new_text,
                }
            )
    return changes


def record_audit_log(
    db: AsyncSession,
    *,
    action: str,
    operator_id: uuid.UUID | None,
    operator_name: str,
    source: str = "web",
    equipment: QcEquipment | None = None,
    equipment_id: uuid.UUID | None = None,
    equipment_code: str | None = None,
    equipment_name: str | None = None,
    changed_fields: list[dict[str, Any]] | None = None,
    summary: str | None = None,
    batch_id: uuid.UUID | None = None,
) -> QcEquipmentAuditLog:
    """将 ALCOA+ 永久审计记录挂入当前事务（只增不改）."""
    entry = QcEquipmentAuditLog(
        equipment_id=equipment.id if equipment is not None else equipment_id,
        equipment_code=equipment.equipment_code if equipment is not None else equipment_code,
        equipment_name=equipment.name if equipment is not None else equipment_name,
        action=action,
        operator_id=operator_id,
        operator_name=operator_name or "系统",
        source=source,
        changed_fields=changed_fields,
        summary=summary,
        batch_id=batch_id,
    )
    db.add(entry)
    return entry
