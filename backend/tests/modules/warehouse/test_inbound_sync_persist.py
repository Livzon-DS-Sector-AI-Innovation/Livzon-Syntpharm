"""飞书 → 入库：逐条 SAVEPOINT 隔离。

单条脏数据（批号生成失败、分流异常、更新异常）只跳过该条，
其余记录照常落库，且内存态（批号占用集合、已存在记录属性）不残留污染。
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.warehouse import inbound_sync
from app.modules.warehouse.inbound_config import InboundSyncConfig
from app.modules.warehouse.models import RawMaterialInboundRecord


def _config() -> InboundSyncConfig:
    # 走默认字段映射：物料名称 / 数量（kg)
    return InboundSyncConfig(app_token="app-token", table_id="table-id")


def _counts(total: int) -> dict[str, int]:
    return {"total": total, "inserted": 0, "updated": 0, "tanker": 0, "skipped": 0}


async def _persisted_record_ids(session: AsyncSession) -> list[str]:
    result = await session.execute(
        select(RawMaterialInboundRecord.feishu_record_id).where(RawMaterialInboundRecord.source_table_id == "table-id")
    )
    return [row for row in result.scalars().all() if row]


async def test_dirty_record_is_skipped_without_aborting_batch(
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """第二条批号生成失败：其余两条照常写入，失败条计入 skipped。"""
    attempts = {"n": 0}

    async def fake_next_batch_no(session: AsyncSession) -> str:
        attempts["n"] += 1
        if attempts["n"] == 2:
            raise RuntimeError("模拟批号生成失败")
        return f"TEST-PERSIST-{attempts['n']:03d}"

    monkeypatch.setattr(inbound_sync, "next_batch_no", fake_next_batch_no)

    counts = _counts(3)
    records = [
        {"record_id": "rec-1", "fields": {"物料名称": "物料A", "数量（kg)": 10}},
        {"record_id": "rec-2", "fields": {"物料名称": "物料B", "数量（kg)": 20}},
        {"record_id": "rec-3", "fields": {"物料名称": "物料C", "数量（kg)": 30}},
    ]

    await inbound_sync._upsert_records(
        db_session,
        records=records,
        config=_config(),
        field_mapping=_config().field_mapping,
        source_table_id="table-id",
        rules=[],
        existing={},
        used_batch_nos=set(),
        counts=counts,
    )
    await db_session.flush()

    assert counts["inserted"] == 2
    assert counts["skipped"] == 1
    assert sorted(await _persisted_record_ids(db_session)) == ["rec-1", "rec-3"]


async def test_failed_record_releases_allocated_batch_no(
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """批号已分配后分流异常：该批号必须从占用集合释放，后续记录不被误判重号。"""
    allocated_seq = {"n": 0}

    async def fake_next_batch_no(session: AsyncSession) -> str:
        allocated_seq["n"] += 1
        return f"TEST-REL-{allocated_seq['n']:03d}"

    def fake_resolve_record_kind(
        material_name: str,
        rules: Sequence[Any],
        force_tanker: bool = False,
    ) -> tuple[bool, str | None]:
        if material_name == "物料B":
            raise RuntimeError("模拟分流失败")
        return False, None

    monkeypatch.setattr(inbound_sync, "next_batch_no", fake_next_batch_no)
    monkeypatch.setattr(inbound_sync, "resolve_record_kind", fake_resolve_record_kind)

    used_batch_nos: set[str] = set()
    counts = _counts(3)
    records = [
        {"record_id": "rec-1", "fields": {"物料名称": "物料A", "数量（kg)": 10}},
        {"record_id": "rec-2", "fields": {"物料名称": "物料B", "数量（kg)": 20}},
        {"record_id": "rec-3", "fields": {"物料名称": "物料C", "数量（kg)": 30}},
    ]

    await inbound_sync._upsert_records(
        db_session,
        records=records,
        config=_config(),
        field_mapping=_config().field_mapping,
        source_table_id="table-id",
        rules=[],
        existing={},
        used_batch_nos=used_batch_nos,
        counts=counts,
    )
    await db_session.flush()

    assert counts["inserted"] == 2
    assert counts["skipped"] == 1
    assert "TEST-REL-001" in used_batch_nos
    assert "TEST-REL-002" not in used_batch_nos
    assert sorted(await _persisted_record_ids(db_session)) == ["rec-1", "rec-3"]


async def test_existing_record_state_restored_after_failed_update(
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """已存在记录更新失败：内存属性回到库里的值，不留被污染的中间态。"""
    record = RawMaterialInboundRecord(
        internal_batch_no="TEST-EXIST-001",
        feishu_record_id="rec-1",
        source_table_id="table-id",
        material_name="原名称",
        status="inbound",
    )
    db_session.add(record)
    await db_session.flush()

    def failing_apply_updates(target: RawMaterialInboundRecord, values: dict[str, Any]) -> None:
        target.material_name = "被污染的中间态"
        raise RuntimeError("模拟更新失败")

    monkeypatch.setattr(inbound_sync, "_apply_updates", failing_apply_updates)

    counts = _counts(1)
    await inbound_sync._upsert_records(
        db_session,
        records=[{"record_id": "rec-1", "fields": {"物料名称": "新名称", "数量（kg)": 5}}],
        config=_config(),
        field_mapping=_config().field_mapping,
        source_table_id="table-id",
        rules=[],
        existing={"rec-1": record},
        used_batch_nos=set(),
        counts=counts,
    )

    await db_session.refresh(record)

    assert counts["skipped"] == 1
    assert counts["updated"] == 0
    assert record.material_name == "原名称"
