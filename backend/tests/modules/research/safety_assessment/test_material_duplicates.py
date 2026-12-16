"""物料重复检测：按 CAS 分组、无 CAS 按名称、角色差异标记。"""

from __future__ import annotations

import uuid
from types import SimpleNamespace

from app.modules.research.safety_assessment.service import material_duplicates as md


def _m(name: str, cas: str | None = None, role: str = "reactant", mass=None, equivalents=None):
    return SimpleNamespace(
        id=uuid.uuid4(),
        name=name,
        cas_number=cas,
        role=role,
        mass=mass,
        equivalents=equivalents,
    )


def test_groups_same_cas() -> None:
    rows = [_m("过氧化氢", "7722-84-1"), _m("双氧水", "7722-84-1", role="reagent")]

    groups = md.find_duplicates(rows)

    assert len(groups) == 1
    assert groups[0].cas_number == "7722-84-1"
    assert len(groups[0].members) == 2
    # 角色不同 → 标记出来，提示可能不是真重复
    assert groups[0].same_role is False


def test_groups_same_name_without_cas() -> None:
    rows = [_m("活性炭"), _m("活性炭", role="catalyst")]

    groups = md.find_duplicates(rows)

    assert len(groups) == 1
    assert groups[0].cas_number is None
    assert groups[0].name == "活性炭"


def test_single_material_is_not_reported() -> None:
    rows = [_m("甲醇", "67-56-1"), _m("水", "7732-18-5")]

    assert md.find_duplicates(rows) == []


def test_distinct_codes_are_not_grouped() -> None:
    """内部代号各占一行，不该被判成重复。"""
    rows = [_m("MN-SMA DM002 B"), _m("MN-IN1 DM003 A")]

    assert md.find_duplicates(rows) == []


def test_same_cas_and_same_role_flagged_same_role() -> None:
    rows = [_m("碳酸钾", "584-08-7"), _m("碳酸钾", "584-08-7")]

    groups = md.find_duplicates(rows)

    assert groups[0].same_role is True


def test_role_label_is_chinese() -> None:
    rows = [_m("水", "7732-18-5", role="solvent"), _m("水", "7732-18-5", role="product")]

    groups = md.find_duplicates(rows)

    labels = {member["role_label"] for member in groups[0].members}
    assert labels == {"溶剂", "产物"}

