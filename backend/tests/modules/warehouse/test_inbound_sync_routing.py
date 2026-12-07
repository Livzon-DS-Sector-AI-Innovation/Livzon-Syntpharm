"""飞书 → 入库：字段映射、槽车分流与车间归属（不依赖数据库）。"""

from __future__ import annotations

from datetime import date

from app.modules.warehouse.inbound_config import (
    DEFAULT_TANKER_FIELD_MAPPING,
    InboundSyncConfig,
)
from app.modules.warehouse.inbound_sync import (
    build_record_values,
    needs_tanker_migration,
    resolve_record_kind,
    resolve_workshop_code,
)
from app.modules.warehouse.models import RawMaterialInboundRecord, TankerInboundRecord, TankerMaterialRule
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


def test_default_mapping_matches_feishu_inbound_table() -> None:
    """默认映射按飞书「原料入库管理」表字段，批号/所属/质量状态/日期/操作人都要落地。"""
    fields = {
        "批号": [{"text": "250319003", "type": "text"}],
        "物料名称": "7-氨基头孢烷酸（7-ACA）",
        "物料代码": {"type": 1, "value": [{"text": "A001", "type": "text"}]},
        "规格": [{"text": "25kg/箱", "type": "text"}],
        "供应商": [{"text": "焦作健康元生物制品有限公司", "type": "text"}],
        "生产商": [{"text": "焦作健康元生物制品有限公司", "type": "text"}],
        "供应商批号": [{"text": "2503099", "type": "text"}],
        "数量（kg)": 550,
        "所属": "头孢",
        "物态": "固体",
        "状态": "合格",
        "入库日期": 1742313600000,
        "生产日期": 1741795200000,
        "复验期至": 1773244800000,
        "操作人": [{"id": "ou_x", "name": "林创杰"}],
    }

    values = build_record_values(fields, InboundSyncConfig(app_token="a", table_id="t"))

    assert values["internal_batch_no"] == "250319003"
    assert values["material_code"] == "A001"
    assert values["producer_name"] == "焦作健康元生物制品有限公司"
    assert values["quantity"] == 550.0
    assert values["belongs_to"] == "头孢"
    assert values["material_attribute"] == "固体"
    assert values["quality_status"] == "合格"
    assert values["inbound_date"] == date(2025, 3, 19)
    assert values["production_date"] == date(2025, 3, 13)
    assert values["retest_date"] == date(2026, 3, 12)
    assert "expiry_date" not in values
    assert values["operator_name"] == "林创杰"


def test_tanker_rule_matches_exact_and_contains() -> None:
    rules = [_rule("30% 液甲", "contains"), _rule("二氯甲烷")]

    assert match_tanker_material("二氯甲烷", rules) is rules[1]
    assert match_tanker_material("30％液甲（槽车）", rules) is rules[0]
    assert match_tanker_material("乙醇", rules) is None


def test_tanker_source_always_routes_to_tanker_table() -> None:
    """槽车溶剂表数据源整表进槽车表，即使物料名称没有命中规则。"""
    rules = [_rule("二氯甲烷")]

    hit_tanker, hit_rule = resolve_record_kind("二氯甲烷", rules)
    miss_tanker, miss_rule = resolve_record_kind("无水乙醇", rules)
    forced_tanker, forced_rule = resolve_record_kind("无水乙醇", rules, force_tanker=True)

    assert (hit_tanker, hit_rule) == (True, "二氯甲烷")
    assert (miss_tanker, miss_rule) == (False, None)
    assert (forced_tanker, forced_rule) == (True, None)


def test_tanker_field_mapping_covers_feishu_tanker_table() -> None:
    """槽车溶剂表默认映射：无物料代码/所属/物态/状态，数量列名与入库表一致。"""
    fields = {
        "批号": "250319003",
        "物料名称": "二氯甲烷",
        "供应商批号": "SUP-2026",
        "规格": "槽车",
        "数量（kg)": 12000,
        "供应商": "某气体公司",
        "生产商": "某气体公司",
        "入库日期": 1765008000000,
        "生产日期": 1765008000000,
        "有效期至": 1796544000000,
        "复验期至": 1789008000000,
        "操作人": [{"id": "ou_x", "name": "张三"}],
    }

    values = build_record_values(
        fields,
        InboundSyncConfig(app_token="a", table_id="t", tanker_table_id="tk"),
        field_mapping=DEFAULT_TANKER_FIELD_MAPPING,
    )

    assert values["internal_batch_no"] == "250319003"
    assert values["material_name"] == "二氯甲烷"
    assert values["quantity"] == 12000.0
    assert values["spec"] == "槽车"
    assert values["inbound_date"] == date(2025, 12, 6)
    assert values["operator_name"] == "张三"
    assert "material_code" not in values
    assert "quality_status" not in values


def test_migration_only_applies_to_raw_records_from_tanker_source() -> None:
    raw = RawMaterialInboundRecord(internal_batch_no="B1", feishu_record_id="rec-1", material_name="二氯甲烷")
    tanker = TankerInboundRecord(internal_batch_no="B2", feishu_record_id="rec-2", material_name="二氯甲烷")

    assert needs_tanker_migration(raw, force_tanker=True) is True
    assert needs_tanker_migration(raw, force_tanker=False) is False
    assert needs_tanker_migration(tanker, force_tanker=True) is False


def test_tanker_config_falls_back_to_inbound_app_token() -> None:
    config = InboundSyncConfig(app_token="app-token", table_id="table-id", tanker_app_token="app-token")

    assert config.configured is True
    assert config.tanker_configured is False
    assert config.any_configured is True

    with_tanker = InboundSyncConfig(
        app_token="app-token",
        table_id="table-id",
        tanker_table_id="tanker-table",
        tanker_app_token="app-token",
    )
    assert with_tanker.tanker_configured is True
    assert with_tanker.any_configured is True


def test_workshop_code_prefers_explicit_field() -> None:
    config = _config()

    explicit = resolve_workshop_code({"material_name": "阿莫西林", "workshop_code": "WS-99"}, config)
    mapped = resolve_workshop_code({"material_name": "阿莫西林"}, config)
    missing = resolve_workshop_code({"material_name": "未知物料"}, config)

    assert explicit == "WS-99"
    assert mapped == "WS-01"
    assert missing is None
