"""生产计划主数据（M0）接口测试：8 组 CRUD、唯一性、引用保护、审批留痕。"""

from __future__ import annotations

import uuid
from typing import Any, cast

from httpx import AsyncClient

PREFIX = "/api/v1/production"


def _uid() -> str:
    return uuid.uuid4().hex[:8]


async def _create_product(client: AsyncClient, **overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "code": f"P-{_uid()}",
        "name": f"头孢曲松钠-{_uid()}",
        "standard": "internal_normal",
        "spec": "25kg/桶",
        "product_type": "finished",
        "block": "cephalosporin",
    }
    payload.update(overrides)
    resp = await client.post(f"{PREFIX}/product-catalog", json=payload)
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_workshop(client: AsyncClient, **overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "code": f"WS{_uid()[:5]}",
        "name": f"合成车间-{_uid()}",
        "block": "non_cephalosporin",
        "clean_grade": "D",
        "sort_order": 1,
    }
    payload.update(overrides)
    resp = await client.post(f"{PREFIX}/plan-workshops", json=payload)
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_step(client: AsyncClient, product_id: str, **overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "code": f"S-{_uid()}",
        "name": f"工序-{_uid()}",
        "product_id": product_id,
        "step_type": "intermediate",
        "yield_rate": "0.8500",
    }
    payload.update(overrides)
    resp = await client.post(f"{PREFIX}/plan-steps", json=payload)
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


# ── 产品档案 ────────────────────────────────────────────────────────────


async def test_product_catalog_crud_and_soft_delete_code_reuse(auth_client: AsyncClient) -> None:
    code = f"P-{_uid()}"
    created = await _create_product(auth_client, code=code)
    assert created["code"] == code
    assert created["unit"] == "KG"
    assert created["standard"] == "internal_normal"

    detail = await auth_client.get(f"{PREFIX}/product-catalog/{created['id']}")
    assert detail.status_code == 200
    assert detail.json()["data"]["id"] == created["id"]

    listed = await auth_client.get(f"{PREFIX}/product-catalog", params={"keyword": code})
    assert listed.status_code == 200
    assert any(item["id"] == created["id"] for item in listed.json()["data"])

    # 编码重复 → 409
    duplicated = await auth_client.post(
        f"{PREFIX}/product-catalog",
        json={
            "code": code,
            "name": f"另一个名字-{_uid()}",
            "standard": "export",
            "product_type": "finished",
            "block": "cephalosporin",
        },
    )
    assert duplicated.status_code == 409

    # 修改
    updated = await auth_client.put(
        f"{PREFIX}/product-catalog/{created['id']}",
        json={
            "code": code,
            "name": created["name"],
            "standard": "internal_normal",
            "spec": "50kg/桶",
            "product_type": "finished",
            "block": "cephalosporin",
            "is_active": False,
        },
    )
    assert updated.status_code == 200
    assert updated.json()["data"]["spec"] == "50kg/桶"
    assert updated.json()["data"]["is_active"] is False

    # 软删除后同编码可再次启用（部分唯一索引 + is_deleted）
    deleted = await auth_client.delete(f"{PREFIX}/product-catalog/{created['id']}")
    assert deleted.status_code == 200

    reused = await auth_client.post(
        f"{PREFIX}/product-catalog",
        json={
            "code": code,
            "name": f"重建产品-{_uid()}",
            "standard": "internal_normal",
            "product_type": "finished",
            "block": "cephalosporin",
        },
    )
    assert reused.status_code == 200, reused.text


async def test_product_catalog_same_name_standard_blocked(auth_client: AsyncClient) -> None:
    first = await _create_product(auth_client)
    resp = await auth_client.post(
        f"{PREFIX}/product-catalog",
        json={
            "code": f"P-{_uid()}",
            "name": first["name"],
            "standard": first["standard"],
            "product_type": "finished",
            "block": "cephalosporin",
        },
    )
    assert resp.status_code == 409


# ── 车间 ────────────────────────────────────────────────────────────────


async def test_plan_workshop_crud_and_reference_guard(auth_client: AsyncClient) -> None:
    workshop = await _create_workshop(auth_client)
    assert workshop["block"] == "non_cephalosporin"

    listed = await auth_client.get(f"{PREFIX}/plan-workshops", params={"keyword": workshop["code"]})
    assert listed.status_code == 200
    assert listed.json()["meta"]["total"] >= 1

    updated = await auth_client.put(
        f"{PREFIX}/plan-workshops/{workshop['id']}",
        json={
            "code": workshop["code"],
            "name": "改名后的车间",
            "block": "cephalosporin",
            "sort_order": 9,
        },
    )
    assert updated.status_code == 200
    assert updated.json()["data"]["name"] == "改名后的车间"

    # 被车间可用工序引用后禁止删除
    product = await _create_product(auth_client)
    step = await _create_step(auth_client, product["id"])
    link = await auth_client.post(
        f"{PREFIX}/plan-workshop-steps",
        json={"workshop_id": workshop["id"], "step_id": step["id"]},
    )
    assert link.status_code == 200

    blocked = await auth_client.delete(f"{PREFIX}/plan-workshops/{workshop['id']}")
    assert blocked.status_code == 400
    assert "引用" in blocked.json()["message"]

    assert (await auth_client.delete(f"{PREFIX}/plan-workshop-steps/{link.json()['data']['id']}")).status_code == 200
    released = await auth_client.delete(f"{PREFIX}/plan-workshops/{workshop['id']}")
    assert released.status_code == 200


async def test_plan_workshop_duplicate_code(auth_client: AsyncClient) -> None:
    workshop = await _create_workshop(auth_client)
    resp = await auth_client.post(
        f"{PREFIX}/plan-workshops",
        json={"code": workshop["code"], "name": "另一个车间", "block": "cephalosporin"},
    )
    assert resp.status_code == 409


# ── 工序与工序链 ────────────────────────────────────────────────────────


async def test_plan_step_requires_existing_product(auth_client: AsyncClient) -> None:
    resp = await auth_client.post(
        f"{PREFIX}/plan-steps",
        json={
            "code": f"S-{_uid()}",
            "name": "孤儿工序",
            "product_id": str(uuid.uuid4()),
            "step_type": "intermediate",
        },
    )
    assert resp.status_code == 404


async def test_plan_step_and_workshop_steps(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    step = await _create_step(auth_client, product["id"])
    assert step["unit"] == "KG"

    # 车间可用工序重复绑定 → 409
    workshop = await _create_workshop(auth_client)
    body = {"workshop_id": workshop["id"], "step_id": step["id"]}
    assert (await auth_client.post(f"{PREFIX}/plan-workshop-steps", json=body)).status_code == 200
    assert (await auth_client.post(f"{PREFIX}/plan-workshop-steps", json=body)).status_code == 409

    # 被引用的工序不可删除
    assert (await auth_client.delete(f"{PREFIX}/plan-steps/{step['id']}")).status_code == 400


async def test_plan_step_link_rules(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    upstream = await _create_step(auth_client, product["id"])
    downstream = await _create_step(auth_client, product["id"])

    self_link = await auth_client.post(
        f"{PREFIX}/plan-step-links",
        json={
            "upstream_step_id": upstream["id"],
            "downstream_step_id": upstream["id"],
            "consumption_kg_per_batch": "100.00",
        },
    )
    assert self_link.status_code == 400

    created = await auth_client.post(
        f"{PREFIX}/plan-step-links",
        json={
            "upstream_step_id": upstream["id"],
            "downstream_step_id": downstream["id"],
            "consumption_kg_per_batch": "1200.50",
        },
    )
    assert created.status_code == 200
    assert created.json()["data"]["consumption_kg_per_batch"] == "1200.50"

    duplicated = await auth_client.post(
        f"{PREFIX}/plan-step-links",
        json={
            "upstream_step_id": upstream["id"],
            "downstream_step_id": downstream["id"],
            "consumption_kg_per_batch": "1200.50",
        },
    )
    assert duplicated.status_code == 409


# ── 客户 / 业务员 ───────────────────────────────────────────────────────


async def test_customer_and_salesperson_crud(auth_client: AsyncClient) -> None:
    code = f"C-{_uid()}"
    customer = await auth_client.post(
        f"{PREFIX}/customers",
        json={"code": code, "name": f"客户-{_uid()}", "customer_type": "internal_supply"},
    )
    assert customer.status_code == 200
    customer_id = customer.json()["data"]["id"]

    same_code = await auth_client.post(
        f"{PREFIX}/customers",
        json={"code": code, "name": "另一个客户", "customer_type": "external"},
    )
    assert same_code.status_code == 409

    updated = await auth_client.put(
        f"{PREFIX}/customers/{customer_id}",
        json={"code": code, "name": "改名客户", "customer_type": "related_party", "is_active": False},
    )
    assert updated.status_code == 200
    assert updated.json()["data"]["customer_type"] == "related_party"

    # 外部业务员：无系统账号，只存姓名
    name = f"外部业务员-{_uid()}"
    salesperson = await auth_client.post(
        f"{PREFIX}/salespeople",
        json={"name": name, "is_external": True},
    )
    assert salesperson.status_code == 200
    assert salesperson.json()["data"]["identity_user_id"] is None

    duplicated = await auth_client.post(f"{PREFIX}/salespeople", json={"name": name})
    assert duplicated.status_code == 409

    listed = await auth_client.get(f"{PREFIX}/salespeople", params={"keyword": name})
    assert listed.json()["meta"]["total"] >= 1


# ── 批量与日批上限 ──────────────────────────────────────────────────────


async def test_batch_size_crud_duplicate_and_approval_stamp(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    workshop = await _create_workshop(auth_client)
    step = await _create_step(auth_client, product["id"])

    payload = {
        "workshop_id": workshop["id"],
        "step_id": step["id"],
        "equipment_code": f"EQ-{_uid()[:6]}",
        "equipment_name": "搪玻璃反应釜",
        "batch_size_kg": "365.00",
        "daily_batch_limit": 3,
        "status": "approved",
        "effective_from": "2026-12-01",
    }
    created = await auth_client.post(f"{PREFIX}/batch-sizes", json=payload)
    assert created.status_code == 200, created.text
    data = created.json()["data"]
    assert data["batch_size_kg"] == "365.00"
    assert data["daily_batch_limit"] == 3
    # 状态置为已审批时自动留痕
    assert data["approved_at"] is not None
    assert data["approved_by_name"] == "Test User"

    duplicated = await auth_client.post(f"{PREFIX}/batch-sizes", json=payload)
    assert duplicated.status_code == 409

    updated = await auth_client.put(
        f"{PREFIX}/batch-sizes/{data['id']}",
        json={**payload, "batch_size_kg": "400.00", "daily_batch_limit": 4},
    )
    assert updated.status_code == 200
    assert updated.json()["data"]["batch_size_kg"] == "400.00"

    listed = await auth_client.get(f"{PREFIX}/batch-sizes", params={"workshop_id": workshop["id"]})
    assert listed.status_code == 200
    assert listed.json()["meta"]["total"] >= 1

    deleted = await auth_client.delete(f"{PREFIX}/batch-sizes/{data['id']}")
    assert deleted.status_code == 200
    after = await auth_client.get(f"{PREFIX}/batch-sizes", params={"workshop_id": workshop["id"]})
    assert all(item["id"] != data["id"] for item in after.json()["data"])


async def test_batch_size_requires_workshop_and_step(auth_client: AsyncClient) -> None:
    resp = await auth_client.post(
        f"{PREFIX}/batch-sizes",
        json={
            "workshop_id": str(uuid.uuid4()),
            "step_id": str(uuid.uuid4()),
            "batch_size_kg": "100.00",
            "daily_batch_limit": 1,
            "effective_from": "2026-12-01",
        },
    )
    assert resp.status_code == 404


async def test_delete_master_blocked_by_sales_reference(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)

    customer_resp = await auth_client.post(
        f"{PREFIX}/customers",
        json={"code": f"C-{_uid()}", "name": f"客户-{_uid()}", "customer_type": "external"},
    )
    assert customer_resp.status_code == 200, customer_resp.text
    customer = customer_resp.json()["data"]

    salesperson_resp = await auth_client.post(
        f"{PREFIX}/salespeople", json={"name": f"业务员-{_uid()}", "is_external": True}
    )
    assert salesperson_resp.status_code == 200, salesperson_resp.text
    salesperson = salesperson_resp.json()["data"]

    plan_resp = await auth_client.post(
        f"{PREFIX}/sales-plans", json={"plan_no": f"XS-{_uid()}", "plan_month": "2026-11"}
    )
    assert plan_resp.status_code == 200, plan_resp.text
    line_resp = await auth_client.post(
        f"{PREFIX}/sales-plans/{plan_resp.json()['data']['id']}/lines",
        json={
            "product_id": product["id"],
            "customer_id": customer["id"],
            "salesperson_id": salesperson["id"],
            "planned_qty_kg": "100.00",
        },
    )
    assert line_resp.status_code == 200, line_resp.text

    for path in (
        f"{PREFIX}/product-catalog/{product['id']}",
        f"{PREFIX}/customers/{customer['id']}",
        f"{PREFIX}/salespeople/{salesperson['id']}",
    ):
        blocked = await auth_client.delete(path)
        assert blocked.status_code == 400, blocked.text
        assert "停用" in blocked.json()["message"]
