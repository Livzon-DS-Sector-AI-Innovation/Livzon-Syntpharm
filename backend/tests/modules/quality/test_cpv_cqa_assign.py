"""CQA 考察项自动归组与写入：纯函数规则 + 按勾选重写标记。"""

from __future__ import annotations

import uuid
from types import SimpleNamespace

import pytest

from app.modules.quality.qc_report import public_api as qc_api


@pytest.mark.parametrize(
    ("item_name", "expected"),
    [
        ("可见异物（2.0g）初检", "可见异物（2.0g）初检"),
        ("【性状】", "【性状】"),
        ("不溶性微粒(50mg/ml；≥10μm)", "不溶性微粒(50mg/ml；≥10μm)"),
        ("残留丙酮（%）", "残留丙酮（%）"),
        ("水分（%）", "水分（%）"),
    ],
)
def test_cqa_group_name_keeps_plain_items(item_name: str, expected: str) -> None:
    assert qc_api.cqa_group_name(item_name) == expected


def test_cqa_group_name_merges_stage_columns() -> None:
    """初检的多个物理列归到同一个考察项，复检同理。"""
    names = [
        "可见异物（2.0g）初检-应符合规定",
        "可见异物（2.0g）初检-毛",
        "可见异物（2.0g）复检-点",
    ]
    groups = {qc_api.cqa_group_name(name) for name in names}
    assert len(groups) == 2
    assert any("初检" in group for group in groups)
    assert any("复检" in group for group in groups)


class _FakeResult:
    def __init__(self, items: list[SimpleNamespace]) -> None:
        self._items = items

    def scalars(self) -> _FakeResult:
        return self

    def all(self) -> list[SimpleNamespace]:
        return self._items


class _FakeSession:
    def __init__(self, items: list[SimpleNamespace]) -> None:
        self.items = items
        self.flushed = False

    async def execute(self, *_: object, **__: object) -> _FakeResult:
        return _FakeResult(self.items)

    async def flush(self) -> None:
        self.flushed = True


def _items() -> list[SimpleNamespace]:
    names = [
        "性状",
        "可见异物（2.0g）初检-应符合规定",
        "可见异物（2.0g）初检-毛",
        "可见异物（2.0g）复检-应符合规定",
        "水分（%）",
    ]
    return [
        SimpleNamespace(
            id=uuid.uuid4(),
            item_name=name,
            is_cqa=False,
            cqa_name=None,
            cluster=None,
            cqa_order=0,
        )
        for name in names
    ]


@pytest.mark.asyncio
async def test_assign_cqa_items_marks_selected_and_clears_rest() -> None:
    items = _items()
    session = _FakeSession(items)
    selected = [items[0].id, items[1].id, items[2].id, items[3].id]

    count = await qc_api.assign_cqa_items(session, uuid.uuid4(), selected)  # type: ignore[arg-type]

    assert count == 4
    assert session.flushed is True
    assert items[0].is_cqa is True
    assert items[1].cqa_name == items[2].cqa_name  # 同属初检，归为一组
    assert items[3].cqa_name != items[1].cqa_name  # 复检独立成组
    assert items[4].is_cqa is False
    assert items[4].cqa_name is None
    assert items[4].cqa_order == 99


@pytest.mark.asyncio
async def test_assign_cqa_items_empty_clears_all() -> None:
    items = _items()
    for item in items:
        item.is_cqa = True
        item.cqa_name = item.item_name
    session = _FakeSession(items)

    count = await qc_api.assign_cqa_items(session, uuid.uuid4(), [])  # type: ignore[arg-type]

    assert count == 0
    assert all(item.is_cqa is False for item in items)
    assert all(item.cqa_name is None for item in items)
