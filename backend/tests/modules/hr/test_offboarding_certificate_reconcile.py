"""Tests for TC-06 certificate versions, TC-09 reconciliation backfill, /my isolation, and toggle."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

import pytest
from docx import Document
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config_model import ModuleSetting
from app.core.exceptions import AppException, ForbiddenException
from app.core.secrets import encrypt_secret
from app.modules.hr.analysis_service import TurnoverAnalysisService
from app.modules.hr.models import (
    DepartureRecord,
    OffboardingFlow,
    OffboardingReconciliationItem,
)
from app.modules.hr.offboarding_schemas import (
    OffboardingCertificateGenerateRequest,
    OffboardingReconciliationBackfillRequest,
)
from app.modules.hr.offboarding_service import OffboardingService
from app.platform.identity.models import User


class TestOffboardingCertificateAndReconcile:
    async def test_tc06_certificate_generate_reissue_void_and_download(
        self, db_session: AsyncSession, tmp_path: Path
    ) -> None:
        operator = User(name="证明操作员", employee_no=f"CERT-{uuid.uuid4().hex[:6]}")
        db_session.add(operator)
        await db_session.flush()
        operator_id = operator.id
        flow = OffboardingFlow(
            flow_no=f"LZ-CERT-{uuid.uuid4().hex[:6]}",
            applicant_open_id=f"ou-{uuid.uuid4().hex[:6]}",
            name="吴证明",
            gender="女",
            department_level1="质量部",
            position="QC分析员",
            hire_date=date(2022, 6, 1),
            leave_date=date(2026, 12, 15),
            leave_category="主动离职",
            id_card_no_enc=encrypt_secret("440402199505051234"),
            status="closed",
        )
        db_session.add(flow)
        await db_session.flush()

        svc = OffboardingService(db_session)
        with (
            patch("app.modules.hr.offboarding_certificate_generator.is_enabled", return_value=False),
            patch("app.modules.hr.offboarding_certificate_generator.get_settings") as mock_settings,
        ):
            mock_settings.return_value.STORAGE_ROOT = str(tmp_path)
            certs_v1 = await svc.generate_certificate(
                flow.id,
                OffboardingCertificateGenerateRequest(),
                operator_id=operator_id,
            )
            assert len(certs_v1) == 1
            assert certs_v1[0].version == 1
            assert certs_v1[0].is_current is True

            # Reissue without reason fails with 400
            with pytest.raises(AppException) as exc_reason:
                await svc.generate_certificate(
                    flow.id,
                    OffboardingCertificateGenerateRequest(),
                    operator_id=operator_id,
                )
            assert exc_reason.value.status_code == 400

            certs_v2 = await svc.generate_certificate(
                flow.id,
                OffboardingCertificateGenerateRequest(reason="姓名错字重开"),
                operator_id=operator_id,
            )
            assert len(certs_v2) == 2
            current = [c for c in certs_v2 if c.is_current]
            voided = [c for c in certs_v2 if not c.is_current]
            assert len(current) == 1 and current[0].version == 2
            assert len(voided) == 1 and voided[0].void_reason == "姓名错字重开"

            file_name, data = await svc.download_certificate(current[0].id)
            assert file_name.endswith(".docx")
            doc = Document(BytesIO(data))
            full_text = "\n".join(p.text for p in doc.paragraphs)
            assert "吴证明" in full_text
            assert "440402199505051234" in full_text
            assert "2026-12-15" in full_text

    async def test_tc09_reconciliation_backfill_and_my_flow_isolation(self, db_session: AsyncSession) -> None:
        operator = User(name="对账操作员", employee_no=f"REC-{uuid.uuid4().hex[:6]}")
        db_session.add(operator)
        await db_session.flush()
        operator_id = operator.id
        item = OffboardingReconciliationItem(
            feishu_instance_code=f"MISS-{uuid.uuid4().hex[:8]}",
            anomaly_type="missing_in_platform",
            applicant_name="郑漏单",
            applicant_open_id=f"ou-{uuid.uuid4().hex[:8]}",
            department_name="设备动力部",
            leave_category="主动离职",
            feishu_status="APPROVED",
            detected_at=datetime.now(UTC),
            status="pending",
        )
        db_session.add(item)
        await db_session.flush()

        svc = OffboardingService(db_session)
        resolved = await svc.backfill_reconciliation_item(
            item.id,
            OffboardingReconciliationBackfillRequest(
                name="郑漏单",
                department_level1="设备动力部",
                position="机修工",
                hire_date=date(2023, 1, 1),
                leave_date=date(2026, 12, 10),
            ),
            operator_id=operator_id,
        )
        assert resolved.status == "resolved"
        assert resolved.flow_id is not None
        assert resolved.departure_record_id is not None

        dep = (
            await db_session.execute(select(DepartureRecord).where(DepartureRecord.id == resolved.departure_record_id))
        ).scalar_one()
        assert dep.source == "reconciliation_backfill"

        # /my-flows isolation blocks access by another user's open_id
        with pytest.raises(ForbiddenException):
            await svc.get_my_flow_detail(resolved.flow_id, "ou_other_person")

    async def test_disabled_toggle_returns_503(self, db_session: AsyncSession) -> None:
        db_session.add(
            ModuleSetting(
                module="hr",
                key="offboarding.enabled",
                value="false",
                value_type="bool",
            )
        )
        await db_session.flush()
        svc = OffboardingService(db_session)
        with pytest.raises(AppException) as exc:
            await svc.list_flows()
        assert exc.value.status_code == 503

    async def test_anonymous_is_rejected(self, anonymous_client: AsyncClient) -> None:
        anon_resp = await anonymous_client.get("/api/v1/hr/offboarding/flows")
        assert anon_resp.status_code == 401

    async def test_http_endpoints_auth_and_turnover_regression(
        self,
        auth_client: AsyncClient,
        db_session: AsyncSession,
    ) -> None:
        flows_resp = await auth_client.get("/api/v1/hr/offboarding/flows")
        assert flows_resp.status_code == 200
        assert "data" in flows_resp.json()

        board_resp = await auth_client.get("/api/v1/hr/offboarding/board")
        assert board_resp.status_code == 200
        assert "stats" in board_resp.json()["data"]

        # Seed both manual and workflow-linked departure records and verify TurnoverAnalysisService
        db_session.add_all(
            [
                DepartureRecord(
                    source="manual",
                    department_level1="生产部",
                    department_level2="201车间",
                    name="手工被动离职",
                    gender="男",
                    position="操作工",
                    position_level="员工级",
                    personnel_identity="正式工",
                    hire_date=date(2024, 1, 1),
                    leave_date=date.today(),
                    leave_category="被动离职",
                    leave_reason="试用期未通过",
                    education="本科",
                    age=26,
                    tenure_years=2.9,
                    group_classification="生产一线",
                ),
                DepartureRecord(
                    source="offboarding_flow",
                    department_level1="质量部",
                    department_level2="QC实验室",
                    name="流程回流离职",
                    gender="女",
                    position="分析员",
                    position_level="员工级",
                    personnel_identity="正式工",
                    hire_date=date(2023, 6, 1),
                    leave_date=date.today(),
                    leave_category="主动离职",
                    leave_reason="个人发展",
                    education="本科",
                    age=27,
                    tenure_years=3.5,
                    group_classification="技术一线",
                ),
            ]
        )
        await db_session.flush()

        with patch("app.modules.hr.analysis_service.llm_client.chat_json", side_effect=RuntimeError("mocked")):
            analysis = await TurnoverAnalysisService(db_session).analyze()
        assert analysis.raw_data.departure_count >= 2
