"""Maintenance config repository — backed by `equipment.module_settings`."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.equipment.settings_model import EquipmentModuleSetting

_PREFIX = "MAINT_CONFIG_"


def _storage_key(config_key: str) -> str:
    return config_key if config_key.startswith(_PREFIX) else f"{_PREFIX}{config_key}"


async def get_configs(db: AsyncSession, keys: list[str]) -> dict[str, str]:
    storage_keys = [_storage_key(k) for k in keys]
    result = await db.execute(
        select(EquipmentModuleSetting).where(
            EquipmentModuleSetting.key.in_(storage_keys),
            EquipmentModuleSetting.is_deleted.is_(False),
        )
    )
    rows = result.scalars().all()
    return {r.key.removeprefix(_PREFIX): r.value for r in rows}


async def upsert_configs(db: AsyncSession, data: dict[str, str]) -> None:
    for key, value in data.items():
        skey = _storage_key(key)
        result = await db.execute(
            select(EquipmentModuleSetting).where(
                EquipmentModuleSetting.key == skey,
                EquipmentModuleSetting.is_deleted.is_(False),
            )
        )
        row = result.scalar_one_or_none()
        if row is not None:
            row.value = value
        else:
            db.add(
                EquipmentModuleSetting(
                    key=skey,
                    value=value,
                    value_type="string",
                    label=f"维保配置 · {key}",
                    group_name="维保运行参数",
                    description=f"设备维保配置：{key}",
                )
            )
    await db.flush()
