# mypy: ignore-errors
"""槽车物料规则接口测试。"""

from __future__ import annotations

import uuid

from httpx import AsyncClient

RULES_URL = "/api/v1/warehouse/inbound/tanker-rules"


def _material_name(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:6]}"


async def test_create_list_update_delete_rule(auth_client: AsyncClient) -> None:
    material_name = _material_name("接口测试槽车物料")

    create_resp = await auth_client.post(
        RULES_URL,
        json={"material_name": material_name, "match_mode": "exact", "aliases": ["  ", "别名X"]},
    )
    assert create_resp.status_code == 200
    created = create_resp.json()["data"]
    assert created["material_name"] == material_name
    assert created["aliases"] == ["别名X"]
    assert created["is_active"] is True

    list_resp = await auth_client.get(RULES_URL)
    assert list_resp.status_code == 200
    assert any(item["id"] == created["id"] for item in list_resp.json()["data"])

    update_resp = await auth_client.put(
        f"{RULES_URL}/{created['id']}",
        json={"material_name": material_name, "match_mode": "contains", "is_active": False},
    )
    assert update_resp.status_code == 200
    updated = update_resp.json()["data"]
    assert updated["match_mode"] == "contains"
    assert updated["is_active"] is False

    active_resp = await auth_client.get(RULES_URL, params={"active_only": True})
    assert active_resp.status_code == 200
    assert all(item["id"] != created["id"] for item in active_resp.json()["data"])

    delete_resp = await auth_client.delete(f"{RULES_URL}/{created['id']}")
    assert delete_resp.status_code == 200
    assert delete_resp.json()["data"]["id"] == created["id"]
    assert delete_resp.json()["data"]["is_active"] is False

    list_after = await auth_client.get(RULES_URL)
    assert all(item["id"] != created["id"] for item in list_after.json()["data"])


async def test_duplicate_material_name_returns_conflict(auth_client: AsyncClient) -> None:
    material_name = _material_name("重复槽车物料")

    first = await auth_client.post(RULES_URL, json={"material_name": material_name})
    assert first.status_code == 200

    duplicate = await auth_client.post(RULES_URL, json={"material_name": material_name})
    assert duplicate.status_code == 409


async def test_update_missing_rule_returns_404(auth_client: AsyncClient) -> None:
    response = await auth_client.put(
        f"{RULES_URL}/{uuid.uuid4()}",
        json={"material_name": _material_name("不存在")},
    )
    assert response.status_code == 404
