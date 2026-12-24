"""Production business workflows live here."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException
from app.modules.production.models import (
    Batch,
    BatchMaterial,
    BatchStatus,
    PlanStatus,
    PlanTask,
    ProductionPlan,
)
from app.modules.production.repository import ProductionRepository
from app.modules.production.schemas import (
    BatchCreate,
    BatchStatusUpdate,
    BatchUpdate,
    PlanTaskCreate,
    PlanTaskUpdate,
    ProductionPlanCreate,
    ProductionPlanUpdate,
)


class ProductionService:
    """Production module service"""

    def __init__(self, session: AsyncSession):
        self.session = session
        self.repo = ProductionRepository(session)

    # ============ Batch Operations ============

    async def get_batches(
        self,
        skip: int = 0,
        limit: int = 20,
        status: str | None = None,
        product_code: str | None = None,
        batch_no: str | None = None,
        exclude_cancelled: bool = False,
    ) -> tuple[list[Batch], int]:
        """获取批次列表"""
        return await self.repo.get_batches(
            skip,
            limit,
            status,
            product_code,
            batch_no,
            exclude_cancelled=exclude_cancelled,
        )

    async def get_batch(self, batch_id: uuid.UUID) -> Batch | None:
        """获取批次详情"""
        return await self.repo.get_batch_by_id(batch_id)

    async def create_batch(self, data: BatchCreate) -> Batch:
        """创建批次"""
        batch_data = data.model_dump()
        return await self.repo.create_batch(batch_data)

    async def update_batch(self, batch_id: uuid.UUID, data: BatchUpdate) -> Batch | None:
        """更新批次"""
        update_data = {k: v for k, v in data.model_dump().items() if v is not None}
        return await self.repo.update_batch(batch_id, update_data)

    async def update_batch_status(self, batch_id: uuid.UUID, data: BatchStatusUpdate) -> Batch | None:
        """更新批次状态"""
        batch = await self.repo.get_batch_by_id(batch_id)
        if not batch:
            return None

        # 状态流转校验
        valid_transitions = {
            BatchStatus.DRAFT: [BatchStatus.RELEASED, BatchStatus.CANCELLED],
            BatchStatus.RELEASED: [BatchStatus.IN_PROGRESS, BatchStatus.CANCELLED],
            BatchStatus.IN_PROGRESS: [BatchStatus.COMPLETED, BatchStatus.CANCELLED],
            BatchStatus.COMPLETED: [],
            BatchStatus.CANCELLED: [],
        }

        if data.status not in valid_transitions.get(batch.status, []):  # type: ignore[call-overload]
            # 数据库返回的 status 是字符串，直接访问 .value 会抛 AttributeError（500）
            from_status = getattr(batch.status, "value", batch.status)
            to_status = getattr(data.status, "value", data.status)
            raise BadRequestException(f"无效的状态转换: {from_status} -> {to_status}")

        # 处理状态变更的副作用
        update_data: dict[str, Any] = {"status": data.status}

        if data.status == BatchStatus.IN_PROGRESS and not batch.start_time:  # type: ignore[comparison-overlap]
            update_data["start_time"] = datetime.now()
        elif data.status == BatchStatus.COMPLETED:  # type: ignore[comparison-overlap]
            update_data["end_time"] = datetime.now()

        return await self.repo.update_batch(batch_id, update_data)

    async def delete_batch(self, batch_id: uuid.UUID) -> bool:
        """删除批次"""
        return await self.repo.delete_batch(batch_id)

    # ============ BatchMaterial Operations ============

    async def get_batch_materials(self, batch_id: uuid.UUID) -> list[BatchMaterial]:
        """获取批次物料列表"""
        return await self.repo.get_batch_materials(batch_id)

    async def add_batch_material(self, batch_id: uuid.UUID, data: dict[str, Any]) -> BatchMaterial:
        """添加批次物料"""
        data["batch_id"] = batch_id
        return await self.repo.create_batch_material(data)

    async def update_batch_material(self, material_id: uuid.UUID, data: dict[str, Any]) -> BatchMaterial | None:
        """更新批次物料"""
        return await self.repo.update_batch_material(material_id, data)

    async def delete_batch_material(self, material_id: uuid.UUID) -> bool:
        """删除批次物料"""
        return await self.repo.delete_batch_material(material_id)

    # ============ ProductionPlan Operations ============

    async def get_plans(
        self,
        skip: int = 0,
        limit: int = 20,
        status: str | None = None,
        plan_month: str | None = None,
    ) -> tuple[list[ProductionPlan], int]:
        """获取生产计划列表"""
        return await self.repo.get_plans(skip, limit, status, plan_month)

    async def get_plan(self, plan_id: uuid.UUID) -> ProductionPlan | None:
        """获取生产计划详情"""
        return await self.repo.get_plan_by_id(plan_id)

    async def create_plan(self, data: ProductionPlanCreate) -> ProductionPlan:
        """创建生产计划"""
        plan_data = data.model_dump()
        return await self.repo.create_plan(plan_data)

    async def update_plan(self, plan_id: uuid.UUID, data: ProductionPlanUpdate) -> ProductionPlan | None:
        """更新生产计划"""
        update_data = {k: v for k, v in data.model_dump().items() if v is not None}
        return await self.repo.update_plan(plan_id, update_data)

    async def approve_plan(self, plan_id: uuid.UUID) -> ProductionPlan | None:
        """批准生产计划"""
        plan = await self.repo.get_plan_by_id(plan_id)
        if not plan or plan.status != PlanStatus.DRAFT:
            return None
        return await self.repo.update_plan(plan_id, {"status": PlanStatus.APPROVED})

    async def start_plan(self, plan_id: uuid.UUID) -> ProductionPlan | None:
        """开始执行生产计划"""
        plan = await self.repo.get_plan_by_id(plan_id)
        if not plan or plan.status != PlanStatus.APPROVED:
            return None
        return await self.repo.update_plan(plan_id, {"status": PlanStatus.EXECUTING})

    async def complete_plan(self, plan_id: uuid.UUID) -> ProductionPlan | None:
        """完成生产计划"""
        plan = await self.repo.get_plan_by_id(plan_id)
        if not plan or plan.status != PlanStatus.EXECUTING:
            return None
        return await self.repo.update_plan(plan_id, {"status": PlanStatus.COMPLETED})

    async def delete_plan(self, plan_id: uuid.UUID) -> bool:
        """删除生产计划"""
        return await self.repo.delete_plan(plan_id)

    # ============ PlanTask Operations ============

    async def get_tasks(self, plan_id: uuid.UUID) -> list[PlanTask]:
        """获取计划任务列表"""
        return await self.repo.get_tasks_by_plan(plan_id)

    async def create_task(self, data: PlanTaskCreate) -> PlanTask:
        """创建计划任务"""
        task_data = data.model_dump()
        return await self.repo.create_task(task_data)

    async def update_task(self, task_id: uuid.UUID, data: PlanTaskUpdate) -> PlanTask | None:
        """更新计划任务"""
        update_data = {k: v for k, v in data.model_dump().items() if v is not None}
        return await self.repo.update_task(task_id, update_data)

    async def delete_task(self, task_id: uuid.UUID) -> bool:
        """删除计划任务"""
        return await self.repo.delete_task(task_id)
