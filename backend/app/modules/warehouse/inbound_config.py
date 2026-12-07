"""原料入库自动化的运行时配置读取。

所有路径、列映射、同步模式都来自 ``core.module_settings``（module = ``warehouse``），
模块代码里不出现任何硬编码路径或共享盘凭据。

配置项一览：
- ``WAREHOUSE_EXCEL_BACKEND``：``local``（本地挂载，默认）/``smb``
- ``WAREHOUSE_EXCEL_PATH``：请验表完整路径（本地绝对路径或 SMB UNC 路径）
- ``WAREHOUSE_EXCEL_SHEET``：工作表名，默认 ``请验表``
- ``WAREHOUSE_EXCEL_HEADER_ROW``：表头行号，默认 1
- ``WAREHOUSE_EXCEL_ROW_START``：数据起始行号，默认 2
- ``WAREHOUSE_EXCEL_COLUMN_MAPPING``：业务字段 → 列字母的 JSON 对象
- ``WAREHOUSE_EXCEL_PROTECTED_COLUMNS``：禁止写入的列字母 JSON 数组
- ``WAREHOUSE_EXCEL_BACKUP_DIR``：写前备份目录
- ``WAREHOUSE_EXCEL_ROW_KEY_COLUMN``：行唯一键所在列（用于幂等定位）
- ``WAREHOUSE_EXCEL_SYNC_MODE``：``platform``（默认，由智合写飞书）/``external``（外部工具写，智合只监控）
- ``WAREHOUSE_INBOUND_APP_TOKEN`` / ``WAREHOUSE_INBOUND_TABLE_ID``：入库多维表
- ``WAREHOUSE_INBOUND_FIELD_MAPPING``：业务字段 → 飞书字段名的 JSON 对象
- ``WAREHOUSE_INBOUND_WORKSHOP_MAPPING``：物料名称 → 车间编码的 JSON 对象
- ``WAREHOUSE_INBOUND_QUANTITY_UNIT``：多维表无单位列时的默认单位，默认 ``kg``
- ``WAREHOUSE_TANKER_TABLE_ID``：槽车溶剂多维表 Table ID（留空则不同步槽车源）
- ``WAREHOUSE_TANKER_APP_TOKEN``：槽车溶剂多维表 App Token（留空复用入库表 App Token）
- ``WAREHOUSE_TANKER_FIELD_MAPPING``：槽车溶剂表业务字段 → 飞书字段名的 JSON 对象

槽车溶剂表是独立的第二数据源，整表写入 ``tanker_inbound_records``，不再按物料规则分流；
物料规则只负责把「入库表」里的槽车物料分流出来。
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from typing import Any

from app.shared.config_reader import get_module_setting, get_module_setting_int

logger = logging.getLogger(__name__)

MODULE = "warehouse"

EXCEL_BACKEND_LOCAL = "local"
EXCEL_BACKEND_SMB = "smb"
EXCEL_SYNC_MODE_PLATFORM = "platform"
EXCEL_SYNC_MODE_EXTERNAL = "external"

DEFAULT_SHEET_NAME = "请验表"
DEFAULT_COLUMN_MAPPING: dict[str, str] = {
    "material_name": "B",
    "supplier_batch_no": "C",
    "quantity": "D",
    "unit": "E",
    "supplier_name": "F",
    "spec": "G",
    "inbound_date": "H",
}
#: 与飞书「原料入库管理」多维表字段一一对应（字段名含全角括号，勿随手改）
DEFAULT_FIELD_MAPPING: dict[str, str] = {
    "internal_batch_no": "批号",
    "material_name": "物料名称",
    "material_code": "物料代码",
    "spec": "规格",
    "supplier_name": "供应商",
    "producer_name": "生产商",
    "supplier_batch_no": "供应商批号",
    "quantity": "数量（kg)",
    "batch_balance": "批结存量",
    "unit": "单位",
    "warehouse_location": "库位",
    "material_attribute": "物态",
    "belongs_to": "所属",
    "quality_status": "状态",
    "inbound_date": "入库日期",
    "production_date": "生产日期",
    "expiry_date": "有效期至",
    "retest_date": "复验期至",
    "operator_name": "操作人",
    "workshop_code": "车间",
    "vehicle_no": "车牌号",
    "tank_no": "罐号",
    "gross_weight": "毛重",
    "tare_weight": "皮重",
    "net_weight": "净重",
}

#: 槽车溶剂表字段（飞书表无 物料代码/所属/物态/状态/批结存量，数量列名与入库表一致）
DEFAULT_TANKER_FIELD_MAPPING: dict[str, str] = {
    "internal_batch_no": "批号",
    "material_name": "物料名称",
    "supplier_batch_no": "供应商批号",
    "spec": "规格",
    "quantity": "数量（kg)",
    "supplier_name": "供应商",
    "producer_name": "生产商",
    "inbound_date": "入库日期",
    "production_date": "生产日期",
    "expiry_date": "有效期至",
    "retest_date": "复验期至",
    "operator_name": "操作人",
}

#: 多维表没有单位列时（如「数量（kg)」），统一按此单位落库
DEFAULT_QUANTITY_UNIT = "kg"

#: Excel 写入字段与业务字段同名，便于确认页直接复用
EXCEL_WRITABLE_FIELDS = (
    "material_name",
    "supplier_batch_no",
    "quantity",
    "unit",
    "supplier_name",
    "spec",
    "inbound_date",
)


def _load_json_object(raw: str, *, key: str, default: dict[str, Any]) -> dict[str, Any]:
    if not raw.strip():
        return dict(default)
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        logger.warning("invalid json setting, fallback to default", extra={"biz_module": MODULE, "setting_key": key})
        return dict(default)
    if not isinstance(parsed, dict):
        logger.warning(
            "setting is not a json object, fallback to default",
            extra={"biz_module": MODULE, "setting_key": key},
        )
        return dict(default)
    return {str(k): v for k, v in parsed.items()}


def _load_json_string_list(raw: str, *, key: str) -> list[str]:
    if not raw.strip():
        return []
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        logger.warning("invalid json setting, fallback to empty", extra={"biz_module": MODULE, "setting_key": key})
        return []
    if not isinstance(parsed, list):
        return []
    return [str(item).strip().upper() for item in parsed if str(item).strip()]


@dataclass(frozen=True)
class ExcelConfig:
    """请验表读写配置。"""

    backend: str = EXCEL_BACKEND_LOCAL
    path: str = ""
    sheet_name: str = DEFAULT_SHEET_NAME
    header_row: int = 1
    row_start: int = 2
    column_mapping: dict[str, str] = field(default_factory=lambda: dict(DEFAULT_COLUMN_MAPPING))
    protected_columns: set[str] = field(default_factory=set)
    backup_dir: str = ""
    row_key_column: str = ""
    sync_mode: str = EXCEL_SYNC_MODE_PLATFORM

    @property
    def configured(self) -> bool:
        return bool(self.path.strip())

    def column_letter(self, business_field: str) -> str | None:
        letter = self.column_mapping.get(business_field)
        return letter.strip().upper() if isinstance(letter, str) and letter.strip() else None

    def protected(self, column: str) -> bool:
        return column.strip().upper() in self.protected_columns


@dataclass(frozen=True)
class InboundSyncConfig:
    """飞书入库多维表配置（原料入库表 + 可选的槽车溶剂表第二数据源）。"""

    app_token: str = ""
    table_id: str = ""
    field_mapping: dict[str, str] = field(default_factory=lambda: dict(DEFAULT_FIELD_MAPPING))
    workshop_mapping: dict[str, str] = field(default_factory=dict)
    quantity_unit: str = DEFAULT_QUANTITY_UNIT
    tanker_table_id: str = ""
    tanker_app_token: str = ""
    tanker_field_mapping: dict[str, str] = field(default_factory=lambda: dict(DEFAULT_TANKER_FIELD_MAPPING))

    @property
    def configured(self) -> bool:
        return bool(self.app_token.strip() and self.table_id.strip())

    @property
    def tanker_configured(self) -> bool:
        return bool(self.tanker_table_id.strip() and self.tanker_app_token.strip())

    @property
    def any_configured(self) -> bool:
        return self.configured or self.tanker_configured


async def load_excel_config() -> ExcelConfig:
    backend = (await get_module_setting(MODULE, "WAREHOUSE_EXCEL_BACKEND", EXCEL_BACKEND_LOCAL)).strip().lower()
    if backend not in (EXCEL_BACKEND_LOCAL, EXCEL_BACKEND_SMB):
        logger.warning("invalid excel backend, fallback to local", extra={"biz_module": MODULE})
        backend = EXCEL_BACKEND_LOCAL

    sync_mode = (
        (await get_module_setting(MODULE, "WAREHOUSE_EXCEL_SYNC_MODE", EXCEL_SYNC_MODE_PLATFORM)).strip().lower()
    )
    if sync_mode not in (EXCEL_SYNC_MODE_PLATFORM, EXCEL_SYNC_MODE_EXTERNAL):
        logger.warning("invalid excel sync mode, fallback to platform", extra={"biz_module": MODULE})
        sync_mode = EXCEL_SYNC_MODE_PLATFORM

    header_row = await get_module_setting_int(MODULE, "WAREHOUSE_EXCEL_HEADER_ROW", 1)
    row_start = await get_module_setting_int(MODULE, "WAREHOUSE_EXCEL_ROW_START", max(header_row + 1, 2))

    mapping_raw = await get_module_setting(MODULE, "WAREHOUSE_EXCEL_COLUMN_MAPPING", "")
    protected_raw = await get_module_setting(MODULE, "WAREHOUSE_EXCEL_PROTECTED_COLUMNS", "")

    return ExcelConfig(
        backend=backend,
        path=(await get_module_setting(MODULE, "WAREHOUSE_EXCEL_PATH", "")).strip(),
        sheet_name=(await get_module_setting(MODULE, "WAREHOUSE_EXCEL_SHEET", DEFAULT_SHEET_NAME)).strip()
        or DEFAULT_SHEET_NAME,
        header_row=max(header_row, 1),
        row_start=max(row_start, 2),
        column_mapping=_load_json_object(
            mapping_raw,
            key="WAREHOUSE_EXCEL_COLUMN_MAPPING",
            default=DEFAULT_COLUMN_MAPPING,
        ),
        protected_columns=set(_load_json_string_list(protected_raw, key="WAREHOUSE_EXCEL_PROTECTED_COLUMNS")),
        backup_dir=(await get_module_setting(MODULE, "WAREHOUSE_EXCEL_BACKUP_DIR", "")).strip(),
        row_key_column=(await get_module_setting(MODULE, "WAREHOUSE_EXCEL_ROW_KEY_COLUMN", "")).strip().upper(),
        sync_mode=sync_mode,
    )


async def load_inbound_sync_config() -> InboundSyncConfig:
    field_mapping_raw = await get_module_setting(MODULE, "WAREHOUSE_INBOUND_FIELD_MAPPING", "")
    workshop_raw = await get_module_setting(MODULE, "WAREHOUSE_INBOUND_WORKSHOP_MAPPING", "")
    tanker_mapping_raw = await get_module_setting(MODULE, "WAREHOUSE_TANKER_FIELD_MAPPING", "")
    app_token = (await get_module_setting(MODULE, "WAREHOUSE_INBOUND_APP_TOKEN", "")).strip()
    # 槽车表与入库表同属一个多维表时无需重复填写 App Token
    tanker_app_token = (await get_module_setting(MODULE, "WAREHOUSE_TANKER_APP_TOKEN", "")).strip() or app_token
    return InboundSyncConfig(
        app_token=app_token,
        table_id=(await get_module_setting(MODULE, "WAREHOUSE_INBOUND_TABLE_ID", "")).strip(),
        field_mapping=_load_json_object(
            field_mapping_raw,
            key="WAREHOUSE_INBOUND_FIELD_MAPPING",
            default=DEFAULT_FIELD_MAPPING,
        ),
        workshop_mapping=_load_json_object(
            workshop_raw,
            key="WAREHOUSE_INBOUND_WORKSHOP_MAPPING",
            default={},
        ),
        quantity_unit=(
            await get_module_setting(MODULE, "WAREHOUSE_INBOUND_QUANTITY_UNIT", DEFAULT_QUANTITY_UNIT)
        ).strip()
        or DEFAULT_QUANTITY_UNIT,
        tanker_table_id=(await get_module_setting(MODULE, "WAREHOUSE_TANKER_TABLE_ID", "")).strip(),
        tanker_app_token=tanker_app_token,
        tanker_field_mapping=_load_json_object(
            tanker_mapping_raw,
            key="WAREHOUSE_TANKER_FIELD_MAPPING",
            default=DEFAULT_TANKER_FIELD_MAPPING,
        ),
    )
