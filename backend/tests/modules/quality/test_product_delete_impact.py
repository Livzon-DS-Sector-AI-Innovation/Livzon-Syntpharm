"""品种删除的影响面与联动，以及读取侧的防御。

锁定三条业务规则：
1. 删品种时连带软删标准、限值关联与 CPV 绑定
2. 已删品种的标准不再被任何列表返回
3. 影响面能算清标准、批次、CQA 项与在用的 CPV 品种
"""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.cpv.models.cpv_product import CpvProduct
from app.modules.quality.cpv.models.cpv_product_standard import CpvProductStandard
from app.modules.quality.qc_report import public_api as qc_api
from app.modules.quality.qc_report.models import QcItem, QcProduct, QcStandard, QcStandardItem


async def _seed(db_session: AsyncSession) -> tuple[QcProduct, QcStandard, CpvProduct]:
    product = QcProduct(
        name=f"删除影响-{uuid.uuid4().hex[:8]}",
        abbr=f"D{uuid.uuid4().hex[:5].upper()}",
        category="finished",
        quality_standard="ChP",
        status="active",
    )
    db_session.add(product)
    await db_session.flush()

    standard = QcStandard(product_id=product.id, code="ChP", name="ChP", is_default=True, sort_order=0)
    item = QcItem(
        product_id=product.id,
        standard_id=standard.id,
        item_no=1,
        item_name="性状",
        value_type="qual",
        sort_order=1,
        is_enabled=True,
    )
    db_session.add_all([standard, item])
    await db_session.flush()

    db_session.add(
        QcStandardItem(
            standard_id=standard.id,
            item_id=item.id,
            is_applicable=True,
            sort_order=1,
            is_cqa=True,
            cqa_order=1,
        )
    )
    cpv = CpvProduct(name=product.name, qc_product_id=product.id, status="active")
    db_session.add(cpv)
    await db_session.flush()
    db_session.add(CpvProductStandard(cpv_product_id=cpv.id, qc_standard_id=standard.id, sort_order=0))
    await db_session.flush()
    return product, standard, cpv


async def test_delete_impact_reports_standards_and_cpv(db_session) -> None:
    """影响面要能说清：几个标准、多少 CQA 项、哪些 CPV 品种在用。"""
    product, _, _ = await _seed(db_session)

    from app.modules.quality.qc_report.service import product as product_service

    impact = await product_service.get_delete_impact(db_session, product.id)

    assert impact.standard_codes == ["ChP"]
    assert impact.cqa_item_count == 1
    assert impact.bound_cpv_names == [product.name]
    assert impact.can_delete is True


async def test_delete_product_cascades_standards_and_bindings(db_session) -> None:
    """删品种必须连带清干净，否则 CPV 会留下空壳页签。"""
    product, standard, cpv = await _seed(db_session)

    from app.modules.quality.qc_report.service import product as product_service

    await product_service.delete_product(db_session, product.id, None)
    await db_session.flush()

    std = (await db_session.execute(select(QcStandard).where(QcStandard.id == standard.id))).scalar_one()
    binds = (
        (await db_session.execute(select(CpvProductStandard).where(CpvProductStandard.cpv_product_id == cpv.id)))
        .scalars()
        .all()
    )

    assert std.is_deleted is True
    assert binds and all(row.is_deleted for row in binds)


async def test_list_standards_returns_empty_for_deleted_product(db_session) -> None:
    """已删品种的标准不能再被任何调用方读到。"""
    product, _, _ = await _seed(db_session)

    from app.modules.quality.qc_report.service import product as product_service

    await product_service.delete_product(db_session, product.id, None)
    await db_session.flush()

    assert await qc_api.list_standards(db_session, product.id) == []
    assert await qc_api.real_standard_ids(db_session, product.id) == set()
