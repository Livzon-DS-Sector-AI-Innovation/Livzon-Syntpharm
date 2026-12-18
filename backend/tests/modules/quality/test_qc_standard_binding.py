"""质量标准真实绑定：真实标准 id 查询、ensure 幂等复用、虚拟 id 稳定。"""

from __future__ import annotations

import uuid
from types import SimpleNamespace

import pytest

from app.modules.quality.qc_report import public_api as qc_api


class _FakeResult:
    def __init__(self, rows: list[object]) -> None:
        self._rows = rows

    def scalars(self) -> _FakeResult:
        return self

    def all(self) -> list[object]:
        return self._rows


class _Session:
    def __init__(self, rows: list[object]) -> None:
        self._rows = rows
        self.added: list[object] = []

    async def execute(self, *_: object, **__: object) -> _FakeResult:
        return _FakeResult(self._rows)

    def add(self, obj: object) -> None:
        self.added.append(obj)

    async def flush(self) -> None:
        return None


@pytest.mark.asyncio
async def test_real_standard_ids_returns_db_ids() -> None:
    first, second = uuid.uuid4(), uuid.uuid4()
    session = _Session([first, second])

    ids = await qc_api.real_standard_ids(session, uuid.uuid4())  # type: ignore[arg-type]

    assert ids == {first, second}


@pytest.mark.asyncio
async def test_ensure_default_standard_reuses_existing() -> None:
    existing = SimpleNamespace(
        id=uuid.uuid4(),
        code="ChP",
        name="ChP",
        version=None,
        is_default=True,
    )
    session = _Session([existing])

    brief = await qc_api.ensure_default_standard(session, uuid.uuid4())  # type: ignore[arg-type]

    assert brief is not None
    assert brief.id == existing.id
    assert brief.code == "ChP"
    # 已有标准时不应新增任何记录
    assert session.added == []


@pytest.mark.asyncio
async def test_ensure_default_standard_prefers_default_flag() -> None:
    plain = SimpleNamespace(id=uuid.uuid4(), code="USP", name="USP", version=None, is_default=False)
    default = SimpleNamespace(id=uuid.uuid4(), code="ChP", name="ChP", version=None, is_default=True)
    session = _Session([plain, default])

    brief = await qc_api.ensure_default_standard(session, uuid.uuid4())  # type: ignore[arg-type]

    assert brief is not None and brief.id == default.id


class _SeqResult:
    """按调用顺序返回结果的假 Result：支持 scalar_one_or_none / scalars().all()。"""

    def __init__(self, one: object = None, rows: list[object] | None = None) -> None:
        self._one = one
        self._rows = rows or []

    def scalar_one_or_none(self) -> object:
        return self._one

    def scalars(self) -> _SeqResult:
        return self

    def all(self) -> list[object]:
        return self._rows


class _SeqSession:
    """按顺序吐出多个 Result 的假会话。"""

    def __init__(self, results: list[_SeqResult]) -> None:
        self._results = list(results)

    async def execute(self, *_: object, **__: object) -> _SeqResult:
        return self._results.pop(0)


@pytest.mark.asyncio
async def test_virtual_standard_id_is_deterministic() -> None:
    """兜底标准 id 必须可复现，否则 chips → analysis 会拿不到同一条标准。

    走真实实现 list_standards：品种存在、没有任何落库标准时，返回一条虚拟标准。
    """
    product_id = uuid.uuid4()
    product = SimpleNamespace(id=product_id, is_deleted=False, quality_standard="ChP")

    def _session() -> _SeqSession:
        # 第 1 次 execute 查品种，第 2 次查标准（返回空）
        return _SeqSession([_SeqResult(one=product), _SeqResult(rows=[])])

    first = await qc_api.list_standards(_session(), product_id)  # type: ignore[arg-type]
    second = await qc_api.list_standards(_session(), product_id)  # type: ignore[arg-type]

    assert len(first) == 1 and first[0].code == "ChP"
    assert first[0].id == second[0].id, "同一品种同一代码必须返回同一个虚拟 id"
    assert first[0].id == uuid.uuid5(uuid.NAMESPACE_URL, f"qc-standard::{product_id}::ChP")
    assert first[0].id != uuid.uuid5(uuid.NAMESPACE_URL, f"qc-standard::{product_id}::USP")
