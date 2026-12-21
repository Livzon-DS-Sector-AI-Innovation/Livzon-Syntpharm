# mypy: ignore-errors
"""物料档案接口测试：CRUD、查重、OCR 提交与轮询。"""

from __future__ import annotations

import asyncio
import uuid

import pytest
from httpx import AsyncClient

MATERIALS_URL = "/api/v1/warehouse/inbound/materials"


def _name(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:6]}"


async def test_create_list_update_delete_material(auth_client: AsyncClient) -> None:
    name = _name("物料档案测试")
    code = f"MAT-{uuid.uuid4().hex[:8]}"

    create_resp = await auth_client.post(
        MATERIALS_URL,
        json={
            "material_code": code,
            "name": name,
            "spec": "25kg/桶",
            "unit": "kg",
            "supplier_name": "测试供应商",
            "producer_name": "测试生产商",
            "material_attribute": "固体",
            "belongs_to": "非头孢",
            "source": "manual",
            "remark": "接口测试",
        },
    )
    assert create_resp.status_code == 200
    created = create_resp.json()["data"]
    assert created["material_code"] == code
    assert created["name"] == name
    assert created["source"] == "manual"
    assert created["is_active"] is True

    list_resp = await auth_client.get(MATERIALS_URL, params={"keyword": code})
    assert list_resp.status_code == 200
    payload = list_resp.json()
    assert payload["meta"]["total"] >= 1
    assert any(item["id"] == created["id"] for item in payload["data"])

    update_resp = await auth_client.put(
        f"{MATERIALS_URL}/{created['id']}",
        json={
            "material_code": code,
            "name": name,
            "spec": "50kg/桶",
            "unit": "kg",
            "source": "ocr",
            "is_active": False,
        },
    )
    assert update_resp.status_code == 200
    updated = update_resp.json()["data"]
    assert updated["spec"] == "50kg/桶"
    assert updated["is_active"] is False
    # 编辑不改变创建来源
    assert updated["source"] == "manual"

    delete_resp = await auth_client.delete(f"{MATERIALS_URL}/{created['id']}")
    assert delete_resp.status_code == 200
    assert delete_resp.json()["data"]["id"] == created["id"]
    assert delete_resp.json()["data"]["is_active"] is False

    list_after = await auth_client.get(MATERIALS_URL, params={"keyword": code})
    assert all(item["id"] != created["id"] for item in list_after.json()["data"])


async def test_duplicate_material_code_returns_conflict(auth_client: AsyncClient) -> None:
    code = f"MAT-{uuid.uuid4().hex[:8]}"
    first = await auth_client.post(
        MATERIALS_URL,
        json={"material_code": code, "name": _name("编码重复一")},
    )
    assert first.status_code == 200

    duplicate = await auth_client.post(
        MATERIALS_URL,
        json={"material_code": code, "name": _name("编码重复二")},
    )
    assert duplicate.status_code == 409


async def test_duplicate_name_and_spec_returns_conflict(auth_client: AsyncClient) -> None:
    name = _name("名称重复物料")
    spec = "100g/瓶"
    first = await auth_client.post(MATERIALS_URL, json={"name": name, "spec": spec})
    assert first.status_code == 200

    duplicate = await auth_client.post(MATERIALS_URL, json={"name": name, "spec": spec})
    assert duplicate.status_code == 409

    same_name_other_spec = await auth_client.post(MATERIALS_URL, json={"name": name, "spec": "200g/瓶"})
    assert same_name_other_spec.status_code == 200


async def test_blank_name_returns_validation_error(auth_client: AsyncClient) -> None:
    response = await auth_client.post(MATERIALS_URL, json={"name": "   "})
    assert response.status_code == 422


async def test_update_missing_material_returns_404(auth_client: AsyncClient) -> None:
    response = await auth_client.put(
        f"{MATERIALS_URL}/{uuid.uuid4()}",
        json={"name": _name("不存在物料")},
    )
    assert response.status_code == 404


async def test_ocr_upload_and_poll_result(auth_client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.modules.warehouse import material_ocr
    from app.modules.warehouse.schemas import MaterialOcrResultPayload

    async def _fake_extract(*_args, **_kwargs):  # type: ignore[no-untyped-def]
        return MaterialOcrResultPayload(
            name="OCR 识别物料",
            material_code="OCR-001",
            spec="1kg/袋",
            supplier_name="识别供应商",
            confidence=0.92,
        )

    monkeypatch.setattr(material_ocr, "extract_document_payload", _fake_extract)

    upload_resp = await auth_client.post(
        f"{MATERIALS_URL}/ocr",
        files={"file": ("label.png", b"\x89PNG\r\n\x1a\nfake", "image/png")},
    )
    assert upload_resp.status_code == 200
    job_id = upload_resp.json()["data"]["job_id"]
    assert job_id

    state = None
    for _ in range(30):
        state_resp = await auth_client.get(f"{MATERIALS_URL}/ocr/{job_id}")
        assert state_resp.status_code == 200
        state = state_resp.json()["data"]
        if state["status"] != "running":
            break
        await asyncio.sleep(0.05)

    assert state is not None
    assert state["status"] == "done"
    assert state["result"]["name"] == "OCR 识别物料"
    assert state["result"]["confidence"] == 0.92


async def test_ocr_rejects_unsupported_mime(auth_client: AsyncClient) -> None:
    response = await auth_client.post(
        f"{MATERIALS_URL}/ocr",
        files={"file": ("note.txt", b"hello", "text/plain")},
    )
    assert response.status_code == 400
