"""成套上传：忽略列与手填标准。

验证三条规则：
1. 标「不导入」的列不建项目、不占标准表项目
2. 手填标准的列被标为 manual_limit，且三层文本回填
3. 未处理的列才算 pending（待确认）
"""

from __future__ import annotations

from types import SimpleNamespace

from app.modules.quality.qc_report.service.standard_manage import build_bundle_mappings

STANDARD_NAMES = ["鉴别（1）", "鉴别（2）"]


def _item(no: int, name: str, matched: str | None, source: str | None, unit: str | None = None):
    return SimpleNamespace(
        item_no=no,
        item_name=name,
        matched_column=matched,
        match_source=source,
        unit=unit,
        legal_text=None,
        internal_text=None,
        sigma_text=None,
    )


def test_ignored_column_has_no_standard_item() -> None:
    """忽略的列不承载任何标准表项目，不会被当成已配对。"""
    rows = build_bundle_mappings(
        [_item(1, "接收人", None, "pending"), _item(2, "红外光谱", "鉴别（2）", "saved")],
        STANDARD_NAMES,
        set(),
        ignored_letters={"A"},
        manual_limit_letters=set(),
    )

    assert rows[0].source == "ignored"
    assert rows[0].standard_item_name is None
    assert rows[1].source == "history"


def test_manual_limit_column_is_marked() -> None:
    """标准表没有这一项、由人补标准的列标为 manual_limit。"""
    rows = build_bundle_mappings(
        [_item(3, "粒度", None, "pending", unit="%")],
        STANDARD_NAMES,
        set(),
        ignored_letters=set(),
        manual_limit_letters={"C"},
    )

    assert rows[0].source == "manual_limit"
    assert rows[0].unit == "%"


def test_unhandled_column_stays_pending() -> None:
    """既没指定、没忽略、也没手填的列仍是未处理。"""
    rows = build_bundle_mappings(
        [_item(4, "未知列", None, "pending")],
        STANDARD_NAMES,
        set(),
        ignored_letters=set(),
        manual_limit_letters=set(),
    )

    assert rows[0].source == "unmatched"
    assert rows[0].candidates == STANDARD_NAMES
