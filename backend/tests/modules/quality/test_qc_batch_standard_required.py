"""批次标准归属：未删批次必须挂在标准下，软删行保持兼容。

对应迁移 0256 的 CHECK 约束 ck_qc_batches_standard_required。
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.modules.quality.qc_report.models import QcBatch, QcProduct, QcStandard


async def _make_product_and_standard(db_session) -> tuple[QcProduct, QcStandard]:
    product = QcProduct(
        name=f"归属测试品种-{uuid.uuid4().hex[:8]}",
        abbr=f"B{uuid.uuid4().hex[:5].upper()}",
        category="finished",
        quality_standard="ChP",
        status="active",
    )
    db_session.add(product)
    await db_session.flush()

    standard = QcStandard(
        product_id=product.id,
        code="ChP",
        name="ChP",
        is_default=True,
        sort_order=0,
    )
    db_session.add(standard)
    await db_session.flush()
    return product, standard


@pytest.mark.asyncio
async def test_batch_without_standard_is_rejected(db_session) -> None:
    """未删批次没有标准归属 → 数据库直接拒绝，避免产生台账看不见的孤儿批次。"""
    product, _ = await _make_product_and_standard(db_session)

    with pytest.raises(IntegrityError):
        async with db_session.begin_nested():
            db_session.add(
                QcBatch(
                    product_id=product.id,
                    standard_id=None,
                    batch_no="NULLSTD001",
                    level="normal",
                    source="import",
                    is_deleted=False,
                )
            )
            await db_session.flush()


@pytest.mark.asyncio
async def test_soft_deleted_batch_without_standard_is_allowed(db_session) -> None:
    """历史软删行允许没有标准归属，约束不能误伤存量数据。"""
    product, _ = await _make_product_and_standard(db_session)

    async with db_session.begin_nested():
        db_session.add(
            QcBatch(
                product_id=product.id,
                standard_id=None,
                batch_no="SOFTDEL001",
                level="normal",
                source="import",
                is_deleted=True,
            )
        )
        await db_session.flush()

    row = (await db_session.execute(select(QcBatch).where(QcBatch.batch_no == "SOFTDEL001"))).scalar_one()
    assert row.standard_id is None
    assert row.is_deleted is True


@pytest.mark.asyncio
async def test_batch_with_standard_is_persisted(db_session) -> None:
    """带标准归属的批次可正常写入，并能按标准查出来。"""
    product, standard = await _make_product_and_standard(db_session)

    async with db_session.begin_nested():
        db_session.add(
            QcBatch(
                product_id=product.id,
                standard_id=standard.id,
                batch_no="WITHSTD001",
                level="normal",
                source="import",
                is_deleted=False,
            )
        )
        await db_session.flush()

    rows = (
        (
            await db_session.execute(
                select(QcBatch).where(
                    QcBatch.standard_id == standard.id,
                    QcBatch.is_deleted == False,  # noqa: E712
                )
            )
        )
        .scalars()
        .all()
    )
    assert [row.batch_no for row in rows] == ["WITHSTD001"]
