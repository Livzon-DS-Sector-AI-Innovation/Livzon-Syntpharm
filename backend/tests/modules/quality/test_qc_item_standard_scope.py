"""项目按标准隔离：每个标准只看到自己那套项目。

对应迁移 0257 与 public_api.list_items 的归属规则。
"""

from __future__ import annotations

import uuid

import pytest

from app.modules.quality.qc_report import public_api as qc_api
from app.modules.quality.qc_report.models import QcItem, QcProduct, QcStandard


async def _make_product(db_session, *, code_a: str = "ChP", code_b: str = "USP"):
    product = QcProduct(
        name=f"项目隔离-{uuid.uuid4().hex[:8]}",
        abbr=f"S{uuid.uuid4().hex[:5].upper()}",
        category="finished",
        quality_standard=code_a,
        status="active",
    )
    db_session.add(product)
    await db_session.flush()

    std_a = QcStandard(product_id=product.id, code=code_a, name=code_a, is_default=True, sort_order=0)
    std_b = QcStandard(product_id=product.id, code=code_b, name=code_b, is_default=False, sort_order=1)
    db_session.add_all([std_a, std_b])
    await db_session.flush()
    return product, std_a, std_b


@pytest.mark.asyncio
async def test_each_standard_sees_only_its_own_items(db_session) -> None:
    """两套独立项目：切哪个标准只看得到自己的，同名列也不串。"""
    product, std_a, std_b = await _make_product(db_session)

    async with db_session.begin_nested():
        db_session.add_all(
            [
                QcItem(
                    product_id=product.id,
                    standard_id=std_a.id,
                    item_no=1,
                    item_name="性状",
                    value_type="qual",
                    sort_order=1,
                    is_enabled=True,
                ),
                QcItem(
                    product_id=product.id,
                    standard_id=std_b.id,
                    item_no=1,
                    item_name="性状",
                    value_type="qual",
                    sort_order=1,
                    is_enabled=True,
                ),
                QcItem(
                    product_id=product.id,
                    standard_id=std_b.id,
                    item_no=2,
                    item_name="重金属",
                    value_type="quant",
                    sort_order=2,
                    is_enabled=True,
                ),
            ]
        )
        await db_session.flush()

        names_a = [item.item_name for item in await qc_api.list_items(db_session, product.id, std_a.id)]
        names_b = [item.item_name for item in await qc_api.list_items(db_session, product.id, std_b.id)]

    assert names_a == ["性状"]
    assert names_b == ["性状", "重金属"]


@pytest.mark.asyncio
async def test_standard_without_own_items_falls_back_to_generic(db_session) -> None:
    """历史标准还没建专属项目时，回退到品种级通用项目，行为与改造前一致。"""
    product, std_a, _ = await _make_product(db_session)

    async with db_session.begin_nested():
        db_session.add(
            QcItem(
                product_id=product.id,
                standard_id=None,
                item_no=1,
                item_name="pH值",
                value_type="quant",
                sort_order=1,
                is_enabled=True,
            )
        )
        await db_session.flush()

        items = await qc_api.list_items(db_session, product.id, std_a.id)

    assert [item.item_name for item in items] == ["pH值"]
    assert items[0].standard_id is None
