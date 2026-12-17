"""物料档案（物料主数据）维护。

独立于入库台账与飞书同步：这里的新增、修改、删除只写
``warehouse.material_masters``，不生成入库记录、不调用飞书接口。
"""

from __future__ import annotations

import logging
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import DuplicateException, NotFoundException
from app.modules.warehouse.models import MaterialMaster
from app.modules.warehouse.repository import WarehouseRepository
from app.modules.warehouse.schemas import MaterialMasterUpsert

logger = logging.getLogger(__name__)

MODULE = "warehouse"


class MaterialMasterService:
    """物料档案增删改查；编码与「名称+规格」在未删除数据内唯一。"""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repository = WarehouseRepository(session)

    async def list_materials(
        self,
        *,
        keyword: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[MaterialMaster], int]:
        return await self.repository.list_material_masters(keyword=keyword, page=page, page_size=page_size)

    async def create_material(self, payload: MaterialMasterUpsert) -> MaterialMaster:
        await self._ensure_unique(payload)
        material = MaterialMaster(
            material_code=payload.material_code,
            name=payload.name,
            spec=payload.spec,
            unit=payload.unit,
            supplier_name=payload.supplier_name,
            producer_name=payload.producer_name,
            material_attribute=payload.material_attribute,
            belongs_to=payload.belongs_to,
            source=payload.source,
            is_active=payload.is_active,
            remark=payload.remark,
        )
        self.session.add(material)
        await self.session.flush()
        await self.session.refresh(material)
        logger.info(
            "material master created",
            extra={
                "biz_module": MODULE,
                "material_id": str(material.id),
                "material_code": material.material_code,
                "source": material.source,
            },
        )
        return material

    async def update_material(self, material_id: UUID, payload: MaterialMasterUpsert) -> MaterialMaster:
        material = await self.repository.get_material_master(material_id)
        if material is None:
            raise NotFoundException("物料档案", str(material_id))
        await self._ensure_unique(payload, exclude_id=material.id)

        material.material_code = payload.material_code
        material.name = payload.name
        material.spec = payload.spec
        material.unit = payload.unit
        material.supplier_name = payload.supplier_name
        material.producer_name = payload.producer_name
        material.material_attribute = payload.material_attribute
        material.belongs_to = payload.belongs_to
        material.is_active = payload.is_active
        material.remark = payload.remark
        await self.session.flush()
        await self.session.refresh(material)
        logger.info(
            "material master updated",
            extra={"biz_module": MODULE, "material_id": str(material.id)},
        )
        return material

    async def delete_material(self, material_id: UUID) -> MaterialMaster:
        material = await self.repository.get_material_master(material_id)
        if material is None:
            raise NotFoundException("物料档案", str(material_id))

        material.is_deleted = True
        material.is_active = False
        await self.session.flush()
        await self.session.refresh(material)
        logger.info(
            "material master deleted",
            extra={"biz_module": MODULE, "material_id": str(material.id)},
        )
        return material

    async def _ensure_unique(self, payload: MaterialMasterUpsert, *, exclude_id: UUID | None = None) -> None:
        if payload.material_code:
            duplicate_code = await self.repository.get_material_master_by_code(payload.material_code)
            if duplicate_code is not None and duplicate_code.id != exclude_id:
                raise DuplicateException("物料编码", payload.material_code)

        duplicate_material = await self.repository.get_material_master_by_name_spec(payload.name, payload.spec)
        if duplicate_material is not None and duplicate_material.id != exclude_id:
            label = f"{payload.name} / {payload.spec}" if payload.spec else payload.name
            raise DuplicateException("同名称+规格的物料", label)
