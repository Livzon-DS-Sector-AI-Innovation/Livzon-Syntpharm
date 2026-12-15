"""Regression tests for PR #292 audit fixes: response models, HTTP error statuses, async exports."""

from __future__ import annotations

import asyncio
import uuid
from typing import Any, cast

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

EXPORT_POLL_LIMIT = 100


async def _wait_job(client: AsyncClient, url: str) -> dict[str, Any]:
    for _ in range(EXPORT_POLL_LIMIT):
        poll = await client.get(url)
        assert poll.status_code == 200, poll.text
        state = cast(dict[str, Any], poll.json()["data"])
        if state["status"] != "running":
            return state
        await asyncio.sleep(0.05)
    pytest.fail("导出任务在轮询窗口内未完成")


class TestHazardIdentificationResponseModels:
    async def test_create_returns_single_record_envelope(self, auth_client: AsyncClient) -> None:
        response = await auth_client.post(
            "/api/v1/safety/hazard-identifications",
            json={"department": "测试部", "position": "操作工"},
        )
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["data"]["department"] == "测试部"
        assert body["data"]["position"] == "操作工"
        assert body["data"]["id"]

    async def test_anonymous_cannot_read_regulation_stages(self, anonymous_client: AsyncClient) -> None:
        regulation_id = uuid.uuid4()
        response = await anonymous_client.get(f"/api/v1/safety/regulations/{regulation_id}/stages")
        assert response.status_code == 401


class TestBusinessErrorsUseHttpStatus:
    async def test_missing_oh_monitor_returns_404(self, auth_client: AsyncClient) -> None:
        response = await auth_client.get(f"/api/v1/safety/oh-hazard-monitors/{uuid.uuid4()}")
        assert response.status_code == 404, response.text

    async def test_missing_oh_exam_returns_404(self, auth_client: AsyncClient) -> None:
        response = await auth_client.get(f"/api/v1/safety/oh-health-exams/{uuid.uuid4()}")
        assert response.status_code == 404, response.text

    async def test_missing_hazard_identification_returns_404(self, auth_client: AsyncClient) -> None:
        response = await auth_client.get(f"/api/v1/safety/hazard-identifications/{uuid.uuid4()}")
        assert response.status_code == 404, response.text

    async def test_missing_ehs_change_returns_404(self, auth_client: AsyncClient) -> None:
        response = await auth_client.get(f"/api/v1/safety/ehs-changes/{uuid.uuid4()}")
        assert response.status_code == 404, response.text

    async def test_oh_monitor_add_result_on_missing_record_returns_404(self, auth_client: AsyncClient) -> None:
        response = await auth_client.post(
            f"/api/v1/safety/oh-hazard-monitors/{uuid.uuid4()}/detection-results",
            json={"factor_name": "噪音", "factor_category": "物理因素", "detection_value": 85.5},
        )
        assert response.status_code == 404, response.text


class TestAsyncExportJobs:
    async def test_hazard_ledger_export_job_submit_poll_download(
        self,
        auth_client: AsyncClient,
        fake_export_storage: dict[str, tuple[bytes, str]],
        export_job_session: AsyncSession,
        monkeypatch: pytest.MonkeyPatch,
    ) -> None:
        from app.modules.safety.service import SafetyService

        async def _fake_pdf(self: SafetyService, **_: Any) -> bytes:
            return b"%PDF-1.4 fake"

        monkeypatch.setattr(SafetyService, "export_hazard_ledger_pdf", _fake_pdf)
        accepted = await auth_client.post("/api/v1/safety/hazard-identifications/export-jobs", json={})
        assert accepted.status_code == 202, accepted.text
        job_id = accepted.json()["data"]["job_id"]

        state = await _wait_job(auth_client, f"/api/v1/safety/hazard-identifications/export-jobs/{job_id}")
        assert state["status"] == "done", state
        assert state["result"]["object_key"] in fake_export_storage
        assert state["result"]["filename"].endswith(".pdf")

        download = await auth_client.get(f"/api/v1/safety/hazard-identifications/export-jobs/{job_id}/download")
        assert download.status_code == 200, download.text
        assert download.headers["content-type"].startswith("application/pdf")
        assert download.content.startswith(b"%PDF")

    async def test_special_operation_export_job_submit_poll_download(
        self,
        auth_client: AsyncClient,
        fake_export_storage: dict[str, tuple[bytes, str]],
        export_job_session: AsyncSession,
    ) -> None:
        accepted = await auth_client.post("/api/v1/safety/special-operation-ledger/export-jobs", json={})
        assert accepted.status_code == 202, accepted.text
        job_id = accepted.json()["data"]["job_id"]

        state = await _wait_job(auth_client, f"/api/v1/safety/special-operation-ledger/export-jobs/{job_id}")
        assert state["status"] == "done", state
        assert state["result"]["object_key"] in fake_export_storage
        assert state["result"]["filename"].endswith(".xlsx")

        download = await auth_client.get(f"/api/v1/safety/special-operation-ledger/export-jobs/{job_id}/download")
        assert download.status_code == 200, download.text
        assert "spreadsheetml" in download.headers["content-type"]

    async def test_unknown_export_job_returns_404(self, auth_client: AsyncClient) -> None:
        response = await auth_client.get(f"/api/v1/safety/hazard-identifications/export-jobs/{uuid.uuid4()}")
        assert response.status_code == 404, response.text

    async def test_hazard_export_submit_requires_auth(self, anonymous_client: AsyncClient) -> None:
        response = await anonymous_client.post("/api/v1/safety/hazard-identifications/export-jobs", json={})
        assert response.status_code == 401


class TestOhPersonContract:
    async def test_oh_exam_rejects_non_uuid_employee_id(self, auth_client: AsyncClient) -> None:
        response = await auth_client.post(
            "/api/v1/safety/oh-health-exams",
            json={
                "exam_no": f"EX-{uuid.uuid4().hex[:8]}",
                "employee_name": "张三",
                "employee_id": "张三",
                "exam_type": "periodic",
            },
        )
        assert response.status_code == 422, response.text

    async def test_oh_exam_accepts_uuid_employee_id(self, auth_client: AsyncClient, db_session: AsyncSession) -> None:
        from sqlalchemy import text

        row = (await db_session.execute(text("SELECT id FROM identity.users LIMIT 1"))).first()
        assert row is not None
        user_id = str(row[0])
        response = await auth_client.post(
            "/api/v1/safety/oh-health-exams",
            json={
                "exam_no": f"EX-{uuid.uuid4().hex[:8]}",
                "employee_name": "张三",
                "employee_id": user_id,
                "department": "生产部",
                "exam_type": "periodic",
            },
        )
        assert response.status_code == 200, response.text
        body = response.json()["data"]
        assert body["employee_id"] == user_id
        assert body["employee_name"] == "张三"

    async def test_abnormality_responsible_person_id_roundtrip(
        self, auth_client: AsyncClient, db_session: AsyncSession
    ) -> None:
        from sqlalchemy import text

        row = (await db_session.execute(text("SELECT id FROM identity.users LIMIT 1"))).first()
        assert row is not None
        person_id = str(row[0])
        created = await auth_client.post(
            "/api/v1/safety/oh-hazard-monitors",
            json={
                "monitor_no": f"MO-{uuid.uuid4().hex[:8]}",
                "workplace": "合成车间",
                "detection_type": "regular",
            },
        )
        assert created.status_code == 200, created.text
        monitor_id = created.json()["data"]["id"]
        added = await auth_client.post(
            f"/api/v1/safety/oh-hazard-monitors/{monitor_id}/abnormality-records",
            json={
                "abnormality_desc": "噪音超标",
                "responsible_person": "李四",
                "responsible_person_id": person_id,
            },
        )
        assert added.status_code == 200, added.text
        records = added.json()["data"]["abnormality_records"]
        assert records[-1]["responsible_person_id"] == person_id
        assert records[-1]["responsible_person"] == "李四"
