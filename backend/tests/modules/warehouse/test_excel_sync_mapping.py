"""Excel → 飞书：字段转换与幂等键计算（不调用飞书 API）。"""

from __future__ import annotations

from datetime import date

from app.modules.warehouse.excel_sync import _build_feishu_fields, _existing_key, _row_key
from app.modules.warehouse.inbound_config import InboundSyncConfig


def _config() -> InboundSyncConfig:
    return InboundSyncConfig(
        app_token="app-token",
        table_id="table-id",
        field_mapping={
            "material_name": "物料名称",
            "supplier_batch_no": "供应商批号",
            "quantity": "数量",
            "unit": "单位",
            "inbound_date": "入库日期",
        },
        workshop_mapping={},
    )


def test_build_feishu_fields_converts_date_and_numbers() -> None:
    row = {
        "material_name": "阿莫西林",
        "supplier_batch_no": "SUP-1",
        "quantity": "12.5",
        "unit": "kg",
        "inbound_date": date(2026, 12, 7),
    }

    fields = _build_feishu_fields(row, _config())

    assert fields["物料名称"] == "阿莫西林"
    assert fields["供应商批号"] == "SUP-1"
    assert fields["数量"] == 12.5
    assert fields["单位"] == "kg"
    assert isinstance(fields["入库日期"], int)


def test_row_key_is_stable_and_falls_back_to_row_number() -> None:
    config = _config()

    assert _row_key({"material_name": "A", "supplier_batch_no": "B"}, 3) == "A|B"
    assert _row_key({"material_name": "A"}, 3) == "A"

    existing = {
        "record_id": "rec-1",
        "fields": {
            "物料名称": [{"text": "A", "type": "text"}],
            "供应商批号": "B",
        },
    }
    assert _existing_key(existing, config) == "A|B"
    assert _existing_key({"record_id": "rec-2", "fields": {}}, config) == ""
