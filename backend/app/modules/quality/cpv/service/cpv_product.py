"""CPV Product service layer."""

import logging
import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException, NotFoundException
from app.modules.quality.cpv import repository as repo
from app.modules.quality.cpv.models.cpv_product import CpvProduct
from app.modules.quality.cpv.models.cpv_product_standard import CpvProductStandard
from app.modules.quality.cpv.schemas import CpvProductCreate, CpvProductListResponse, CpvProductUpdate
from app.modules.quality.qc_report import public_api as qc_api

logger = logging.getLogger(__name__)


async def create_product(
    db: AsyncSession,
    data: CpvProductCreate,
) -> CpvProduct:
    """绑定质量检验品种并保存启用的标准。

    品种名称从 QC 品种带入，不再本地维护；一个 QC 品种只能绑定一个 CPV 品种。
    """
    # 兼容历史调用：未绑定 QC 品种时按自建产品处理（CQA 页会提示先绑定）
    if data.qc_product_id is None:
        if not data.name:
            raise AppException(status_code=400, message="请选择要绑定的质量检验品种")
        payload = data.model_dump(exclude={"standard_ids", "qc_product_id", "cqa_item_ids"})
        return await repo.create_product(db, payload)

    brief = await qc_api.get_product_brief(db, data.qc_product_id)
    if brief is None:
        raise AppException(status_code=400, message="质量检验台账中没有这个品种，请先在质量检验中建档")

    bound = (
        await db.execute(
            select(CpvProduct).where(
                CpvProduct.qc_product_id == data.qc_product_id,
                CpvProduct.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one_or_none()
    if bound is not None:
        raise AppException(status_code=409, message="该检验品种已绑定过 CPV 品种，请勿重复创建")

    standards = await qc_api.list_standards(db, brief.id)
    valid_ids = await _real_standard_ids(db, standards)
    selected = [standard_id for standard_id in data.standard_ids if standard_id in valid_ids]
    if not selected:
        default = next((standard for standard in standards if standard.is_default), None)
        if default is not None and default.id in valid_ids:
            selected = [default.id]
        elif valid_ids:
            selected = [next(iter(valid_ids))]

    payload = data.model_dump(exclude={"standard_ids", "qc_product_id", "cqa_item_ids"})
    payload["name"] = data.name or brief.name
    payload["qc_product_id"] = brief.id
    product = await repo.create_product(db, payload)

    for order, standard_id in enumerate(selected):
        db.add(
            CpvProductStandard(
                cpv_product_id=product.id,
                qc_standard_id=standard_id,
                sort_order=order,
            )
        )
    await db.flush()

    # 新建时若勾选了考察项，按勾选结果写入该 QC 品种的 CQA 标记（不传则不覆盖）
    if data.cqa_item_ids is not None:
        assigned = await qc_api.assign_cqa_items(db, brief.id, data.cqa_item_ids)
        logger.info(
            "cpv cqa items assigned",
            extra={"cpv_product_id": str(product.id), "qc_product_id": str(brief.id), "count": assigned},
        )

    logger.info(
        "cpv product bound to qc product",
        extra={"cpv_product_id": str(product.id), "qc_product_id": str(brief.id), "standards": len(selected)},
    )
    return product


async def _real_standard_ids(db: AsyncSession, standards: Sequence[object]) -> set[uuid.UUID]:
    """兜底虚拟标准不进库，只有真实标准才能被启用。"""
    from app.modules.quality.qc_report.models import QcStandard

    result: set[uuid.UUID] = set()
    for standard in standards:
        standard_id = getattr(standard, "id")
        if await db.get(QcStandard, standard_id) is not None:
            result.add(standard_id)
    return result


async def get_product_by_id(
    db: AsyncSession,
    product_id: uuid.UUID,
) -> CpvProduct:
    """获取产品"""
    product = await repo.get_product_by_id(db, product_id)
    if not product:
        raise NotFoundException("产品", str(product_id))
    return product


async def get_products(
    db: AsyncSession,
    keyword: str | None = None,
    status: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[CpvProduct], int]:
    """获取产品列表"""
    return await repo.get_products(db, keyword, status, page, page_size)


async def get_products_with_stats(
    db: AsyncSession,
    keyword: str | None = None,
    status: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[CpvProductListResponse], int]:
    """获取产品列表，并一次性聚合当页产品的统计指标。"""
    products, total = await repo.get_products(db, keyword, status, page, page_size)
    if not products:
        return [], total

    stats = await repo.get_product_stats(db, [product.id for product in products])

    result: list[CpvProductListResponse] = []
    for product in products:
        product_stats = stats.get(product.id, {})
        brief = None
        std_codes: list[str] = []
        cqa_item_count = 0
        if product.qc_product_id:
            brief = await qc_api.get_product_brief(db, product.qc_product_id)
            standards = await qc_api.list_standards(db, product.qc_product_id)
            std_codes = [standard.code for standard in standards]
            items = await qc_api.list_items(
                db,
                product.qc_product_id,
                standards[0].id if standards else None,
            )
            cqa_item_count = len({item.cqa_name for item in items if item.is_cqa and item.cqa_name})
        result.append(
            CpvProductListResponse(
                id=product.id,
                name=product.name,
                qc_product_id=product.qc_product_id,
                specification=product.specification,
                process_version=product.process_version,
                status=product.status,
                description=product.description,
                created_at=product.created_at,
                updated_at=product.updated_at,
                created_by=product.created_by,
                updated_by=product.updated_by,
                abbr=brief.abbr if brief else None,
                std_codes=std_codes,
                batch_count=brief.batch_count if brief else 0,
                cqa_item_count=cqa_item_count,
                cpp_parameter_count=product_stats.get("cpp_parameter_count", 0),
                cqa_parameter_count=product_stats.get("cqa_parameter_count", 0),
                cpp_batch_count=product_stats.get("cpp_batch_count", 0),
                cqa_batch_count=product_stats.get("cqa_batch_count", 0),
                last_batch_no=brief.last_batch_no if brief else None,
                avg_value=product_stats.get("avg_value"),
                cpk_value=product_stats.get("cpk_value"),
                abnormal_batch_count=product_stats.get("abnormal_batch_count", 0),
            )
        )

    return result, total


async def update_product(
    db: AsyncSession,
    product_id: uuid.UUID,
    data: CpvProductUpdate,
) -> CpvProduct:
    """更新产品"""
    product = await repo.update_product(db, product_id, data.model_dump(exclude_unset=True))
    if not product:
        raise NotFoundException("产品", str(product_id))
    return product


async def delete_product(
    db: AsyncSession,
    product_id: uuid.UUID,
) -> None:
    """删除产品"""
    success = await repo.delete_product(db, product_id)
    if not success:
        raise NotFoundException("产品", str(product_id))
