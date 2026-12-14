"""CPV Product service layer."""

import logging
import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException, NotFoundException
from app.modules.quality.cpv import repository as repo
from app.modules.quality.cpv.models.cpv_batch import CpvBatch
from app.modules.quality.cpv.models.cpv_parameter import CpvParameter
from app.modules.quality.cpv.models.cpv_product import CpvProduct
from app.modules.quality.cpv.models.cpv_product_standard import CpvProductStandard
from app.modules.quality.cpv.models.cpv_value import CpvValue
from app.modules.quality.cpv.schemas import CpvProductCreate, CpvProductListResponse, CpvProductUpdate
from app.modules.quality.qc_report import public_api as qc_api
from app.modules.quality.qc_report.models import QcBatch

logger = logging.getLogger(__name__)


async def create_product(
    db: AsyncSession,
    data: CpvProductCreate,
) -> CpvProduct:
    """绑定质量检验品种并保存启用的标准。

    品种名称从 QC 品种带入，不再本地维护。
    一个 CPV 品种只启用一个标准；同一 QC 品种的不同标准分别建 CPV 品种，
    因此重复校验的口径是「同一品种 + 同一标准」。
    """
    # 兼容历史调用：未绑定 QC 品种时按自建产品处理（CQA 页会提示先绑定）
    if data.qc_product_id is None:
        if not data.name:
            raise AppException(status_code=400, message="请选择要绑定的质量检验品种")
        payload = data.model_dump(exclude={"standard_ids", "standard_cqa", "qc_product_id", "cqa_item_ids"})
        return await repo.create_product(db, payload)

    brief = await qc_api.get_product_brief(db, data.qc_product_id)
    if brief is None:
        raise AppException(status_code=400, message="质量检验台账中没有这个品种，请先在质量检验中建档")

    # 真实绑定：品种没有质量标准时先落库建一条（含各项目限值），
    # 否则只能拿到临时虚拟标准，写 cpv_product_standards 时会因外键校验被丢弃。
    valid_ids = await qc_api.real_standard_ids(db, brief.id)
    if not valid_ids:
        ensured = await qc_api.ensure_default_standard(db, brief.id)
        if ensured is not None:
            logger.info(
                "cpv product ensured default standard",
                extra={"qc_product_id": str(brief.id), "standard": str(ensured.id)},
            )
        valid_ids = await qc_api.real_standard_ids(db, brief.id)

    standards = await qc_api.list_standards(db, brief.id)

    # 目标标准与各自的 CQA 项目集合：优先用 standard_cqa（多标准分组），
    # 否则回退旧字段（standard_ids 取第一个 + 一套 cqa_item_ids）
    groups: list[tuple[uuid.UUID, list[uuid.UUID] | None]] = []
    seen: set[uuid.UUID] = set()
    dropped: list[uuid.UUID] = []
    for group in data.standard_cqa:
        if group.standard_id not in valid_ids:
            dropped.append(group.standard_id)
            continue
        if group.standard_id in seen:
            continue
        seen.add(group.standard_id)
        groups.append((group.standard_id, list(group.cqa_item_ids)))

    if dropped:
        logger.warning(
            "cpv create dropped invalid standards",
            extra={"qc_product_id": str(brief.id), "count": len(dropped)},
        )

    if not groups:
        requested = [standard_id for standard_id in data.standard_ids if standard_id in valid_ids]
        if requested:
            groups = [(requested[0], data.cqa_item_ids)]
        elif valid_ids:
            default = next(
                (standard for standard in standards if standard.is_default and standard.id in valid_ids),
                None,
            )
            fallback_id = default.id if default is not None else next(iter(valid_ids))
            groups = [(fallback_id, data.cqa_item_ids)]

    selected = [standard_id for standard_id, _ in groups]

    # 重复校验：同一 QC 品种下，已存在「标准集合完全相同」的 CPV 品种才拦
    if selected:
        existing = (
            await db.execute(
                select(CpvProduct.id, CpvProductStandard.qc_standard_id)
                .join(CpvProductStandard, CpvProductStandard.cpv_product_id == CpvProduct.id)
                .where(
                    CpvProduct.qc_product_id == data.qc_product_id,
                    CpvProduct.is_deleted == False,  # noqa: E712
                    CpvProductStandard.is_deleted == False,  # noqa: E712
                )
            )
        ).all()
        by_product: dict[uuid.UUID, set[uuid.UUID]] = {}
        for product_id, standard_id in existing:
            by_product.setdefault(product_id, set()).add(standard_id)
        target_set = set(selected)
        if any(group_set == target_set for group_set in by_product.values()):
            raise AppException(
                status_code=409,
                message="该检验品种下已存在标准完全相同的 CPV 品种，请调整标准组合或直接进入已有品种",
            )

    payload = data.model_dump(exclude={"standard_ids", "standard_cqa", "qc_product_id", "cqa_item_ids"})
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

    # 按组写各自标准的 CQA 标记：哪个标准下勾的项目只落到那个标准
    for standard_id, item_ids in groups:
        if item_ids is None:
            logger.info(
                "cpv standard without cqa selection",
                extra={
                    "cpv_product_id": str(product.id),
                    "qc_product_id": str(brief.id),
                    "standard": str(standard_id),
                },
            )
            continue
        assigned = await qc_api.assign_cqa_items(db, brief.id, item_ids, standard_id)
        logger.info(
            "cpv cqa items assigned",
            extra={
                "cpv_product_id": str(product.id),
                "qc_product_id": str(brief.id),
                "standard": str(standard_id),
                "count": assigned,
            },
        )

    logger.info(
        "cpv product bound to qc product",
        extra={
            "cpv_product_id": str(product.id),
            "qc_product_id": str(brief.id),
            "standards": len(selected),
            "groups": len(groups),
        },
    )
    return product


async def _standard_ids_for_display(standards: Sequence[object]) -> set[uuid.UUID]:
    """仅供展示层做去重，不再用于校验真实标准（校验交给 qc_report.real_standard_ids）。"""
    return {getattr(standard, "id") for standard in standards}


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


async def _latest_batch_of_standards(
    db: AsyncSession,
    standard_ids: list[uuid.UUID],
) -> str | None:
    """这些标准下最近入库的批号：取批号数字最大的那条（批号递增即越新）。"""
    if not standard_ids:
        return None
    row = (
        await db.execute(
            select(QcBatch.batch_no)
            .where(
                QcBatch.standard_id.in_(standard_ids),
                QcBatch.is_deleted == False,  # noqa: E712
            )
            .order_by(*qc_api.batch_no_sort_key())
            .limit(1)
        )
    ).scalar_one_or_none()
    return row


async def _count_batches_of_standards(
    db: AsyncSession,
    standard_ids: list[uuid.UUID],
) -> int:
    """这些标准下覆盖的去重批号数（同一批号在多个标准下只算一次）。"""
    if not standard_ids:
        return 0
    return int(
        (
            await db.execute(
                select(func.count(func.distinct(QcBatch.batch_no))).where(
                    QcBatch.standard_id.in_(standard_ids),
                    QcBatch.is_deleted == False,  # noqa: E712
                )
            )
        ).scalar_one()
    )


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
        cqa_batch_count = 0
        last_batch_no: str | None = None
        if product.qc_product_id:
            brief = await qc_api.get_product_brief(db, product.qc_product_id)
            all_standards = await qc_api.list_standards(db, product.qc_product_id)
            # 只展示该 CPV 品种已关联的标准：QC 台账里新建的标准不会自动出现在这里，
            # 需要先在 CQA 页「＋ 添加标准」关联并勾选考察项。
            linked_ids = set(
                (
                    await db.execute(
                        select(CpvProductStandard.qc_standard_id).where(
                            CpvProductStandard.cpv_product_id == product.id,
                            CpvProductStandard.is_deleted == False,  # noqa: E712
                        )
                    )
                )
                .scalars()
                .all()
            )
            # 只返回真实绑定：没有绑定就是空列表，交给界面走空态
            standards = [standard for standard in all_standards if standard.id in linked_ids]
            std_codes = [standard.code for standard in standards]
            if standards:
                # 只统计已绑定标准下的考察项；没有绑定就是 0，
                # 不能拿品种全部项目凑出数字（历史 bug：未绑定也显示 14 项）
                items = await qc_api.list_items(db, product.qc_product_id, standards[0].id)
                cqa_item_count = len({item.cqa_name for item in items if item.is_cqa and item.cqa_name})
                cqa_batch_count = await _count_batches_of_standards(db, [s.id for s in standards])
                last_batch_no = await _latest_batch_of_standards(db, [s.id for s in standards])
            else:
                cqa_item_count = 0
                cqa_batch_count = 0
                last_batch_no = None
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
                cqa_batch_count=cqa_batch_count,
                last_batch_no=last_batch_no,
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
    user_id: uuid.UUID | None = None,
) -> None:
    """删除产品（软删），并联动软删它的质量标准绑定。

    以前只软删 cpv_products 一行，绑定行留在 cpv_product_standards 里继续有效，
    会让「删除标准」的有效性判断查到指向已删品种的残留行。
    """
    product = await db.get(CpvProduct, product_id)
    if product is None or product.is_deleted:
        raise NotFoundException("产品", str(product_id))

    product.is_deleted = True
    product.updated_by = user_id

    # 连带清理这个品种自己的工艺数据（值 → 批次 → 参数），
    # 否则品种删了，参数与批次还留在库里成为孤儿
    now = datetime.now(UTC)
    batch_ids = list(
        (
            await db.execute(
                select(CpvBatch.id).where(
                    CpvBatch.product_id == product_id,
                    CpvBatch.is_deleted == False,  # noqa: E712
                )
            )
        )
        .scalars()
        .all()
    )
    deleted_values = 0
    if batch_ids:
        result = await db.execute(
            update(CpvValue)
            .where(CpvValue.batch_id.in_(batch_ids), CpvValue.is_deleted == False)  # noqa: E712
            .values(is_deleted=True, updated_at=now)
        )
        deleted_values = int(getattr(result, "rowcount", 0) or 0)

    await db.execute(
        update(CpvBatch)
        .where(CpvBatch.product_id == product_id, CpvBatch.is_deleted == False)  # noqa: E712
        .values(is_deleted=True, updated_at=now)
    )
    await db.execute(
        update(CpvParameter)
        .where(CpvParameter.product_id == product_id, CpvParameter.is_deleted == False)  # noqa: E712
        .values(is_deleted=True, updated_at=now)
    )
    logger.info(
        "cpv product deleted with own data",
        extra={
            "biz_module": "quality",
            "cpv_product_id": str(product_id),
            "batches": len(batch_ids),
            "values": deleted_values,
        },
    )

    await db.execute(
        update(CpvProductStandard)
        .where(
            CpvProductStandard.cpv_product_id == product_id,
            CpvProductStandard.is_deleted == False,  # noqa: E712
        )
        .values(is_deleted=True, updated_at=func.now(), updated_by=user_id)
    )
    await db.flush()

    # 统计解除了几条绑定，便于日志核对
    detached = (
        await db.execute(
            select(func.count())
            .select_from(CpvProductStandard)
            .where(
                CpvProductStandard.cpv_product_id == product_id,
                CpvProductStandard.is_deleted == True,  # noqa: E712
            )
        )
    ).scalar_one()
    await db.commit()

    logger.info(
        "cpv product deleted",
        extra={
            "cpv_product_id": str(product_id),
            "detached_standards": int(detached),
        },
    )


async def attach_standard(
    db: AsyncSession,
    cpv_product_id: uuid.UUID,
    standard_id: uuid.UUID,
    cqa_item_ids: list[uuid.UUID] | None,
    user_id: uuid.UUID | None = None,
    qc_product_id: uuid.UUID | None = None,
) -> CpvProduct:
    """给已有 CPV 品种追加一个质量标准，可同时配置该标准下的 CQA 项目。

    新建品种时只绑一个标准；其余标准在品种建好后从这里追加，
    每个标准各有一套 CQA 考察项（标准级隔离）。
    """
    product = await db.get(CpvProduct, cpv_product_id)
    if product is None or product.is_deleted:
        raise NotFoundException("CPV 品种", str(cpv_product_id))
    if product.qc_product_id is None:
        # 原质检品种被删后指针已清空：首次重新关联时必须指认是哪个质检品种
        if qc_product_id is None:
            raise AppException(status_code=400, message="请先选择质量检验品种")
        brief = await qc_api.get_product_brief(db, qc_product_id)
        if brief is None:
            raise AppException(status_code=400, message="所选质量检验品种不存在或已删除")
        # 应用层显式校验占用，避免依赖唯一索引抛出 IntegrityError
        taken = (
            await db.execute(
                select(CpvProduct.id).where(
                    CpvProduct.qc_product_id == qc_product_id,
                    CpvProduct.is_deleted == False,  # noqa: E712
                    CpvProduct.id != cpv_product_id,
                )
            )
        ).scalar_one_or_none()
        if taken is not None:
            raise AppException(
                status_code=409,
                message="该质量检验品种已被另一个持续工艺验证品种绑定",
            )
        product.qc_product_id = qc_product_id
        await db.flush()

    valid_ids = await qc_api.real_standard_ids(db, product.qc_product_id)
    if standard_id not in valid_ids:
        raise AppException(status_code=400, message="该标准不属于此品种绑定的质量检验品种")

    attached = (
        await db.execute(
            select(CpvProductStandard.id).where(
                CpvProductStandard.cpv_product_id == cpv_product_id,
                CpvProductStandard.qc_standard_id == standard_id,
                CpvProductStandard.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one_or_none()
    if attached is not None:
        raise AppException(status_code=409, message="该标准已经关联过，无需重复添加")

    order = (
        await db.execute(
            select(func.count())
            .select_from(CpvProductStandard)
            .where(
                CpvProductStandard.cpv_product_id == cpv_product_id,
                CpvProductStandard.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one()
    db.add(
        CpvProductStandard(
            cpv_product_id=cpv_product_id,
            qc_standard_id=standard_id,
            sort_order=int(order or 0),
            created_by=user_id,
            updated_by=user_id,
        )
    )
    await db.flush()

    if cqa_item_ids is not None:
        assigned = await qc_api.assign_cqa_items(db, product.qc_product_id, cqa_item_ids, standard_id)
        logger.info(
            "cpv standard attached with cqa",
            extra={
                "cpv_product_id": str(cpv_product_id),
                "standard": str(standard_id),
                "count": assigned,
            },
        )

    logger.info(
        "cpv standard attached",
        extra={"cpv_product_id": str(cpv_product_id), "standard": str(standard_id)},
    )
    return product
