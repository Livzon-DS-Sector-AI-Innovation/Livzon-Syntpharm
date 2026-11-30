"""合并组子列名兜底规则的单元测试。"""

from __future__ import annotations

import pytest

from app.modules.quality.qc_report.service.sub_label_rules import fallback_sub_label


@pytest.mark.parametrize(
    ("group_name", "offset", "expected"),
    [
        ("溶液颜色（1.2g→10ml）", 0, "色系"),
        ("溶液颜色（1.2g→10ml）", 1, "标准"),
        ("溶液颜色（1.2g→10ml）", 2, None),
        ("可见异物（2.0g）初检", 0, "应符合规定"),
        ("可见异物（2.0g）初检", 1, None),
        ("可见异物（2.0g）\n复检", 0, "应符合规定"),
    ],
)
def test_fallback_hit(group_name: str, offset: int, expected: str | None) -> None:
    assert fallback_sub_label(group_name, offset) == expected


@pytest.mark.parametrize(
    "group_name",
    [
        "不溶性微粒(50mg/ml)",
        "溶液颜色-比较",
        "溶液颜色-色号",
        "",
    ],
)
def test_fallback_miss(group_name: str) -> None:
    """没有规则匹配的组一律返回 None，不能凭空造名字。"""
    assert fallback_sub_label(group_name, 0) is None
