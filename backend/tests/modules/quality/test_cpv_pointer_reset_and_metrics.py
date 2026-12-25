"""CPV 与质检品种断连、首次重连、指标口径。

锁定三条规则：
1. 删质检品种时，CPV 解绑全部标准并把指针置空（不留悬空引用）
2. 指针为空时，首次关联必须提供质检品种；被别的 CPV 品种占用时报 409
3. CQA 指标只在有绑定时才有数（未绑定一律 0 / 空）
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.modules.quality.cpv.models.cpv_product import CpvProduct
from app.modules.quality.cpv.models.cpv_product_standard import CpvProductStandard
from app.modules.quality.cpv.service import cpv_product
from app.modules.quality.qc_report.models import QcItem, QcProduct, QcStandard


async def _seed_qc(db_session: AsyncSession) -> tuple[QcProduct, QcStandard]:
    product = QcProduct(
        name=f"指针校验-{uuid.uuid4().hex[:6]}",
        abbr=f"P{uuid.uuid4().hex[:4].upper()}",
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
    return product, standard


async def test_delete_qc_product_resets_cpv_binding(db_session) -> None:
    """删质检品种：绑定全删、指针置空、CPV 品种本身保留。"""
    qc_product, standard = await _seed_qc(db_session)
    cpv = CpvProduct(name=qc_product.name, qc_product_id=qc_product.id, status="active")
    db_session.add(cpv)
    await db_session.flush()
    db_session.add(CpvProductStandard(cpv_product_id=cpv.id, qc_standard_id=standard.id, sort_order=0))
    await db_session.flush()

    from app.modules.quality.qc_report.service import product as qc_product_service

    await qc_product_service.delete_product(db_session, qc_product.id, None)
    await db_session.flush()

    # 直接取列值：避免 ORM 对象状态过期后触发隐式 IO
    pointer, deleted = (
        await db_session.execute(select(CpvProduct.qc_product_id, CpvProduct.is_deleted).where(CpvProduct.id == cpv.id))
    ).one()
    binding_flags = (
        (
            await db_session.execute(
                select(CpvProductStandard.is_deleted).where(CpvProductStandard.cpv_product_id == cpv.id)
            )
        )
        .scalars()
        .all()
    )

    assert pointer is None
    assert deleted is False
    assert binding_flags and all(binding_flags)


async def test_attach_requires_qc_product_when_pointer_empty(db_session) -> None:
    """指针为空且不提供质检品种时，必须给出明确提示而不是写脏数据。"""
    _, standard = await _seed_qc(db_session)
    cpv = CpvProduct(name="未绑定品种", qc_product_id=None, status="active")
    db_session.add(cpv)
    await db_session.flush()

    with pytest.raises(AppException) as exc:
        await cpv_product.attach_standard(db_session, cpv.id, standard.id, [], None, None)
    assert "请先选择质量检验品种" in exc.value.message


async def test_attach_rejects_qc_product_taken_by_other(db_session) -> None:
    """同一质检品种只能被一个 CPV 品种绑定。"""
    qc_product, standard = await _seed_qc(db_session)
    owner = CpvProduct(name="已占用", qc_product_id=qc_product.id, status="active")
    other = CpvProduct(name="想抢的", qc_product_id=None, status="active")
    db_session.add_all([owner, other])
    await db_session.flush()

    with pytest.raises(AppException) as exc:
        await cpv_product.attach_standard(db_session, other.id, standard.id, [], None, qc_product.id)
    assert exc.value.status_code == 409
