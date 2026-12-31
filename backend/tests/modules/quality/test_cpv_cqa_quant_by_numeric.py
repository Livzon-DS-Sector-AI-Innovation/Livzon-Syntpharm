"""CQA 定量判定：有数字才算定量。

规则：`value_type == "quant"` 且该项目至少有一条记录能解析出数字。
不看有没有合格限值——粒度只记录粒径数值、没有限值，仍是定量；
「可见异物初检」标为数值型但值是缺陷编码，归定性。
"""

from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qc_report import public_api as qc_api
from app.modules.quality.qc_report.models import QcBatch, QcItem, QcProduct, QcStandard, QcValue


async def _seed(db_session: AsyncSession) -> tuple[QcProduct, QcStandard, QcBatch, dict[str, QcItem]]:
    product = QcProduct(
        name=f"定量判定-{uuid.uuid4().hex[:6]}",
        abbr=f"Q{uuid.uuid4().hex[:4].upper()}",
        category="finished",
        quality_standard="ChP",
        status="active",
    )
    db_session.add(product)
    await db_session.flush()
    standard = QcStandard(product_id=product.id, code="ChP", name="ChP", is_default=True, sort_order=0)
    db_session.add(standard)
    await db_session.flush()
    batch = QcBatch(product_id=product.id, standard_id=standard.id, batch_no="B001", level="normal")
    db_session.add(batch)
    await db_session.flush()

    def make_item(name: str, value_type: str, sort_order: int) -> QcItem:
        item = QcItem(
            product_id=product.id,
            standard_id=standard.id,
            item_no=sort_order,
            item_name=name,
            value_type=value_type,
            sort_order=sort_order,
            is_enabled=True,
            is_cqa=True,
            cqa_order=sort_order,
        )
        db_session.add(item)
        return item

    items = {
        "no_limit": make_item("粒度", "quant", 1),
        "with_limit": make_item("酸碱度", "quant", 2),
        "coded": make_item("可见异物初检", "quant", 3),
        "text": make_item("性状", "qual", 4),
    }
    await db_session.flush()

    db_session.add_all(
        [
            QcValue(batch_id=batch.id, item_id=items["no_limit"].id, actual_value="23.3", numeric_value=23.3),
            QcValue(batch_id=batch.id, item_id=items["with_limit"].id, actual_value="6.5", numeric_value=6.5),
            QcValue(batch_id=batch.id, item_id=items["coded"].id, actual_value="4.1.2.2.1", numeric_value=None),
            QcValue(batch_id=batch.id, item_id=items["text"].id, actual_value="白色粉末", numeric_value=None),
        ]
    )
    await db_session.flush()
    return product, standard, batch, items


async def test_numeric_item_ids_requires_parseable_value(db_session) -> None:
    """有数字的进集合；编码与文字不进。"""
    product, _, _, items = await _seed(db_session)

    ids = await qc_api.list_numeric_item_ids(db_session, product.id, [item.id for item in items.values()])

    assert items["no_limit"].id in ids  # 粒度：有数字、无限值
    assert items["with_limit"].id in ids
    assert items["coded"].id not in ids
    assert items["text"].id not in ids


async def test_numeric_item_ids_accepts_plain_number_without_field(db_session) -> None:
    """历史数据里 numeric_value 没填、但文本是纯数字的，也要认作有数值。"""
    product, standard, batch, _ = await _seed(db_session)
    legacy = QcItem(
        product_id=product.id,
        standard_id=standard.id,
        item_no=9,
        item_name="粒径D50",
        value_type="quant",
        sort_order=9,
        is_enabled=True,
        is_cqa=True,
    )
    db_session.add(legacy)
    await db_session.flush()
    db_session.add(QcValue(batch_id=batch.id, item_id=legacy.id, actual_value=" 24 ", numeric_value=None))
    await db_session.flush()

    ids = await qc_api.list_numeric_item_ids(db_session, product.id, [legacy.id])

    assert ids == {legacy.id}


async def test_numeric_item_ids_handles_empty_input(db_session) -> None:
    """空入参不发查询，直接返回空集。"""
    assert await qc_api.list_numeric_item_ids(db_session, uuid.uuid4(), []) == set()
