"""生产计划主数据服务（M0）。

职责：增删改查、唯一性预检、被引用保护、审批人留痕。
单位固定 ``KG``；日批上限只在本模块维护，计划页不展示。
"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, DuplicateException, NotFoundException
from app.modules.production.master_data.models import (
    BatchSizeStatus,
    CustomerCatalog,
    PlanStep,
    PlanStepLink,
    PlanWorkshop,
    PlanWorkshopStep,
    ProductCatalog,
    Salesperson,
    StepBatchSize,
)
from app.modules.production.master_data.repository import MasterDataRepository
from app.modules.production.master_data.schemas import (
    CustomerCatalogUpsert,
    PlanStepLinkUpsert,
    PlanStepUpsert,
    PlanWorkshopStepUpsert,
    PlanWorkshopUpsert,
    ProductCatalogUpsert,
    SalespersonUpsert,
    StepBatchSizeUpsert,
)

logger = logging.getLogger(__name__)

MODULE = "production"
UNIT_KG = "KG"


class MasterDataService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repository = MasterDataRepository(session)

    # ── 车间 ────────────────────────────────────────────────────────────

    async def list_workshops(
        self,
        *,
        keyword: str | None = None,
        block: str | None = None,
        is_active: bool | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[PlanWorkshop], int]:
        return await self.repository.list_workshops(
            keyword=keyword,
            block=block,
            is_active=is_active,
            page=page,
            page_size=page_size,
        )

    async def create_workshop(self, payload: PlanWorkshopUpsert) -> PlanWorkshop:
        await self._ensure_workshop_code_unique(payload.code)
        workshop = PlanWorkshop(
            code=payload.code,
            name=payload.name,
            block=str(payload.block),
            clean_grade=payload.clean_grade,
            sort_order=payload.sort_order,
            is_active=payload.is_active,
            remark=payload.remark,
        )
        self.session.add(workshop)
        await self.session.flush()
        await self.session.refresh(workshop)
        logger.info("plan workshop created", extra={"biz_module": MODULE, "workshop_id": str(workshop.id)})
        return workshop

    async def update_workshop(self, workshop_id: uuid.UUID, payload: PlanWorkshopUpsert) -> PlanWorkshop:
        workshop = await self.repository.get_workshop(workshop_id)
        if workshop is None:
            raise NotFoundException("车间", str(workshop_id))
        await self._ensure_workshop_code_unique(payload.code, exclude_id=workshop.id)

        workshop.code = payload.code
        workshop.name = payload.name
        workshop.block = str(payload.block)
        workshop.clean_grade = payload.clean_grade
        workshop.sort_order = payload.sort_order
        workshop.is_active = payload.is_active
        workshop.remark = payload.remark
        await self.session.flush()
        await self.session.refresh(workshop)
        logger.info("plan workshop updated", extra={"biz_module": MODULE, "workshop_id": str(workshop.id)})
        return workshop

    async def delete_workshop(self, workshop_id: uuid.UUID) -> PlanWorkshop:
        workshop = await self.repository.get_workshop(workshop_id)
        if workshop is None:
            raise NotFoundException("车间", str(workshop_id))
        if await self.repository.count_workshop_refs(workshop.id) > 0:
            raise BadRequestException("车间已被车间可用工序或批量配置引用，请先解除引用再删除")

        workshop.is_deleted = True
        workshop.is_active = False
        await self.session.flush()
        await self.session.refresh(workshop)
        logger.info("plan workshop deleted", extra={"biz_module": MODULE, "workshop_id": str(workshop.id)})
        return workshop

    async def get_workshop_or_404(self, workshop_id: uuid.UUID) -> PlanWorkshop:
        workshop = await self.repository.get_workshop(workshop_id)
        if workshop is None:
            raise NotFoundException("车间", str(workshop_id))
        return workshop

    async def _ensure_workshop_code_unique(self, code: str, *, exclude_id: uuid.UUID | None = None) -> None:
        existing = await self.repository.get_workshop_by_code(code)
        if existing is not None and existing.id != exclude_id:
            raise DuplicateException("车间编码", code)

    # ── 工序 ────────────────────────────────────────────────────────────

    async def list_steps(
        self,
        *,
        keyword: str | None = None,
        product_id: uuid.UUID | None = None,
        step_type: str | None = None,
        is_active: bool | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[PlanStep], int]:
        return await self.repository.list_steps(
            keyword=keyword,
            product_id=product_id,
            step_type=step_type,
            is_active=is_active,
            page=page,
            page_size=page_size,
        )

    async def create_step(self, payload: PlanStepUpsert) -> PlanStep:
        await self._ensure_step_code_unique(payload.code)
        await self._require_product(payload.product_id)
        step = PlanStep(
            code=payload.code,
            name=payload.name,
            product_id=payload.product_id,
            step_type=str(payload.step_type),
            unit=UNIT_KG,
            yield_rate=payload.yield_rate,
            is_active=payload.is_active,
            remark=payload.remark,
        )
        self.session.add(step)
        await self.session.flush()
        await self.session.refresh(step)
        logger.info("plan step created", extra={"biz_module": MODULE, "step_id": str(step.id)})
        return step

    async def update_step(self, step_id: uuid.UUID, payload: PlanStepUpsert) -> PlanStep:
        step = await self.repository.get_step(step_id)
        if step is None:
            raise NotFoundException("工序", str(step_id))
        await self._ensure_step_code_unique(payload.code, exclude_id=step.id)
        await self._require_product(payload.product_id)

        step.code = payload.code
        step.name = payload.name
        step.product_id = payload.product_id
        step.step_type = str(payload.step_type)
        step.unit = UNIT_KG
        step.yield_rate = payload.yield_rate
        step.is_active = payload.is_active
        step.remark = payload.remark
        await self.session.flush()
        await self.session.refresh(step)
        logger.info("plan step updated", extra={"biz_module": MODULE, "step_id": str(step.id)})
        return step

    async def delete_step(self, step_id: uuid.UUID) -> PlanStep:
        step = await self.repository.get_step(step_id)
        if step is None:
            raise NotFoundException("工序", str(step_id))
        if await self.repository.count_step_refs(step.id) > 0:
            raise BadRequestException("工序已被车间可用工序、工序链或批量配置引用，请先解除引用再删除")

        step.is_deleted = True
        step.is_active = False
        await self.session.flush()
        await self.session.refresh(step)
        logger.info("plan step deleted", extra={"biz_module": MODULE, "step_id": str(step.id)})
        return step

    async def get_step_or_404(self, step_id: uuid.UUID) -> PlanStep:
        step = await self.repository.get_step(step_id)
        if step is None:
            raise NotFoundException("工序", str(step_id))
        return step

    async def _ensure_step_code_unique(self, code: str, *, exclude_id: uuid.UUID | None = None) -> None:
        existing = await self.repository.get_step_by_code(code)
        if existing is not None and existing.id != exclude_id:
            raise DuplicateException("工序编码", code)

    async def _require_product(self, product_id: uuid.UUID) -> ProductCatalog:
        product = await self.repository.get_product(product_id)
        if product is None:
            raise NotFoundException("产品档案", str(product_id))
        return product

    # ── 车间可用工序 ────────────────────────────────────────────────────

    async def list_workshop_steps(
        self,
        *,
        workshop_id: uuid.UUID | None = None,
        step_id: uuid.UUID | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[PlanWorkshopStep], int]:
        return await self.repository.list_workshop_steps(
            workshop_id=workshop_id,
            step_id=step_id,
            page=page,
            page_size=page_size,
        )

    async def create_workshop_step(self, payload: PlanWorkshopStepUpsert) -> PlanWorkshopStep:
        workshop = await self.repository.get_workshop(payload.workshop_id)
        if workshop is None:
            raise NotFoundException("车间", str(payload.workshop_id))
        step = await self.repository.get_step(payload.step_id)
        if step is None:
            raise NotFoundException("工序", str(payload.step_id))
        if await self.repository.find_workshop_step(payload.workshop_id, payload.step_id) is not None:
            raise DuplicateException("车间可用工序", f"{workshop.name} / {step.name}")

        link = PlanWorkshopStep(workshop_id=payload.workshop_id, step_id=payload.step_id)
        self.session.add(link)
        await self.session.flush()
        await self.session.refresh(link)
        logger.info("workshop step created", extra={"biz_module": MODULE, "workshop_step_id": str(link.id)})
        return link

    async def delete_workshop_step(self, link_id: uuid.UUID) -> PlanWorkshopStep:
        link = await self.repository.get_workshop_step(link_id)
        if link is None:
            raise NotFoundException("车间可用工序", str(link_id))
        link.is_deleted = True
        await self.session.flush()
        await self.session.refresh(link)
        logger.info("workshop step deleted", extra={"biz_module": MODULE, "workshop_step_id": str(link.id)})
        return link

    # ── 工序链 ──────────────────────────────────────────────────────────

    async def list_step_links(
        self,
        *,
        upstream_step_id: uuid.UUID | None = None,
        downstream_step_id: uuid.UUID | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[PlanStepLink], int]:
        return await self.repository.list_step_links(
            upstream_step_id=upstream_step_id,
            downstream_step_id=downstream_step_id,
            page=page,
            page_size=page_size,
        )

    async def create_step_link(self, payload: PlanStepLinkUpsert) -> PlanStepLink:
        await self._validate_step_link(payload)
        link = PlanStepLink(
            upstream_step_id=payload.upstream_step_id,
            downstream_step_id=payload.downstream_step_id,
            consumption_kg_per_batch=payload.consumption_kg_per_batch,
            remark=payload.remark,
        )
        self.session.add(link)
        await self.session.flush()
        await self.session.refresh(link)
        logger.info("plan step link created", extra={"biz_module": MODULE, "step_link_id": str(link.id)})
        return link

    async def update_step_link(self, link_id: uuid.UUID, payload: PlanStepLinkUpsert) -> PlanStepLink:
        link = await self.repository.get_step_link(link_id)
        if link is None:
            raise NotFoundException("工序链", str(link_id))
        existing = await self.repository.find_step_link(payload.upstream_step_id, payload.downstream_step_id)
        if existing is not None and existing.id != link.id:
            raise DuplicateException("工序链", f"{payload.upstream_step_id} → {payload.downstream_step_id}")
        await self._validate_step_link(payload, skip_duplicate_check=True)

        link.upstream_step_id = payload.upstream_step_id
        link.downstream_step_id = payload.downstream_step_id
        link.consumption_kg_per_batch = payload.consumption_kg_per_batch
        link.remark = payload.remark
        await self.session.flush()
        await self.session.refresh(link)
        logger.info("plan step link updated", extra={"biz_module": MODULE, "step_link_id": str(link.id)})
        return link

    async def delete_step_link(self, link_id: uuid.UUID) -> PlanStepLink:
        link = await self.repository.get_step_link(link_id)
        if link is None:
            raise NotFoundException("工序链", str(link_id))
        link.is_deleted = True
        await self.session.flush()
        await self.session.refresh(link)
        logger.info("plan step link deleted", extra={"biz_module": MODULE, "step_link_id": str(link.id)})
        return link

    async def _validate_step_link(self, payload: PlanStepLinkUpsert, *, skip_duplicate_check: bool = False) -> None:
        if payload.upstream_step_id == payload.downstream_step_id:
            raise BadRequestException("上游工序与下游工序不能相同")
        upstream = await self.repository.get_step(payload.upstream_step_id)
        if upstream is None:
            raise NotFoundException("上游工序", str(payload.upstream_step_id))
        downstream = await self.repository.get_step(payload.downstream_step_id)
        if downstream is None:
            raise NotFoundException("下游工序", str(payload.downstream_step_id))
        if skip_duplicate_check:
            return
        if await self.repository.find_step_link(payload.upstream_step_id, payload.downstream_step_id) is not None:
            raise DuplicateException("工序链", f"{upstream.name} → {downstream.name}")

    # ── 产品档案 ────────────────────────────────────────────────────────

    async def list_products(
        self,
        *,
        keyword: str | None = None,
        standard: str | None = None,
        product_type: str | None = None,
        block: str | None = None,
        is_active: bool | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[ProductCatalog], int]:
        return await self.repository.list_products(
            keyword=keyword,
            standard=standard,
            product_type=product_type,
            block=block,
            is_active=is_active,
            page=page,
            page_size=page_size,
        )

    async def create_product(self, payload: ProductCatalogUpsert) -> ProductCatalog:
        await self._ensure_product_unique(payload)
        product = ProductCatalog(
            code=payload.code,
            name=payload.name,
            standard=str(payload.standard),
            spec=payload.spec,
            unit=UNIT_KG,
            product_type=str(payload.product_type),
            block=str(payload.block),
            is_active=payload.is_active,
            remark=payload.remark,
        )
        self.session.add(product)
        await self.session.flush()
        await self.session.refresh(product)
        logger.info("product catalog created", extra={"biz_module": MODULE, "product_id": str(product.id)})
        return product

    async def update_product(self, product_id: uuid.UUID, payload: ProductCatalogUpsert) -> ProductCatalog:
        product = await self.repository.get_product(product_id)
        if product is None:
            raise NotFoundException("产品档案", str(product_id))
        await self._ensure_product_unique(payload, exclude_id=product.id)

        product.code = payload.code
        product.name = payload.name
        product.standard = str(payload.standard)
        product.spec = payload.spec
        product.unit = UNIT_KG
        product.product_type = str(payload.product_type)
        product.block = str(payload.block)
        product.is_active = payload.is_active
        product.remark = payload.remark
        await self.session.flush()
        await self.session.refresh(product)
        logger.info("product catalog updated", extra={"biz_module": MODULE, "product_id": str(product.id)})
        return product

    async def delete_product(self, product_id: uuid.UUID) -> ProductCatalog:
        product = await self.repository.get_product(product_id)
        if product is None:
            raise NotFoundException("产品档案", str(product_id))
        if await self.repository.count_product_refs(product.id) > 0:
            raise BadRequestException("产品档案已被工序引用，请先解除引用再删除")
        if await self.repository.count_product_sales_refs(product.id) > 0:
            raise BadRequestException("产品档案已被销售计划引用，不能删除，请改为停用（is_active=false）")

        product.is_deleted = True
        product.is_active = False
        await self.session.flush()
        await self.session.refresh(product)
        logger.info("product catalog deleted", extra={"biz_module": MODULE, "product_id": str(product.id)})
        return product

    async def get_product_or_404(self, product_id: uuid.UUID) -> ProductCatalog:
        product = await self.repository.get_product(product_id)
        if product is None:
            raise NotFoundException("产品档案", str(product_id))
        return product

    async def _ensure_product_unique(
        self,
        payload: ProductCatalogUpsert,
        *,
        exclude_id: uuid.UUID | None = None,
    ) -> None:
        by_code = await self.repository.get_product_by_code(payload.code)
        if by_code is not None and by_code.id != exclude_id:
            raise DuplicateException("产品编码", payload.code)
        by_name = await self.repository.get_product_by_name_standard(payload.name, str(payload.standard))
        if by_name is not None and by_name.id != exclude_id:
            raise DuplicateException("同品名+标准的产品", payload.name)

    # ── 客户 ────────────────────────────────────────────────────────────

    async def list_customers(
        self,
        *,
        keyword: str | None = None,
        customer_type: str | None = None,
        is_active: bool | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[CustomerCatalog], int]:
        return await self.repository.list_customers(
            keyword=keyword,
            customer_type=customer_type,
            is_active=is_active,
            page=page,
            page_size=page_size,
        )

    async def create_customer(self, payload: CustomerCatalogUpsert) -> CustomerCatalog:
        await self._ensure_customer_code_unique(payload.code)
        customer = CustomerCatalog(
            code=payload.code,
            name=payload.name,
            customer_type=str(payload.customer_type),
            is_active=payload.is_active,
            remark=payload.remark,
        )
        self.session.add(customer)
        await self.session.flush()
        await self.session.refresh(customer)
        logger.info("customer catalog created", extra={"biz_module": MODULE, "customer_id": str(customer.id)})
        return customer

    async def update_customer(self, customer_id: uuid.UUID, payload: CustomerCatalogUpsert) -> CustomerCatalog:
        customer = await self.repository.get_customer(customer_id)
        if customer is None:
            raise NotFoundException("客户", str(customer_id))
        await self._ensure_customer_code_unique(payload.code, exclude_id=customer.id)

        customer.code = payload.code
        customer.name = payload.name
        customer.customer_type = str(payload.customer_type)
        customer.is_active = payload.is_active
        customer.remark = payload.remark
        await self.session.flush()
        await self.session.refresh(customer)
        logger.info("customer catalog updated", extra={"biz_module": MODULE, "customer_id": str(customer.id)})
        return customer

    async def delete_customer(self, customer_id: uuid.UUID) -> CustomerCatalog:
        customer = await self.repository.get_customer(customer_id)
        if customer is None:
            raise NotFoundException("客户", str(customer_id))
        if await self.repository.count_customer_sales_refs(customer.id) > 0:
            raise BadRequestException("客户已被销售计划明细引用，不能删除，请改为停用（is_active=false）")
        customer.is_deleted = True
        customer.is_active = False
        await self.session.flush()
        await self.session.refresh(customer)
        logger.info("customer catalog deleted", extra={"biz_module": MODULE, "customer_id": str(customer.id)})
        return customer

    async def get_customer_or_404(self, customer_id: uuid.UUID) -> CustomerCatalog:
        customer = await self.repository.get_customer(customer_id)
        if customer is None:
            raise NotFoundException("客户", str(customer_id))
        return customer

    async def _ensure_customer_code_unique(self, code: str, *, exclude_id: uuid.UUID | None = None) -> None:
        existing = await self.repository.get_customer_by_code(code)
        if existing is not None and existing.id != exclude_id:
            raise DuplicateException("客户编码", code)

    # ── 业务员 ──────────────────────────────────────────────────────────

    async def list_salespeople(
        self,
        *,
        keyword: str | None = None,
        is_external: bool | None = None,
        is_active: bool | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[Salesperson], int]:
        return await self.repository.list_salespeople(
            keyword=keyword,
            is_external=is_external,
            is_active=is_active,
            page=page,
            page_size=page_size,
        )

    async def create_salesperson(self, payload: SalespersonUpsert) -> Salesperson:
        await self._ensure_salesperson_name_unique(payload.name)
        salesperson = Salesperson(
            name=payload.name,
            identity_user_id=payload.identity_user_id,
            is_external=payload.is_external,
            is_active=payload.is_active,
            remark=payload.remark,
        )
        self.session.add(salesperson)
        await self.session.flush()
        await self.session.refresh(salesperson)
        logger.info("salesperson created", extra={"biz_module": MODULE, "salesperson_id": str(salesperson.id)})
        return salesperson

    async def update_salesperson(self, salesperson_id: uuid.UUID, payload: SalespersonUpsert) -> Salesperson:
        salesperson = await self.repository.get_salesperson(salesperson_id)
        if salesperson is None:
            raise NotFoundException("业务员", str(salesperson_id))
        await self._ensure_salesperson_name_unique(payload.name, exclude_id=salesperson.id)

        salesperson.name = payload.name
        salesperson.identity_user_id = payload.identity_user_id
        salesperson.is_external = payload.is_external
        salesperson.is_active = payload.is_active
        salesperson.remark = payload.remark
        await self.session.flush()
        await self.session.refresh(salesperson)
        logger.info("salesperson updated", extra={"biz_module": MODULE, "salesperson_id": str(salesperson.id)})
        return salesperson

    async def delete_salesperson(self, salesperson_id: uuid.UUID) -> Salesperson:
        salesperson = await self.repository.get_salesperson(salesperson_id)
        if salesperson is None:
            raise NotFoundException("业务员", str(salesperson_id))
        if await self.repository.count_salesperson_sales_refs(salesperson.id) > 0:
            raise BadRequestException("业务员已被销售计划明细引用，不能删除，请改为停用（is_active=false）")
        salesperson.is_deleted = True
        salesperson.is_active = False
        await self.session.flush()
        await self.session.refresh(salesperson)
        logger.info("salesperson deleted", extra={"biz_module": MODULE, "salesperson_id": str(salesperson.id)})
        return salesperson

    async def get_salesperson_or_404(self, salesperson_id: uuid.UUID) -> Salesperson:
        salesperson = await self.repository.get_salesperson(salesperson_id)
        if salesperson is None:
            raise NotFoundException("业务员", str(salesperson_id))
        return salesperson

    async def _ensure_salesperson_name_unique(self, name: str, *, exclude_id: uuid.UUID | None = None) -> None:
        existing = await self.repository.get_salesperson_by_name(name)
        if existing is not None and existing.id != exclude_id:
            raise DuplicateException("业务员姓名", name)

    # ── 批量与日批上限 ──────────────────────────────────────────────────

    async def list_batch_sizes(
        self,
        *,
        workshop_id: uuid.UUID | None = None,
        step_id: uuid.UUID | None = None,
        status: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[StepBatchSize], int]:
        return await self.repository.list_batch_sizes(
            workshop_id=workshop_id,
            step_id=step_id,
            status=status,
            page=page,
            page_size=page_size,
        )

    async def create_batch_size(self, payload: StepBatchSizeUpsert, *, actor: Any = None) -> StepBatchSize:
        await self._validate_batch_size_scope(payload)
        if (
            await self.repository.find_batch_size(
                workshop_id=payload.workshop_id,
                step_id=payload.step_id,
                equipment_code=payload.equipment_code,
                effective_from=payload.effective_from,
            )
            is not None
        ):
            raise DuplicateException("该车间+工序+设备+生效日期的批量配置", str(payload.effective_from))

        item = StepBatchSize(
            workshop_id=payload.workshop_id,
            step_id=payload.step_id,
            equipment_code=payload.equipment_code,
            equipment_name=payload.equipment_name,
            batch_size_kg=payload.batch_size_kg,
            daily_batch_limit=payload.daily_batch_limit,
            status=str(payload.status),
            effective_from=payload.effective_from,
            remark=payload.remark,
        )
        self._stamp_approval(item, payload.status, actor)
        self.session.add(item)
        await self.session.flush()
        await self.session.refresh(item)
        logger.info("step batch size created", extra={"biz_module": MODULE, "batch_size_id": str(item.id)})
        return item

    async def update_batch_size(
        self,
        batch_size_id: uuid.UUID,
        payload: StepBatchSizeUpsert,
        *,
        actor: Any = None,
    ) -> StepBatchSize:
        item = await self.repository.get_batch_size(batch_size_id)
        if item is None:
            raise NotFoundException("批量配置", str(batch_size_id))
        await self._validate_batch_size_scope(payload)
        duplicate = await self.repository.find_batch_size(
            workshop_id=payload.workshop_id,
            step_id=payload.step_id,
            equipment_code=payload.equipment_code,
            effective_from=payload.effective_from,
        )
        if duplicate is not None and duplicate.id != item.id:
            raise DuplicateException("该车间+工序+设备+生效日期的批量配置", str(payload.effective_from))

        item.workshop_id = payload.workshop_id
        item.step_id = payload.step_id
        item.equipment_code = payload.equipment_code
        item.equipment_name = payload.equipment_name
        item.batch_size_kg = payload.batch_size_kg
        item.daily_batch_limit = payload.daily_batch_limit
        item.status = str(payload.status)
        item.effective_from = payload.effective_from
        item.remark = payload.remark
        self._stamp_approval(item, payload.status, actor)
        await self.session.flush()
        await self.session.refresh(item)
        logger.info("step batch size updated", extra={"biz_module": MODULE, "batch_size_id": str(item.id)})
        return item

    async def delete_batch_size(self, batch_size_id: uuid.UUID) -> StepBatchSize:
        item = await self.repository.get_batch_size(batch_size_id)
        if item is None:
            raise NotFoundException("批量配置", str(batch_size_id))
        item.is_deleted = True
        await self.session.flush()
        await self.session.refresh(item)
        logger.info("step batch size deleted", extra={"biz_module": MODULE, "batch_size_id": str(item.id)})
        return item

    async def get_batch_size_or_404(self, batch_size_id: uuid.UUID) -> StepBatchSize:
        item = await self.repository.get_batch_size(batch_size_id)
        if item is None:
            raise NotFoundException("批量配置", str(batch_size_id))
        return item

    async def _validate_batch_size_scope(self, payload: StepBatchSizeUpsert) -> None:
        if await self.repository.get_workshop(payload.workshop_id) is None:
            raise NotFoundException("车间", str(payload.workshop_id))
        if await self.repository.get_step(payload.step_id) is None:
            raise NotFoundException("工序", str(payload.step_id))

    def _stamp_approval(self, item: StepBatchSize, status: str, actor: Any) -> None:
        """状态改为已审批时记录审批人与时间（系统内留痕，不接飞书审批）。"""
        if status != str(BatchSizeStatus.APPROVED) or item.approved_at is not None:
            return
        item.approved_at = datetime.now(UTC)
        if actor is not None:
            item.approved_by = getattr(actor, "id", None)
            item.approved_by_name = getattr(actor, "name", None)
