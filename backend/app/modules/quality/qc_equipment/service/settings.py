"""QC 设备台账运行时配置读取（归属 quality.module_settings，带安全默认值兜底）."""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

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


@dataclass(frozen=True)
class QcEquipmentSettings:
    ext_remind_days: int = 30
    ext_physical_remind_days: int = 60
    int_remind_days: int = 30
    reminder_enabled: bool = True
    daily_remind_time: str = "09:00"
    overdue_repeat_freq: str = "weekly_mon"
    cycle_deviation_warn_days: int = 15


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
