"""从工艺描述抽取投料量：语序、相邻性与误判防护。"""

from __future__ import annotations

from typing import cast

from app.modules.research.safety_assessment.models import SaMaterial
from app.modules.research.safety_assessment.service import process_quantities as pq


class _Material:
    def __init__(self, name: str, role: str = "reactant", mass=None, equivalents=None):
        import uuid

        self.id = uuid.uuid4()
        self.name = name
        self.role = role
        self.mass = mass
        self.equivalents = equivalents


def _material(
    name: str, role: str = "reactant", mass: float | None = None, equivalents: float | None = None
) -> SaMaterial:
    """构造轻量物料替身；测试只用到 name/role/mass/equivalents 四个属性。"""
    return cast(SaMaterial, _Material(name, role, mass, equivalents))


def test_mass_after_name() -> None:
    text = "加入甲醇158.40 g（5 V）；加入钨酸钠1.01 g（0.011当量）"
    props = pq.extract_quantities(text, [_material("甲醇", "solvent"), _material("钨酸钠", "catalyst")])

    by_name = {p.name: p for p in props}
    assert by_name["甲醇"].mass == 158.4
    assert by_name["钨酸钠"].mass == 1.01
    assert by_name["钨酸钠"].equivalents == 0.011


def test_mass_before_name() -> None:
    """「配制22.08 g碳酸钾（0.89当量）」是数量在前的写法。"""
    text = "配制22.08 g碳酸钾（0.89当量），备用"

    props = pq.extract_quantities(text, [_material("碳酸钾", "reagent")])

    assert props[0].mass == 22.08
    assert props[0].equivalents == 0.89


def test_volume_with_mass_in_parens() -> None:
    """甲醇336 mL（265 g，11.7 V）：体积不是质量，质量在括号里。"""
    text = "加入甲醇336 mL（265 g，11.7 V）"

    props = pq.extract_quantities(text, [_material("甲醇", "solvent")])

    assert props[0].mass == 265.0
    assert props[0].volume == "336 mL"


def test_volume_only_gives_no_mass() -> None:
    text = "加入水224 mL（7.8 V）"

    props = pq.extract_quantities(text, [_material("水", "solvent")])

    assert props[0].mass is None
    assert props[0].volume == "224 mL"


def test_equivalent_not_taken_from_neighbour() -> None:
    """「亚硫酸钠水溶液(0.6当量)」里的 0.6 不该算到「水」头上。"""
    text = "配制10%亚硫酸钠水溶液(0.6当量)"

    props = pq.extract_quantities(text, [_material("水", "solvent")])

    water = [p for p in props if p.name == "水"]
    assert all(p.equivalents is None for p in water)


def test_water_does_not_match_inside_ethanol() -> None:
    """「无水乙醇」里的「水」不能被当成水。"""
    text = "加入无水乙醇63.67 g（2.8 V）"

    props = pq.extract_quantities(text, [_material("水", "solvent"), _material("无水乙醇", "solvent")])

    names = [p.name for p in props]
    assert "水" not in names
    assert "无水乙醇" in names


def test_no_description_returns_empty() -> None:
    assert pq.extract_quantities(None, [_material("甲醇")]) == []
    assert pq.extract_quantities("", [_material("甲醇")]) == []


def test_material_without_mention_is_skipped() -> None:
    text = "加入甲醇158.40 g"

    props = pq.extract_quantities(text, [_material("甲醇"), _material("活性炭")])

    assert [p.name for p in props] == ["甲醇"]


def test_kg_converted_to_grams() -> None:
    text = "加入甲醇1.5 kg"

    props = pq.extract_quantities(text, [_material("甲醇")])

    assert props[0].mass == 1500.0
