# mypy: ignore-errors
"""厂内批号生成器测试（TC-007 核心逻辑）。"""

from __future__ import annotations

import asyncio
from datetime import date

import pytest
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.exceptions import AppException, DuplicateException
from app.modules.warehouse.batch_no import (
    BatchNoConfig,
    ensure_batch_no_available,
    next_batch_no,
    normalize_manual_batch_no,
)
from app.modules.warehouse.models import InboundBatchSequence, RawMaterialInboundRecord


def test_daily_config_formats_date_and_zero_padded_seq() -> None:
    config = BatchNoConfig(seq_scope="daily", year_digits=4, seq_width=3)
    day = date(2026, 12, 7)

    assert config.date_part(day) == "20261207"
    assert config.format(day, 1) == "20261207001"
    assert config.format(day, 42) == "20261207042"


def test_yearly_config_supports_two_digit_year() -> None:
    config = BatchNoConfig(seq_scope="yearly", year_digits=2, seq_width=3)
    day = date(2026, 12, 7)

    assert config.date_part(day) == "26"
    assert config.format(day, 5) == "26005"


def test_seq_wider_than_configured_width_is_not_truncated() -> None:
    config = BatchNoConfig(seq_scope="daily", year_digits=4, seq_width=3)

    assert config.format(date(2026, 12, 7), 1234) == "202612071234"


def test_normalize_manual_batch_no_strips_and_rejects_empty() -> None:
    assert normalize_manual_batch_no("  20261207009  ") == "20261207009"

    with pytest.raises(AppException):
        normalize_manual_batch_no("   ")


async def test_next_batch_no_increments_within_same_day(db_session) -> None:
    config = BatchNoConfig(seq_scope="daily", year_digits=4, seq_width=3)
    day = date(2099, 1, 1)

    first = await next_batch_no(db_session, config=config, day=day)
    second = await next_batch_no(db_session, config=config, day=day)

    assert first.startswith("20990101")
    assert second.startswith("20990101")
    assert int(second[len("20990101") :]) == int(first[len("20990101") :]) + 1


async def test_concurrent_allocation_is_unique_and_contiguous(_test_engine) -> None:
    """20 个并发请求各自独立事务分配流水，结果连续且不重号。"""
    config = BatchNoConfig(seq_scope="daily", year_digits=4, seq_width=3)
    day = date(2098, 12, 31)
    sequence_key = config.date_part(day)
    factory = async_sessionmaker(bind=_test_engine, expire_on_commit=False)

    async def _clean_sequence() -> None:
        async with factory() as session:
            await session.execute(delete(InboundBatchSequence).where(InboundBatchSequence.sequence_key == sequence_key))
            await session.commit()

    async def _allocate() -> int:
        async with factory() as session:
            batch_no = await next_batch_no(session, config=config, day=day)
            await session.commit()
        return int(batch_no[len(sequence_key) :])

    await _clean_sequence()
    try:
        results = await asyncio.gather(*[_allocate() for _ in range(20)])
        assert sorted(results) == list(range(1, 21))
    finally:
        await _clean_sequence()


async def test_manual_batch_no_uniqueness_check_covers_both_tables(db_session) -> None:
    manual_no = "TEST-MANUAL-0001"
    record = RawMaterialInboundRecord(
        internal_batch_no=manual_no,
        material_name="测试物料",
    )
    db_session.add(record)
    await db_session.flush()

    with pytest.raises(DuplicateException):
        await ensure_batch_no_available(db_session, manual_no)

    # 改自己这条记录时排除自身，不应报冲突
    assert await ensure_batch_no_available(db_session, manual_no, exclude_record_id=record.id) == manual_no
    # 未被占用的批号可以正常通过
    assert await ensure_batch_no_available(db_session, "TEST-MANUAL-0002") == "TEST-MANUAL-0002"
