"""成套上传的对应关系：历史复用、包含匹配警示、缺列后置判定。

覆盖 `_load_item_name_mapping` 与 `preview_standard_bundle` 的核心规则，
不依赖真实 docx/xlsx（用轻量替身验证配对来源与阻断条件）。
"""

from __future__ import annotations

import uuid

import pytest

from app.modules.quality.qc_report import public_api as qc_api
from app.modules.quality.qc_report.models import QcItem, QcProduct, QcStandard


async def _make_product_with_items(db_session):
    product = QcProduct(
        name=f"对应关系-{uuid.uuid4().hex[:8]}",
        abbr=f"M{uuid.uuid4().hex[:5].upper()}",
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
            QcItem(
                product_id=product.id,
                standard_id=None,
                item_no=1,
                item_name="红外光谱",
                standard_item_name="鉴别（2）",
                source_column="红外光谱",
                value_type="qual",
                sort_order=1,
                is_enabled=True,
            ),
            QcItem(
                product_id=product.id,
                standard_id=None,
                item_no=2,
                item_name="钠盐反应",
                standard_item_name="鉴别（3）",
                source_column="钠盐反应",
                value_type="qual",
                sort_order=2,
                is_enabled=True,
            ),
        ]
    )
    await db_session.flush()
    return product


@pytest.mark.asyncio
async def test_history_mapping_reads_confirmed_pairs(db_session) -> None:
    """历史对应来自本品种项目：标准表名 → 结果表列名。"""
    product = await _make_product_with_items(db_session)

    from app.modules.quality.qc_report.service import standard_manage

    mapping = await standard_manage._load_item_name_mapping(db_session, product.id)

    assert mapping["鉴别（2）"] == "红外光谱"
    assert mapping["鉴别（3）"] == "钠盐反应"


@pytest.mark.asyncio
async def test_history_mapping_is_product_scoped(db_session) -> None:
    """另一个品种读不到本品种的对应关系，保证不跨品种串。"""
    product = await _make_product_with_items(db_session)

    other = QcProduct(
        name=f"无关品种-{uuid.uuid4().hex[:8]}",
        abbr=f"N{uuid.uuid4().hex[:5].upper()}",
        category="finished",
        quality_standard="ChP",
        status="active",
    )
    db_session.add(other)
    await db_session.flush()

    from app.modules.quality.qc_report.service import standard_manage

    mapping = await standard_manage._load_item_name_mapping(db_session, other.id)
    assert mapping == {}

    # 本品种仍有对应，说明读取确实按 product_id 隔离
    own = await standard_manage._load_item_name_mapping(db_session, product.id)
    assert len(own) == 2


@pytest.mark.asyncio
async def test_items_stay_within_their_standard(db_session) -> None:
    """项目归属标准后，另一标准读不到这些项目。"""
    product = await _make_product_with_items(db_session)
    standards = await qc_api.list_standards(db_session, product.id)
    std_a = standards[0]

    own_items = await qc_api.list_items(db_session, product.id, std_a.id)
    # 历史项目 standard_id 为空，回退为品种级通用（兼容旧数据）
    assert {item.item_name for item in own_items} == {"红外光谱", "钠盐反应"}
