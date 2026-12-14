"""CQA 考察项归组与写入：三级归组口径 + 按勾选重写标记。"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from types import SimpleNamespace
from typing import Any

import pytest

from app.modules.quality.qc_report import public_api as qc_api

# 与迁移 0245 种子规则一致的全局规则，用于纯函数测试
_RULES = [
    qc_api.CqaGroupRuleBrief(pattern=pattern, group_name=group, priority=priority, sort_order=order, product_id=None)
    for group, priority, order, patterns in (
        ("性状", 70, 1, ("性状", "外观")),
        ("溶液颜色", 60, 2, ("溶液颜色", "色号")),
        ("酸碱度", 80, 3, ("酸碱", "pH")),
        ("有关物质", 20, 4, ("有关物质", "杂质", "单杂", "总杂", "硝酸根", "乌头酸")),
        ("水分", 90, 5, ("水分", "干燥失重")),
        ("聚合物", 130, 6, ("聚合物",)),
        ("可见异物", 50, 7, ("可见异物", "不溶性微粒")),
        ("残留溶剂", 30, 8, ("残留溶剂", "残留", "甲醇", "乙醇", "乙腈", "丙酮")),
        ("无菌", 110, 9, ("无菌",)),
        ("含量", 100, 10, ("含量", "含铋", "按干燥品", "按无水物")),
        ("粒度", 120, 11, ("粒度",)),
        ("鉴别", 40, 12, ("鉴别",)),
        ("微生物", 10, 13, ("需氧菌", "霉菌", "酵母菌", "控制菌")),
        ("内毒素", 5, 14, ("内毒素",)),
    )
    for pattern in patterns
]


@pytest.mark.parametrize(
    ("item_name", "group"),
    [
        ("【性状】", "性状"),
        ("外观", "性状"),
        ("溶液颜色-色号", "溶液颜色"),
        ("酸碱度（1.2g→10ml）", "酸碱度"),
        ("最大杂质（%）", "有关物质"),
        ("水分（%）", "水分"),
        ("头孢曲松聚合物（%）", "聚合物"),
        ("不溶性微粒(50mg/ml；≥10μm)", "可见异物"),
        ("可见异物（2.0g）初检-毛", "可见异物"),
        ("残留甲醇（%）", "残留溶剂"),
        ("无菌", "无菌"),
        ("按无水物计算，含头孢曲松（%）", "含量"),
        ("需氧菌总数", "微生物"),
        ("控制菌", "微生物"),
        ("细菌内毒素", "内毒素"),
    ],
)
def test_resolve_cqa_group_by_rules(item_name: str, group: str) -> None:
    resolved, _ = qc_api.resolve_cqa_group(item_name, None, _RULES)
    assert resolved == group


def test_standard_prefix_wins_over_rules() -> None:
    """标准名已带「大项-子项」时直接用前缀，不受规则优先级影响。"""
    resolved, _ = qc_api.resolve_cqa_group("硝酸根", "有关物质-硝酸根（%）", _RULES)
    assert resolved == "有关物质"


def test_unmatched_item_still_gets_group() -> None:
    """未命中任何规则时用项目名本身，绝不返回空（勾选即纳入）。"""
    resolved, order = qc_api.resolve_cqa_group("引湿性", None, _RULES)
    assert resolved == "引湿性"
    assert order >= 900


def test_endotoxin_not_swallowed_by_microbe() -> None:
    resolved, _ = qc_api.resolve_cqa_group("细菌内毒素", None, _RULES)
    assert resolved == "内毒素"


class _FakeResult:
    """同时承载检验项目与规则两类行，因此按 `Sequence[object]` 放宽（list 不可变，无法直接赋给 object）。"""

    def __init__(self, items: Sequence[object]) -> None:
        self._items = items

    def scalars(self) -> _FakeResult:
        return self

    def all(self) -> Sequence[object]:
        return self._items


class _FakeSession:
    """按调用顺序返回：检验项目 → 标准项目行 → 规则。"""

    def __init__(
        self,
        items: list[SimpleNamespace],
        rules: Sequence[object] | None = None,
        standard_rows: Sequence[object] | None = None,
    ) -> None:
        self.items = items
        self.standard_rows: list[object] = list(standard_rows or [])
        # assign 的查询顺序：QcItem → QcStandardItem → 规则
        self._queue: list[_FakeResult] = [
            _FakeResult(items),
            _FakeResult(self.standard_rows),
            _FakeResult(rules if rules is not None else _RULES),
        ]
        self.flushed = False
        self.added: list[object] = []

    async def execute(self, *_: object, **__: object) -> _FakeResult:
        if self._queue:
            return self._queue.pop(0)
        return _FakeResult(self.standard_rows)

    def add(self, obj: object) -> None:
        self.added.append(obj)
        # 新补建的标准项目行后续会被当成本次写入的目标
        self.standard_rows.append(obj)

    async def flush(self) -> None:
        self.flushed = True


def _items() -> list[SimpleNamespace]:
    names = [
        "【性状】",
        "可见异物（2.0g）初检-应符合规定",
        "可见异物（2.0g）初检-毛",
        "残留甲醇（%）",
        "无关的检查项",
    ]
    return [
        SimpleNamespace(
            id=uuid.uuid4(),
            item_name=name,
            standard_item_name=None,
            is_cqa=False,
            cqa_name=None,
            cluster=None,
            cqa_order=99,
            # 标准项目补建时会读这三层文本与排序
            legal_text=None,
            internal_text=None,
            sigma_text=None,
            sort_order=0,
        )
        for name in names
    ]


def _marks(session: _FakeSession) -> dict[uuid.UUID, Any]:
    """按 item_id 索引写入后的标准项目行（测试里按属性断言）。"""
    return {getattr(row, "item_id"): row for row in session.standard_rows}


@pytest.mark.asyncio
async def test_assign_cqa_items_writes_standard_level_marks() -> None:
    items = _items()
    session = _FakeSession(items)
    selected = [items[0].id, items[1].id, items[2].id, items[3].id]

    count = await qc_api.assign_cqa_items(session, uuid.uuid4(), selected, uuid.uuid4())  # type: ignore[arg-type]

    assert count == 4
    assert session.flushed is True
    marks = _marks(session)
    assert marks[items[0].id].cqa_name == "性状"
    assert marks[items[1].id].cqa_name == marks[items[2].id].cqa_name == "可见异物"
    assert marks[items[1].id].cqa_order == 7
    assert marks[items[3].id].cqa_name == "残留溶剂"
    # 未勾选的项目不纳入
    assert marks[items[4].id].is_cqa is False
    assert marks[items[4].id].cqa_name is None


@pytest.mark.asyncio
async def test_assign_cqa_items_includes_unmatched_selected() -> None:
    """勾选但没命中规则的项照样纳入，大项用项目名，不再静默丢弃。"""
    items = _items()
    session = _FakeSession(items)

    count = await qc_api.assign_cqa_items(session, uuid.uuid4(), [items[4].id], uuid.uuid4())  # type: ignore[arg-type]

    assert count == 1
    marks = _marks(session)
    assert marks[items[4].id].is_cqa is True
    assert marks[items[4].id].cqa_name == "无关的检查项"


@pytest.mark.asyncio
async def test_assign_cqa_items_empty_clears_all() -> None:
    items = _items()
    for item in items:
        item.is_cqa = True
        item.cqa_name = item.item_name
    session = _FakeSession(items)

    count = await qc_api.assign_cqa_items(session, uuid.uuid4(), [], uuid.uuid4())  # type: ignore[arg-type]

    assert count == 0
    # 清空后所有标准级标记都不纳入
    assert all(getattr(row, "is_cqa") is False for row in session.standard_rows)


class _ScalarOneResult:
    def __init__(self, value: object) -> None:
        self._value = value

    def scalar_one_or_none(self) -> object:
        return self._value


class _SeqSession:
    """按调用顺序返回不同结果，用于「查旧品种 → 查旧项目」两段查询。"""

    def __init__(self, results: list[object]) -> None:
        self._results = results
        self.calls = 0

    async def execute(self, *_: object, **__: object) -> object:
        result = self._results[self.calls]
        self.calls += 1
        return result


@pytest.mark.asyncio
async def test_inherit_cqa_flags_copies_marks_by_item_name() -> None:
    from app.modules.quality.qc_report.service import import_service

    previous = SimpleNamespace(id=uuid.uuid4())
    marked = [
        SimpleNamespace(item_name="可见异物（2.0g）初检-毛", cqa_name="可见异物", cqa_order=7),
        SimpleNamespace(item_name="【性状】", cqa_name="性状", cqa_order=1),
    ]
    session = _SeqSession([_ScalarOneResult(previous), _FakeResult(marked)])
    prepared = SimpleNamespace(
        product_id=uuid.uuid4(),
        product_name="头孢曲松钠",
        item_rows=[
            {"item_name": "可见异物（2.0g）初检-毛"},
            {"item_name": "未标记的项目"},
        ],
    )

    inherited = await import_service._inherit_cqa_flags(session, prepared)  # type: ignore[arg-type]

    assert inherited == 1
    assert prepared.item_rows[0]["is_cqa"] is True
    assert prepared.item_rows[0]["cqa_name"] == "可见异物"
    assert prepared.item_rows[0]["cqa_order"] == 7
    assert "is_cqa" not in prepared.item_rows[1]


@pytest.mark.asyncio
async def test_inherit_cqa_flags_no_previous_product() -> None:
    from app.modules.quality.qc_report.service import import_service

    session = _SeqSession([_ScalarOneResult(None)])
    prepared = SimpleNamespace(
        product_id=uuid.uuid4(),
        product_name="新品种",
        item_rows=[{"item_name": "【性状】"}],
    )

    assert await import_service._inherit_cqa_flags(session, prepared) == 0  # type: ignore[arg-type]
    assert "is_cqa" not in prepared.item_rows[0]
