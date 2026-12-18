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


class TestKnowledgeJobAndErrorContract:
    async def test_publish_conflict_returns_http_400(self, auth_client: AsyncClient) -> None:
        created = await auth_client.post(
            "/api/v1/safety/knowledge-articles",
            json={"title": f"知识-{uuid.uuid4().hex[:8]}"},
        )
        assert created.status_code == 200, created.text
        article_id = created.json()["data"]["id"]
        first = await auth_client.post(f"/api/v1/safety/knowledge-articles/{article_id}/publish")
        assert first.status_code == 200, first.text
        second = await auth_client.post(f"/api/v1/safety/knowledge-articles/{article_id}/publish")
        assert second.status_code == 400, second.text

    async def test_missing_article_publish_returns_http_400(self, auth_client: AsyncClient) -> None:
        response = await auth_client.post(f"/api/v1/safety/knowledge-articles/{uuid.uuid4()}/publish")
        assert response.status_code == 400, response.text

    async def test_graph_generate_accepts_body_model(
        self, auth_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        from app.modules.safety.service import KnowledgeGraphService

        async def _fake_generate(self: KnowledgeGraphService, *_: Any, **__: Any) -> dict[str, Any]:
            return {"status": "ok", "nodes_created": 0, "edges_created": 0, "errors": []}

        monkeypatch.setattr(KnowledgeGraphService, "generate_graph", _fake_generate)
        response = await auth_client.post(
            "/api/v1/safety/knowledge-graph/generate",
            json={"document_ids": None, "force_rebuild": False},
        )
        assert response.status_code == 200, response.text
        assert response.json()["data"]["status"] == "ok"

    async def test_ppt_generate_is_async_job(self, auth_client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
        from app.modules.safety.service.ppt_generator import PptGeneratorService

        created = await auth_client.post(
            "/api/v1/safety/knowledge-articles",
            json={"title": f"PPT-{uuid.uuid4().hex[:8]}", "content": "安全培训内容"},
        )
        assert created.status_code == 200, created.text
        article_id = created.json()["data"]["id"]

        async def _fake_generate(self: PptGeneratorService, *_: Any, **__: Any) -> dict[str, Any]:
            return {"download_url": "demo.pptx", "file_name": "demo.pptx", "page_count": 1, "message": "PPT 生成成功"}

        monkeypatch.setattr(PptGeneratorService, "generate", _fake_generate)
        accepted = await auth_client.post(
            f"/api/v1/safety/knowledge-articles/{article_id}/generate-ppt",
            json={"template": "training", "style": "professional"},
        )
        assert accepted.status_code == 202, accepted.text
        job_id = accepted.json()["data"]["job_id"]

        state: dict[str, Any] = {}
        for _ in range(100):
            poll = await auth_client.get(f"/api/v1/safety/knowledge-articles/ppt-jobs/{job_id}")
            assert poll.status_code == 200, poll.text
            state = poll.json()["data"]
            if state["status"] != "running":
                break
            await asyncio.sleep(0.05)
        assert state["status"] == "done", state
        assert state["result"]["download_url"] == "demo.pptx"


class TestWriteEndpointsUseBodyModels:
    async def test_ehs_reject_requires_body_and_accepts_json(self, auth_client: AsyncClient) -> None:
        rid = uuid.uuid4()
        old_form = await auth_client.post(f"/api/v1/safety/ehs-changes/{rid}/reject?comments=no")
        assert old_form.status_code == 422, old_form.text
        body_form = await auth_client.post(f"/api/v1/safety/ehs-changes/{rid}/reject", json={"comments": "资料不全"})
        assert body_form.status_code != 422, body_form.text

    async def test_ehs_action_item_status_literal_validation(self, auth_client: AsyncClient) -> None:
        rid = uuid.uuid4()
        invalid = await auth_client.put(f"/api/v1/safety/ehs-changes/{rid}/action-items/0", json={"status": "bogus"})
        assert invalid.status_code == 422, invalid.text
        valid = await auth_client.put(f"/api/v1/safety/ehs-changes/{rid}/action-items/0", json={"status": "completed"})
        assert valid.status_code != 422, valid.text

    async def test_special_operation_reject_body_and_validation(self, auth_client: AsyncClient) -> None:
        rid = uuid.uuid4()
        old_form = await auth_client.post(f"/api/v1/safety/special-operation-reports/{rid}/reject?reason=no")
        assert old_form.status_code == 422, old_form.text
        invalid = await auth_client.post(f"/api/v1/safety/special-operation-reports/{rid}/reject", json={"reason": ""})
        assert invalid.status_code == 422, invalid.text
        valid = await auth_client.post(
            f"/api/v1/safety/special-operation-reports/{rid}/reject", json={"reason": "风险措施不足"}
        )
        assert valid.status_code != 422, valid.text

    async def test_oh_abnormality_status_body_and_literal(self, auth_client: AsyncClient) -> None:
        rid = uuid.uuid4()
        for path in (
            f"/api/v1/safety/oh-hazard-monitors/{rid}/abnormality-records/0",
            f"/api/v1/safety/oh-health-exams/{rid}/abnormality-records/0",
        ):
            old_form = await auth_client.put(f"{path}?status=closed")
            assert old_form.status_code == 422, old_form.text
            invalid = await auth_client.put(path, json={"status": "bogus"})
            assert invalid.status_code == 422, invalid.text
            valid = await auth_client.put(path, json={"status": "closed"})
            assert valid.status_code != 422, valid.text

    async def test_scheduled_toggle_uses_body(self, auth_client: AsyncClient) -> None:
        created = await auth_client.post(
            "/api/v1/safety/scheduled-tasks",
            json={
                "name": f"任务-{uuid.uuid4().hex[:6]}",
                "cron_expression": "0 9 * * *",
                "feishu_chat_id": "oc_test",
            },
        )
        assert created.status_code == 200, created.text
        task_id = created.json()["data"]["id"]
        old_form = await auth_client.post(f"/api/v1/safety/scheduled-tasks/{task_id}/toggle?enabled=false")
        assert old_form.status_code == 422, old_form.text
        toggled = await auth_client.post(f"/api/v1/safety/scheduled-tasks/{task_id}/toggle", json={"enabled": False})
        assert toggled.status_code == 200, toggled.text
        assert toggled.json()["data"]["is_enabled"] is False
