"""Drug service: business logic."""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, NotFoundException
from app.modules.registration import repository as repo
from app.modules.registration.models.drug import Drug
from app.modules.registration.models.review import ReviewNode
from app.modules.registration.schemas.drug import DrugCreate, DrugUpdate, NodeStageSummary
from app.modules.registration.service.prediction import load_calendar, locate_stage_light
from app.modules.registration.service.time import today as beijing_today


async def create_drug(db: AsyncSession, data: DrugCreate) -> Drug:
    """创建药品"""
    return await repo.create_drug(db, data.model_dump())


async def get_drugs(db: AsyncSession) -> list[Drug]:
    """获取所有药品"""
    return await repo.get_drugs(db)


async def get_drugs_with_stage(db: AsyncSession) -> list[tuple[Drug, NodeStageSummary]]:
    """获取所有药品及其当前阶段摘要（列表接口用，不含历史统计区间）。

    节假日集合只加载一次并复用于全部品种，避免每品种重复查询。
    """
    drugs = await repo.get_drugs(db)
    if not drugs:
        return []
    holidays, makeups = await load_calendar(db)
    configs = ReviewNode.get_all()
    today = beijing_today()
    result: list[tuple[Drug, NodeStageSummary]] = []
    for drug in drugs:
        node_records = {n.node_index: n for n in drug.nodes}
        _, summary, _ = locate_stage_light(
            drug.acceptance_date,
            node_records,
            configs,
            holidays,
            makeups,
            today,
        )
        result.append((drug, summary))
    return result


async def get_drug(db: AsyncSession, drug_id: uuid.UUID) -> Drug:
    """获取单个药品"""
    drug = await repo.get_drug_by_id(db, drug_id)
    if not drug:
        raise NotFoundException("药品", str(drug_id))
    return drug


async def update_drug(
    db: AsyncSession,
    drug_id: uuid.UUID,
    data: DrugUpdate,
) -> Drug:
    """更新药品"""
    # 检查药品是否存在
    await get_drug(db, drug_id)

    # 更新药品基本信息
    update_data = data.model_dump(exclude_unset=True, exclude={"nodes"})
    if update_data:
        await repo.update_drug(db, drug_id, update_data)

    # 更新节点信息
    if data.nodes:
        for node_update in data.nodes:
            existing_nodes = await repo.get_drug_nodes(db, drug_id)
            existing = any(n.node_index == node_update.node_index for n in existing_nodes)
            node_data = node_update.model_dump(exclude_unset=True)
            # 同一次请求显式同时设置完成日期和跳过 → 拒绝
            if (
                "actual_date" in node_update.model_fields_set
                and "skipped" in node_update.model_fields_set
                and node_update.actual_date is not None
                and node_update.skipped
            ):
                raise BadRequestException(f"节点 {node_update.node_index} 不能同时设置完成日期和跳过标记")
            # 只设置一方时自动清除另一方，保持互斥
            if node_data.get("skipped"):
                node_data["actual_date"] = None
            if node_data.get("actual_date") is not None:
                node_data["skipped"] = False
            if existing:
                await repo.update_drug_node(db, drug_id, node_update.node_index, node_data)
            else:
                await repo.create_drug_node(
                    db,
                    {
                        "drug_id": drug_id,
                        "node_index": node_update.node_index,
                        "actual_date": node_update.actual_date,
                        "skipped": node_update.skipped or False,
                        "resume_review_date": node_update.resume_review_date,
                    },
                )

    # 节点变化后回写关联注册项目（全部节点完成 → 项目置已获批）
    # 延迟导入避免与 project 服务循环依赖
    from app.modules.registration.service.project import sync_from_drug

    await sync_from_drug(db, drug_id)

    # 返回更新后的药品
    return await get_drug(db, drug_id)


async def delete_drug(db: AsyncSession, drug_id: uuid.UUID) -> None:
    """删除药品"""
    await get_drug(db, drug_id)  # 确保存在
    await repo.delete_drug(db, drug_id)
