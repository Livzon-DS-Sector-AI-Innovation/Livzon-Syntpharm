"""物料名中文化：字典命中和代号排除。"""

from __future__ import annotations

from app.modules.research.safety_assessment.service import name_zh


def test_has_chinese() -> None:
    assert name_zh.has_chinese("碳酸钾")
    assert not name_zh.has_chinese("K2CO3")
    assert not name_zh.has_chinese("")
    assert not name_zh.has_chinese(None)


def test_looks_like_formula_matches_element_notation() -> None:
    assert name_zh.looks_like_formula("K2CO3")
    assert name_zh.looks_like_formula("C5H11N")
    assert name_zh.looks_like_formula("KHCO3")
    assert name_zh.looks_like_formula("KCl")


def test_looks_like_formula_rejects_chinese_and_codes() -> None:
    assert not name_zh.looks_like_formula("碳酸钾")
    assert not name_zh.looks_like_formula("MN-IN1 DM003 A")
    assert not name_zh.looks_like_formula("")


def test_common_names_cover_inorganic_salts() -> None:
    """这一批是 MN-IN2 实际遇到的分子式名，必须都能翻。"""
    expected = {
        "584-08-7": "碳酸钾",
        "7447-40-7": "氯化钾",
        "298-14-6": "碳酸氢钾",
        "110-89-4": "哌啶",
        "7732-18-5": "水",
        "67-56-1": "甲醇",
    }
    for cas, zh in expected.items():
        assert name_zh.COMMON_NAMES.get(cas) == zh


def test_common_names_have_no_duplicate_values() -> None:
    """同一个中文名不该对应两个 CAS，否则回填会张冠李戴。"""
    values = list(name_zh.COMMON_NAMES.values())
    duplicates = {v for v in values if values.count(v) > 1}
    assert not duplicates, f"重复中文名: {duplicates}"

