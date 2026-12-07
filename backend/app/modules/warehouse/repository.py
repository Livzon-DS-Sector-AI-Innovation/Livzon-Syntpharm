"""Warehouse database queries live here."""

from datetime import UTC, date, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import Float, asc, case, cast, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.warehouse.models import (
    InboundSyncLog,
    MaterialMaster,
    PackagingMaterialInventory,
    ProductInventory,
    RawMaterialInboundRecord,
    RawMaterialInventory,
    TankerInboundRecord,
    TankerMaterialRule,
    WarehouseFeishuConfig,
    WarehouseFeishuField,
    WarehouseFeishuRecord,
    WarehouseFeishuTable,
)
from app.platform.permission.service.authorization import PermissionContext
from app.platform.permission.service.data_scope import apply_scope_filter


class WarehouseRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    @staticmethod
    def _json_scalar_text(json_value) -> Any:  # type: ignore[no-untyped-def]
        json_type = func.jsonb_typeof(json_value)
        return case(
            (json_type.in_(("string", "number", "boolean")), json_value.astext),
            else_=None,
        )

    @classmethod
    def _feishu_field_display_text(cls, field: str) -> Any:
        field_value = WarehouseFeishuRecord.fields[field]
        first_item = field_value[0]
        nested_value = field_value["value"]
        nested_value_first_item = nested_value[0]

        return func.coalesce(
            cls._json_scalar_text(field_value),
            field_value["text"].astext,
            field_value["name"].astext,
            field_value["title"].astext,
            field_value["display_name"].astext,
            field_value["number"].astext,
            field_value["amount"].astext,
            cls._json_scalar_text(nested_value),
            nested_value["text"].astext,
            nested_value["name"].astext,
            nested_value["number"].astext,
            nested_value["amount"].astext,
            cls._json_scalar_text(first_item),
            first_item["text"].astext,
            first_item["name"].astext,
            first_item["number"].astext,
            first_item["amount"].astext,
            cls._json_scalar_text(nested_value_first_item),
            nested_value_first_item["text"].astext,
            nested_value_first_item["name"].astext,
            nested_value_first_item["number"].astext,
            nested_value_first_item["amount"].astext,
            field_value.astext,
        )

    async def list_raw_materials(self) -> list[RawMaterialInventory]:
        result = await self.session.execute(
            select(RawMaterialInventory)
            .where(RawMaterialInventory.is_deleted.is_(False))
            .order_by(
                asc(RawMaterialInventory.product_line),
                asc(RawMaterialInventory.code),
                asc(RawMaterialInventory.name),
            )
        )
        return list(result.scalars().all())

    async def list_packaging_materials(self) -> list[PackagingMaterialInventory]:
        result = await self.session.execute(
            select(PackagingMaterialInventory)
            .where(PackagingMaterialInventory.is_deleted.is_(False))
            .order_by(
                asc(PackagingMaterialInventory.product_line),
                asc(PackagingMaterialInventory.code),
                asc(PackagingMaterialInventory.name),
            )
        )
        return list(result.scalars().all())

    async def list_products(self) -> list[ProductInventory]:
        result = await self.session.execute(
            select(ProductInventory)
            .where(ProductInventory.is_deleted.is_(False))
            .order_by(
                asc(ProductInventory.name),
                asc(ProductInventory.spec),
            )
        )
        return list(result.scalars().all())

    async def get_raw_material_by_import_key(self, import_key: str) -> RawMaterialInventory | None:
        result = await self.session.execute(
            select(RawMaterialInventory).where(RawMaterialInventory.import_key == import_key)
        )
        return result.scalar_one_or_none()

    async def get_packaging_material_by_import_key(self, import_key: str) -> PackagingMaterialInventory | None:
        result = await self.session.execute(
            select(PackagingMaterialInventory).where(PackagingMaterialInventory.import_key == import_key)
        )
        return result.scalar_one_or_none()

    async def get_product_by_import_key(self, import_key: str) -> ProductInventory | None:
        result = await self.session.execute(select(ProductInventory).where(ProductInventory.import_key == import_key))
        return result.scalar_one_or_none()

    async def create_raw_material(self, item: RawMaterialInventory) -> RawMaterialInventory:
        self.session.add(item)
        await self.session.flush()
        return item

    async def create_packaging_material(self, item: PackagingMaterialInventory) -> PackagingMaterialInventory:
        self.session.add(item)
        await self.session.flush()
        return item

    async def create_product(self, item: ProductInventory) -> ProductInventory:
        self.session.add(item)
        await self.session.flush()
        return item

    async def list_tanker_rules(self, *, active_only: bool = False) -> list[TankerMaterialRule]:
        conditions = [TankerMaterialRule.is_deleted.is_(False)]
        if active_only:
            conditions.append(TankerMaterialRule.is_active.is_(True))
        result = await self.session.execute(
            select(TankerMaterialRule)
            .where(*conditions)
            .order_by(asc(TankerMaterialRule.material_name), asc(TankerMaterialRule.created_at))
        )
        return list(result.scalars().all())

    async def get_tanker_rule(self, rule_id: UUID) -> TankerMaterialRule | None:
        result = await self.session.execute(
            select(TankerMaterialRule).where(
                TankerMaterialRule.is_deleted.is_(False),
                TankerMaterialRule.id == rule_id,
            )
        )
        return result.scalar_one_or_none()

    async def get_tanker_rule_by_name(self, material_name: str) -> TankerMaterialRule | None:
        result = await self.session.execute(
            select(TankerMaterialRule).where(
                TankerMaterialRule.is_deleted.is_(False),
                TankerMaterialRule.material_name == material_name,
            )
        )
        return result.scalar_one_or_none()

    async def list_material_masters(
        self,
        *,
        keyword: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[MaterialMaster], int]:
        conditions: list[Any] = [MaterialMaster.is_deleted.is_(False)]
        if keyword:
            pattern = f"%{keyword.strip()}%"
            conditions.append(
                or_(
                    MaterialMaster.name.ilike(pattern),
                    MaterialMaster.material_code.ilike(pattern),
                    MaterialMaster.spec.ilike(pattern),
                    MaterialMaster.supplier_name.ilike(pattern),
                )
            )
        total = await self.session.scalar(select(func.count()).select_from(MaterialMaster).where(*conditions))
        result = await self.session.execute(
            select(MaterialMaster)
            .where(*conditions)
            .order_by(MaterialMaster.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        return list(result.scalars().all()), int(total or 0)

    async def get_material_master(self, material_id: UUID) -> MaterialMaster | None:
        result = await self.session.execute(
            select(MaterialMaster).where(
                MaterialMaster.is_deleted.is_(False),
                MaterialMaster.id == material_id,
            )
        )
        return result.scalar_one_or_none()

    async def get_material_master_by_code(self, material_code: str) -> MaterialMaster | None:
        result = await self.session.execute(
            select(MaterialMaster).where(
                MaterialMaster.is_deleted.is_(False),
                MaterialMaster.material_code == material_code,
            )
        )
        return result.scalar_one_or_none()

    async def get_material_master_by_name_spec(self, name: str, spec: str | None) -> MaterialMaster | None:
        result = await self.session.execute(
            select(MaterialMaster).where(
                MaterialMaster.is_deleted.is_(False),
                func.lower(MaterialMaster.name) == name.strip().lower(),
                func.coalesce(MaterialMaster.spec, "") == (spec or ""),
            )
        )
        return result.scalar_one_or_none()

    async def create_material_master(self, item: MaterialMaster) -> MaterialMaster:
        self.session.add(item)
        await self.session.flush()
        return item

    async def get_active_feishu_config(self) -> WarehouseFeishuConfig | None:
        result = await self.session.execute(
            select(WarehouseFeishuConfig)
            .where(
                WarehouseFeishuConfig.is_deleted.is_(False),
                WarehouseFeishuConfig.is_active.is_(True),
            )
            .order_by(WarehouseFeishuConfig.updated_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def get_any_feishu_config(self) -> WarehouseFeishuConfig | None:
        result = await self.session.execute(
            select(WarehouseFeishuConfig)
            .where(WarehouseFeishuConfig.is_deleted.is_(False))
            .order_by(WarehouseFeishuConfig.updated_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def save_feishu_config(self, config: WarehouseFeishuConfig) -> WarehouseFeishuConfig:
        self.session.add(config)
        await self.session.flush()
        return config

    async def list_feishu_tables(
        self,
        *,
        business_domain: str | None = None,
        keyword: str | None = None,
        enabled: bool | None = None,
    ) -> list[WarehouseFeishuTable]:
        conditions = [WarehouseFeishuTable.is_deleted.is_(False)]
        if business_domain:
            conditions.append(WarehouseFeishuTable.business_domain == business_domain)
        if enabled is not None:
            conditions.append(WarehouseFeishuTable.is_enabled.is_(enabled))
        if keyword:
            pattern = f"%{keyword.strip()}%"
            conditions.append(
                or_(
                    WarehouseFeishuTable.name.ilike(pattern),
                    WarehouseFeishuTable.table_id.ilike(pattern),
                    WarehouseFeishuTable.app_token.ilike(pattern),
                )
            )
        result = await self.session.execute(
            select(WarehouseFeishuTable)
            .where(*conditions)
            .order_by(
                asc(WarehouseFeishuTable.business_domain),
                asc(WarehouseFeishuTable.name),
                asc(WarehouseFeishuTable.table_id),
            )
        )
        return list(result.scalars().all())

    async def get_feishu_table(
        self, business_domain: str, app_token: str, table_id: str
    ) -> WarehouseFeishuTable | None:
        result = await self.session.execute(
            select(WarehouseFeishuTable).where(
                WarehouseFeishuTable.is_deleted.is_(False),
                WarehouseFeishuTable.business_domain == business_domain,
                WarehouseFeishuTable.app_token == app_token,
                WarehouseFeishuTable.table_id == table_id,
            )
        )
        return result.scalar_one_or_none()

    async def get_feishu_table_by_id(self, table_pk: UUID) -> WarehouseFeishuTable | None:
        result = await self.session.execute(
            select(WarehouseFeishuTable).where(
                WarehouseFeishuTable.is_deleted.is_(False),
                WarehouseFeishuTable.id == table_pk,
            )
        )
        return result.scalar_one_or_none()

    async def get_enabled_feishu_table(self, app_token: str, table_id: str) -> WarehouseFeishuTable | None:
        result = await self.session.execute(
            select(WarehouseFeishuTable).where(
                WarehouseFeishuTable.is_deleted.is_(False),
                WarehouseFeishuTable.is_enabled.is_(True),
                WarehouseFeishuTable.app_token == app_token,
                WarehouseFeishuTable.table_id == table_id,
            )
        )
        return result.scalar_one_or_none()

    async def list_enabled_feishu_tables(self) -> list[WarehouseFeishuTable]:
        result = await self.session.execute(
            select(WarehouseFeishuTable)
            .where(
                WarehouseFeishuTable.is_deleted.is_(False),
                WarehouseFeishuTable.is_enabled.is_(True),
            )
            .order_by(
                asc(WarehouseFeishuTable.business_domain),
                asc(WarehouseFeishuTable.name),
            )
        )
        return list(result.scalars().all())

    async def save_feishu_table(self, table: WarehouseFeishuTable) -> WarehouseFeishuTable:
        self.session.add(table)
        await self.session.flush()
        return table

    async def get_feishu_field(
        self, business_domain: str, app_token: str, table_id: str, field_id: str
    ) -> WarehouseFeishuField | None:
        result = await self.session.execute(
            select(WarehouseFeishuField).where(
                WarehouseFeishuField.is_deleted.is_(False),
                WarehouseFeishuField.business_domain == business_domain,
                WarehouseFeishuField.app_token == app_token,
                WarehouseFeishuField.table_id == table_id,
                WarehouseFeishuField.field_id == field_id,
            )
        )
        return result.scalar_one_or_none()

    async def list_feishu_fields(
        self, business_domain: str, app_token: str, table_id: str
    ) -> list[WarehouseFeishuField]:
        result = await self.session.execute(
            select(WarehouseFeishuField)
            .where(
                WarehouseFeishuField.is_deleted.is_(False),
                WarehouseFeishuField.business_domain == business_domain,
                WarehouseFeishuField.app_token == app_token,
                WarehouseFeishuField.table_id == table_id,
            )
            .order_by(
                asc(WarehouseFeishuField.created_at),
                asc(WarehouseFeishuField.field_name),
            )
        )
        return list(result.scalars().all())

    async def save_feishu_field(self, field: WarehouseFeishuField) -> WarehouseFeishuField:
        self.session.add(field)
        await self.session.flush()
        return field

    async def get_feishu_record(
        self, business_domain: str, app_token: str, table_id: str, record_id: str
    ) -> WarehouseFeishuRecord | None:
        result = await self.session.execute(
            select(WarehouseFeishuRecord).where(
                WarehouseFeishuRecord.business_domain == business_domain,
                WarehouseFeishuRecord.app_token == app_token,
                WarehouseFeishuRecord.table_id == table_id,
                WarehouseFeishuRecord.record_id == record_id,
            )
        )
        return result.scalar_one_or_none()

    async def save_feishu_record(self, record: WarehouseFeishuRecord) -> WarehouseFeishuRecord:
        self.session.add(record)
        await self.session.flush()
        return record

    async def mark_missing_feishu_records_deleted(
        self,
        *,
        business_domain: str,
        app_token: str,
        table_id: str,
        active_record_ids: set[str],
    ) -> None:
        stmt = (
            update(WarehouseFeishuRecord)
            .where(
                WarehouseFeishuRecord.business_domain == business_domain,
                WarehouseFeishuRecord.app_token == app_token,
                WarehouseFeishuRecord.table_id == table_id,
                WarehouseFeishuRecord.is_deleted.is_(False),
                WarehouseFeishuRecord.record_id.not_in(active_record_ids),
            )
            .values(is_deleted=True)
        )
        await self.session.execute(stmt)

    async def list_feishu_records(
        self,
        *,
        business_domain: str,
        app_token: str,
        table_id: str,
        keyword: str | None,
        field: str | None,
        field_operator: str | None,
        field_value: str | None,
        page: int,
        page_size: int,
    ) -> tuple[list[WarehouseFeishuRecord], int]:
        conditions = [
            WarehouseFeishuRecord.is_deleted.is_(False),
            WarehouseFeishuRecord.business_domain == business_domain,
            WarehouseFeishuRecord.app_token == app_token,
            WarehouseFeishuRecord.table_id == table_id,
        ]
        if keyword:
            pattern = f"%{keyword.strip()}%"
            if field:
                conditions.append(self._feishu_field_display_text(field).ilike(pattern))
            else:
                conditions.append(WarehouseFeishuRecord.search_text.ilike(pattern))
        if field and field_operator and field_value is not None:
            field_text = self._feishu_field_display_text(field)
            normalized_value = field_value.strip()

            if field_operator == "contains":
                conditions.append(field_text.ilike(f"%{normalized_value}%"))
            elif field_operator == "eq":
                conditions.append(field_text == normalized_value)
            elif field_operator == "ne":
                conditions.append(field_text != normalized_value)
            elif field_operator in {"gt", "gte", "lt", "lte"}:
                numeric_pattern = r"^\s*-?\d+(\.\d+)?\s*$"
                field_number = case(
                    (field_text.op("~")(numeric_pattern), cast(field_text, Float)),
                    else_=None,
                )
                compare_value = float(normalized_value)
                if field_operator == "gt":
                    conditions.append(field_number > compare_value)
                elif field_operator == "gte":
                    conditions.append(field_number >= compare_value)
                elif field_operator == "lt":
                    conditions.append(field_number < compare_value)
                else:
                    conditions.append(field_number <= compare_value)

        total_result = await self.session.execute(
            select(func.count()).select_from(WarehouseFeishuRecord).where(*conditions)
        )
        total = int(total_result.scalar_one() or 0)

        result = await self.session.execute(
            select(WarehouseFeishuRecord)
            .where(*conditions)
            .order_by(
                WarehouseFeishuRecord.feishu_last_modified_time.desc().nullslast(),
                WarehouseFeishuRecord.updated_at.desc(),
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        return list(result.scalars().all()), total

    # ── 原料入库台账（常规 / 槽车）──────────────────────────────────

    async def list_inbound_records(
        self,
        *,
        ctx: PermissionContext | None = None,
        keyword: str | None = None,
        batch_no: str | None = None,
        material_name: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[RawMaterialInboundRecord], int]:
        conditions: list[Any] = [RawMaterialInboundRecord.is_deleted.is_(False)]
        if batch_no:
            conditions.append(RawMaterialInboundRecord.internal_batch_no.ilike(f"%{batch_no.strip()}%"))
        if material_name:
            conditions.append(RawMaterialInboundRecord.material_name.ilike(f"%{material_name.strip()}%"))
        if start_date:
            conditions.append(RawMaterialInboundRecord.inbound_date >= start_date)
        if end_date:
            conditions.append(RawMaterialInboundRecord.inbound_date <= end_date)
        if keyword:
            pattern = f"%{keyword.strip()}%"
            conditions.append(
                or_(
                    RawMaterialInboundRecord.material_name.ilike(pattern),
                    RawMaterialInboundRecord.supplier_name.ilike(pattern),
                    RawMaterialInboundRecord.supplier_batch_no.ilike(pattern),
                    RawMaterialInboundRecord.internal_batch_no.ilike(pattern),
                )
            )

        query = select(RawMaterialInboundRecord).where(*conditions)
        if ctx is not None:
            query = apply_scope_filter(
                query,
                ctx,
                dept_code_field=RawMaterialInboundRecord.workshop_code,
            )
        total = int(await self.session.scalar(select(func.count()).select_from(query.subquery())) or 0)
        result = await self.session.execute(
            query.order_by(
                RawMaterialInboundRecord.inbound_date.desc().nullslast(),
                RawMaterialInboundRecord.created_at.desc(),
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        return list(result.scalars().all()), total

    async def list_tanker_records(
        self,
        *,
        ctx: PermissionContext | None = None,
        keyword: str | None = None,
        batch_no: str | None = None,
        material_name: str | None = None,
        vehicle_no: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[TankerInboundRecord], int]:
        conditions: list[Any] = [TankerInboundRecord.is_deleted.is_(False)]
        if batch_no:
            conditions.append(TankerInboundRecord.internal_batch_no.ilike(f"%{batch_no.strip()}%"))
        if material_name:
            conditions.append(TankerInboundRecord.material_name.ilike(f"%{material_name.strip()}%"))
        if vehicle_no:
            conditions.append(TankerInboundRecord.vehicle_no.ilike(f"%{vehicle_no.strip()}%"))
        if start_date:
            conditions.append(TankerInboundRecord.inbound_date >= start_date)
        if end_date:
            conditions.append(TankerInboundRecord.inbound_date <= end_date)
        if keyword:
            pattern = f"%{keyword.strip()}%"
            conditions.append(
                or_(
                    TankerInboundRecord.material_name.ilike(pattern),
                    TankerInboundRecord.supplier_name.ilike(pattern),
                    TankerInboundRecord.supplier_batch_no.ilike(pattern),
                    TankerInboundRecord.internal_batch_no.ilike(pattern),
                    TankerInboundRecord.vehicle_no.ilike(pattern),
                )
            )

        query = select(TankerInboundRecord).where(*conditions)
        if ctx is not None:
            query = apply_scope_filter(
                query,
                ctx,
                dept_code_field=TankerInboundRecord.workshop_code,
            )
        total = int(await self.session.scalar(select(func.count()).select_from(query.subquery())) or 0)
        result = await self.session.execute(
            query.order_by(
                TankerInboundRecord.inbound_date.desc().nullslast(),
                TankerInboundRecord.created_at.desc(),
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        return list(result.scalars().all()), total

    async def list_by_feishu_record_ids(
        self,
        model: type[Any],
        record_ids: list[str],
    ) -> dict[str, Any]:
        if not record_ids:
            return {}
        result = await self.session.execute(
            select(model).where(
                model.is_deleted.is_(False),
                model.feishu_record_id.in_(record_ids),
            )
        )
        return {str(item.feishu_record_id): item for item in result.scalars().all() if item.feishu_record_id}

    async def list_inbound_batch_nos(self) -> set[str]:
        """两张入库表已占用的厂内批号，供同步时校验飞书批号冲突。"""
        batch_nos: set[str] = set()
        for model in (RawMaterialInboundRecord, TankerInboundRecord):
            result = await self.session.execute(select(model.internal_batch_no).where(model.is_deleted.is_(False)))
            batch_nos.update(str(item) for item in result.scalars().all())
        return batch_nos

    # ── 同步日志 ────────────────────────────────────────────────────

    async def create_sync_log(self, *, direction: str, trigger_type: str) -> InboundSyncLog:
        log = InboundSyncLog(
            direction=direction,
            trigger_type=trigger_type,
            status="running",
            # 之前漏写 started_at，导致「最近一次同步」按 started_at 排序失效、
            # 当日成功判定 has_successful_sync_today 永远为假
            started_at=datetime.now(UTC),
        )
        self.session.add(log)
        await self.session.flush()
        return log

    async def finish_sync_log(
        self,
        log: InboundSyncLog,
        *,
        status: str,
        total_count: int = 0,
        inserted_count: int = 0,
        updated_count: int = 0,
        tanker_count: int = 0,
        skipped_count: int = 0,
        error_message: str | None = None,
    ) -> InboundSyncLog:
        log.status = status
        log.total_count = total_count
        log.inserted_count = inserted_count
        log.updated_count = updated_count
        log.tanker_count = tanker_count
        log.skipped_count = skipped_count
        log.error_message = error_message
        log.finished_at = datetime.now(UTC)
        await self.session.flush()
        return log

    async def list_sync_logs(self, *, direction: str | None = None, limit: int = 20) -> list[InboundSyncLog]:
        conditions = [InboundSyncLog.is_deleted.is_(False)]
        if direction:
            conditions.append(InboundSyncLog.direction == direction)
        # 历史行 started_at 为空，用 finished_at / created_at 兜底，避免旧失败记录串到第一条
        result = await self.session.execute(
            select(InboundSyncLog)
            .where(*conditions)
            .order_by(
                func.coalesce(
                    InboundSyncLog.started_at,
                    InboundSyncLog.finished_at,
                    InboundSyncLog.created_at,
                ).desc()
            )
            .limit(limit)
        )
        return list(result.scalars().all())

    async def has_successful_sync_today(self, *, direction: str) -> bool:
        today = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
        count = await self.session.scalar(
            select(func.count())
            .select_from(InboundSyncLog)
            .where(
                InboundSyncLog.is_deleted.is_(False),
                InboundSyncLog.direction == direction,
                InboundSyncLog.status == "success",
                InboundSyncLog.started_at >= today,
            )
        )
        return bool(count)
