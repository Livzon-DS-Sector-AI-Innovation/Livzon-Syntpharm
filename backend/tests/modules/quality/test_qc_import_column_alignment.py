"""结果表导入的列对齐：必须按列号取数，不能按位置。

忽略某些列以后，项目数量与文件列数不再相等；若仍按位置映射，
会把「下一列」的数据写进上一个项目（串列）。
"""

from __future__ import annotations

import uuid

from app.modules.quality.qc_report.public_api import QcItemBrief
from app.modules.quality.qc_report.service.batch import _validate_columns
from app.modules.quality.qc_report.service.xlsx_parser import ColumnHeader


def _column(index: int, letter: str, name: str) -> ColumnHeader:
    return ColumnHeader(
        index=index,
        letter=letter,
        name=name,
        group_start=index,
        sub_label=None,
        legal_text=None,
        internal_text=None,
        sigma_text=None,
    )


def _item(sort_order: int, name: str) -> QcItemBrief:
    return QcItemBrief(
        id=uuid.uuid4(),
        item_name=name,
        standard_item_name=None,
        value_type="quant",
        unit=None,
        sub_label=None,
        sort_order=sort_order,
        is_cqa=False,
        cqa_name=None,
        cqa_order=99,
        cluster=None,
        legal_text=None,
        internal_text=None,
        sigma_text=None,
        is_applicable=True,
    )


def test_trust_position_allows_fewer_items_than_columns() -> None:
    """忽略两列后项目数少于列数，按列号校验应通过。"""
    columns = [_column(1, "A", "性状"), _column(2, "B", "粒度"), _column(3, "C", "接收人")]
    items = [_item(1, "性状"), _item(2, "粒度")]

    # 不应抛异常
    _validate_columns(columns, items, check_names=False)


def test_trust_position_rejects_item_without_column() -> None:
    """项目的列号在文件里找不到时才报错（确实缺列）。"""
    import pytest

    from app.core.exceptions import AppException

    columns = [_column(1, "A", "性状")]
    items = [_item(1, "性状"), _item(5, "采信度")]

    with pytest.raises(AppException) as exc:
        _validate_columns(columns, items, check_names=False)
    assert "找不到对应的列" in exc.value.message
