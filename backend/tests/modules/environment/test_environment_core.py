"""Unit tests for environment module: PDF parsing, LDAR math, waste aliases, carbon reminders, and monitoring plan."""

from __future__ import annotations

import io
from datetime import date
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest
from openpyxl import Workbook

from app.core.exceptions import AppException, BadRequestException
from app.modules.environment.feishu_sync import build_waste_bitable_fields
from app.modules.environment.models import ActivatedCarbonRecord, DictionaryAlias, HazardousWasteRecord
from app.modules.environment.report_extractor import (
    extract_report_json,
    parse_date_safe,
    parse_result_value,
    select_relevant_pages,
    validate_pdf_bytes,
)
from app.modules.environment.schemas import ActivatedCarbonReplaceRequest
from app.modules.environment.service import (
    EnvironmentService,
    _compute_carbon_status,
    _compute_ldar_derived,
    _compute_monitoring_missing_fields,
    _ensure_void_reason,
    _parse_weight_to_kg,
)
from app.platform.identity.models import User


class TestPdfExtractionHelpers:
    def test_parse_result_value_variants(self):
        assert parse_result_value("12.5") == (Decimal("12.5"), False, None)
        assert parse_result_value("<0.04") == (None, True, Decimal("0.04"))
        assert parse_result_value("＜0.02") == (None, True, Decimal("0.02"))
        assert parse_result_value("ND", "0.05") == (None, True, Decimal("0.05"))
        assert parse_result_value("未检出", Decimal("0.01")) == (None, True, Decimal("0.01"))
        assert parse_result_value("") == (None, False, None)

    def test_parse_date_safe(self):
        assert parse_date_safe("2026-08-15") == date(2026, 8, 15)
        assert parse_date_safe("2025/03/09") == date(2025, 3, 9)
        assert parse_date_safe("2025.11.02") == date(2025, 11, 2)
        assert parse_date_safe("invalid") is None
        assert parse_date_safe(None) is None

    def test_validate_pdf_bytes_rejects_non_pdf(self):
        with pytest.raises(ValueError, match="为空"):
            validate_pdf_bytes(b"", "application/pdf")
        with pytest.raises(ValueError, match="仅支持上传 PDF"):
            validate_pdf_bytes(b"hello", "image/png")
        with pytest.raises(ValueError, match="不是有效的 PDF"):
            validate_pdf_bytes(b"not a pdf document", "application/pdf")
        validate_pdf_bytes(b"%PDF-1.7\ncontent", "application/pdf")

    def test_select_relevant_pages_includes_first_and_hits(self):
        pages = ["封面报告编号", "无关说明页", "检测结果 非甲烷总烃 排气筒", "附注"]
        assert select_relevant_pages(pages, "gas") == [1, 3]

    async def test_extract_report_json_text_channel(self):
        fake_pages = ["废气检测报告 报告编号 RPT-001 排气筒 DA001 非甲烷总烃 检测结果 12.5 mg/m3 " * 4]
        expected = {"is_detection_report": True, "report_no": "RPT-001", "records": []}
        with (
            patch("app.modules.environment.report_extractor.extract_pdf_text_pages", return_value=fake_pages),
            patch(
                "app.modules.environment.report_extractor.resolve_env_llm",
                new=AsyncMock(return_value=("cfg-1", "test-model")),
            ),
            patch(
                "app.modules.environment.report_extractor.llm_client.chat_json", new=AsyncMock(return_value=expected)
            ),
        ):
            result, channel = await extract_report_json(b"%PDF-1.7", "gas")
        assert channel == "text"
        assert result["report_no"] == "RPT-001"

    async def test_extract_report_json_vision_fallback_for_scanned_pdf(self):
        expected = {"is_detection_report": False, "records": []}
        with (
            patch("app.modules.environment.report_extractor.extract_pdf_text_pages", return_value=[""]),
            patch(
                "app.modules.environment.report_extractor.render_pdf_pages_to_data_urls",
                return_value=["data:image/png;base64,AAA"],
            ),
            patch(
                "app.modules.environment.report_extractor.resolve_env_llm",
                new=AsyncMock(return_value=("cfg-1", "test-vision-model")),
            ),
            patch(
                "app.modules.environment.report_extractor.llm_client.chat_vision_json",
                new=AsyncMock(return_value=expected),
            ),
        ):
            result, channel = await extract_report_json(b"%PDF-1.7", "water")
        assert channel == "vision"
        assert result["is_detection_report"] is False


class TestDomainCalculations:
    def test_monitoring_missing_fields(self):
        missing = _compute_monitoring_missing_fields(
            outlet_name="DA001",
            test_date=None,
            item_name="非甲烷总烃",
            raw_value="",
            numeric_value=None,
            is_below_detection=False,
        )
        assert set(missing) == {"test_date", "raw_value"}

    def test_ldar_derived_calculation_and_uncalculable(self):
        counts, total, voc, status, missing = _compute_ldar_derived(
            {"泵": 10, "法兰": 120, "阀门": 50},
            Decimal("12.3"),
            Decimal("4.7"),
        )
        assert total == 180
        assert voc == Decimal("17.0")
        assert status == "calculated"
        assert missing == []
        assert counts["泵"] == 10

        _, total2, voc2, status2, missing2 = _compute_ldar_derived({"泵": 5}, Decimal("10.0"), None)
        assert total2 == 5
        assert voc2 is None
        assert status2 == "uncalculable"
        assert missing2 == ["post_repair_emission_kg"]

    def test_weight_conversion_and_void_reason(self):
        assert _parse_weight_to_kg(Decimal("1.5"), "吨") == Decimal("1500.0")
        assert _parse_weight_to_kg(Decimal("12.5"), "kg") == Decimal("12.5")
        assert _ensure_void_reason("  数据录入错误 ") == "数据录入错误"
        with pytest.raises(BadRequestException):
            _ensure_void_reason("   ")

    def test_carbon_status_derivation(self):
        today = date(2026, 12, 1)
        assert (
            _compute_carbon_status(current_status="not_due", next_due_date=date(2026, 11, 30), today=today) == "overdue"
        )
        assert (
            _compute_carbon_status(current_status="reminded_30d", next_due_date=date(2026, 12, 20), today=today)
            == "reminded_30d"
        )
        assert _compute_carbon_status(current_status="voided", next_due_date=date(2026, 11, 1), today=today) == "voided"

    def test_bitable_field_mapping(self):
        rec = HazardousWasteRecord(
            id=uuid4(),
            inbound_date=date(2026, 12, 20),
            workshop_code="WS01",
            workshop_name="合成一车间",
            standard_waste_name="废活性炭",
            weight_kg=Decimal("120.5"),
            source="auto",
            status="confirmed",
            raw_message="合成一车间 废炭 120.5kg",
        )
        fields = build_waste_bitable_fields(rec)
        assert fields["车间"] == "合成一车间"
        assert fields["危废名称"] == "废活性炭"
        assert fields["入库重量(kg)"] == 120.5
        assert fields["信息来源"] == "自动识别"
        assert fields["状态"] == "已确认"


class TestEnvironmentServiceWorkflows:
    def _mock_session(self) -> AsyncMock:
        session = AsyncMock()
        session.add = MagicMock()
        session.flush = AsyncMock()
        session.commit = AsyncMock()
        return session

    async def test_waste_alias_match_and_duplicate_flag(self):
        session = self._mock_session()
        svc = EnvironmentService(session)
        svc._ensure_default_aliases = AsyncMock(return_value=0)  # type: ignore[method-assign]
        svc.repo.get_waste_by_feishu_message_id = AsyncMock(return_value=None)  # type: ignore[method-assign]
        svc.repo.has_same_day_waste = AsyncMock(return_value=True)  # type: ignore[method-assign]

        ws_alias = DictionaryAlias(
            dict_type="workshop", alias_name="合成一", standard_name="合成一车间", standard_code="WS01"
        )
        waste_alias = DictionaryAlias(dict_type="waste_name", alias_name="废炭", standard_name="废活性炭")

        async def _alias_map(dict_type: str):
            if dict_type == "workshop":
                return {"合成一": ws_alias}
            if dict_type == "waste_name":
                return {"废炭": waste_alias}
            return {}

        svc.repo.get_active_alias_map = AsyncMock(side_effect=_alias_map)  # type: ignore[method-assign]

        # Stub model_validate since ORM fields like created_at are set by DB server_default
        with (
            patch("app.modules.environment.service.is_env_feishu_configured", return_value=False),
            patch(
                "app.modules.environment.service.HazardousWasteItem.model_validate",
                side_effect=lambda obj: obj,
            ),
        ):
            item = await svc.ingest_waste_group_message(message_id="om_123", raw_text="合成一 废炭 50kg")

        assert item is not None
        assert item.standard_waste_name == "废活性炭"
        assert item.workshop_code == "WS01"
        assert item.status == "confirmed"
        assert item.is_possible_duplicate is True

    async def test_carbon_reminder_30d_15d_dedup_and_overdue(self):
        session = self._mock_session()
        svc = EnvironmentService(session)
        today = date(2026, 12, 1)
        owner = User(id=uuid4(), name="张三", feishu_open_id="ou_zhangsan")

        rec_30 = ActivatedCarbonRecord(
            id=uuid4(),
            workshop_code="WS01",
            workshop_name="合成一车间",
            facility_name="RTO-1",
            last_replaced_date=date(2026, 9, 25),
            cycle_days=90,
            next_due_date=date(2026, 12, 24),  # 23 days left -> 30d stage
            owner_user_id=owner.id,
            owner_name="张三",
            status="not_due",
        )
        rec_overdue = ActivatedCarbonRecord(
            id=uuid4(),
            workshop_code="WS01",
            workshop_name="合成一车间",
            facility_name="RTO-2",
            last_replaced_date=date(2026, 8, 1),
            cycle_days=90,
            next_due_date=date(2026, 11, 20),  # overdue -> no spam
            owner_user_id=owner.id,
            owner_name="张三",
            status="reminded_15d",
        )
        svc.repo.list_active_carbon_for_reminder = AsyncMock(return_value=[rec_30, rec_overdue])  # type: ignore[method-assign]
        svc.repo.has_carbon_reminder_log = AsyncMock(return_value=False)  # type: ignore[method-assign]

        fake_exec = MagicMock()
        fake_exec.scalar_one_or_none.return_value = owner
        session.execute = AsyncMock(return_value=fake_exec)

        send_mock = AsyncMock(return_value=True)
        with patch("app.modules.environment.service.send_user_card", send_mock):
            stats = await svc.run_carbon_reminders(today=today)

        assert stats.reminded_30d == 1
        assert stats.marked_overdue == 1
        assert rec_30.status == "reminded_30d"
        assert rec_overdue.status == "overdue"
        assert send_mock.call_count == 1

    async def test_carbon_replace_recalculates_due_date(self):
        session = self._mock_session()
        svc = EnvironmentService(session)
        rec = ActivatedCarbonRecord(
            id=uuid4(),
            workshop_code="WS01",
            workshop_name="合成一车间",
            facility_name="RTO-1",
            last_replaced_date=date(2026, 8, 1),
            cycle_days=90,
            next_due_date=date(2026, 10, 30),
            status="overdue",
        )
        svc.repo.get_carbon_record = AsyncMock(return_value=rec)  # type: ignore[method-assign]
        svc._enrich_carbon_items = AsyncMock(side_effect=lambda rows: rows)  # type: ignore[method-assign]
        op = User(id=uuid4(), name="李四")

        await svc.replace_activated_carbon(
            rec.id,
            ActivatedCarbonReplaceRequest(replaced_date=date(2027, 1, 1), cycle_days=60),
            operator=op,
        )
        assert rec.next_due_date == date(2027, 3, 2)
        assert rec.status == "not_due"

    async def test_monitoring_plan_overwrite_conflict(self):
        session = self._mock_session()
        svc = EnvironmentService(session)
        existing_plan = MagicMock(version=2)
        svc.repo.get_active_plan = AsyncMock(return_value=existing_plan)  # type: ignore[method-assign]
        op = User(id=uuid4(), name="王五")

        wb = Workbook()
        ws = wb.active
        assert ws is not None
        ws.append(["类型", "排放口", "检测项目", "1月", "2月", "3月"])
        ws.append(["废气", "DA001", "非甲烷总烃", "", "", "√"])
        buf = io.BytesIO()
        wb.save(buf)

        with pytest.raises(AppException) as exc:
            await svc.upload_monitoring_plan(
                year=2026,
                file_name="plan.xlsx",
                content=buf.getvalue(),
                confirm_overwrite=False,
                operator=op,
            )
        assert exc.value.status_code == 409
