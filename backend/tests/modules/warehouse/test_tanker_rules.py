"""槽车物料规则匹配与维护测试（TC-008 / TC-009 的分流判定依据）。"""

from __future__ import annotations

import uuid

import pytest

from app.core.exceptions import AppException, NotFoundException
from app.modules.warehouse.models import TankerMaterialRule
from app.modules.warehouse.schemas import TankerMaterialRuleUpsert
from app.modules.warehouse.tanker_rules import (
    TankerRuleService,
    match_tanker_material,
    normalize_material_name,
)


def _rule(
    material_name: str,
    *,
    match_mode: str = "exact",
    aliases: list[str] | None = None,
    is_active: bool = True,
) -> TankerMaterialRule:
    return TankerMaterialRule(
        material_name=material_name,
        match_mode=match_mode,
        aliases=aliases or [],
        is_active=is_active,
    )


def test_normalize_material_name_handles_full_width_and_spaces() -> None:
    assert normalize_material_name("30％ 液甲") == normalize_material_name("30%液甲")
    assert normalize_material_name("  二氯甲烷 ") == "二氯甲烷"
    assert normalize_material_name(None) == ""


def test_exact_match_hits_configured_material() -> None:
    rules = [_rule("二氯甲烷"), _rule("30% 液甲")]

    first = match_tanker_material("二氯甲烷", rules)
    assert first is not None
    assert first.material_name == "二氯甲烷"

    second = match_tanker_material("30%液甲", rules)
    assert second is not None
    assert second.material_name == "30% 液甲"


def test_exact_match_uses_aliases() -> None:
    rules = [_rule("二氯甲烷", aliases=["二氯甲烷（工业级）"])]

    matched = match_tanker_material("二氯甲烷（工业级）", rules)
    assert matched is not None
    assert matched.material_name == "二氯甲烷"


def test_inactive_rule_is_ignored() -> None:
    rules = [_rule("二氯甲烷", is_active=False)]

    assert match_tanker_material("二氯甲烷", rules) is None


def test_non_tanker_material_is_not_matched() -> None:
    rules = [_rule("二氯甲烷"), _rule("30% 液甲")]

    assert match_tanker_material("无水乙醇", rules) is None
    assert match_tanker_material("", rules) is None


def test_exact_takes_priority_over_contains() -> None:
    rules = [
        _rule("液甲", match_mode="contains"),
        _rule("30% 液甲", match_mode="exact"),
    ]

    matched = match_tanker_material("30% 液甲", rules)
    assert matched is not None
    assert matched.match_mode == "exact"


def test_contains_match_falls_back_when_no_exact_hit() -> None:
    rules = [_rule("二氯甲烷", match_mode="contains")]

    matched = match_tanker_material("工业二氯甲烷溶液", rules)
    assert matched is not None
    assert matched.material_name == "二氯甲烷"


async def test_service_crud_flow(db_session) -> None:
    service = TankerRuleService(db_session)
    material_name = f"测试槽车物料-{uuid.uuid4().hex[:6]}"

    created = await service.create_rule(
        TankerMaterialRuleUpsert(
            material_name=f"  {material_name}  ",
            match_mode="exact",
            aliases=["  ", material_name, "别名A"],
            is_active=True,
            remark="测试",
        )
    )
    assert created.material_name == material_name
    assert created.aliases == ["别名A"]

    listed = await service.list_rules()
    assert any(rule.id == created.id for rule in listed)

    with pytest.raises(AppException):
        await service.create_rule(TankerMaterialRuleUpsert(material_name=material_name))

    updated = await service.update_rule(
        created.id,
        TankerMaterialRuleUpsert(material_name=material_name, match_mode="contains", is_active=False),
    )
    assert updated.match_mode == "contains"
    assert updated.is_active is False

    deleted = await service.delete_rule(created.id)
    assert deleted.is_deleted is True
    assert deleted.is_active is False

    remaining = await service.list_rules()
    assert all(rule.id != created.id for rule in remaining)

    with pytest.raises(NotFoundException):
        await service.update_rule(created.id, TankerMaterialRuleUpsert(material_name=material_name))


async def test_service_active_only_filter(db_session) -> None:
    service = TankerRuleService(db_session)
    suffix = uuid.uuid4().hex[:6]

    active_rule = await service.create_rule(
        TankerMaterialRuleUpsert(material_name=f"启用物料-{suffix}", is_active=True)
    )
    await service.create_rule(TankerMaterialRuleUpsert(material_name=f"停用物料-{suffix}", is_active=False))

    active_rules = await service.list_rules(active_only=True)
    assert any(rule.id == active_rule.id for rule in active_rules)
    assert all(rule.material_name != f"停用物料-{suffix}" for rule in active_rules)
