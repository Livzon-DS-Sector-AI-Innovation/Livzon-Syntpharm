"""QC 设备台账运行时配置读取与受控更新（归属 quality.module_settings，带枚举校验与审计留痕）."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Literal, cast

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qc_equipment.schemas import QcEquipmentSettingsPayload, QcEquipmentSettingsUpdate
from app.modules.quality.qc_equipment.service.audit import record_audit_log
from app.modules.quality.settings_model import QualityModuleSetting

ALLOWED_REMIND_DAYS: frozenset[int] = frozenset({7, 15, 30, 60, 90})
ALLOWED_REPEAT_FREQS: frozenset[str] = frozenset({"daily", "every_3_days", "weekly_mon"})

KEY_EXT_REMIND_DAYS = "QC_EQUIPMENT_EXT_REMIND_DAYS"
KEY_EXT_PHYSICAL_REMIND_DAYS = "QC_EQUIPMENT_EXT_PHYSICAL_REMIND_DAYS"
KEY_INT_REMIND_DAYS = "QC_EQUIPMENT_INT_REMIND_DAYS"
KEY_REMINDER_ENABLED = "QC_EQUIPMENT_REMINDER_ENABLED"
KEY_DAILY_REMIND_TIME = "QC_EQUIPMENT_DAILY_REMIND_TIME"
KEY_OVERDUE_REPEAT_FREQ = "QC_EQUIPMENT_OVERDUE_REPEAT_FREQ"
KEY_CYCLE_DEVIATION_WARN_DAYS = "QC_EQUIPMENT_CYCLE_DEVIATION_WARN_DAYS"

_ALL_KEYS: tuple[str, ...] = (
    KEY_EXT_REMIND_DAYS,
    KEY_EXT_PHYSICAL_REMIND_DAYS,
    KEY_INT_REMIND_DAYS,
    KEY_REMINDER_ENABLED,
    KEY_DAILY_REMIND_TIME,
    KEY_OVERDUE_REPEAT_FREQ,
    KEY_CYCLE_DEVIATION_WARN_DAYS,
)

_SETTING_META: dict[str, tuple[str, str, str]] = {
    KEY_EXT_REMIND_DAYS: ("int", "QC设备常规外校提前提醒天数", "QC设备台账"),
    KEY_EXT_PHYSICAL_REMIND_DAYS: ("int", "QC设备实物送外提前提醒天数", "QC设备台账"),
    KEY_INT_REMIND_DAYS: ("int", "QC设备内校提前提醒天数", "QC设备台账"),
    KEY_REMINDER_ENABLED: ("bool", "QC设备校准自动提醒开关", "QC设备台账"),
    KEY_DAILY_REMIND_TIME: ("string", "QC设备每日定时提醒时间", "QC设备台账"),
    KEY_OVERDUE_REPEAT_FREQ: ("string", "QC设备超期未闭环复催频次", "QC设备台账"),
    KEY_CYCLE_DEVIATION_WARN_DAYS: ("int", "QC设备周期推算偏差提示阈值(天)", "QC设备台账"),
}


@dataclass(frozen=True)
class QcEquipmentSettings:
    ext_remind_days: int = 30
    ext_physical_remind_days: int = 60
    int_remind_days: int = 30
    reminder_enabled: bool = True
    daily_remind_time: str = "09:00"
    overdue_repeat_freq: str = "weekly_mon"
    cycle_deviation_warn_days: int = 15

    def to_payload(self) -> QcEquipmentSettingsPayload:
        ext_days = cast(
            Literal[7, 15, 30, 60, 90],
            self.ext_remind_days if self.ext_remind_days in ALLOWED_REMIND_DAYS else 30,
        )
        phys_days = cast(
            Literal[7, 15, 30, 60, 90],
            self.ext_physical_remind_days if self.ext_physical_remind_days in ALLOWED_REMIND_DAYS else 60,
        )
        int_days = cast(
            Literal[7, 15, 30, 60, 90],
            self.int_remind_days if self.int_remind_days in ALLOWED_REMIND_DAYS else 30,
        )
        freq = cast(
            Literal["daily", "every_3_days", "weekly_mon"],
            self.overdue_repeat_freq if self.overdue_repeat_freq in ALLOWED_REPEAT_FREQS else "weekly_mon",
        )
        return QcEquipmentSettingsPayload(
            ext_remind_days=ext_days,
            ext_physical_remind_days=phys_days,
            int_remind_days=int_days,
            reminder_enabled=self.reminder_enabled,
            daily_remind_time=self.daily_remind_time,
            overdue_repeat_freq=freq,
            cycle_deviation_warn_days=max(1, min(90, self.cycle_deviation_warn_days)),
        )


def _parse_int(raw: str | None, default: int, *, allowed: frozenset[int] | None = None, min_val: int = 1) -> int:
    if not raw:
        return default
    try:
        val = int(raw.strip())
    except ValueError:
        return default
    if allowed is not None and val not in allowed:
        return default
    if val < min_val:
        return default
    return val


def _parse_bool(raw: str | None, default: bool) -> bool:
    if raw is None or not raw.strip():
        return default
    lowered = raw.strip().lower()
    if lowered in {"true", "1", "yes", "on"}:
        return True
    if lowered in {"false", "0", "no", "off"}:
        return False
    return default


def _parse_time_str(raw: str | None, default: str) -> str:
    if not raw:
        return default
    cleaned = raw.strip()
    parts = cleaned.split(":")
    if len(parts) != 2:
        return default
    try:
        hour = int(parts[0])
        minute = int(parts[1])
    except ValueError:
        return default
    if 0 <= hour <= 23 and 0 <= minute <= 59:
        return f"{hour:02d}:{minute:02d}"
    return default


async def load_qc_equipment_settings(db: AsyncSession) -> QcEquipmentSettings:
    """从 quality.module_settings 热读取 QC 设备提醒配置，缺键时回退至安全默认值."""
    result = await db.execute(
        select(QualityModuleSetting.key, QualityModuleSetting.value).where(
            QualityModuleSetting.key.in_(_ALL_KEYS),
            QualityModuleSetting.is_deleted.is_(False),
        )
    )
    kv = {str(k): str(v) for k, v in result.all()}

    repeat_raw = (kv.get(KEY_OVERDUE_REPEAT_FREQ) or "").strip()
    repeat_freq = repeat_raw if repeat_raw in ALLOWED_REPEAT_FREQS else "weekly_mon"

    return QcEquipmentSettings(
        ext_remind_days=_parse_int(kv.get(KEY_EXT_REMIND_DAYS), 30, allowed=ALLOWED_REMIND_DAYS),
        ext_physical_remind_days=_parse_int(kv.get(KEY_EXT_PHYSICAL_REMIND_DAYS), 60, allowed=ALLOWED_REMIND_DAYS),
        int_remind_days=_parse_int(kv.get(KEY_INT_REMIND_DAYS), 30, allowed=ALLOWED_REMIND_DAYS),
        reminder_enabled=_parse_bool(kv.get(KEY_REMINDER_ENABLED), True),
        daily_remind_time=_parse_time_str(kv.get(KEY_DAILY_REMIND_TIME), "09:00"),
        overdue_repeat_freq=repeat_freq,
        cycle_deviation_warn_days=_parse_int(kv.get(KEY_CYCLE_DEVIATION_WARN_DAYS), 15, min_val=1),
    )


async def update_qc_equipment_settings(
    db: AsyncSession,
    *,
    payload: QcEquipmentSettingsUpdate,
    operator_id: uuid.UUID,
    operator_name: str,
) -> QcEquipmentSettingsPayload:
    """受控更新 QC 设备提醒规则（复用 quality.module_settings 含软删行复活 + ALCOA+ 审计留痕）."""
    before = await load_qc_equipment_settings(db)

    desired: dict[str, str] = {
        KEY_EXT_REMIND_DAYS: str(payload.ext_remind_days),
        KEY_EXT_PHYSICAL_REMIND_DAYS: str(payload.ext_physical_remind_days),
        KEY_INT_REMIND_DAYS: str(payload.int_remind_days),
        KEY_REMINDER_ENABLED: "true" if payload.reminder_enabled else "false",
        KEY_DAILY_REMIND_TIME: payload.daily_remind_time,
        KEY_OVERDUE_REPEAT_FREQ: payload.overdue_repeat_freq,
        KEY_CYCLE_DEVIATION_WARN_DAYS: str(payload.cycle_deviation_warn_days),
    }

    # 按 key 查含软删行，存在则复活更新防止 unique 冲突
    res = await db.execute(select(QualityModuleSetting).where(QualityModuleSetting.key.in_(_ALL_KEYS)))
    existing_map: dict[str, QualityModuleSetting] = {row.key: row for row in res.scalars().all()}

    for key, val_str in desired.items():
        value_type, label, group_name = _SETTING_META[key]
        row = existing_map.get(key)
        if row is not None:
            row.value = val_str
            row.is_deleted = False
            row.updated_by = operator_id
            if not row.label:
                row.label = label
            if not row.group_name:
                row.group_name = group_name
        else:
            db.add(
                QualityModuleSetting(
                    key=key,
                    value=val_str,
                    value_type=value_type,
                    label=label,
                    group_name=group_name,
                    is_secret=False,
                    created_by=operator_id,
                    updated_by=operator_id,
                )
            )
    await db.flush()

    before_map = {
        "ext_remind_days": (str(before.ext_remind_days), "常规外校提前提醒天数"),
        "ext_physical_remind_days": (str(before.ext_physical_remind_days), "实物送外提前提醒天数"),
        "int_remind_days": (str(before.int_remind_days), "内校提前提醒天数"),
        "reminder_enabled": ("是" if before.reminder_enabled else "否", "自动提醒开关"),
        "daily_remind_time": (before.daily_remind_time, "每日定时提醒时间"),
        "overdue_repeat_freq": (before.overdue_repeat_freq, "超期复催频次"),
        "cycle_deviation_warn_days": (str(before.cycle_deviation_warn_days), "周期偏差提示阈值(天)"),
    }
    after_vals = {
        "ext_remind_days": str(payload.ext_remind_days),
        "ext_physical_remind_days": str(payload.ext_physical_remind_days),
        "int_remind_days": str(payload.int_remind_days),
        "reminder_enabled": "是" if payload.reminder_enabled else "否",
        "daily_remind_time": payload.daily_remind_time,
        "overdue_repeat_freq": payload.overdue_repeat_freq,
        "cycle_deviation_warn_days": str(payload.cycle_deviation_warn_days),
    }
    changes: list[dict[str, str | None]] = []
    for field_name, (old_v, field_label) in before_map.items():
        new_v = after_vals[field_name]
        if old_v != new_v:
            changes.append({"field": field_name, "label": field_label, "old": old_v, "new": new_v})

    if changes:
        record_audit_log(
            db,
            action="settings_updated",
            operator_id=operator_id,
            operator_name=operator_name,
            source="web",
            changed_fields=changes,
            summary=f"更新 QC 设备校准提醒规则（变更 {len(changes)} 项配置）",
        )
        await db.flush()

    updated = await load_qc_equipment_settings(db)
    return updated.to_payload()
