"""项目作用域一致性：任何入口取项目都必须按标准收窄。

历史上同一句「取品种全部项目」被抄在 6 处，只有 1 处按标准过滤，
导致台账列数翻倍、CQA 勾选混标准、重判越界。这组测试锁住统一口径。
"""

from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qc_report import public_api as qc_api
from app.modules.quality.qc_report.models import QcItem, QcProduct, QcStandard


async def _seed(db_session: AsyncSession) -> tuple[QcProduct, QcStandard, QcStandard]:
    product = QcProduct(
        name=f"作用域-{uuid.uuid4().hex[:8]}",
        abbr=f"S{uuid.uuid4().hex[:5].upper()}",
        category="finished",
        quality_standard="ChP",
        status="active",
    )
    db_session.add(product)
    await db_session.flush()

    std_a = QcStandard(product_id=product.id, code="ChP", name="ChP", is_default=True, sort_order=0)
    std_b = QcStandard(product_id=product.id, code="EP", name="EP", is_default=False, sort_order=1)
    db_session.add_all([std_a, std_b])
    await db_session.flush()

    db_session.add_all(
        [
            QcItem(
                product_id=product.id,
                standard_id=std_a.id,
                item_no=1,
                item_name="ChP专属",
                value_type="qual",
                sort_order=1,
                is_enabled=True,
            ),
            QcItem(
                product_id=product.id,
                standard_id=std_b.id,
                item_no=1,
                item_name="EP专属",
                value_type="qual",
                sort_order=1,
                is_enabled=True,
            ),
            QcItem(
                product_id=product.id,
                standard_id=None,
                item_no=2,
                item_name="通用项",
                value_type="qual",
                sort_order=2,
                is_enabled=True,
            ),
        ]
    )
    await db_session.flush()
    return product, std_a, std_b


async def test_scope_items_isolates_standards(db_session) -> None:
    """两个标准各看各的，通用项目不会额外混进去。"""
    product, std_a, std_b = await _seed(db_session)

    names_a = {item.item_name for item in await qc_api.list_items(db_session, product.id, std_a.id)}
    names_b = {item.item_name for item in await qc_api.list_items(db_session, product.id, std_b.id)}

    assert names_a == {"ChP专属"}
    assert names_b == {"EP专属"}
    assert names_a.isdisjoint(names_b)


async def test_scope_items_without_standard_returns_generic(db_session) -> None:
    """不传标准时返回品种级通用视图，供历史调用使用。"""
    product, _, _ = await _seed(db_session)

    names = {item.item_name for item in await qc_api.list_items(db_session, product.id, None)}

    assert names == {"通用项"}


async def test_get_items_respects_standard(db_session) -> None:
    """台账列清单必须与 list_items 同源，不能返回别的标准的项目。"""
    product, std_a, std_b = await _seed(db_session)

    from app.modules.quality.qc_report.service import product as product_service

    rows_a = await product_service.get_items(db_session, product.id, std_a.id)
    rows_b = await product_service.get_items(db_session, product.id, std_b.id)

    assert {row.item_name for row in rows_a} == {"ChP专属"}
    assert {row.item_name for row in rows_b} == {"EP专属"}
    # 关键回归：不能出现「两套项目叠加」导致的 2 倍列数
    assert len(rows_a) + len(rows_b) == 2
