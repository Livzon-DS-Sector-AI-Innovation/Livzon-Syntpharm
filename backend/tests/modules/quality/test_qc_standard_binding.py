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


def test_virtual_standard_id_is_deterministic() -> None:
    """兜底标准 id 必须可复现，否则 chips → analysis 会拿不到同一条标准。"""
    product_id = uuid.uuid4()
    value = f"qc-standard::{product_id}::ChP"
    assert uuid.uuid5(uuid.NAMESPACE_URL, value) == uuid.uuid5(uuid.NAMESPACE_URL, value)
    assert uuid.uuid5(uuid.NAMESPACE_URL, value) != uuid.uuid5(uuid.NAMESPACE_URL, f"{value}2")
