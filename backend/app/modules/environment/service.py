"""Environment module business workflows."""

from __future__ import annotations

import hashlib
import io
import logging
import re
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any, Literal
from uuid import UUID

from openpyxl import Workbook, load_workbook
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import async_session_factory
from app.core.exceptions import AppException, BadRequestException, DuplicateException, NotFoundException
from app.core.jobs import submit_job
from app.core.llm.client import llm_client
from app.core.storage import get_object, upload_object
from app.core.storage import is_enabled as minio_is_enabled
from app.modules.environment.feishu_sync import (
    fetch_all_waste_bitable_records,
    fetch_recent_waste_group_messages,
    is_env_feishu_configured,
    is_env_ws_connected,
    push_waste_record_to_bitable,
)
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
from app.modules.environment.prompts import WASTE_MESSAGE_PROMPT
from app.modules.environment.report_extractor import (
    extract_report_json,
    parse_date_safe,
    parse_decimal_safe,
    parse_result_value,
    validate_pdf_bytes,
)
from app.modules.environment.repository import EnvironmentRepository
from app.modules.environment.schemas import (
    ActivatedCarbonCreate,
    ActivatedCarbonHistoryItem,
    ActivatedCarbonItem,
    ActivatedCarbonReplaceRequest,
    ActivatedCarbonUpdate,
    BatchConfirmData,
    CarbonReminderRunData,
    DictionaryAliasCreate,
    DictionaryAliasItem,
    DictionaryAliasUpdate,
    EnvironmentOverviewData,
    HazardousWasteCreate,
    HazardousWasteItem,
    HazardousWasteUpdate,
    LdarRecordItem,
    LdarRecordUpdate,
    MonitoringPlanItemStatus,
    MonitoringPlanMatrixData,
    MonitoringPlanMeta,
    MonitoringRecordItem,
    MonitoringRecordUpdate,
    NmhcDetailPoint,
    NmhcMonthPoint,
    NmhcSummaryData,
    ReportBatchItem,
    ReportDocumentItem,
    WasteSyncStatusData,
    WasteSyncTriggerResultData,
)
from app.platform.identity.models import User
from app.platform.integrations.feishu.notification import send_user_card
from app.platform.permission.service.authorization import PermissionContext

logger = logging.getLogger(__name__)

_MINIO_MODULE = "environment"

_DEFAULT_WASTE_ALIASES: tuple[tuple[str, str, str], ...] = (
    ("waste_name", "废炭", "废活性炭"),
    ("waste_name", "活性炭", "废活性炭"),
    ("waste_name", "废母液", "废有机溶剂"),
    ("waste_name", "废溶剂", "废有机溶剂"),
    ("waste_name", "污泥", "含油/生化污泥"),
    ("waste_name", "废包装", "废包装物"),
    ("waste_name", "废桶", "废包装桶"),
    ("waste_name", "废滤芯", "废过滤材料"),
    ("test_item", "NMHC", "非甲烷总烃"),
    ("test_item", "nmhc", "非甲烷总烃"),
    ("test_item", "COD", "化学需氧量"),
    ("test_item", "cod", "化学需氧量"),
    ("test_item", "NH3-N", "氨氮"),
    ("test_item", "TP", "总磷"),
)

_WASTE_WEIGHT_RE = re.compile(r"([0-9]+(?:\.[0-9]+)?)\s*(kg|KG|Kg|千克|公斤|t|T|吨)")
_INBOUND_IGNORE_KEYWORDS = ("收到", "好的", "谢谢", "出库", "转移", "联单", "通知", "会议")


# ── 存储辅助 ─────────────────────────────────────────────────────────────────


def _save_file(object_key: str, data: bytes, mime_type: str) -> str:
    if minio_is_enabled():
        upload_object(_MINIO_MODULE, object_key, data, len(data), mime_type)
        return object_key
    root = Path(get_settings().STORAGE_ROOT) / _MINIO_MODULE
    target = root / object_key
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return object_key


def _read_file(object_key: str) -> tuple[bytes, str] | None:
    if minio_is_enabled():
        return get_object(_MINIO_MODULE, object_key)
    target = Path(get_settings().STORAGE_ROOT) / _MINIO_MODULE / object_key
    if not target.exists():
        return None
    suffix = target.suffix.lower()
    ct = "application/pdf" if suffix == ".pdf" else "application/octet-stream"
    return target.read_bytes(), ct


# ── 校验与计算辅助 ───────────────────────────────────────────────────────────


def _compute_monitoring_missing_fields(
    *,
    outlet_name: str | None,
    test_date: date | None,
    item_name: str | None,
    raw_value: str | None,
    numeric_value: Decimal | None,
    is_below_detection: bool,
) -> list[str]:
    missing: list[str] = []
    if not (outlet_name and outlet_name.strip()):
        missing.append("outlet_name")
    if test_date is None:
        missing.append("test_date")
    if not (item_name and item_name.strip()):
        missing.append("item_name")
    has_val = numeric_value is not None or is_below_detection or bool(raw_value and raw_value.strip())
    if not has_val:
        missing.append("raw_value")
    return missing


def _compute_ldar_derived(
    component_counts: dict[str, int] | None,
    pre_repair: Decimal | None,
    post_repair: Decimal | None,
) -> tuple[dict[str, int], int, Decimal | None, str, list[str]]:
    clean_counts: dict[str, int] = {}
    for k, v in (component_counts or {}).items():
        key = str(k).strip()
        if not key:
            continue
        clean_counts[key] = max(int(v or 0), 0)
    total = sum(clean_counts.values())
    missing: list[str] = []
    if pre_repair is None:
        missing.append("pre_repair_emission_kg")
    if post_repair is None:
        missing.append("post_repair_emission_kg")
    if pre_repair is not None and post_repair is not None:
        voc = pre_repair + post_repair
        calc_status = "calculated"
    else:
        voc = None
        calc_status = "uncalculable"
    return clean_counts, total, voc, calc_status, missing


def _normalize_alias_text(text: str) -> str:
    return text.strip().lower()


def _build_excel_bytes(sheet_name: str, headers: list[str], rows: list[list[Any]]) -> bytes:
    wb = Workbook()
    ws = wb.active
    assert ws is not None
    ws.title = sheet_name[:31]
    ws.append(headers)
    for row in rows:
        ws.append(row)
    for col_cells in ws.columns:
        max_len = 10
        col_letter = col_cells[0].column_letter
        for cell in col_cells:
            if cell.value is not None:
                max_len = max(max_len, min(len(str(cell.value)) * 2 + 2, 48))
        ws.column_dimensions[col_letter].width = max_len
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _parse_weight_to_kg(value: Decimal, unit_raw: str) -> Decimal:
    unit = unit_raw.strip().lower()
    if unit in {"t", "吨"}:
        return value * Decimal("1000")
    return value


def _compute_carbon_status(
    *,
    current_status: str,
    next_due_date: date,
    today: date,
) -> str:
    if current_status == "voided":
        return "voided"
    days_left = (next_due_date - today).days
    if days_left < 0:
        return "overdue"
    if current_status in {"reminded_15d", "reminded_30d", "replaced"}:
        return current_status
    return "not_due"


def _ensure_void_reason(reason: str) -> str:
    clean = reason.strip()
    if not clean:
        raise BadRequestException("作废时必须填写作废原因")
    return clean


def _to_monitoring_item(
    row: GasMonitoringRecord | WaterMonitoringRecord,
    doc_names: dict[UUID, str],
) -> MonitoringRecordItem:
    return MonitoringRecordItem(
        id=row.id,
        document_id=row.document_id,
        document_file_name=doc_names.get(row.document_id) if row.document_id else None,
        outlet_name=row.outlet_name,
        standard_outlet_name=row.standard_outlet_name,
        test_date=row.test_date,
        report_year=row.report_year,
        report_month=row.report_month,
        report_no=row.report_no,
        item_name=row.item_name,
        standard_item_name=row.standard_item_name,
        raw_value=row.raw_value,
        numeric_value=row.numeric_value,
        is_below_detection=row.is_below_detection,
        detection_limit=row.detection_limit,
        value_type=row.value_type,
        unit=row.unit,
        remark=row.remark,
        status=row.status,
        missing_fields=list(row.missing_fields or []),
        void_reason=row.void_reason,
        voided_by=row.voided_by,
        voided_by_name=row.voided_by_name,
        voided_at=row.voided_at,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def _to_ldar_item(row: LdarRecord, doc_names: dict[UUID, str]) -> LdarRecordItem:
    return LdarRecordItem(
        id=row.id,
        document_id=row.document_id,
        document_file_name=doc_names.get(row.document_id) if row.document_id else None,
        year=row.year,
        quarter=row.quarter,
        report_no=row.report_no,
        component_counts=dict(row.component_counts or {}),
        total_components=row.total_components,
        leak_rate=row.leak_rate,
        pre_repair_emission_kg=row.pre_repair_emission_kg,
        post_repair_emission_kg=row.post_repair_emission_kg,
        voc_generation_kg=row.voc_generation_kg,
        calculation_status=row.calculation_status,
        remark=row.remark,
        status=row.status,
        missing_fields=list(row.missing_fields or []),
        void_reason=row.void_reason,
        voided_by=row.voided_by,
        voided_by_name=row.voided_by_name,
        voided_at=row.voided_at,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


class EnvironmentService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = EnvironmentRepository(session)

    async def _resolve_alias(self, dict_type: str, raw_name: str) -> tuple[str, str | None]:
        cleaned = raw_name.strip()
        if not cleaned:
            return "", None
        alias_map = await self.repo.get_active_alias_map(dict_type)
        hit = alias_map.get(_normalize_alias_text(cleaned))
        if hit:
            return hit.standard_name, hit.standard_code
        return cleaned, None

    async def _ensure_default_aliases(self) -> int:
        existing_count = int(
            await self.session.scalar(
                select(func.count(DictionaryAlias.id)).where(DictionaryAlias.is_deleted.is_(False))
            )
            or 0
        )
        if existing_count > 0:
            return 0
        added = 0
        for dict_type, alias_name, standard_name in _DEFAULT_WASTE_ALIASES:
            self.session.add(
                DictionaryAlias(
                    dict_type=dict_type,
                    alias_name=alias_name,
                    standard_name=standard_name,
                    is_active=True,
                )
            )
            added += 1
        await self.session.commit()
        return added

    # ── 概览 ──────────────────────────────────────────────────────────────

    async def get_overview(
        self,
        *,
        user_perms: set[str],
        is_superuser: bool,
        waste_ctx: PermissionContext | None = None,
        carbon_ctx: PermissionContext | None = None,
    ) -> EnvironmentOverviewData:
        can_gas = is_superuser or "environment:gas:read" in user_perms
        can_water = is_superuser or "environment:water:read" in user_perms
        can_ldar = is_superuser or "environment:ldar:read" in user_perms
        can_waste = is_superuser or "environment:hazardous-waste:read" in user_perms
        can_carbon = is_superuser or "environment:activated-carbon:read" in user_perms
        can_plan = is_superuser or "environment:monitoring-plan:read" in user_perms
        today = date.today()
        year = today.year

        data = EnvironmentOverviewData(
            plan_year=year,
            can_view_reports=can_gas or can_water or can_ldar,
            can_view_waste=can_waste,
            can_view_carbon=can_carbon,
            can_view_plan=can_plan,
        )

        if can_gas:
            _, data.gas_pending_review = await self.repo.list_monitoring_records(
                "gas", status="pending_review", page=1, page_size=1
            )
            _, data.gas_confirmed_total = await self.repo.list_monitoring_records(
                "gas", status="confirmed", page=1, page_size=1
            )
        if can_water:
            _, data.water_pending_review = await self.repo.list_monitoring_records(
                "water", status="pending_review", page=1, page_size=1
            )
            _, data.water_confirmed_total = await self.repo.list_monitoring_records(
                "water", status="confirmed", page=1, page_size=1
            )
        if can_ldar:
            _, data.ldar_pending_review = await self.repo.list_ldar_records(
                status="pending_review", page=1, page_size=1
            )
        if can_waste:
            _, data.waste_pending_count = await self.repo.list_waste_records(
                ctx=waste_ctx, status="pending", page=1, page_size=1
            )
            _, data.waste_duplicate_count = await self.repo.list_waste_records(
                ctx=waste_ctx, possible_duplicate_only=True, page=1, page_size=1
            )
        if can_carbon:
            rows, _ = await self.repo.list_carbon_records(ctx=carbon_ctx, page=1, page_size=500)
            for row in rows:
                if row.status == "voided":
                    continue
                days_left = (row.next_due_date - today).days
                if days_left < 0:
                    data.carbon_overdue_count += 1
                elif days_left <= 30:
                    data.carbon_due_30d_count += 1
        if can_plan:
            matrix = await self.get_monitoring_plan_matrix(year=year)
            data.plan_total_items = matrix.total_items
            data.plan_completed_items = matrix.completed_items
            data.plan_completion_rate = matrix.completion_rate

        return data

    # ── 报告上传、异步识别、原件下载 ──────────────────────────────────────

    async def create_report_batch(
        self,
        *,
        report_type: Literal["gas", "water", "ldar"],
        files: list[tuple[str, str | None, bytes]],
        operator_id: UUID,
    ) -> ReportBatchItem:
        if not files:
            raise BadRequestException("请至少选择一份 PDF 检测报告")

        batch = EnvReportBatch(
            report_type=report_type,
            total_files=len(files),
            processed_files=0,
            failed_files=0,
            status="queued",
            created_by=operator_id,
            updated_by=operator_id,
        )
        self.session.add(batch)
        await self.session.flush()

        for file_name, mime_type, content in files:
            sha256 = hashlib.sha256(content).hexdigest()
            is_dup = await self.repo.exists_document_sha256(report_type, sha256)
            storage_key: str | None = None
            parse_status = "pending"
            parse_error: str | None = None
            try:
                validate_pdf_bytes(content, mime_type)
                storage_key = f"reports/{report_type}/{batch.id}/{sha256[:12]}_{Path(file_name).name}"
                _save_file(storage_key, content, "application/pdf")
            except ValueError as exc:
                parse_status = "failed"
                parse_error = str(exc)
                batch.failed_files += 1
                batch.processed_files += 1

            doc = EnvReportDocument(
                batch_id=batch.id,
                report_type=report_type,
                file_name=Path(file_name).name[:255],
                file_size=len(content),
                file_sha256=sha256,
                storage_key=storage_key,
                mime_type=(mime_type or "application/pdf")[:100],
                parse_status=parse_status,
                parse_error=parse_error,
                is_duplicate_file=is_dup,
                created_by=operator_id,
                updated_by=operator_id,
            )
            self.session.add(doc)

        if batch.processed_files == batch.total_files:
            batch.status = "failed"
            await self.session.commit()
            return await self.get_batch_item(batch.id)

        batch_id = batch.id
        await self.session.commit()

        async def _runner(_job_id: UUID) -> dict[str, Any]:
            async with async_session_factory() as job_session:
                svc = EnvironmentService(job_session)
                return await svc.process_report_batch(batch_id, operator_id=operator_id)

        job_id = await submit_job(f"environment.report-parse-{report_type}", _runner)
        batch.job_id = job_id
        batch.status = "processing"
        await self.session.commit()
        return await self.get_batch_item(batch_id)

    async def process_report_batch(self, batch_id: UUID, *, operator_id: UUID | None = None) -> dict[str, Any]:
        batch = await self.repo.get_batch(batch_id)
        if batch is None:
            return {"batch_id": str(batch_id), "status": "missing"}
        batch.status = "processing"
        await self.session.commit()

        docs_map = await self.repo.list_documents_by_batch_ids([batch_id])
        docs = docs_map.get(batch_id, [])
        for doc in docs:
            if doc.parse_status in {"parsed", "failed"}:
                continue
            await self._process_single_document(doc, operator_id=operator_id)
            batch.processed_files += 1
            if doc.parse_status == "failed":
                batch.failed_files += 1
            await self.session.commit()

        if batch.failed_files == 0:
            batch.status = "completed"
        elif batch.failed_files >= batch.total_files:
            batch.status = "failed"
        else:
            batch.status = "partial_failed"
        await self.session.commit()
        return {
            "batch_id": str(batch.id),
            "status": batch.status,
            "processed_files": batch.processed_files,
            "failed_files": batch.failed_files,
        }

    async def retry_document_parse(self, doc_id: UUID, *, operator_id: UUID) -> ReportBatchItem:
        doc = await self.repo.get_document(doc_id)
        if doc is None:
            raise NotFoundException("报告原件", str(doc_id))
        if not doc.storage_key:
            raise BadRequestException("该文件未通过格式校验，请重新上传有效的 PDF 检测报告")
        batch = await self.repo.get_batch(doc.batch_id)
        if batch is None:
            raise NotFoundException("上传批次", str(doc.batch_id))

        doc.parse_status = "pending"
        doc.parse_error = None
        if batch.failed_files > 0:
            batch.failed_files -= 1
        if batch.processed_files > 0:
            batch.processed_files -= 1
        batch.status = "processing"
        await self.session.commit()

        doc_id_val = doc.id
        batch_id_val = batch.id

        async def _runner(_job_id: UUID) -> dict[str, Any]:
            async with async_session_factory() as job_session:
                svc = EnvironmentService(job_session)
                target_doc = await svc.repo.get_document(doc_id_val)
                target_batch = await svc.repo.get_batch(batch_id_val)
                if target_doc and target_batch:
                    await svc._process_single_document(target_doc, operator_id=operator_id)
                    target_batch.processed_files += 1
                    if target_doc.parse_status == "failed":
                        target_batch.failed_files += 1
                    target_batch.status = (
                        "completed"
                        if target_batch.failed_files == 0
                        else ("failed" if target_batch.failed_files >= target_batch.total_files else "partial_failed")
                    )
                    await job_session.commit()
                return {"doc_id": str(doc_id_val)}

        batch.job_id = await submit_job("environment.report-retry", _runner)
        await self.session.commit()
        return await self.get_batch_item(batch_id_val)

    async def _process_single_document(self, doc: EnvReportDocument, *, operator_id: UUID | None = None) -> None:
        if not doc.storage_key:
            doc.parse_status = "failed"
            doc.parse_error = "原件缺失"
            return
        file_obj = _read_file(doc.storage_key)
        if file_obj is None:
            doc.parse_status = "failed"
            doc.parse_error = "无法读取已归档的 PDF 原件"
            return
        content, _ = file_obj
        doc.parse_status = "processing"
        await self.session.commit()

        try:
            parsed, channel = await extract_report_json(content, doc.report_type)
            doc.raw_llm_output = parsed
            doc.parse_channel = channel
            if not bool(parsed.get("is_detection_report", False)):
                doc.parse_status = "failed"
                doc.parse_error = "无法识别为检测报告，已拒绝生成台账数据"
                return

            if doc.report_type in {"gas", "water"}:
                created_count = await self._persist_gas_water_from_json(
                    report_type="gas" if doc.report_type == "gas" else "water",
                    doc=doc,
                    parsed=parsed,
                    operator_id=operator_id,
                )
            else:
                created_count = await self._persist_ldar_from_json(
                    doc=doc,
                    parsed=parsed,
                    operator_id=operator_id,
                )
            doc.extracted_count = created_count
            doc.parse_status = "parsed"
            doc.parse_error = None
        except Exception as exc:  # noqa: BLE001 — 单份报告失败不得影响批次其他文件
            logger.exception("Failed to parse environment report document", extra={"biz_module": "environment"})
            doc.parse_status = "failed"
            doc.parse_error = f"识别失败：{str(exc)[:300]}"

    async def _persist_gas_water_from_json(
        self,
        *,
        report_type: Literal["gas", "water"],
        doc: EnvReportDocument,
        parsed: dict[str, Any],
        operator_id: UUID | None,
    ) -> int:
        raw_records = parsed.get("records")
        if not isinstance(raw_records, list) or not raw_records:
            raise ValueError("未从报告中提取到任何检测项目结果")
        report_no = str(parsed.get("report_no") or "").strip() or None
        model_cls = GasMonitoringRecord if report_type == "gas" else WaterMonitoringRecord
        count = 0
        for item in raw_records:
            if not isinstance(item, dict):
                continue
            outlet_raw = str(item.get("outlet_name") or "").strip()
            item_raw = str(item.get("item_name") or "").strip()
            std_outlet, _ = await self._resolve_alias("outlet", outlet_raw)
            std_item, _ = await self._resolve_alias("test_item", item_raw)
            t_date = parse_date_safe(item.get("test_date"))
            raw_value = str(item.get("raw_value")).strip() if item.get("raw_value") is not None else None
            numeric_val, is_below, det_limit = parse_result_value(raw_value, item.get("detection_limit"))
            val_type = str(item.get("value_type") or "measured").strip()
            if val_type not in {"measured", "converted", "rate"}:
                val_type = "measured"
            missing = _compute_monitoring_missing_fields(
                outlet_name=outlet_raw,
                test_date=t_date,
                item_name=item_raw,
                raw_value=raw_value,
                numeric_value=numeric_val,
                is_below_detection=is_below,
            )
            record = model_cls(
                document_id=doc.id,
                outlet_name=outlet_raw,
                standard_outlet_name=std_outlet,
                test_date=t_date,
                report_year=t_date.year if t_date else None,
                report_month=t_date.month if t_date else None,
                report_no=report_no,
                item_name=item_raw,
                standard_item_name=std_item,
                raw_value=raw_value,
                numeric_value=numeric_val,
                is_below_detection=is_below,
                detection_limit=det_limit,
                value_type=val_type,
                unit=str(item.get("unit") or "").strip() or None,
                remark=str(item.get("remark") or "").strip() or None,
                status="pending_review",
                missing_fields=missing,
                created_by=operator_id,
                updated_by=operator_id,
            )
            self.session.add(record)
            count += 1
        if count == 0:
            raise ValueError("未从报告中提取到有效的检测项目结果")
        return count

    async def _persist_ldar_from_json(
        self,
        *,
        doc: EnvReportDocument,
        parsed: dict[str, Any],
        operator_id: UUID | None,
    ) -> int:
        year = int(parsed.get("year") or date.today().year)
        quarter = int(parsed.get("quarter") or 1)
        if quarter not in {1, 2, 3, 4}:
            quarter = 1
        comp_raw = parsed.get("component_counts")
        comp_dict: dict[str, int] = {}
        if isinstance(comp_raw, dict):
            for k, v in comp_raw.items():
                try:
                    comp_dict[str(k)] = max(int(v or 0), 0)
                except (ValueError, TypeError):
                    continue
        pre_kg = parse_decimal_safe(parsed.get("pre_repair_emission_kg"))
        post_kg = parse_decimal_safe(parsed.get("post_repair_emission_kg"))
        leak_rate = parse_decimal_safe(parsed.get("leak_rate"))
        clean_counts, total_comp, voc_kg, calc_status, missing = _compute_ldar_derived(comp_dict, pre_kg, post_kg)
        record = LdarRecord(
            document_id=doc.id,
            year=year,
            quarter=quarter,
            report_no=str(parsed.get("report_no") or "").strip() or None,
            component_counts=clean_counts,
            total_components=total_comp,
            leak_rate=leak_rate,
            pre_repair_emission_kg=pre_kg,
            post_repair_emission_kg=post_kg,
            voc_generation_kg=voc_kg,
            calculation_status=calc_status,
            remark=str(parsed.get("remark") or "").strip() or None,
            status="pending_review",
            missing_fields=missing,
            created_by=operator_id,
            updated_by=operator_id,
        )
        self.session.add(record)
        return 1

    async def get_batch_item(self, batch_id: UUID) -> ReportBatchItem:
        batch = await self.repo.get_batch(batch_id)
        if batch is None:
            raise NotFoundException("上传批次", str(batch_id))
        docs_map = await self.repo.list_documents_by_batch_ids([batch_id])
        return ReportBatchItem(
            id=batch.id,
            report_type=batch.report_type,
            total_files=batch.total_files,
            processed_files=batch.processed_files,
            failed_files=batch.failed_files,
            status=batch.status,
            job_id=batch.job_id,
            error_message=batch.error_message,
            created_at=batch.created_at,
            updated_at=batch.updated_at,
            documents=[ReportDocumentItem.model_validate(d) for d in docs_map.get(batch_id, [])],
        )

    async def list_batches(
        self,
        *,
        report_type: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[ReportBatchItem], int]:
        batches, total = await self.repo.list_batches(report_type=report_type, page=page, page_size=page_size)
        docs_map = await self.repo.list_documents_by_batch_ids([b.id for b in batches])
        items = [
            ReportBatchItem(
                id=b.id,
                report_type=b.report_type,
                total_files=b.total_files,
                processed_files=b.processed_files,
                failed_files=b.failed_files,
                status=b.status,
                job_id=b.job_id,
                error_message=b.error_message,
                created_at=b.created_at,
                updated_at=b.updated_at,
                documents=[ReportDocumentItem.model_validate(d) for d in docs_map.get(b.id, [])],
            )
            for b in batches
        ]
        return items, total

    async def get_document_file(self, doc_id: UUID) -> tuple[bytes, str, str]:
        doc = await self.repo.get_document(doc_id)
        if doc is None or not doc.storage_key:
            raise NotFoundException("报告原件", str(doc_id))
        obj = _read_file(doc.storage_key)
        if obj is None:
            raise NotFoundException("报告原件文件", doc.file_name)
        data, content_type = obj
        return data, content_type or "application/pdf", doc.file_name

    # ── 废气 / 废水记录查询、修改、确认入账、作废、导出 ───────────────────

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
    ) -> tuple[list[MonitoringRecordItem], int]:
        rows, total = await self.repo.list_monitoring_records(
            report_type,
            status=status,
            outlet_name=outlet_name,
            item_name=item_name,
            year=year,
            start_date=start_date,
            end_date=end_date,
            keyword=keyword,
            page=page,
            page_size=page_size,
        )
        doc_ids = {r.document_id for r in rows if r.document_id is not None}
        doc_names = await self.repo.get_document_names(doc_ids)
        return [_to_monitoring_item(r, doc_names) for r in rows], total

    async def update_monitoring_record(
        self,
        report_type: Literal["gas", "water"],
        record_id: UUID,
        payload: MonitoringRecordUpdate,
        *,
        operator_id: UUID,
    ) -> MonitoringRecordItem:
        record = await self.repo.get_monitoring_record(report_type, record_id)
        if record is None:
            raise NotFoundException("检测记录", str(record_id))
        if record.status == "voided":
            raise BadRequestException("已作废记录不允许修改")

        if payload.outlet_name is not None:
            record.outlet_name = payload.outlet_name.strip()
            record.standard_outlet_name, _ = await self._resolve_alias("outlet", record.outlet_name)
        if payload.item_name is not None:
            record.item_name = payload.item_name.strip()
            record.standard_item_name, _ = await self._resolve_alias("test_item", record.item_name)
        if payload.test_date is not None:
            record.test_date = payload.test_date
            record.report_year = payload.test_date.year
            record.report_month = payload.test_date.month
        if payload.report_no is not None:
            record.report_no = payload.report_no.strip() or None
        if payload.raw_value is not None:
            record.raw_value = payload.raw_value.strip() or None
            num_val, is_below, det_limit = parse_result_value(
                record.raw_value,
                payload.detection_limit if payload.detection_limit is not None else record.detection_limit,
            )
            record.numeric_value = payload.numeric_value if payload.numeric_value is not None else num_val
            record.is_below_detection = (
                payload.is_below_detection if payload.is_below_detection is not None else is_below
            )
            record.detection_limit = payload.detection_limit if payload.detection_limit is not None else det_limit
        else:
            if payload.numeric_value is not None:
                record.numeric_value = payload.numeric_value
            if payload.is_below_detection is not None:
                record.is_below_detection = payload.is_below_detection
            if payload.detection_limit is not None:
                record.detection_limit = payload.detection_limit
        if payload.value_type is not None:
            record.value_type = payload.value_type
        if payload.unit is not None:
            record.unit = payload.unit.strip() or None
        if payload.remark is not None:
            record.remark = payload.remark.strip() or None

        record.missing_fields = _compute_monitoring_missing_fields(
            outlet_name=record.outlet_name,
            test_date=record.test_date,
            item_name=record.item_name,
            raw_value=record.raw_value,
            numeric_value=record.numeric_value,
            is_below_detection=record.is_below_detection,
        )
        record.updated_by = operator_id

        if record.status == "confirmed":
            if record.missing_fields:
                raise BadRequestException(f"存在缺失字段，不允许保存：{', '.join(record.missing_fields)}")
            assert record.test_date is not None
            dup = await self.repo.find_duplicate_monitoring_record(
                report_type,
                standard_outlet_name=record.standard_outlet_name,
                test_date=record.test_date,
                standard_item_name=record.standard_item_name,
                exclude_id=record.id,
            )
            if dup is not None:
                raise DuplicateException(
                    "检测记录",
                    f"{record.standard_outlet_name} {record.test_date} {record.standard_item_name}",
                )

        await self.session.commit()
        doc_names = await self.repo.get_document_names({record.document_id} if record.document_id else set())
        return _to_monitoring_item(record, doc_names)

    async def confirm_monitoring_record(
        self,
        report_type: Literal["gas", "water"],
        record_id: UUID,
        *,
        operator_id: UUID,
    ) -> MonitoringRecordItem:
        record = await self.repo.get_monitoring_record(report_type, record_id)
        if record is None:
            raise NotFoundException("检测记录", str(record_id))
        if record.status == "voided":
            raise BadRequestException("已作废记录不允许确认入账")
        if record.status == "confirmed":
            doc_names = await self.repo.get_document_names({record.document_id} if record.document_id else set())
            return _to_monitoring_item(record, doc_names)

        missing = _compute_monitoring_missing_fields(
            outlet_name=record.outlet_name,
            test_date=record.test_date,
            item_name=record.item_name,
            raw_value=record.raw_value,
            numeric_value=record.numeric_value,
            is_below_detection=record.is_below_detection,
        )
        record.missing_fields = missing
        if missing:
            await self.session.commit()
            raise BadRequestException(f"存在待补充字段，请先补齐后再确认入账：{', '.join(missing)}")

        assert record.test_date is not None
        dup = await self.repo.find_duplicate_monitoring_record(
            report_type,
            standard_outlet_name=record.standard_outlet_name,
            test_date=record.test_date,
            standard_item_name=record.standard_item_name,
            exclude_id=record.id,
        )
        if dup is not None:
            raise AppException(
                status_code=409,
                message=(
                    f"该排放口当日该项目已存在"
                    f"（{record.standard_outlet_name} / {record.test_date} / {record.standard_item_name}）"
                ),
            )

        record.status = "confirmed"
        record.report_year = record.test_date.year
        record.report_month = record.test_date.month
        record.updated_by = operator_id
        await self.session.commit()
        doc_names = await self.repo.get_document_names({record.document_id} if record.document_id else set())
        return _to_monitoring_item(record, doc_names)

    async def batch_confirm_monitoring_records(
        self,
        report_type: Literal["gas", "water"],
        ids: list[UUID],
        *,
        operator_id: UUID,
    ) -> BatchConfirmData:
        confirmed: list[UUID] = []
        skipped: list[dict[str, str]] = []
        for rec_id in ids:
            try:
                await self.confirm_monitoring_record(report_type, rec_id, operator_id=operator_id)
                confirmed.append(rec_id)
            except AppException as exc:
                skipped.append({"id": str(rec_id), "reason": exc.message})
        return BatchConfirmData(confirmed_ids=confirmed, skipped_items=skipped)

    async def void_monitoring_record(
        self,
        report_type: Literal["gas", "water"],
        record_id: UUID,
        *,
        void_reason: str,
        operator: User,
    ) -> MonitoringRecordItem:
        reason = _ensure_void_reason(void_reason)
        record = await self.repo.get_monitoring_record(report_type, record_id)
        if record is None:
            raise NotFoundException("检测记录", str(record_id))
        if record.status == "voided":
            raise BadRequestException("该记录已作废")
        record.status = "voided"
        record.void_reason = reason
        record.voided_by = operator.id
        record.voided_by_name = operator.name
        record.voided_at = datetime.now(UTC)
        record.updated_by = operator.id
        await self.session.commit()
        doc_names = await self.repo.get_document_names({record.document_id} if record.document_id else set())
        return _to_monitoring_item(record, doc_names)

    async def export_monitoring_excel(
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
    ) -> bytes:
        items, _ = await self.list_monitoring_records(
            report_type,
            status=status,
            outlet_name=outlet_name,
            item_name=item_name,
            year=year,
            start_date=start_date,
            end_date=end_date,
            keyword=keyword,
            page=1,
            page_size=5000,
        )
        label = "废气检测台账" if report_type == "gas" else "废水检测台账"
        status_map = {"pending_review": "待核对", "confirmed": "已入账", "voided": "已作废"}
        headers = [
            "排放口/点位",
            "标准名称",
            "检测日期",
            "报告编号",
            "检测项目",
            "原始结果",
            "数值",
            "低于检出限",
            "单位",
            "状态",
            "备注",
            "作废原因",
        ]
        rows = [
            [
                it.outlet_name,
                it.standard_outlet_name,
                it.test_date.isoformat() if it.test_date else "",
                it.report_no or "",
                it.standard_item_name,
                it.raw_value or "",
                float(it.numeric_value) if it.numeric_value is not None else "",
                "是" if it.is_below_detection else "否",
                it.unit or "",
                status_map.get(it.status, it.status),
                it.remark or "",
                it.void_reason or "",
            ]
            for it in items
        ]
        return _build_excel_bytes(label, headers, rows)

    # ── 非甲烷总烃汇总 ─────────────────────────────────────────────────────

    async def get_nmhc_summary(
        self,
        *,
        year: int | None = None,
        outlet_name: str | None = None,
    ) -> NmhcSummaryData:
        all_rows = await self.repo.list_nmhc_records()
        outlets = sorted({r.standard_outlet_name for r in all_rows if r.standard_outlet_name})
        years = sorted({int(r.report_year) for r in all_rows if r.report_year is not None}, reverse=True)
        current_year = year if year is not None else (years[0] if years else date.today().year)
        if current_year not in years:
            years = sorted({*years, current_year}, reverse=True)
        selected_outlet = outlet_name if outlet_name else (outlets[0] if outlets else None)

        filtered = [
            r
            for r in all_rows
            if r.report_year == current_year
            and (selected_outlet is None or r.standard_outlet_name == selected_outlet)
            and r.test_date is not None
        ]
        unit = next((r.unit for r in filtered if r.unit), "mg/m³")

        months: list[NmhcMonthPoint] = []
        for m in range(1, 13):
            m_rows = [r for r in filtered if r.report_month == m]
            if not m_rows:
                months.append(NmhcMonthPoint(month=m, value=None, record_count=0, details=[]))
                continue
            vals: list[float] = []
            has_below = False
            det_points: list[NmhcDetailPoint] = []
            for r in m_rows:
                assert r.test_date is not None
                if r.is_below_detection:
                    has_below = True
                    if r.detection_limit is not None:
                        vals.append(float(r.detection_limit) / 2.0)
                    else:
                        vals.append(0.0)
                elif r.numeric_value is not None:
                    vals.append(float(r.numeric_value))
                det_points.append(
                    NmhcDetailPoint(
                        record_id=r.id,
                        test_date=r.test_date,
                        raw_value=r.raw_value,
                        numeric_value=r.numeric_value,
                        is_below_detection=r.is_below_detection,
                        detection_limit=r.detection_limit,
                        unit=r.unit,
                        report_no=r.report_no,
                    )
                )
            avg_val = round(sum(vals) / len(vals), 4) if vals else None
            months.append(
                NmhcMonthPoint(
                    month=m,
                    value=avg_val,
                    has_below_detection=has_below,
                    record_count=len(m_rows),
                    details=det_points,
                )
            )

        doc_ids = {r.document_id for r in filtered if r.document_id is not None}
        doc_names = await self.repo.get_document_names(doc_ids)
        return NmhcSummaryData(
            year=current_year,
            outlet_name=selected_outlet,
            available_outlets=outlets,
            available_years=years,
            unit=unit,
            months=months,
            details=[_to_monitoring_item(r, doc_names) for r in filtered],
        )

    # ── LDAR 季度台账 ──────────────────────────────────────────────────────

    async def list_ldar_records(
        self,
        *,
        year: int | None = None,
        quarter: int | None = None,
        status: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[LdarRecordItem], int]:
        rows, total = await self.repo.list_ldar_records(
            year=year, quarter=quarter, status=status, page=page, page_size=page_size
        )
        doc_ids = {r.document_id for r in rows if r.document_id is not None}
        doc_names = await self.repo.get_document_names(doc_ids)
        return [_to_ldar_item(r, doc_names) for r in rows], total

    async def update_ldar_record(
        self,
        record_id: UUID,
        payload: LdarRecordUpdate,
        *,
        operator_id: UUID,
    ) -> LdarRecordItem:
        record = await self.repo.get_ldar_record(record_id)
        if record is None:
            raise NotFoundException("LDAR 记录", str(record_id))
        if record.status == "voided":
            raise BadRequestException("已作废记录不允许修改")

        if payload.year is not None:
            record.year = payload.year
        if payload.quarter is not None:
            record.quarter = payload.quarter
        if payload.report_no is not None:
            record.report_no = payload.report_no.strip() or None
        if payload.component_counts is not None:
            record.component_counts = dict(payload.component_counts)
        if payload.leak_rate is not None:
            record.leak_rate = payload.leak_rate
        if payload.pre_repair_emission_kg is not None:
            record.pre_repair_emission_kg = payload.pre_repair_emission_kg
        if payload.post_repair_emission_kg is not None:
            record.post_repair_emission_kg = payload.post_repair_emission_kg
        if payload.remark is not None:
            record.remark = payload.remark.strip() or None

        clean_counts, total_comp, voc_kg, calc_status, missing = _compute_ldar_derived(
            record.component_counts,
            record.pre_repair_emission_kg,
            record.post_repair_emission_kg,
        )
        record.component_counts = clean_counts
        record.total_components = total_comp
        record.voc_generation_kg = voc_kg
        record.calculation_status = calc_status
        record.missing_fields = missing
        record.updated_by = operator_id

        await self.session.commit()
        doc_names = await self.repo.get_document_names({record.document_id} if record.document_id else set())
        return _to_ldar_item(record, doc_names)

    async def confirm_ldar_record(self, record_id: UUID, *, operator_id: UUID) -> LdarRecordItem:
        record = await self.repo.get_ldar_record(record_id)
        if record is None:
            raise NotFoundException("LDAR 记录", str(record_id))
        if record.status == "voided":
            raise BadRequestException("已作废记录不允许确认入账")
        dup = await self.repo.find_duplicate_ldar(record.year, record.quarter, exclude_id=record.id)
        if dup is not None:
            raise AppException(status_code=409, message=f"{record.year}年Q{record.quarter} 已存在已入账 LDAR 记录")
        clean_counts, total_comp, voc_kg, calc_status, missing = _compute_ldar_derived(
            record.component_counts,
            record.pre_repair_emission_kg,
            record.post_repair_emission_kg,
        )
        record.component_counts = clean_counts
        record.total_components = total_comp
        record.voc_generation_kg = voc_kg
        record.calculation_status = calc_status
        record.missing_fields = missing
        record.status = "confirmed"
        record.updated_by = operator_id
        await self.session.commit()
        doc_names = await self.repo.get_document_names({record.document_id} if record.document_id else set())
        return _to_ldar_item(record, doc_names)

    async def void_ldar_record(self, record_id: UUID, *, void_reason: str, operator: User) -> LdarRecordItem:
        reason = _ensure_void_reason(void_reason)
        record = await self.repo.get_ldar_record(record_id)
        if record is None:
            raise NotFoundException("LDAR 记录", str(record_id))
        if record.status == "voided":
            raise BadRequestException("该记录已作废")
        record.status = "voided"
        record.void_reason = reason
        record.voided_by = operator.id
        record.voided_by_name = operator.name
        record.voided_at = datetime.now(UTC)
        record.updated_by = operator.id
        await self.session.commit()
        doc_names = await self.repo.get_document_names({record.document_id} if record.document_id else set())
        return _to_ldar_item(record, doc_names)

    async def export_ldar_excel(self, *, year: int | None = None, status: str | None = None) -> bytes:
        items, _ = await self.list_ldar_records(year=year, status=status, page=1, page_size=1000)
        headers = [
            "年度",
            "季度",
            "报告编号",
            "组件分类明细",
            "组件合计",
            "全厂泄漏率(%)",
            "维修前排放量(kg)",
            "维修后排放量(kg)",
            "VOCs产生量(kg)",
            "计算状态",
            "状态",
            "作废原因",
        ]
        rows = [
            [
                it.year,
                f"Q{it.quarter}",
                it.report_no or "",
                "；".join(f"{k}:{v}" for k, v in it.component_counts.items()),
                it.total_components,
                float(it.leak_rate) if it.leak_rate is not None else "",
                float(it.pre_repair_emission_kg) if it.pre_repair_emission_kg is not None else "",
                float(it.post_repair_emission_kg) if it.post_repair_emission_kg is not None else "",
                float(it.voc_generation_kg) if it.voc_generation_kg is not None else "无法计算",
                "已计算" if it.calculation_status == "calculated" else "无法计算",
                {"pending_review": "待核对", "confirmed": "已入账", "voided": "已作废"}.get(it.status, it.status),
                it.void_reason or "",
            ]
            for it in items
        ]
        return _build_excel_bytes("LDAR季度台账", headers, rows)

    # ── 统一别名标准字典 ──────────────────────────────────────────────────

    async def list_aliases(
        self,
        *,
        dict_type: str | None = None,
        keyword: str | None = None,
        page: int = 1,
        page_size: int = 100,
    ) -> tuple[list[DictionaryAliasItem], int]:
        await self._ensure_default_aliases()
        rows, total = await self.repo.list_aliases(dict_type=dict_type, keyword=keyword, page=page, page_size=page_size)
        return [DictionaryAliasItem.model_validate(r) for r in rows], total

    async def create_alias(self, payload: DictionaryAliasCreate, *, operator_id: UUID) -> DictionaryAliasItem:
        existing = await self.session.execute(
            select(DictionaryAlias).where(
                DictionaryAlias.dict_type == payload.dict_type,
                DictionaryAlias.alias_name == payload.alias_name.strip(),
                DictionaryAlias.is_deleted.is_(False),
            )
        )
        if existing.scalar_one_or_none() is not None:
            raise DuplicateException("字典别名", payload.alias_name)
        row = DictionaryAlias(
            dict_type=payload.dict_type,
            alias_name=payload.alias_name.strip(),
            standard_name=payload.standard_name.strip(),
            standard_code=payload.standard_code.strip() if payload.standard_code else None,
            is_active=payload.is_active,
            remark=payload.remark,
            created_by=operator_id,
            updated_by=operator_id,
        )
        self.session.add(row)
        await self.session.commit()
        return DictionaryAliasItem.model_validate(row)

    async def update_alias(
        self,
        alias_id: UUID,
        payload: DictionaryAliasUpdate,
        *,
        operator_id: UUID,
    ) -> DictionaryAliasItem:
        row = await self.repo.get_alias(alias_id)
        if row is None:
            raise NotFoundException("字典条目", str(alias_id))
        if payload.alias_name is not None:
            row.alias_name = payload.alias_name.strip()
        if payload.standard_name is not None:
            row.standard_name = payload.standard_name.strip()
        if payload.standard_code is not None:
            row.standard_code = payload.standard_code.strip() or None
        if payload.is_active is not None:
            row.is_active = payload.is_active
        if payload.remark is not None:
            row.remark = payload.remark
        row.updated_by = operator_id
        await self.session.commit()
        return DictionaryAliasItem.model_validate(row)

    async def delete_alias(self, alias_id: UUID, *, operator_id: UUID) -> None:
        row = await self.repo.get_alias(alias_id)
        if row is None:
            raise NotFoundException("字典条目", str(alias_id))
        row.is_deleted = True
        row.updated_by = operator_id
        await self.session.commit()

    # ── 危废入库台账与飞书双向同步 ────────────────────────────────────────

    async def _parse_waste_message_text(self, raw_text: str) -> dict[str, Any] | None:
        text = raw_text.strip()
        if not text:
            return None
        if any(text == kw for kw in _INBOUND_IGNORE_KEYWORDS):
            return None

        # 先尝试正则 + 字典快速识别（避免每次都调 LLM）
        weight_match = _WASTE_WEIGHT_RE.search(text)
        workshop_aliases = await self.repo.get_active_alias_map("workshop")
        waste_aliases = await self.repo.get_active_alias_map("waste_name")

        matched_workshop: DictionaryAlias | None = None
        for alias_key, alias_row in workshop_aliases.items():
            if alias_key and alias_key in text.lower():
                matched_workshop = alias_row
                break
        matched_waste: DictionaryAlias | None = None
        for alias_key, alias_row in waste_aliases.items():
            if alias_key and alias_key in text.lower():
                matched_waste = alias_row
                break

        if weight_match and (matched_workshop or matched_waste):
            try:
                val = Decimal(weight_match.group(1))
            except InvalidOperation:
                val = None
            unit_raw = weight_match.group(2)
            weight_kg = _parse_weight_to_kg(val, unit_raw) if val is not None else None
            return {
                "is_inbound": True,
                "workshop_raw": matched_workshop.alias_name if matched_workshop else "",
                "waste_name_raw": matched_waste.alias_name if matched_waste else "",
                "weight_kg": weight_kg,
                "inbound_date": None,
            }

        # 兜底走 LLM 解析
        try:
            from app.modules.environment.report_extractor import resolve_env_llm

            config_id, model_name = await resolve_env_llm("text", "ENV_WASTE_PARSE_AI_CONFIG", "危废群消息解析")
            parsed = await llm_client.chat_json(
                [
                    {"role": "system", "content": WASTE_MESSAGE_PROMPT},
                    {"role": "user", "content": text},
                ],
                config_id=config_id,
                model_name=model_name,
                expected_keys=["is_inbound"],
                feature_name="危废群消息解析",
            )
            if not bool(parsed.get("is_inbound", False)):
                return None
            raw_val = parse_decimal_safe(parsed.get("weight_value"))
            unit_str = str(parsed.get("unit") or "kg")
            weight_kg = _parse_weight_to_kg(raw_val, unit_str) if raw_val is not None else None
            return {
                "is_inbound": True,
                "workshop_raw": str(parsed.get("workshop_raw") or "").strip(),
                "waste_name_raw": str(parsed.get("waste_name_raw") or "").strip(),
                "weight_kg": weight_kg,
                "inbound_date": parse_date_safe(parsed.get("inbound_date")),
            }
        except Exception as exc:  # noqa: BLE001 — LLM 不可用时降级为待确认留存
            logger.warning("waste message llm parse unavailable: %s", type(exc).__name__)
            if weight_match:
                return {
                    "is_inbound": True,
                    "workshop_raw": "",
                    "waste_name_raw": "",
                    "weight_kg": _parse_weight_to_kg(Decimal(weight_match.group(1)), weight_match.group(2)),
                    "inbound_date": None,
                }
            return None

    async def ingest_waste_group_message(
        self,
        *,
        message_id: str,
        raw_text: str,
        fallback_date: date | None = None,
    ) -> HazardousWasteItem | None:
        await self._ensure_default_aliases()
        existing = await self.repo.get_waste_by_feishu_message_id(message_id)
        if existing is not None:
            return HazardousWasteItem.model_validate(existing)

        parsed = await self._parse_waste_message_text(raw_text)
        if parsed is None:
            return None

        workshop_raw = str(parsed.get("workshop_raw") or "").strip()
        waste_raw = str(parsed.get("waste_name_raw") or "").strip()
        weight_kg: Decimal | None = parsed.get("weight_kg")
        inbound_date: date = parsed.get("inbound_date") or fallback_date or date.today()

        workshop_std, workshop_code = (
            await self._resolve_alias("workshop", workshop_raw) if workshop_raw else ("", None)
        )
        waste_aliases = await self.repo.get_active_alias_map("waste_name")
        waste_hit = waste_aliases.get(_normalize_alias_text(waste_raw)) if waste_raw else None
        waste_std = waste_hit.standard_name if waste_hit else (waste_raw or None)

        complete = bool(
            workshop_std and waste_std and waste_hit is not None and weight_kg is not None and weight_kg > 0
        )
        status = "confirmed" if complete else "pending"
        is_dup = await self.repo.has_same_day_waste(
            inbound_date=inbound_date,
            workshop_code=workshop_code,
            standard_waste_name=waste_std,
        )

        record = HazardousWasteRecord(
            inbound_date=inbound_date,
            workshop_code=workshop_code,
            workshop_name=workshop_std or workshop_raw or None,
            standard_waste_name=waste_std,
            raw_waste_name=waste_raw or None,
            raw_message=raw_text,
            weight_kg=weight_kg,
            unit="kg",
            source="auto",
            status=status,
            is_possible_duplicate=is_dup,
            feishu_message_id=message_id,
            sync_status="pending_push" if status == "confirmed" else "pending_push",
        )
        self.session.add(record)
        await self.session.flush()

        if status == "confirmed" and is_env_feishu_configured():
            ok, rec_id, err = await push_waste_record_to_bitable(record)
            record.feishu_record_id = rec_id or record.feishu_record_id
            record.sync_status = "synced" if ok else "failed"
            record.sync_error = err
            if ok:
                record.last_synced_at = datetime.now(UTC)

        await self.session.commit()
        return HazardousWasteItem.model_validate(record)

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
    ) -> tuple[list[HazardousWasteItem], int]:
        rows, total = await self.repo.list_waste_records(
            ctx=ctx,
            status=status,
            sync_status=sync_status,
            workshop_code=workshop_code,
            start_date=start_date,
            end_date=end_date,
            keyword=keyword,
            possible_duplicate_only=possible_duplicate_only,
            page=page,
            page_size=page_size,
        )
        return [HazardousWasteItem.model_validate(r) for r in rows], total

    async def create_waste_record(self, payload: HazardousWasteCreate, *, operator_id: UUID) -> HazardousWasteItem:
        waste_std, _ = await self._resolve_alias("waste_name", payload.standard_waste_name)
        is_dup = await self.repo.has_same_day_waste(
            inbound_date=payload.inbound_date,
            workshop_code=payload.workshop_code,
            standard_waste_name=waste_std,
        )
        record = HazardousWasteRecord(
            inbound_date=payload.inbound_date,
            workshop_code=payload.workshop_code,
            workshop_name=payload.workshop_name,
            standard_waste_name=waste_std,
            raw_waste_name=payload.standard_waste_name,
            weight_kg=payload.weight_kg,
            unit=payload.unit,
            source="manual",
            status="confirmed",
            is_possible_duplicate=is_dup,
            sync_status="pending_push",
            remark=payload.remark,
            created_by=operator_id,
            updated_by=operator_id,
        )
        self.session.add(record)
        await self.session.flush()
        if is_env_feishu_configured():
            ok, rec_id, err = await push_waste_record_to_bitable(record)
            record.feishu_record_id = rec_id or record.feishu_record_id
            record.sync_status = "synced" if ok else "failed"
            record.sync_error = err
            if ok:
                record.last_synced_at = datetime.now(UTC)
        await self.session.commit()
        return HazardousWasteItem.model_validate(record)

    async def update_waste_record(
        self,
        record_id: UUID,
        payload: HazardousWasteUpdate,
        *,
        operator_id: UUID,
    ) -> HazardousWasteItem:
        record = await self.repo.get_waste_record(record_id)
        if record is None:
            raise NotFoundException("危废入库记录", str(record_id))
        if record.status == "voided":
            raise BadRequestException("已作废记录不允许修改")

        if payload.inbound_date is not None:
            record.inbound_date = payload.inbound_date
        if payload.workshop_code is not None:
            record.workshop_code = payload.workshop_code
        if payload.workshop_name is not None:
            record.workshop_name = payload.workshop_name
        if payload.standard_waste_name is not None:
            std, _ = await self._resolve_alias("waste_name", payload.standard_waste_name)
            record.standard_waste_name = std
        if payload.raw_waste_name is not None:
            record.raw_waste_name = payload.raw_waste_name
        if payload.weight_kg is not None:
            record.weight_kg = payload.weight_kg
        if payload.unit is not None:
            record.unit = payload.unit
        if payload.remark is not None:
            record.remark = payload.remark
        record.updated_by = operator_id

        if record.status == "confirmed" and is_env_feishu_configured():
            ok, rec_id, err = await push_waste_record_to_bitable(record)
            record.feishu_record_id = rec_id or record.feishu_record_id
            record.sync_status = "synced" if ok else "failed"
            record.sync_error = err
            if ok:
                record.last_synced_at = datetime.now(UTC)
        await self.session.commit()
        return HazardousWasteItem.model_validate(record)

    async def confirm_waste_record(self, record_id: UUID, *, operator_id: UUID) -> HazardousWasteItem:
        record = await self.repo.get_waste_record(record_id)
        if record is None:
            raise NotFoundException("危废入库记录", str(record_id))
        if record.status == "voided":
            raise BadRequestException("已作废记录不允许确认")
        if not (record.workshop_name and record.standard_waste_name and record.weight_kg and record.weight_kg > 0):
            raise BadRequestException("请先补全车间、危废标准名称和入库重量后再确认入账")
        record.is_possible_duplicate = await self.repo.has_same_day_waste(
            inbound_date=record.inbound_date,
            workshop_code=record.workshop_code,
            standard_waste_name=record.standard_waste_name,
            exclude_id=record.id,
        )
        record.status = "confirmed"
        record.updated_by = operator_id
        if is_env_feishu_configured():
            ok, rec_id, err = await push_waste_record_to_bitable(record)
            record.feishu_record_id = rec_id or record.feishu_record_id
            record.sync_status = "synced" if ok else "failed"
            record.sync_error = err
            if ok:
                record.last_synced_at = datetime.now(UTC)
        await self.session.commit()
        return HazardousWasteItem.model_validate(record)

    async def void_waste_record(self, record_id: UUID, *, void_reason: str, operator: User) -> HazardousWasteItem:
        reason = _ensure_void_reason(void_reason)
        record = await self.repo.get_waste_record(record_id)
        if record is None:
            raise NotFoundException("危废入库记录", str(record_id))
        if record.status == "voided":
            raise BadRequestException("该记录已作废")
        record.status = "voided"
        record.void_reason = reason
        record.voided_by = operator.id
        record.voided_by_name = operator.name
        record.voided_at = datetime.now(UTC)
        record.updated_by = operator.id
        if record.feishu_record_id and is_env_feishu_configured():
            ok, _, err = await push_waste_record_to_bitable(record)
            record.sync_status = "synced" if ok else "failed"
            record.sync_error = err
            if ok:
                record.last_synced_at = datetime.now(UTC)
        await self.session.commit()
        return HazardousWasteItem.model_validate(record)

    async def mark_waste_bitable_deleted(self, feishu_record_ids: list[str]) -> int:
        """Flag records whose Bitable rows were physically deleted for manual review (never delete locally)."""
        updated = 0
        for rec_id in feishu_record_ids:
            row = await self.repo.get_waste_by_feishu_record_id(rec_id)
            if row is not None and not row.is_deleted and row.sync_status != "bitable_deleted_review":
                row.sync_status = "bitable_deleted_review"
                row.sync_error = "飞书多维表格中对应行已被删除，请人工核查是否作废"
                updated += 1
        if updated:
            await self.session.commit()
        return updated

    async def pull_waste_bitable_updates(self, *, target_record_ids: set[str] | None = None) -> int:
        items = await fetch_all_waste_bitable_records()
        updated = 0
        status_rev = {"待确认": "pending", "已确认": "confirmed", "已作废": "voided"}
        for item in items:
            rec_id = str(item.get("record_id") or "")
            if not rec_id:
                continue
            if target_record_ids is not None and rec_id not in target_record_ids:
                continue
            fields = item.get("fields") or {}
            row = await self.repo.get_waste_by_feishu_record_id(rec_id)
            if row is None:
                platform_id_raw = str(fields.get("平台记录ID") or "").strip()
                if platform_id_raw:
                    try:
                        row = await self.repo.get_waste_record(UUID(platform_id_raw))
                    except ValueError:
                        row = None
            if row is None:
                raw_date_ms = fields.get("日期")
                inbound_d = date.today()
                if isinstance(raw_date_ms, (int, float)):
                    inbound_d = datetime.fromtimestamp(raw_date_ms / 1000, tz=UTC).date()
                ws_raw = str(fields.get("车间") or "").strip()
                ws_std, ws_code = await self._resolve_alias("workshop", ws_raw) if ws_raw else ("", None)
                waste_raw = str(fields.get("危废名称") or "").strip()
                waste_std, _ = await self._resolve_alias("waste_name", waste_raw) if waste_raw else ("", None)
                weight_val = parse_decimal_safe(fields.get("入库重量(kg)"))
                row = HazardousWasteRecord(
                    inbound_date=inbound_d,
                    workshop_code=ws_code,
                    workshop_name=ws_std or ws_raw or None,
                    standard_waste_name=waste_std or waste_raw or None,
                    raw_waste_name=waste_raw or None,
                    weight_kg=weight_val,
                    source="manual",
                    status=status_rev.get(str(fields.get("状态") or ""), "confirmed"),
                    feishu_record_id=rec_id,
                    sync_status="synced",
                    last_synced_at=datetime.now(UTC),
                )
                self.session.add(row)
                updated += 1
                continue

            if "车间" in fields and fields["车间"]:
                ws_raw = str(fields["车间"]).strip()
                ws_std, ws_code = await self._resolve_alias("workshop", ws_raw)
                row.workshop_name = ws_std or ws_raw
                if ws_code:
                    row.workshop_code = ws_code
            if "危废名称" in fields and fields["危废名称"]:
                waste_raw = str(fields["危废名称"]).strip()
                waste_std, _ = await self._resolve_alias("waste_name", waste_raw)
                row.standard_waste_name = waste_std or waste_raw
            if "入库重量(kg)" in fields and fields["入库重量(kg)"] is not None:
                parsed_w = parse_decimal_safe(fields["入库重量(kg)"])
                if parsed_w is not None:
                    row.weight_kg = parsed_w
            if "备注" in fields:
                row.remark = str(fields["备注"] or "")
            if "状态" in fields and str(fields["状态"]) in status_rev:
                row.status = status_rev[str(fields["状态"])]
            row.feishu_record_id = rec_id
            row.sync_status = "synced"
            row.sync_error = None
            row.last_synced_at = datetime.now(UTC)
            updated += 1
        if updated:
            await self.session.commit()
        return updated

    async def get_waste_sync_status(self) -> WasteSyncStatusData:
        cfg = get_settings().feishu.environment
        last_synced = (
            await self.session.execute(select(func.max(HazardousWasteRecord.last_synced_at)))
        ).scalar_one_or_none()
        pending_push = int(
            await self.session.scalar(
                select(func.count(HazardousWasteRecord.id)).where(
                    HazardousWasteRecord.is_deleted.is_(False),
                    HazardousWasteRecord.status == "confirmed",
                    HazardousWasteRecord.sync_status == "pending_push",
                )
            )
            or 0
        )
        failed_sync = int(
            await self.session.scalar(
                select(func.count(HazardousWasteRecord.id)).where(
                    HazardousWasteRecord.is_deleted.is_(False),
                    HazardousWasteRecord.sync_status == "failed",
                )
            )
            or 0
        )
        deleted_review = int(
            await self.session.scalar(
                select(func.count(HazardousWasteRecord.id)).where(
                    HazardousWasteRecord.is_deleted.is_(False),
                    HazardousWasteRecord.sync_status == "bitable_deleted_review",
                )
            )
            or 0
        )
        return WasteSyncStatusData(
            feishu_configured=is_env_feishu_configured(),
            ws_enabled=cfg.ws_enabled,
            ws_connected=is_env_ws_connected(),
            chat_configured=bool(cfg.waste_chat_id),
            bitable_configured=bool(cfg.waste_bitable_app_token and cfg.waste_bitable_table_id),
            last_synced_at=last_synced,
            pending_push_count=pending_push,
            failed_sync_count=failed_sync,
            deleted_review_count=deleted_review,
        )

    async def run_waste_sync_catchup(self) -> WasteSyncTriggerResultData:
        result = WasteSyncTriggerResultData()
        if not is_env_feishu_configured():
            result.errors.append("未配置环保模块飞书应用凭证（FEISHU__ENVIRONMENT__CREDENTIALS__*）")
            return result
        try:
            msgs = await fetch_recent_waste_group_messages(limit=50)
            result.messages_scanned = len(msgs)
            for msg in msgs:
                if msg.get("msg_type") != "text":
                    continue
                msg_id = str(msg.get("message_id") or "")
                body_str = str((msg.get("body") or {}).get("content") or "{}")
                try:
                    import json

                    text = str(json.loads(body_str).get("text") or "").strip()
                except (ValueError, TypeError):
                    continue
                if msg_id and text:
                    created = await self.ingest_waste_group_message(message_id=msg_id, raw_text=text)
                    if created is not None:
                        result.messages_created += 1
        except Exception as exc:  # noqa: BLE001
            result.errors.append(f"拉取群消息失败：{exc}")

        try:
            result.bitable_pulled = await self.pull_waste_bitable_updates()
        except Exception as exc:  # noqa: BLE001
            result.errors.append(f"拉取多维表格失败：{exc}")

        # 补推待同步/失败记录
        rows, _ = await self.repo.list_waste_records(status="confirmed", page=1, page_size=200)
        for row in rows:
            if row.sync_status in {"pending_push", "failed"}:
                ok, rec_id, err = await push_waste_record_to_bitable(row)
                row.feishu_record_id = rec_id or row.feishu_record_id
                row.sync_status = "synced" if ok else "failed"
                row.sync_error = err
                if ok:
                    row.last_synced_at = datetime.now(UTC)
                    result.bitable_pushed += 1
        await self.session.commit()
        return result

    async def export_waste_excel(
        self,
        *,
        ctx: PermissionContext | None = None,
        status: str | None = None,
        workshop_code: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
        keyword: str | None = None,
    ) -> bytes:
        items, _ = await self.list_waste_records(
            ctx=ctx,
            status=status,
            workshop_code=workshop_code,
            start_date=start_date,
            end_date=end_date,
            keyword=keyword,
            page=1,
            page_size=5000,
        )
        headers = [
            "入库日期",
            "车间编码",
            "车间名称",
            "危废标准名称",
            "原始名称",
            "重量(kg)",
            "来源",
            "状态",
            "疑似重复",
            "同步状态",
            "群消息原文",
            "作废原因",
        ]
        rows = [
            [
                it.inbound_date.isoformat(),
                it.workshop_code or "",
                it.workshop_name or "",
                it.standard_waste_name or "",
                it.raw_waste_name or "",
                float(it.weight_kg) if it.weight_kg is not None else "",
                "自动识别" if it.source == "auto" else "人工补录",
                {"pending": "待确认", "confirmed": "已确认", "voided": "已作废"}.get(it.status, it.status),
                "是" if it.is_possible_duplicate else "否",
                it.sync_status,
                it.raw_message or "",
                it.void_reason or "",
            ]
            for it in items
        ]
        return _build_excel_bytes("危废入库台账", headers, rows)

    # ── 活性炭换炭台账与定时提醒 ──────────────────────────────────────────

    async def _enrich_carbon_items(self, rows: list[ActivatedCarbonRecord]) -> list[ActivatedCarbonItem]:
        user_ids = list({r.owner_user_id for r in rows if r.owner_user_id is not None})
        avatar_map: dict[UUID, tuple[str | None, str | None, str]] = {}
        if user_ids:
            u_rows = (
                await self.session.execute(
                    select(User.id, User.avatar_thumb, User.avatar_url, User.name).where(User.id.in_(user_ids))
                )
            ).all()
            avatar_map = {r[0]: (r[1], r[2], r[3]) for r in u_rows}
        today = date.today()
        out: list[ActivatedCarbonItem] = []
        for row in rows:
            thumb, url, u_name = (
                avatar_map.get(row.owner_user_id, (None, None, "")) if row.owner_user_id else (None, None, "")
            )
            status = _compute_carbon_status(current_status=row.status, next_due_date=row.next_due_date, today=today)
            out.append(
                ActivatedCarbonItem(
                    id=row.id,
                    workshop_code=row.workshop_code,
                    workshop_name=row.workshop_name,
                    facility_name=row.facility_name,
                    last_replaced_date=row.last_replaced_date,
                    cycle_days=row.cycle_days,
                    next_due_date=row.next_due_date,
                    days_remaining=(row.next_due_date - today).days if row.status != "voided" else None,
                    owner_user_id=row.owner_user_id,
                    owner_name=row.owner_name or u_name or None,
                    owner_avatar_thumb=thumb,
                    owner_avatar_url=url,
                    status=status,
                    remark=row.remark,
                    void_reason=row.void_reason,
                    voided_by=row.voided_by,
                    voided_by_name=row.voided_by_name,
                    voided_at=row.voided_at,
                    created_at=row.created_at,
                    updated_at=row.updated_at,
                )
            )
        return out

    async def list_carbon_records(
        self,
        *,
        ctx: PermissionContext | None = None,
        status: str | None = None,
        workshop_code: str | None = None,
        keyword: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[ActivatedCarbonItem], int]:
        rows, total = await self.repo.list_carbon_records(
            ctx=ctx,
            status=status,
            workshop_code=workshop_code,
            keyword=keyword,
            page=page,
            page_size=page_size,
        )
        return await self._enrich_carbon_items(rows), total

    async def create_carbon_record(self, payload: ActivatedCarbonCreate, *, operator: User) -> ActivatedCarbonItem:
        due = payload.next_due_date or (payload.last_replaced_date + timedelta(days=payload.cycle_days))
        record = ActivatedCarbonRecord(
            workshop_code=payload.workshop_code,
            workshop_name=payload.workshop_name,
            facility_name=payload.facility_name.strip(),
            last_replaced_date=payload.last_replaced_date,
            cycle_days=payload.cycle_days,
            next_due_date=due,
            owner_user_id=payload.owner_user_id,
            owner_name=payload.owner_name,
            status="overdue" if due < date.today() else "not_due",
            remark=payload.remark,
            created_by=operator.id,
            updated_by=operator.id,
        )
        self.session.add(record)
        await self.session.flush()
        self.session.add(
            ActivatedCarbonHistory(
                record_id=record.id,
                replaced_date=payload.last_replaced_date,
                previous_due_date=None,
                new_due_date=due,
                cycle_days=payload.cycle_days,
                operator_id=operator.id,
                operator_name=operator.name,
                remark="初始建账",
                created_by=operator.id,
                updated_by=operator.id,
            )
        )
        await self.session.commit()
        return (await self._enrich_carbon_items([record]))[0]

    async def update_carbon_record(
        self,
        record_id: UUID,
        payload: ActivatedCarbonUpdate,
        *,
        operator: User,
    ) -> ActivatedCarbonItem:
        record = await self.repo.get_carbon_record(record_id)
        if record is None:
            raise NotFoundException("活性炭换炭记录", str(record_id))
        if record.status == "voided":
            raise BadRequestException("已作废记录不允许修改")
        if payload.workshop_code is not None:
            record.workshop_code = payload.workshop_code
        if payload.workshop_name is not None:
            record.workshop_name = payload.workshop_name
        if payload.facility_name is not None:
            record.facility_name = payload.facility_name.strip()
        if payload.last_replaced_date is not None:
            record.last_replaced_date = payload.last_replaced_date
        if payload.cycle_days is not None:
            record.cycle_days = payload.cycle_days
        if payload.next_due_date is not None:
            record.next_due_date = payload.next_due_date
        elif payload.last_replaced_date is not None or payload.cycle_days is not None:
            record.next_due_date = record.last_replaced_date + timedelta(days=record.cycle_days)
        if payload.owner_user_id is not None:
            record.owner_user_id = payload.owner_user_id
        if payload.owner_name is not None:
            record.owner_name = payload.owner_name
        if payload.remark is not None:
            record.remark = payload.remark
        record.updated_by = operator.id
        await self.session.commit()
        return (await self._enrich_carbon_items([record]))[0]

    async def replace_activated_carbon(
        self,
        record_id: UUID,
        payload: ActivatedCarbonReplaceRequest,
        *,
        operator: User,
    ) -> ActivatedCarbonItem:
        record = await self.repo.get_carbon_record(record_id)
        if record is None:
            raise NotFoundException("活性炭换炭记录", str(record_id))
        if record.status == "voided":
            raise BadRequestException("已作废记录不允许登记换炭")
        prev_due = record.next_due_date
        cycle = payload.cycle_days if payload.cycle_days is not None else record.cycle_days
        new_due = payload.next_due_date or (payload.replaced_date + timedelta(days=cycle))
        record.last_replaced_date = payload.replaced_date
        record.cycle_days = cycle
        record.next_due_date = new_due
        record.status = "overdue" if new_due < date.today() else "not_due"
        record.updated_by = operator.id
        self.session.add(
            ActivatedCarbonHistory(
                record_id=record.id,
                replaced_date=payload.replaced_date,
                previous_due_date=prev_due,
                new_due_date=new_due,
                cycle_days=cycle,
                operator_id=operator.id,
                operator_name=operator.name,
                remark=payload.remark,
                created_by=operator.id,
                updated_by=operator.id,
            )
        )
        await self.session.commit()
        return (await self._enrich_carbon_items([record]))[0]

    async def void_carbon_record(
        self,
        record_id: UUID,
        *,
        void_reason: str,
        operator: User,
    ) -> ActivatedCarbonItem:
        reason = _ensure_void_reason(void_reason)
        record = await self.repo.get_carbon_record(record_id)
        if record is None:
            raise NotFoundException("活性炭换炭记录", str(record_id))
        if record.status == "voided":
            raise BadRequestException("该记录已作废")
        record.status = "voided"
        record.void_reason = reason
        record.voided_by = operator.id
        record.voided_by_name = operator.name
        record.voided_at = datetime.now(UTC)
        record.updated_by = operator.id
        await self.session.commit()
        return (await self._enrich_carbon_items([record]))[0]

    async def list_carbon_histories(
        self,
        record_id: UUID,
        *,
        ctx: PermissionContext | None = None,
    ) -> list[ActivatedCarbonHistoryItem]:
        record = await self.repo.get_carbon_record(record_id, ctx=ctx)
        if record is None:
            raise NotFoundException("活性炭换炭记录", str(record_id))
        rows = await self.repo.list_carbon_histories(record_id)
        return [ActivatedCarbonHistoryItem.model_validate(r) for r in rows]

    async def run_carbon_reminders(self, *, today: date | None = None) -> CarbonReminderRunData:
        current_day = today or date.today()
        records = await self.repo.list_active_carbon_for_reminder()
        stats = CarbonReminderRunData(scanned=len(records))
        for record in records:
            days_left = (record.next_due_date - current_day).days
            if days_left < 0:
                if record.status != "overdue":
                    record.status = "overdue"
                    stats.marked_overdue += 1
                continue
            stage: str | None = None
            if 15 < days_left <= 30:
                stage = "30d"
            elif 0 <= days_left <= 15:
                stage = "15d"
            if stage is None:
                stats.skipped += 1
                continue
            if await self.repo.has_carbon_reminder_log(record.id, record.next_due_date, stage):
                stats.skipped += 1
                continue

            open_id: str | None = None
            if record.owner_user_id is not None:
                user_row = (
                    await self.session.execute(select(User).where(User.id == record.owner_user_id))
                ).scalar_one_or_none()
                if user_row is not None:
                    open_id = user_row.feishu_open_id

            stage_label = "30 天" if stage == "30d" else "15 天"
            if not open_id:
                send_status = "skipped_no_openid"
                error_msg: str | None = "负责人未绑定飞书账号"
                stats.skipped += 1
            else:
                title = f"活性炭换炭到期提醒（剩余 {days_left} 天）"
                content = (
                    f"**车间**：{record.workshop_name}\n"
                    f"**吸附设施**：{record.facility_name}\n"
                    f"**下次换炭期限**：{record.next_due_date.isoformat()}\n"
                    f"**提醒节点**：到期前 {stage_label}\n"
                    f"请及时安排换炭并在环保管理模块更新本次换炭日期。"
                )
                ok = await send_user_card(open_id=open_id, title=title, content=content)
                if ok:
                    send_status = "sent"
                    error_msg = None
                    if stage == "30d":
                        record.status = "reminded_30d"
                        stats.reminded_30d += 1
                    else:
                        record.status = "reminded_15d"
                        stats.reminded_15d += 1
                else:
                    send_status = "failed"
                    error_msg = "飞书卡片发送失败"
                    stats.failed += 1

            self.session.add(
                ActivatedCarbonReminderLog(
                    record_id=record.id,
                    next_due_date=record.next_due_date,
                    reminder_stage=stage,
                    recipient_user_id=record.owner_user_id,
                    recipient_open_id=open_id,
                    send_status=send_status,
                    error_message=error_msg,
                    sent_at=datetime.now(UTC),
                )
            )
        await self.session.commit()
        return stats

    async def export_carbon_excel(
        self,
        *,
        ctx: PermissionContext | None = None,
        status: str | None = None,
        workshop_code: str | None = None,
        keyword: str | None = None,
    ) -> bytes:
        items, _ = await self.list_carbon_records(
            ctx=ctx,
            status=status,
            workshop_code=workshop_code,
            keyword=keyword,
            page=1,
            page_size=2000,
        )
        status_map = {
            "not_due": "未到期",
            "reminded_30d": "已提醒(30天)",
            "reminded_15d": "已提醒(15天)",
            "replaced": "已换炭",
            "overdue": "已逾期",
            "voided": "已作废",
        }
        headers = [
            "车间编码",
            "车间名称",
            "吸附设施/点位",
            "本次换炭日期",
            "换炭周期(天)",
            "下次换炭期限",
            "剩余天数",
            "负责人",
            "状态",
            "备注",
            "作废原因",
        ]
        rows = [
            [
                it.workshop_code,
                it.workshop_name,
                it.facility_name,
                it.last_replaced_date.isoformat(),
                it.cycle_days,
                it.next_due_date.isoformat(),
                it.days_remaining if it.days_remaining is not None else "",
                it.owner_name or "",
                status_map.get(it.status, it.status),
                it.remark or "",
                it.void_reason or "",
            ]
            for it in items
        ]
        return _build_excel_bytes("活性炭换炭台账", headers, rows)

    # ── 自行监测计划与完成情况 ────────────────────────────────────────────

    def build_monitoring_plan_template_excel(self) -> bytes:
        headers = ["类型(废气/废水)", "排放口/点位", "检测项目", "计划月份(1-12)", "备注"]
        rows = [
            ["废气", "DA001", "非甲烷总烃", 3, "季度监测"],
            ["废气", "DA001", "颗粒物", 6, ""],
            ["废水", "DW001", "化学需氧量", 1, "月度监测"],
        ]
        return _build_excel_bytes("自行监测计划模板", headers, rows)

    async def upload_monitoring_plan(
        self,
        *,
        year: int,
        file_name: str,
        content: bytes,
        confirm_overwrite: bool,
        operator: User,
    ) -> MonitoringPlanMeta:
        existing = await self.repo.get_active_plan(year)
        if existing is not None and not confirm_overwrite:
            raise AppException(
                status_code=409,
                message=f"{year} 年度自行监测计划已存在（版本 v{existing.version}），确认覆盖后生效",
            )

        wb = load_workbook(io.BytesIO(content), data_only=True)
        ws = wb.active
        assert ws is not None
        rows_iter = list(ws.iter_rows(values_only=True))
        header = [str(c or "").strip() for c in rows_iter[0]] if rows_iter else []
        month_cols: dict[int, int] = {}
        for col_idx, col_name in enumerate(header):
            m = re.match(r"^(\d{1,2})\s*月?$", col_name)
            if m and 1 <= int(m.group(1)) <= 12:
                month_cols[col_idx] = int(m.group(1))

        parsed_items: list[tuple[str, str, str, int, str | None]] = []
        is_wide_matrix = len(month_cols) >= 2
        truthy_marks = {"√", "✓", "1", "是", "应检", "yes", "true", "y", "x", "●"}
        for row_idx, row in enumerate(rows_iter[1:], start=2):
            if not row or len(row) < 4:
                continue
            type_raw = str(row[0] or "").strip()
            outlet_raw = str(row[1] or "").strip()
            item_raw = str(row[2] or "").strip()
            if not (type_raw and outlet_raw and item_raw):
                continue
            if type_raw.lower() in {"gas", "废气"}:
                m_type = "gas"
            elif type_raw.lower() in {"water", "废水"}:
                m_type = "water"
            else:
                raise BadRequestException(f"第 {row_idx} 行类型无法识别：{type_raw}（请填写“废气”或“废水”）")

            if is_wide_matrix:
                for col_idx, month_val in sorted(month_cols.items(), key=lambda kv: kv[1]):
                    if col_idx >= len(row) or row[col_idx] is None:
                        continue
                    cell_text = str(row[col_idx]).strip().lower()
                    if cell_text in truthy_marks:
                        parsed_items.append((m_type, outlet_raw, item_raw, month_val, None))
            else:
                month_raw = row[3]
                remark = str(row[4]).strip() if len(row) > 4 and row[4] is not None else None
                if month_raw is None:
                    continue
                try:
                    month_val = int(str(month_raw).replace("月", "").strip())
                except ValueError as exc:
                    raise BadRequestException(f"第 {row_idx} 行月份无效：{month_raw}") from exc
                if not 1 <= month_val <= 12:
                    raise BadRequestException(f"第 {row_idx} 行月份必须在 1-12 之间：{month_val}")
                parsed_items.append((m_type, outlet_raw, item_raw, month_val, remark))

        if not parsed_items:
            raise BadRequestException("计划表中未解析到有效的监测计划明细，请使用标准模板填写")

        storage_key = f"plans/{year}/{datetime.now(UTC).strftime('%Y%m%d%H%M%S')}_{Path(file_name).name}"
        _save_file(storage_key, content, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")

        new_version = 1
        if existing is not None:
            existing.is_active = False
            new_version = existing.version + 1

        plan = MonitoringPlan(
            year=year,
            version=new_version,
            is_active=True,
            file_name=Path(file_name).name[:255],
            storage_key=storage_key,
            uploaded_by=operator.id,
            uploaded_by_name=operator.name,
            created_by=operator.id,
            updated_by=operator.id,
        )
        self.session.add(plan)
        await self.session.flush()

        for m_type, outlet_raw, item_raw, month_val, remark in parsed_items:
            std_outlet, _ = await self._resolve_alias("outlet", outlet_raw)
            std_item, _ = await self._resolve_alias("test_item", item_raw)
            self.session.add(
                MonitoringPlanItem(
                    plan_id=plan.id,
                    monitoring_type=m_type,
                    outlet_name=outlet_raw,
                    standard_outlet_name=std_outlet,
                    item_name=item_raw,
                    standard_item_name=std_item,
                    planned_month=month_val,
                    remark=remark,
                    created_by=operator.id,
                    updated_by=operator.id,
                )
            )
        await self.session.commit()
        return MonitoringPlanMeta(
            id=plan.id,
            year=plan.year,
            version=plan.version,
            is_active=plan.is_active,
            file_name=plan.file_name,
            uploaded_by=plan.uploaded_by,
            uploaded_by_name=plan.uploaded_by_name,
            created_at=plan.created_at,
            item_count=len(parsed_items),
        )

    async def get_monitoring_plan_matrix(
        self,
        *,
        year: int | None = None,
        monitoring_type: str | None = None,
        outlet_name: str | None = None,
        month: int | None = None,
        pending_only: bool = False,
    ) -> MonitoringPlanMatrixData:
        years = await self.repo.list_plan_years()
        target_year = year if year is not None else (years[0] if years else date.today().year)
        if target_year not in years:
            years = sorted({*years, target_year}, reverse=True)
        plan = await self.repo.get_active_plan(target_year)
        if plan is None:
            return MonitoringPlanMatrixData(year=target_year, available_years=years)

        all_items = await self.repo.list_plan_items(plan.id)
        outlets = sorted({it.standard_outlet_name for it in all_items})
        filtered_items = [
            it
            for it in all_items
            if (not monitoring_type or it.monitoring_type == monitoring_type)
            and (not outlet_name or it.standard_outlet_name == outlet_name)
            and (month is None or it.planned_month == month)
        ]

        gas_records = await self.repo.list_confirmed_records_for_year("gas", target_year)
        water_records = await self.repo.list_confirmed_records_for_year("water", target_year)

        # 建立 (type, std_outlet, std_item, month) 与 (type, std_outlet, std_item) 双索引
        by_month: dict[tuple[str, str, str, int], GasMonitoringRecord | WaterMonitoringRecord] = {}
        for rec in gas_records:
            if rec.report_month is not None:
                by_month.setdefault(("gas", rec.standard_outlet_name, rec.standard_item_name, rec.report_month), rec)
        for rec in water_records:
            if rec.report_month is not None:
                by_month.setdefault(("water", rec.standard_outlet_name, rec.standard_item_name, rec.report_month), rec)

        statuses: list[MonitoringPlanItemStatus] = []
        completed_count = 0
        for it in filtered_items:
            matched = by_month.get(
                (it.monitoring_type, it.standard_outlet_name, it.standard_item_name, it.planned_month)
            )
            done = matched is not None
            if done:
                completed_count += 1
            if pending_only and done:
                continue
            statuses.append(
                MonitoringPlanItemStatus(
                    item_id=it.id,
                    monitoring_type=it.monitoring_type,
                    outlet_name=it.outlet_name,
                    standard_outlet_name=it.standard_outlet_name,
                    item_name=it.item_name,
                    standard_item_name=it.standard_item_name,
                    planned_month=it.planned_month,
                    completed=done,
                    matched_test_date=matched.test_date if matched else None,
                    matched_raw_value=matched.raw_value if matched else None,
                    matched_unit=matched.unit if matched else None,
                    matched_record_id=matched.id if matched else None,
                )
            )
        total = len(filtered_items)
        rate = round((completed_count / total) * 100, 1) if total > 0 else 0.0
        return MonitoringPlanMatrixData(
            year=target_year,
            plan=MonitoringPlanMeta(
                id=plan.id,
                year=plan.year,
                version=plan.version,
                is_active=plan.is_active,
                file_name=plan.file_name,
                uploaded_by=plan.uploaded_by,
                uploaded_by_name=plan.uploaded_by_name,
                created_at=plan.created_at,
                item_count=len(all_items),
            ),
            available_years=years,
            available_outlets=outlets,
            total_items=total,
            completed_items=completed_count,
            pending_items=total - completed_count,
            completion_rate=rate,
            items=statuses,
        )

    async def export_monitoring_plan_pending_excel(
        self,
        *,
        year: int | None = None,
        monitoring_type: str | None = None,
        outlet_name: str | None = None,
        month: int | None = None,
    ) -> bytes:
        matrix = await self.get_monitoring_plan_matrix(
            year=year,
            monitoring_type=monitoring_type,
            outlet_name=outlet_name,
            month=month,
            pending_only=True,
        )
        headers = ["年度", "类型", "排放口/点位", "检测项目", "计划月份", "完成状态"]
        rows = [
            [
                matrix.year,
                "废气" if it.monitoring_type == "gas" else "废水",
                it.standard_outlet_name,
                it.standard_item_name,
                f"{it.planned_month}月",
                "未检测",
            ]
            for it in matrix.items
        ]
        return _build_excel_bytes(f"{matrix.year}年未检项目", headers, rows)
