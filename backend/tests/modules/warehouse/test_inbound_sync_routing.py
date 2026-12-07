"""飞书 → 入库：字段映射、槽车分流与车间归属（不依赖数据库）。"""

from __future__ import annotations

from datetime import date

from app.modules.warehouse.inbound_config import InboundSyncConfig
from app.modules.warehouse.inbound_sync import build_record_values, resolve_workshop_code
from app.modules.warehouse.models import TankerMaterialRule
from app.modules.warehouse.tanker_rules import match_tanker_material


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
            "workshop_code": "车间",
            "vehicle_no": "车牌号",
        },
        workshop_mapping={"阿莫西林": "WS-01"},
    )


def _rule(name: str, mode: str = "exact", aliases: list[str] | None = None) -> TankerMaterialRule:
    return TankerMaterialRule(
        material_name=name,
        match_mode=mode,
        aliases=aliases or [],
        is_active=True,
    )


def test_build_record_values_handles_rich_text_and_number() -> None:
    fields = {
        "物料名称": [{"text": "二氯甲烷", "type": "text"}],
        "供应商批号": "SUP-2026",
        "数量": "1,200.50 kg",
        "单位": "kg",
        "入库日期": 1765008000000,
        "车牌号": "粤C12345",
        "unknown": "ignored",
    }

    values = build_record_values(fields, _config())

    assert values["material_name"] == "二氯甲烷"
    assert values["supplier_batch_no"] == "SUP-2026"
    assert values["quantity"] == 1200.5
    assert values["unit"] == "kg"
    assert values["inbound_date"] == date(2025, 12, 6)
    assert values["vehicle_no"] == "粤C12345"
    assert "unknown" not in values


def test_tanker_rule_matches_exact_and_contains() -> None:
    rules = [_rule("30% 液甲", "contains"), _rule("二氯甲烷")]

    assert match_tanker_material("二氯甲烷", rules) is rules[1]
    assert match_tanker_material("30％液甲（槽车）", rules) is rules[0]
    assert match_tanker_material("乙醇", rules) is None


def test_workshop_code_prefers_explicit_field() -> None:
    config = _config()

    explicit = resolve_workshop_code({"material_name": "阿莫西林", "workshop_code": "WS-99"}, config)
    mapped = resolve_workshop_code({"material_name": "阿莫西林"}, config)
    missing = resolve_workshop_code({"material_name": "未知物料"}, config)

    assert explicit == "WS-99"
    assert mapped == "WS-01"
    assert missing is None
