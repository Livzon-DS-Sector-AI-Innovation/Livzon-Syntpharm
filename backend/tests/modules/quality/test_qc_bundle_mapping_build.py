"""对应关系转换：配对来源标记与未配上的判定。

`build_bundle_mappings` 是纯函数，直接验证「配没配上」与「来源标签」两个关键判断，
避免把已配对的列误标成未匹配（会导致界面全红且永远无法提交）。
"""

from __future__ import annotations

from types import SimpleNamespace

from app.modules.quality.qc_report.service.standard_manage import build_bundle_mappings

STANDARD_NAMES = ["鉴别（1）", "鉴别（2）", "酸碱度"]


def _item(no: int, name: str, matched: str | None, source: str | None) -> SimpleNamespace:
    return SimpleNamespace(
        item_no=no,
        item_name=name,
        matched_column=matched,
        match_source=source,
        legal_text=None,
        internal_text=None,
        sigma_text=None,
    )


def test_matched_column_means_paired() -> None:
    """有 matched_column 就是配上了，不能因为 match_kind 是 same/diff 就判成未匹配。"""
    rows = build_bundle_mappings(
        [
            _item(1, "红外光谱", "鉴别（2）", "saved"),
            _item(2, "pH值", "酸碱度", "exact"),
        ],
        STANDARD_NAMES,
        set(),
    )

    assert [row.source for row in rows] == ["history", "exact"]
    assert [row.standard_item_name for row in rows] == ["鉴别（2）", "酸碱度"]
    assert all(row.standard_item_name is not None for row in rows)


def test_contain_match_carries_warning() -> None:
    """包含匹配最容易撞相邻项目，必须带提示让人核对。"""
    rows = build_bundle_mappings([_item(3, "溶液颜色-比较", "溶液颜色", "contain")], STANDARD_NAMES, set())

    assert rows[0].source == "contain"
    assert rows[0].warning is not None
    assert "核对" in rows[0].warning


def test_unmatched_column_has_no_standard_item() -> None:
    """没配上的列 standard_item_name 为空，候选给全部标准表项目。"""
    rows = build_bundle_mappings([_item(4, "备注", None, "pending")], STANDARD_NAMES, set())

    assert rows[0].source == "unmatched"
    assert rows[0].standard_item_name is None
    assert rows[0].candidates == STANDARD_NAMES


def test_manual_mapping_is_labelled() -> None:
    """本次人工指定过的列标为 manual，便于界面区分。"""
    rows = build_bundle_mappings([_item(5, "红外光谱", "鉴别（1）", "exact")], STANDARD_NAMES, {"E"})

    assert rows[0].source == "manual"
