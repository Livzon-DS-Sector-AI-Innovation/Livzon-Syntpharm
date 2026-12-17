"""「最近入库批次」的排序口径：批号数字最大者。

业务定义：批号递增即越新，QS32610070 排在 QS32610069 之后。
字符串比较在批号长度不同时会误判（CS6261103 会大于 CS62611025），
所以统一走 `batch_no_sort_key`：提取数字段按数值比较。
"""

from __future__ import annotations

import uuid

import pytest

from app.modules.quality.qc_report import public_api as qc_api
from app.modules.quality.qc_report.models import QcBatch, QcProduct, QcStandard


async def _seed(db_session, batch_nos: list[str]):
    product = QcProduct(
        name=f"批次排序-{uuid.uuid4().hex[:6]}",
        abbr=f"B{uuid.uuid4().hex[:4].upper()}",
        category="finished",
        quality_standard="ChP",
        status="active",
    )
    db_session.add(product)
    await db_session.flush()
    standard = QcStandard(product_id=product.id, code="ChP", name="ChP", is_default=True, sort_order=0)
    db_session.add(standard)
    await db_session.flush()
    db_session.add_all(
        [
            QcBatch(
                product_id=product.id,
                standard_id=standard.id,
                batch_no=batch_no,
                level="normal",
            )
            for batch_no in batch_nos
        ]
    )
    await db_session.flush()
    return product, standard


@pytest.mark.asyncio
async def test_latest_batch_by_numeric_suffix(db_session) -> None:
    """QS32610070 的数字比 QS32610069 大，取 70。"""
    product, _ = await _seed(db_session, ["QS32610068", "QS32610069", "QS32610070"])

    brief = await qc_api.get_product_brief(db_session, product.id)

    assert brief is not None
    assert brief.last_batch_no == "QS32610070"


@pytest.mark.asyncio
async def test_latest_batch_handles_length_change(db_session) -> None:
    """批号位数变化时不能按字符串比：A10 比 A9 新。"""
    product, _ = await _seed(db_session, ["A9", "A10"])

    brief = await qc_api.get_product_brief(db_session, product.id)

    assert brief is not None
    assert brief.last_batch_no == "A10"


@pytest.mark.asyncio
async def test_latest_batch_tolerates_non_numeric(db_session) -> None:
    """无数字批号不报错，且不会盖过有数字的批号。"""
    product, _ = await _seed(db_session, ["TEMP", "QS32610070"])

    brief = await qc_api.get_product_brief(db_session, product.id)

    assert brief is not None
    assert brief.last_batch_no == "QS32610070"
