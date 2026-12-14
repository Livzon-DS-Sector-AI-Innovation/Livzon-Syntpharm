"""严格前缀配对与「一个标准项对多列」。

业务规则：
- 列名以标准表项目名开头才自动配对
- 一个项目可以同时配上多个前缀命中的列（可见异物 → 初检/复检/总数）
- 项目名出现在中间或结尾不自动配，留待人工指认
- 项目名存在包含关系时，长名优先占列（含量均匀度先于含量）
- 一列只能归一个项目
"""

from __future__ import annotations

from app.modules.quality.qc_report.service.bridge import bridge_items
from app.modules.quality.qc_report.service.xlsx_parser import ColumnHeader


def _col(index: int, name: str) -> ColumnHeader:
    return ColumnHeader(index=index, letter=chr(64 + index), name=name, raw_name=name)


def test_prefix_matches_multiple_columns() -> None:
    """可见异物 同时配上三个前缀命中的列。"""
    columns = [_col(1, "可见异物-初检"), _col(2, "可见异物-复检"), _col(3, "可见异物-总数")]

    result = bridge_items(["可见异物"], columns, {})

    matched = [match for match in result.auto if match.item_name == "可见异物"]
    assert {match.column_name for match in matched} == {"可见异物-初检", "可见异物-复检", "可见异物-总数"}
    assert all(match.match_kind == "contain" for match in matched)
    assert result.pending == []


def test_prefix_rejects_middle_position() -> None:
    """项目名出现在列名中间时不自动配。"""
    columns = [_col(1, "初检-可见异物")]

    result = bridge_items(["可见异物"], columns, {})

    assert all(match.item_name != "可见异物" for match in result.auto)
    assert [item.item_name for item in result.pending] == ["可见异物"]


def test_longer_item_takes_column_first() -> None:
    """含量均匀度 比 含量 更长，应先占住自己的列。"""
    columns = [_col(1, "含量均匀度-1"), _col(2, "含量测定")]

    result = bridge_items(["含量", "含量均匀度"], columns, {})

    mapping = {match.item_name: match.column_name for match in result.auto}
    assert mapping["含量均匀度"] == "含量均匀度-1"
    assert mapping["含量"] == "含量测定"


def test_manual_mapping_allows_multiple_columns() -> None:
    """人工指定可让一个项目对多列，且列独占仍然生效。"""
    columns = [_col(1, "初检"), _col(2, "复检"), _col(3, "其他")]

    result = bridge_items(["可见异物"], columns, {"可见异物": ["A", "B"]})

    matched = sorted(match.column_name for match in result.auto if match.item_name == "可见异物")
    assert matched == ["初检", "复检"]
    assert all(match.match_kind == "saved" for match in result.auto)


def test_column_cannot_be_taken_twice() -> None:
    """同一列被两个项目指认时，后到者不占用。"""
    columns = [_col(1, "性状")]

    result = bridge_items(["性状", "外观"], columns, {"性状": ["A"], "外观": ["A"]})

    owners = [match.item_name for match in result.auto if match.column_name == "性状"]
    assert owners == ["性状"]
