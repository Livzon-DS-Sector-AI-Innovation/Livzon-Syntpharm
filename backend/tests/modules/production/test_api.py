# mypy: ignore-errors
from __future__ import annotations

PREFIX = "/api/v1/production"


# ============ Batch Routes ============


async def test_create_batch_api(auth_client, sample_batch_data):
    resp = await auth_client.post(f"{PREFIX}/batches", json=sample_batch_data)
    assert resp.status_code == 200
    data = resp.json()
    assert data["data"]["batch_no"] == sample_batch_data["batch_no"]


async def test_list_batches_api(auth_client, sample_batch_data):
    await auth_client.post(f"{PREFIX}/batches", json=sample_batch_data)
    resp = await auth_client.get(f"{PREFIX}/batches")
    assert resp.status_code == 200
    assert resp.json()["meta"]["total"] >= 1


async def test_get_batch_api(auth_client, sample_batch_data):
    create_resp = await auth_client.post(f"{PREFIX}/batches", json=sample_batch_data)
    batch_id = create_resp.json()["data"]["id"]
    resp = await auth_client.get(f"{PREFIX}/batches/{batch_id}")
    assert resp.status_code == 200
    assert resp.json()["data"]["id"] == batch_id


async def test_delete_batch_api(auth_client, sample_batch_data):
    create_resp = await auth_client.post(f"{PREFIX}/batches", json=sample_batch_data)
    batch_id = create_resp.json()["data"]["id"]
    resp = await auth_client.delete(f"{PREFIX}/batches/{batch_id}")
    assert resp.status_code == 200

    get_resp = await auth_client.get(f"{PREFIX}/batches/{batch_id}")
    assert get_resp.status_code == 404
    assert get_resp.json()["code"] == 404


async def test_get_missing_batch_returns_404(auth_client) -> None:
    missing_id = "00000000-0000-0000-0000-000000000000"
    resp = await auth_client.get(f"{PREFIX}/batches/{missing_id}")
    assert resp.status_code == 404
    assert resp.json()["code"] == 404


async def test_update_batch_status_invalid_transition_returns_400(auth_client, sample_batch_data) -> None:
    create_resp = await auth_client.post(f"{PREFIX}/batches", json=sample_batch_data)
    batch_id = create_resp.json()["data"]["id"]
    resp = await auth_client.put(f"{PREFIX}/batches/{batch_id}/status", json={"status": "completed"})
    assert resp.status_code == 400
    assert resp.json()["code"] == 400


async def test_update_missing_material_returns_404(auth_client) -> None:
    missing_id = "00000000-0000-0000-0000-000000000000"
    resp = await auth_client.put(f"{PREFIX}/materials/{missing_id}", json={})
    assert resp.status_code == 404


# 旧 /plans 与 /tasks 路由已下线（M1 起由 production.plan 子包替换，见 test_plan_api.py），
# 旧 ProductionService / ProductionRepository 的 plan 方法不再有可用调用方，用例随之移除。


# ============ Anonymous access tests ============


async def test_batches_require_auth(anonymous_client):
    resp = await anonymous_client.get(f"{PREFIX}/batches")
    assert resp.status_code == 401  # Auth enforced — RequiredUser on all endpoints


async def test_plans_require_auth(anonymous_client):
    resp = await anonymous_client.get(f"{PREFIX}/plans")
    assert resp.status_code == 401  # Auth enforced — RequiredUser on all endpoints
