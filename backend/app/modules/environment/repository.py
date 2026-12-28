"""Environment module SQLAlchemy repository."""

from __future__ import annotations

from datetime import date
from typing import Any, Literal, cast
from uuid import UUID

from sqlalchemy import Select, and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.environment.models import (
    ActivatedCarbonHistory,
    ActivatedCarbonRecord,
    ActivatedCarbonReminderLog,
    DictionaryAlias,
    EnvReportBatch,
    EnvReportDocument,
    GasMonitoringRecord,
    HazardousWasteRecord,
    LdarRecord,
    MonitoringPlan,
    MonitoringPlanItem,
    WaterMonitoringRecord,
)
from app.platform.permission.service.authorization import PermissionContext
from app.platform.permission.service.data_scope import apply_scope_filter

MonitoringModel = type[GasMonitoringRecord] | type[WaterMonitoringRecord]


def get_monitoring_model(report_type: Literal["gas", "water"]) -> MonitoringModel:
    return GasMonitoringRecord if report_type == "gas" else WaterMonitoringRecord


class EnvironmentRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ── 报告批次与原件 ──────────────────────────────────────────────────────

    async def get_batch(self, batch_id: UUID) -> EnvReportBatch | None:
        stmt = select(EnvReportBatch).where(
            EnvReportBatch.id == batch_id,
            EnvReportBatch.is_deleted.is_(False),
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_batches(
        self,
        *,
        report_type: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[EnvReportBatch], int]:
        conds: list[Any] = [EnvReportBatch.is_deleted.is_(False)]
        if report_type:
            conds.append(EnvReportBatch.report_type == report_type)
        q = select(EnvReportBatch).where(*conds)
        total = int(await self.session.scalar(select(func.count()).select_from(q.subquery())) or 0)
        rows = (
            (
                await self.session.execute(
                    q.order_by(EnvReportBatch.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
                )
            )
            .scalars()
            .all()
        )
        return list(rows), total

    async def list_documents_by_batch_ids(self, batch_ids: list[UUID]) -> dict[UUID, list[EnvReportDocument]]:
        if not batch_ids:
            return {}
        stmt = (
            select(EnvReportDocument)
            .where(
                EnvReportDocument.batch_id.in_(batch_ids),
                EnvReportDocument.is_deleted.is_(False),
            )
            .order_by(EnvReportDocument.created_at.asc())
        )
        rows = (await self.session.execute(stmt)).scalars().all()
        grouped: dict[UUID, list[EnvReportDocument]] = {}
        for doc in rows:
            grouped.setdefault(doc.batch_id, []).append(doc)
        return grouped

    async def get_document(self, doc_id: UUID) -> EnvReportDocument | None:
        stmt = select(EnvReportDocument).where(
            EnvReportDocument.id == doc_id,
            EnvReportDocument.is_deleted.is_(False),
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def exists_document_sha256(self, report_type: str, file_sha256: str) -> bool:
        stmt = select(func.count(EnvReportDocument.id)).where(
            EnvReportDocument.report_type == report_type,
            EnvReportDocument.file_sha256 == file_sha256,
            EnvReportDocument.is_deleted.is_(False),
        )
        return int(await self.session.scalar(stmt) or 0) > 0

    # ── 废气 / 废水检测记录 ────────────────────────────────────────────────

    async def get_monitoring_record(
        self,
        report_type: Literal["gas", "water"],
        record_id: UUID,
    ) -> GasMonitoringRecord | WaterMonitoringRecord | None:
        model = get_monitoring_model(report_type)
        stmt = select(model).where(model.id == record_id, model.is_deleted.is_(False))
        return cast(
            GasMonitoringRecord | WaterMonitoringRecord | None,
            (await self.session.execute(stmt)).scalar_one_or_none(),
        )

    async def list_monitoring_records(
        self,
        report_type: Literal["gas", "water"],
        *,
        status: str | None = None,
        outlet_name: str | None = None,
        item_name: str | None = None,
        year: int | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
        keyword: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[GasMonitoringRecord | WaterMonitoringRecord], int]:
        model = get_monitoring_model(report_type)
        conds: list[Any] = [model.is_deleted.is_(False)]
        if status:
            conds.append(model.status == status)
        if outlet_name:
            conds.append(
                or_(
                    model.standard_outlet_name == outlet_name,
                    model.outlet_name.ilike(f"%{outlet_name}%"),
                )
            )
        if item_name:
            conds.append(
                or_(
                    model.standard_item_name == item_name,
                    model.item_name.ilike(f"%{item_name}%"),
                )
            )
        if year is not None:
            conds.append(model.report_year == year)
        if start_date is not None:
            conds.append(model.test_date >= start_date)
        if end_date is not None:
            conds.append(model.test_date <= end_date)
        if keyword and keyword.strip():
            pattern = f"%{keyword.strip()}%"
            conds.append(
                or_(
                    model.outlet_name.ilike(pattern),
                    model.standard_outlet_name.ilike(pattern),
                    model.item_name.ilike(pattern),
                    model.standard_item_name.ilike(pattern),
                    model.report_no.ilike(pattern),
                    model.remark.ilike(pattern),
                )
            )
        q: Select[Any] = select(model).where(*conds)
        total = int(await self.session.scalar(select(func.count()).select_from(q.subquery())) or 0)
        rows = (
            (
                await self.session.execute(
                    q.order_by(model.test_date.desc().nullslast(), model.created_at.desc())
                    .offset((page - 1) * page_size)
                    .limit(page_size)
                )
            )
            .scalars()
            .all()
        )
        return list(rows), total

    async def get_document_names(self, doc_ids: set[UUID]) -> dict[UUID, str]:
        if not doc_ids:
            return {}
        stmt = select(EnvReportDocument.id, EnvReportDocument.file_name).where(EnvReportDocument.id.in_(list(doc_ids)))
        return {row[0]: row[1] for row in (await self.session.execute(stmt)).all()}

    async def find_duplicate_monitoring_record(
        self,
        report_type: Literal["gas", "water"],
        *,
        standard_outlet_name: str,
        test_date: date,
        standard_item_name: str,
        exclude_id: UUID | None = None,
    ) -> GasMonitoringRecord | WaterMonitoringRecord | None:
        model = get_monitoring_model(report_type)
        conds: list[Any] = [
            model.is_deleted.is_(False),
            model.status == "confirmed",
            model.standard_outlet_name == standard_outlet_name,
            model.test_date == test_date,
            model.standard_item_name == standard_item_name,
        ]
        if exclude_id is not None:
            conds.append(model.id != exclude_id)
        return cast(
            GasMonitoringRecord | WaterMonitoringRecord | None,
            (await self.session.execute(select(model).where(*conds).limit(1))).scalar_one_or_none(),
        )

    async def get_monitoring_filter_meta(
        self, report_type: Literal["gas", "water"]
    ) -> tuple[list[str], list[str], list[int]]:
        model = get_monitoring_model(report_type)
        outlets = [
            r[0]
            for r in (
                await self.session.execute(
                    select(model.standard_outlet_name)
                    .where(model.is_deleted.is_(False), model.standard_outlet_name != "")
                    .distinct()
                    .order_by(model.standard_outlet_name.asc())
                )
            ).all()
        ]
        items = [
            r[0]
            for r in (
                await self.session.execute(
                    select(model.standard_item_name)
                    .where(model.is_deleted.is_(False), model.standard_item_name != "")
                    .distinct()
                    .order_by(model.standard_item_name.asc())
                )
            ).all()
        ]
        years = [
            int(r[0])
            for r in (
                await self.session.execute(
                    select(model.report_year)
                    .where(model.is_deleted.is_(False), model.report_year.isnot(None))
                    .distinct()
                    .order_by(model.report_year.desc())
                )
            ).all()
            if r[0] is not None
        ]
        return outlets, items, years

    async def list_nmhc_records(
        self,
        *,
        year: int | None = None,
        outlet_name: str | None = None,
    ) -> list[GasMonitoringRecord]:
        conds: list[Any] = [
            GasMonitoringRecord.is_deleted.is_(False),
            GasMonitoringRecord.status == "confirmed",
            or_(
                GasMonitoringRecord.standard_item_name == "非甲烷总烃",
                GasMonitoringRecord.item_name.ilike("%非甲烷总烃%"),
                func.upper(GasMonitoringRecord.item_name) == "NMHC",
            ),
        ]
        if year is not None:
            conds.append(GasMonitoringRecord.report_year == year)
        if outlet_name:
            conds.append(GasMonitoringRecord.standard_outlet_name == outlet_name)
        stmt = select(GasMonitoringRecord).where(*conds).order_by(GasMonitoringRecord.test_date.asc())
        return list((await self.session.execute(stmt)).scalars().all())

    # ── LDAR 季度台账 ──────────────────────────────────────────────────────

    async def get_ldar_record(self, record_id: UUID) -> LdarRecord | None:
        stmt = select(LdarRecord).where(LdarRecord.id == record_id, LdarRecord.is_deleted.is_(False))
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_ldar_records(
        self,
        *,
        year: int | None = None,
        quarter: int | None = None,
        status: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[LdarRecord], int]:
        conds: list[Any] = [LdarRecord.is_deleted.is_(False)]
        if year is not None:
            conds.append(LdarRecord.year == year)
        if quarter is not None:
            conds.append(LdarRecord.quarter == quarter)
        if status:
            conds.append(LdarRecord.status == status)
        q = select(LdarRecord).where(*conds)
        total = int(await self.session.scalar(select(func.count()).select_from(q.subquery())) or 0)
        rows = (
            (
                await self.session.execute(
                    q.order_by(LdarRecord.year.desc(), LdarRecord.quarter.desc(), LdarRecord.created_at.desc())
                    .offset((page - 1) * page_size)
                    .limit(page_size)
                )
            )
            .scalars()
            .all()
        )
        return list(rows), total

    async def find_duplicate_ldar(self, year: int, quarter: int, exclude_id: UUID | None = None) -> LdarRecord | None:
        conds: list[Any] = [
            LdarRecord.is_deleted.is_(False),
            LdarRecord.status == "confirmed",
            LdarRecord.year == year,
            LdarRecord.quarter == quarter,
        ]
        if exclude_id is not None:
            conds.append(LdarRecord.id != exclude_id)
        return (await self.session.execute(select(LdarRecord).where(*conds).limit(1))).scalar_one_or_none()

    # ── 统一别名标准字典 ──────────────────────────────────────────────────

    async def list_aliases(
        self,
        *,
        dict_type: str | None = None,
        keyword: str | None = None,
        active_only: bool = False,
        page: int = 1,
        page_size: int = 100,
    ) -> tuple[list[DictionaryAlias], int]:
        conds: list[Any] = [DictionaryAlias.is_deleted.is_(False)]
        if dict_type:
            conds.append(DictionaryAlias.dict_type == dict_type)
        if active_only:
            conds.append(DictionaryAlias.is_active.is_(True))
        if keyword and keyword.strip():
            pattern = f"%{keyword.strip()}%"
            conds.append(
                or_(
                    DictionaryAlias.alias_name.ilike(pattern),
                    DictionaryAlias.standard_name.ilike(pattern),
                    DictionaryAlias.standard_code.ilike(pattern),
                )
            )
        q = select(DictionaryAlias).where(*conds)
        total = int(await self.session.scalar(select(func.count()).select_from(q.subquery())) or 0)
        rows = (
            (
                await self.session.execute(
                    q.order_by(DictionaryAlias.dict_type.asc(), DictionaryAlias.alias_name.asc())
                    .offset((page - 1) * page_size)
                    .limit(page_size)
                )
            )
            .scalars()
            .all()
        )
        return list(rows), total

    async def get_alias(self, alias_id: UUID) -> DictionaryAlias | None:
        stmt = select(DictionaryAlias).where(
            DictionaryAlias.id == alias_id,
            DictionaryAlias.is_deleted.is_(False),
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_active_alias_map(self, dict_type: str) -> dict[str, DictionaryAlias]:
        stmt = select(DictionaryAlias).where(
            DictionaryAlias.dict_type == dict_type,
            DictionaryAlias.is_active.is_(True),
            DictionaryAlias.is_deleted.is_(False),
        )
        rows = (await self.session.execute(stmt)).scalars().all()
        return {r.alias_name.strip().lower(): r for r in rows}

    # ── 危废入库台账 ──────────────────────────────────────────────────────

    async def get_waste_record(
        self,
        record_id: UUID,
        *,
        ctx: PermissionContext | None = None,
    ) -> HazardousWasteRecord | None:
        q = select(HazardousWasteRecord).where(
            HazardousWasteRecord.id == record_id,
            HazardousWasteRecord.is_deleted.is_(False),
        )
        if ctx is not None:
            q = apply_scope_filter(q, ctx, dept_code_field=HazardousWasteRecord.workshop_code)
        return (await self.session.execute(q)).scalar_one_or_none()

    async def get_waste_by_feishu_message_id(self, message_id: str) -> HazardousWasteRecord | None:
        stmt = select(HazardousWasteRecord).where(HazardousWasteRecord.feishu_message_id == message_id)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_waste_by_feishu_record_id(self, feishu_record_id: str) -> HazardousWasteRecord | None:
        stmt = select(HazardousWasteRecord).where(HazardousWasteRecord.feishu_record_id == feishu_record_id)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_waste_records(
        self,
        *,
        ctx: PermissionContext | None = None,
        status: str | None = None,
        sync_status: str | None = None,
        workshop_code: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
        keyword: str | None = None,
        possible_duplicate_only: bool = False,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[HazardousWasteRecord], int]:
        conds: list[Any] = [HazardousWasteRecord.is_deleted.is_(False)]
        if status:
            conds.append(HazardousWasteRecord.status == status)
        if sync_status:
            conds.append(HazardousWasteRecord.sync_status == sync_status)
        if workshop_code:
            conds.append(HazardousWasteRecord.workshop_code == workshop_code)
        if start_date is not None:
            conds.append(HazardousWasteRecord.inbound_date >= start_date)
        if end_date is not None:
            conds.append(HazardousWasteRecord.inbound_date <= end_date)
        if possible_duplicate_only:
            conds.append(HazardousWasteRecord.is_possible_duplicate.is_(True))
        if keyword and keyword.strip():
            pattern = f"%{keyword.strip()}%"
            conds.append(
                or_(
                    HazardousWasteRecord.workshop_name.ilike(pattern),
                    HazardousWasteRecord.standard_waste_name.ilike(pattern),
                    HazardousWasteRecord.raw_waste_name.ilike(pattern),
                    HazardousWasteRecord.raw_message.ilike(pattern),
                )
            )
        q = select(HazardousWasteRecord).where(*conds)
        if ctx is not None:
            q = apply_scope_filter(q, ctx, dept_code_field=HazardousWasteRecord.workshop_code)
        total = int(await self.session.scalar(select(func.count()).select_from(q.subquery())) or 0)
        rows = (
            (
                await self.session.execute(
                    q.order_by(HazardousWasteRecord.inbound_date.desc(), HazardousWasteRecord.created_at.desc())
                    .offset((page - 1) * page_size)
                    .limit(page_size)
                )
            )
            .scalars()
            .all()
        )
        return list(rows), total

    async def has_same_day_waste(
        self,
        *,
        inbound_date: date,
        workshop_code: str | None,
        standard_waste_name: str | None,
        exclude_id: UUID | None = None,
    ) -> bool:
        if not workshop_code or not standard_waste_name:
            return False
        conds: list[Any] = [
            HazardousWasteRecord.is_deleted.is_(False),
            HazardousWasteRecord.status != "voided",
            HazardousWasteRecord.inbound_date == inbound_date,
            HazardousWasteRecord.workshop_code == workshop_code,
            HazardousWasteRecord.standard_waste_name == standard_waste_name,
        ]
        if exclude_id is not None:
            conds.append(HazardousWasteRecord.id != exclude_id)
        return int(await self.session.scalar(select(func.count()).where(*conds)) or 0) > 0

    # ── 活性炭换炭台账 ────────────────────────────────────────────────────

    async def get_carbon_record(
        self,
        record_id: UUID,
        *,
        ctx: PermissionContext | None = None,
    ) -> ActivatedCarbonRecord | None:
        q = select(ActivatedCarbonRecord).where(
            ActivatedCarbonRecord.id == record_id,
            ActivatedCarbonRecord.is_deleted.is_(False),
        )
        if ctx is not None:
            q = apply_scope_filter(q, ctx, dept_code_field=ActivatedCarbonRecord.workshop_code)
        return (await self.session.execute(q)).scalar_one_or_none()

    async def list_carbon_records(
        self,
        *,
        ctx: PermissionContext | None = None,
        status: str | None = None,
        workshop_code: str | None = None,
        keyword: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[ActivatedCarbonRecord], int]:
        conds: list[Any] = [ActivatedCarbonRecord.is_deleted.is_(False)]
        if status:
            conds.append(ActivatedCarbonRecord.status == status)
        if workshop_code:
            conds.append(ActivatedCarbonRecord.workshop_code == workshop_code)
        if keyword and keyword.strip():
            pattern = f"%{keyword.strip()}%"
            conds.append(
                or_(
                    ActivatedCarbonRecord.workshop_name.ilike(pattern),
                    ActivatedCarbonRecord.facility_name.ilike(pattern),
                    ActivatedCarbonRecord.owner_name.ilike(pattern),
                )
            )
        q = select(ActivatedCarbonRecord).where(*conds)
        if ctx is not None:
            q = apply_scope_filter(q, ctx, dept_code_field=ActivatedCarbonRecord.workshop_code)
        total = int(await self.session.scalar(select(func.count()).select_from(q.subquery())) or 0)
        rows = (
            (
                await self.session.execute(
                    q.order_by(ActivatedCarbonRecord.next_due_date.asc(), ActivatedCarbonRecord.created_at.desc())
                    .offset((page - 1) * page_size)
                    .limit(page_size)
                )
            )
            .scalars()
            .all()
        )
        return list(rows), total

    async def list_carbon_histories(self, record_id: UUID) -> list[ActivatedCarbonHistory]:
        stmt = (
            select(ActivatedCarbonHistory)
            .where(
                ActivatedCarbonHistory.record_id == record_id,
                ActivatedCarbonHistory.is_deleted.is_(False),
            )
            .order_by(ActivatedCarbonHistory.replaced_date.desc(), ActivatedCarbonHistory.created_at.desc())
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def list_active_carbon_for_reminder(self) -> list[ActivatedCarbonRecord]:
        stmt = select(ActivatedCarbonRecord).where(
            ActivatedCarbonRecord.is_deleted.is_(False),
            ActivatedCarbonRecord.status != "voided",
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def has_carbon_reminder_log(self, record_id: UUID, next_due_date: date, stage: str) -> bool:
        stmt = select(func.count(ActivatedCarbonReminderLog.id)).where(
            ActivatedCarbonReminderLog.record_id == record_id,
            ActivatedCarbonReminderLog.next_due_date == next_due_date,
            ActivatedCarbonReminderLog.reminder_stage == stage,
            ActivatedCarbonReminderLog.is_deleted.is_(False),
        )
        return int(await self.session.scalar(stmt) or 0) > 0

    # ── 自行监测计划 ──────────────────────────────────────────────────────

    async def get_active_plan(self, year: int) -> MonitoringPlan | None:
        stmt = (
            select(MonitoringPlan)
            .where(
                MonitoringPlan.year == year,
                MonitoringPlan.is_active.is_(True),
                MonitoringPlan.is_deleted.is_(False),
            )
            .order_by(MonitoringPlan.version.desc())
            .limit(1)
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_plan_years(self) -> list[int]:
        stmt = (
            select(MonitoringPlan.year)
            .where(MonitoringPlan.is_active.is_(True), MonitoringPlan.is_deleted.is_(False))
            .distinct()
            .order_by(MonitoringPlan.year.desc())
        )
        return [int(r[0]) for r in (await self.session.execute(stmt)).all()]

    async def list_plan_items(
        self,
        plan_id: UUID,
        *,
        monitoring_type: str | None = None,
        outlet_name: str | None = None,
        month: int | None = None,
    ) -> list[MonitoringPlanItem]:
        conds: list[Any] = [
            MonitoringPlanItem.plan_id == plan_id,
            MonitoringPlanItem.is_deleted.is_(False),
        ]
        if monitoring_type:
            conds.append(MonitoringPlanItem.monitoring_type == monitoring_type)
        if outlet_name:
            conds.append(MonitoringPlanItem.standard_outlet_name == outlet_name)
        if month is not None:
            conds.append(MonitoringPlanItem.planned_month == month)
        stmt = (
            select(MonitoringPlanItem)
            .where(*conds)
            .order_by(
                MonitoringPlanItem.monitoring_type.asc(),
                MonitoringPlanItem.standard_outlet_name.asc(),
                MonitoringPlanItem.planned_month.asc(),
                MonitoringPlanItem.standard_item_name.asc(),
            )
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def list_confirmed_records_for_year(
        self,
        report_type: Literal["gas", "water"],
        year: int,
    ) -> list[GasMonitoringRecord | WaterMonitoringRecord]:
        model = get_monitoring_model(report_type)
        stmt = (
            select(model)
            .where(
                and_(
                    model.is_deleted.is_(False),
                    model.status == "confirmed",
                    model.report_year == year,
                )
            )
            .order_by(model.test_date.desc())
        )
        return list((await self.session.execute(stmt)).scalars().all())
