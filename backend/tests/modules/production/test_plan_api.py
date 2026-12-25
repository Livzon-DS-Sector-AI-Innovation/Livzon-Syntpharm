"""生产计划矩阵（M1）接口测试：TC-PP-01..16 逐条映射（开发计划 §10）。"""

from __future__ import annotations

import uuid
from datetime import date
from typing import Any, cast

from httpx import AsyncClient

PREFIX = "/api/v1/production"
MONTH_START = date(2026, 12, 1)
MONTH_END = date(2026, 12, 31)


def _uid() -> str:
    return uuid.uuid4().hex[:8]


async def _create_product(client: AsyncClient) -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/product-catalog",
        json={
            "code": f"P-{_uid()}",
            "name": f"头孢曲松钠-{_uid()}",
            "standard": "internal_normal",
            "product_type": "finished",
            "block": "cephalosporin",
        },
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_workshop(client: AsyncClient, **overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "code": f"WS{_uid()[:5]}",
        "name": f"合成车间-{_uid()}",
        "block": "non_cephalosporin",
        "sort_order": 1,
    }
    payload.update(overrides)
    resp = await client.post(f"{PREFIX}/plan-workshops", json=payload)
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_step(
    client: AsyncClient,
    product_id: str,
    *,
    yield_rate: str | None = "0.8500",
    **overrides: Any,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "code": f"S-{_uid()}",
        "name": f"工序-{_uid()}",
        "product_id": product_id,
        "step_type": "intermediate",
        "yield_rate": yield_rate,
    }
    payload.update(overrides)
    resp = await client.post(f"{PREFIX}/plan-steps", json=payload)
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_batch_size(
    client: AsyncClient,
    workshop_id: str,
    step_id: str,
    *,
    batch_size_kg: str = "365.00",
    daily_batch_limit: int = 3,
    effective_from: str = "2026-01-01",
    status: str = "approved",
) -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/batch-sizes",
        json={
            "workshop_id": workshop_id,
            "step_id": step_id,
            "batch_size_kg": batch_size_kg,
            "daily_batch_limit": daily_batch_limit,
            "status": status,
            "effective_from": effective_from,
        },
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_plan(
    client: AsyncClient,
    *,
    start: date = MONTH_START,
    end: date = MONTH_END,
    plan_month: str | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "plan_no": f"PLAN-{_uid()}",
        "plan_name": "12月生产计划",
        "period_start": start.isoformat(),
        "period_end": end.isoformat(),
        "period_type": "natural_month",
    }
    if plan_month is not None:
        payload["plan_month"] = plan_month
    resp = await client.post(f"{PREFIX}/plans", json=payload)
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _add_line(
    client: AsyncClient,
    plan_id: str,
    workshop_id: str,
    step_id: str,
    batch_size_id: str,
    **overrides: Any,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "workshop_id": workshop_id,
        "step_id": step_id,
        "batch_size_id": batch_size_id,
        "plan_nature": "mass_production",
    }
    payload.update(overrides)
    resp = await client.post(f"{PREFIX}/plans/{plan_id}/lines", json=payload)
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _set_cells(client: AsyncClient, line_id: str, counts: dict[str, int], *, expect: int = 200) -> dict[str, Any]:
    payload = {"cells": [{"plan_date": day, "batch_count": count} for day, count in counts.items()]}
    resp = await client.put(f"{PREFIX}/lines/{line_id}/cells", json=payload)
    assert resp.status_code == expect, resp.text
    return cast(dict[str, Any], resp.json())


async def _matrix(client: AsyncClient, plan_id: str, view: str = "natural_month") -> dict[str, Any]:
    resp = await client.get(f"{PREFIX}/plans/{plan_id}/matrix", params={"view": view})
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _validation(client: AsyncClient, plan_id: str) -> dict[str, Any]:
    resp = await client.get(f"{PREFIX}/plans/{plan_id}/validation")
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _basic_plan(
    client: AsyncClient, **kwargs: Any
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], dict[str, Any]]:
    product = await _create_product(client)
    workshop = await _create_workshop(client)
    step = await _create_step(client, product["id"])
    batch_size = await _create_batch_size(client, workshop["id"], step["id"], **kwargs)
    plan = await _create_plan(client)
    return plan, workshop, step, batch_size


# ── TC-PP-01 批数换算产量 ────────────────────────────────────────────────


async def test_batch_count_to_output(auth_client: AsyncClient) -> None:
    plan, workshop, step, batch_size = await _basic_plan(auth_client)
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])
    await _set_cells(auth_client, line["id"], {"2026-12-01": 2, "2026-12-02": 1})

    matrix = await _matrix(auth_client, plan["id"])
    row = matrix["lines"][0]
    assert row["total_batches"] == 3
    assert row["total_output_kg"] == "1095.00"
    assert matrix["total_output_kg"] == "1095.00"


# ── TC-PP-02 跨区段合计 ──────────────────────────────────────────────────


async def test_total_across_blocks(auth_client: AsyncClient) -> None:
    plan, workshop_a, step_a, size_a = await _basic_plan(auth_client)
    product_b = await _create_product(auth_client)
    workshop_b = await _create_workshop(auth_client)
    step_b = await _create_step(auth_client, product_b["id"])
    size_b = await _create_batch_size(auth_client, workshop_b["id"], step_b["id"], batch_size_kg="100.00")

    line_a = await _add_line(auth_client, plan["id"], workshop_a["id"], step_a["id"], size_a["id"])
    line_b = await _add_line(auth_client, plan["id"], workshop_b["id"], step_b["id"], size_b["id"])
    await _set_cells(auth_client, line_a["id"], {"2026-12-01": 2})
    await _set_cells(auth_client, line_b["id"], {"2026-12-01": 1})

    matrix = await _matrix(auth_client, plan["id"])
    assert matrix["total_batches"] == 3
    assert matrix["total_output_kg"] == "830.00"


# ── TC-PP-03 长周期验证占产 ──────────────────────────────────────────────


async def test_long_period_validation_occupies_line(auth_client: AsyncClient) -> None:
    plan, workshop, step, batch_size = await _basic_plan(auth_client)
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])

    resp = await auth_client.post(
        f"{PREFIX}/lines/{line['id']}/events",
        json={
            "event_type": "validation",
            "start_date": "2026-12-01",
            "end_date": "2026-12-21",
            "note": "验证 21 天",
        },
    )
    assert resp.status_code == 200, resp.text

    await _set_cells(auth_client, line["id"], {"2026-12-10": 1}, expect=400)
    await _set_cells(auth_client, line["id"], {"2026-12-22": 1})

    matrix = await _matrix(auth_client, plan["id"])
    row = matrix["lines"][0]
    assert len(row["events"]) == 1
    assert next(cell for cell in row["cells"] if cell["plan_date"] == "2026-12-10")["in_event"] is True
    assert row["total_batches"] == 1


async def test_event_type_free_text(auth_client: AsyncClient) -> None:
    plan, workshop, step, batch_size = await _basic_plan(auth_client)
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])

    blank = await auth_client.post(
        f"{PREFIX}/lines/{line['id']}/events",
        json={"event_type": "   ", "start_date": "2026-12-01", "end_date": "2026-12-02"},
    )
    assert blank.status_code == 422

    created = await auth_client.post(
        f"{PREFIX}/lines/{line['id']}/events",
        json={"event_type": " 设备检修 ", "start_date": "2026-12-01", "end_date": "2026-12-02"},
    )
    assert created.status_code == 200, created.text
    event = created.json()["data"]
    assert event["event_type"] == "设备检修"

    updated = await auth_client.put(f"{PREFIX}/plan-events/{event['id']}", json={"event_type": "验证与确认"})
    assert updated.status_code == 200, updated.text
    assert updated.json()["data"]["event_type"] == "验证与确认"


# ── TC-PP-04 日批上限后台校验 ────────────────────────────────────────────


async def test_daily_batch_limit_blocks(auth_client: AsyncClient) -> None:
    plan, workshop, step, batch_size = await _basic_plan(auth_client, daily_batch_limit=2)
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])

    blocked = await _set_cells(auth_client, line["id"], {"2026-12-01": 3}, expect=400)
    assert "上限 2 批" in blocked["message"]
    await _set_cells(auth_client, line["id"], {"2026-12-01": 2})

    # 上限不得在矩阵响应里出现
    matrix = await _matrix(auth_client, plan["id"])
    assert "daily_batch_limit" not in str(matrix)


# ── TC-PP-05 链条按收率折算 ─────────────────────────────────────────────


async def test_chain_yield_shortage(auth_client: AsyncClient) -> None:
    plan, workshop, up_step, up_size = await _basic_plan(auth_client, batch_size_kg="1000.00")
    product_down = await _create_product(auth_client)
    down_step = await _create_step(auth_client, product_down["id"], yield_rate=None)
    down_size = await _create_batch_size(auth_client, workshop["id"], down_step["id"], batch_size_kg="900.00")

    link = await auth_client.post(
        f"{PREFIX}/plan-step-links",
        json={
            "upstream_step_id": up_step["id"],
            "downstream_step_id": down_step["id"],
            "consumption_kg_per_batch": "900.00",
        },
    )
    assert link.status_code == 200, link.text

    up_line = await _add_line(auth_client, plan["id"], workshop["id"], up_step["id"], up_size["id"])
    down_line = await _add_line(auth_client, plan["id"], workshop["id"], down_step["id"], down_size["id"])
    await _set_cells(auth_client, up_line["id"], {"2026-12-01": 1})
    await _set_cells(auth_client, down_line["id"], {"2026-12-02": 1})

    validation = await _validation(auth_client, plan["id"])
    codes = {issue["code"] for issue in validation["issues"]}
    assert "chain_shortage" in codes
    assert validation["blocked"] is True
    shortage = next(issue for issue in validation["issues"] if issue["code"] == "chain_shortage")
    assert shortage["line_id"] == down_line["id"]
    assert up_step["name"] in shortage["message"]
    assert down_step["name"] in shortage["message"]

    submit = await auth_client.post(f"{PREFIX}/plans/{plan['id']}/submit")
    assert submit.status_code == 400, submit.text


# ── TC-PP-06 跨车间合并 ─────────────────────────────────────────────────


async def test_cross_workshop_step_summary(auth_client: AsyncClient) -> None:
    plan, workshop_a, step, size_a = await _basic_plan(auth_client)
    workshop_b = await _create_workshop(auth_client)
    size_b = await _create_batch_size(auth_client, workshop_b["id"], step["id"], batch_size_kg="365.00")

    line_a = await _add_line(auth_client, plan["id"], workshop_a["id"], step["id"], size_a["id"])
    line_b = await _add_line(auth_client, plan["id"], workshop_b["id"], step["id"], size_b["id"])
    await _set_cells(auth_client, line_a["id"], {"2026-12-01": 2})
    await _set_cells(auth_client, line_b["id"], {"2026-12-01": 1})

    resp = await auth_client.get(f"{PREFIX}/plans/{plan['id']}/step-summary")
    assert resp.status_code == 200, resp.text
    items = resp.json()["data"]["items"]
    assert len(items) == 1
    assert items[0]["total_batches"] == 3
    assert items[0]["total_output_kg"] == "1095.00"
    assert len(items[0]["workshops"]) == 2
    assert items[0]["load_rate"] is not None


# ── TC-PP-07 同一品种多批量 ─────────────────────────────────────────────


async def test_batch_size_bound_to_workshop_step(auth_client: AsyncClient) -> None:
    plan, workshop, step, _ = await _basic_plan(auth_client)
    other_workshop = await _create_workshop(auth_client)
    other_size = await _create_batch_size(auth_client, other_workshop["id"], step["id"])

    resp = await auth_client.post(
        f"{PREFIX}/plans/{plan['id']}/lines",
        json={
            "workshop_id": workshop["id"],
            "step_id": step["id"],
            "batch_size_id": other_size["id"],
            "plan_nature": "mass_production",
        },
    )
    assert resp.status_code == 400, resp.text

    same = await _create_batch_size(
        auth_client,
        workshop["id"],
        step["id"],
        batch_size_kg="500.00",
        effective_from="2026-02-01",
    )
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], same["id"])
    assert line["batch_size_kg"] == "500.00"


# ── TC-PP-08 小批量精度 ─────────────────────────────────────────────────


async def test_small_batch_precision(auth_client: AsyncClient) -> None:
    plan, workshop, step, batch_size = await _basic_plan(auth_client, batch_size_kg="0.50")
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])
    await _set_cells(auth_client, line["id"], {"2026-12-01": 3})

    matrix = await _matrix(auth_client, plan["id"])
    assert matrix["lines"][0]["total_output_kg"] == "1.50"


# ── TC-PP-09 计划性质区分 ───────────────────────────────────────────────


async def test_non_mass_production_excluded(auth_client: AsyncClient) -> None:
    plan, workshop, step, batch_size = await _basic_plan(auth_client)
    mass_line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])
    await _set_cells(auth_client, mass_line["id"], {"2026-12-01": 2})

    trial_step = await _create_step(auth_client, (await _create_product(auth_client))["id"])
    trial_size = await _create_batch_size(auth_client, workshop["id"], trial_step["id"], batch_size_kg="100.00")
    trial_line = await _add_line(
        auth_client,
        plan["id"],
        workshop["id"],
        trial_step["id"],
        trial_size["id"],
        plan_nature="trial",
    )
    await _set_cells(auth_client, trial_line["id"], {"2026-12-01": 3})

    resp = await auth_client.get(f"{PREFIX}/plans/{plan['id']}/achievement")
    assert resp.status_code == 200, resp.text
    data = resp.json()["data"]
    assert data["plan_batches"] == 5
    assert data["mass_batches"] == 2
    assert data["mass_output_kg"] == "730.00"


# ── TC-PP-10 零计划状态必填 ─────────────────────────────────────────────


async def test_zero_plan_requires_status(auth_client: AsyncClient) -> None:
    plan, workshop, step, batch_size = await _basic_plan(auth_client)
    await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])

    validation = await _validation(auth_client, plan["id"])
    zero_issues = [issue for issue in validation["issues"] if issue["code"] == "zero_plan_status"]
    assert zero_issues and all(issue["level"] == "warn" for issue in zero_issues)
    assert validation["blocked"] is False
    submit = await auth_client.post(f"{PREFIX}/plans/{plan['id']}/submit")
    assert submit.status_code == 200, submit.text


# ── TC-PP-11 委外回货核销 ───────────────────────────────────────────────


async def test_outsource_return_diff(auth_client: AsyncClient) -> None:
    plan, workshop, step, batch_size = await _basic_plan(auth_client)
    line = await _add_line(
        auth_client,
        plan["id"],
        workshop["id"],
        step["id"],
        batch_size["id"],
        plan_nature="outsourced",
    )
    await _set_cells(auth_client, line["id"], {"2026-12-01": 2})

    created = await auth_client.post(
        f"{PREFIX}/lines/{line['id']}/outsource",
        json={"sent_batches": 2, "sent_qty_kg": "730.00"},
    )
    assert created.status_code == 200, created.text
    record = created.json()["data"]

    returned = await auth_client.put(
        f"{PREFIX}/plan-outsource/{record['id']}",
        json={"returned_batches": 1, "returned_qty_kg": "365.00", "returned_date": "2026-12-20"},
    )
    assert returned.status_code == 200, returned.text

    validation = await _validation(auth_client, plan["id"])
    assert "outsource_diff" in {issue["code"] for issue in validation["issues"]}

    noted = await auth_client.put(
        f"{PREFIX}/plan-outsource/{record['id']}",
        json={"diff_note": "1 批报废，已与委外方确认"},
    )
    assert noted.status_code == 200, noted.text
    validation = await _validation(auth_client, plan["id"])
    assert "outsource_diff" not in {issue["code"] for issue in validation["issues"]}


# ── TC-PP-12 周期双口径 ─────────────────────────────────────────────────


async def test_period_dual_view(auth_client: AsyncClient) -> None:
    plan = await _create_plan(auth_client, start=date(2026, 11, 20), end=date(2026, 12, 20), plan_month="2026-11")
    product = await _create_product(auth_client)
    workshop = await _create_workshop(auth_client)
    step = await _create_step(auth_client, product["id"])
    batch_size = await _create_batch_size(auth_client, workshop["id"], step["id"])
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])
    await _set_cells(auth_client, line["id"], {"2026-12-05": 1})

    natural = await _matrix(auth_client, plan["id"], "natural_month")
    rolling = await _matrix(auth_client, plan["id"], "rolling_window")
    assert natural["period"]["start"] == "2026-11-01"
    assert natural["period"]["end"] == "2026-11-30"
    assert rolling["period"]["start"] == "2026-11-20"
    assert rolling["period"]["end"] == "2026-12-20"
    assert natural["total_batches"] == 0
    assert rolling["total_batches"] == 1

    again = await _matrix(auth_client, plan["id"], "natural_month")
    assert again["total_batches"] == 0


# ── TC-PP-13 签批与变更 ─────────────────────────────────────────────────


async def test_locked_plan_requires_change(auth_client: AsyncClient) -> None:
    plan, workshop, step, batch_size = await _basic_plan(auth_client)
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])
    await _set_cells(auth_client, line["id"], {"2026-12-01": 1})

    assert (await auth_client.post(f"{PREFIX}/plans/{plan['id']}/submit")).status_code == 200
    assert (await auth_client.post(f"{PREFIX}/plans/{plan['id']}/review")).status_code == 200
    approved = await auth_client.post(f"{PREFIX}/plans/{plan['id']}/approve")
    assert approved.status_code == 200, approved.text
    assert approved.json()["data"]["is_locked"] is True

    await _set_cells(auth_client, line["id"], {"2026-12-01": 2}, expect=400)

    change = await auth_client.post(
        f"{PREFIX}/plan-changes",
        json={
            "plan_id": plan["id"],
            "line_id": line["id"],
            "field": "cell.2026-12-01.batch_count",
            "old_value": "1",
            "new_value": "2",
            "reason": "客户提前要货",
            "affected_batches": "1 批",
        },
    )
    assert change.status_code == 200, change.text
    approved_change = await auth_client.post(f"{PREFIX}/plan-changes/{change.json()['data']['id']}/approve")
    assert approved_change.status_code == 200, approved_change.text

    matrix = await _matrix(auth_client, plan["id"])
    assert matrix["lines"][0]["total_batches"] == 2


# ── TC-PP-14 达成率双口径 ───────────────────────────────────────────────


async def test_achievement_dual_metric(auth_client: AsyncClient) -> None:
    plan, workshop, step, batch_size = await _basic_plan(auth_client)
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])
    await _set_cells(auth_client, line["id"], {"2026-12-01": 2, "2026-12-02": 2})

    actual = await auth_client.post(
        f"{PREFIX}/lines/{line['id']}/actuals",
        json={
            "actuals": [
                {"plan_date": "2026-12-01", "actual_batch_count": 2},
                {"plan_date": "2026-12-02", "actual_batch_count": 1, "shortage_reason": "equipment_failure"},
            ]
        },
    )
    assert actual.status_code == 200, actual.text

    resp = await auth_client.get(f"{PREFIX}/plans/{plan['id']}/achievement")
    data = resp.json()["data"]
    assert data["plan_batches"] == 4
    assert data["actual_batches"] == 3
    assert data["batch_rate"] == "0.7500"
    assert data["output_rate"] == "0.7500"
    assert data["rows"][0]["batch_rate"] == "0.7500"


# ── TC-PP-15 计划量不低于销售需求（M3 接入销售计划） ────────────────────


async def test_plan_below_sales_demand_blocked(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    workshop = await _create_workshop(auth_client)
    step = await _create_step(auth_client, product["id"])
    batch_size = await _create_batch_size(
        auth_client, workshop["id"], step["id"], batch_size_kg="1000.00", daily_batch_limit=3
    )
    plan = await _create_plan(auth_client)
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])

    # 同月已提交销售计划：需求 30620 KG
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
    sales_plan_resp = await auth_client.post(
        f"{PREFIX}/sales-plans", json={"plan_no": f"XS-{_uid()}", "plan_month": "2026-12"}
    )
    assert sales_plan_resp.status_code == 200, sales_plan_resp.text
    sales_plan = sales_plan_resp.json()["data"]
    sales_line_resp = await auth_client.post(
        f"{PREFIX}/sales-plans/{sales_plan['id']}/lines",
        json={
            "product_id": product["id"],
            "customer_id": customer["id"],
            "salesperson_id": salesperson["id"],
            "planned_qty_kg": "30620.00",
        },
    )
    assert sales_line_resp.status_code == 200, sales_line_resp.text
    # 提交前把汇总已定量填为销量（已定+待定=销量），否则触发「超容差差异未填说明」提交闸门
    summaries_resp = await auth_client.get(f"{PREFIX}/sales-plans/{sales_plan['id']}/summaries")
    assert summaries_resp.status_code == 200, summaries_resp.text
    for row in summaries_resp.json()["data"]["rows"]:
        fill = await auth_client.put(
            f"{PREFIX}/sales-summaries/{row['id']}",
            json={"confirmed_qty_kg": row["sales_qty_kg"], "pending_qty_kg": "0.00"},
        )
        assert fill.status_code == 200, fill.text
    submit_sales = await auth_client.post(f"{PREFIX}/sales-plans/{sales_plan['id']}/submit")
    assert submit_sales.status_code == 200, submit_sales.text

    # 量产计划 28 批 × 1000 = 28000 KG → 缺口 2620 KG（8.56% > 5%）→ 生产部负责人
    counts = {f"2026-12-{day:02d}": 3 for day in range(1, 10)}
    counts["2026-12-10"] = 1
    await _set_cells(auth_client, line["id"], counts)

    resp = await auth_client.get(f"{PREFIX}/plans/{plan['id']}/validation")
    assert resp.status_code == 200, resp.text
    issues = [issue for issue in resp.json()["data"]["issues"] if issue["code"] == "sales_demand_shortage"]
    assert len(issues) == 1
    issue = issues[0]
    assert issue["level"] == "block"
    assert issue["sales_demand_kg"] == "30620.00"
    assert issue["planned_qty_kg"] == "28000.00"
    assert issue["gap_qty_kg"] == "2620.00"
    assert issue["approval_level"] == "dept_head"
    assert issue["required_approver"] == "生产部负责人"
    assert issue["requires_note"] is True

    blocked = await auth_client.post(f"{PREFIX}/plans/{plan['id']}/submit")
    assert blocked.status_code == 400, blocked.text

    # 原因写「其他」仍被拦截
    other = await auth_client.put(f"{PREFIX}/lines/{line['id']}", json={"row_note": "其他"})
    assert other.status_code == 200, other.text
    resp = await auth_client.get(f"{PREFIX}/plans/{plan['id']}/validation")
    issue = next(i for i in resp.json()["data"]["issues"] if i["code"] == "sales_demand_shortage")
    assert issue["level"] == "block"

    # 选择四值原因后可提交（档位信息保留）
    reason = await auth_client.put(f"{PREFIX}/lines/{line['id']}", json={"row_note": "设备故障"})
    assert reason.status_code == 200, reason.text
    resp = await auth_client.get(f"{PREFIX}/plans/{plan['id']}/validation")
    issue = next(i for i in resp.json()["data"]["issues"] if i["code"] == "sales_demand_shortage")
    assert issue["level"] == "warn"
    assert issue["requires_note"] is False
    assert issue["approval_level"] == "dept_head"
    submitted = await auth_client.post(f"{PREFIX}/plans/{plan['id']}/submit")
    assert submitted.status_code == 200, submitted.text


# ── TC-PP-16 阶段标记落备注 ─────────────────────────────────────────────


async def test_stage_note_not_counted(auth_client: AsyncClient) -> None:
    plan, workshop, step, batch_size = await _basic_plan(auth_client)
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])

    resp = await auth_client.put(
        f"{PREFIX}/lines/{line['id']}/cells",
        json={"cells": [{"plan_date": "2026-12-03", "batch_count": 1, "note": "第三批"}]},
    )
    assert resp.status_code == 200, resp.text

    matrix = await _matrix(auth_client, plan["id"])
    row = matrix["lines"][0]
    assert row["total_batches"] == 1
    assert row["total_output_kg"] == "365.00"
    note_cells = [cell for cell in row["cells"] if cell["note"] == "第三批"]
    assert len(note_cells) == 1


# ── Phase 1 增量：跨月 plan_month / 双视图同源可写 ─────────────────────────


async def test_cross_month_plan_month_and_month_end_save(auth_client: AsyncClient) -> None:
    plan = await _create_plan(auth_client, start=date(2026, 10, 28), end=date(2026, 11, 27))
    assert plan["plan_month"] == "2026-11"

    explicit = await _create_plan(auth_client, start=date(2026, 10, 28), end=date(2026, 11, 27), plan_month="2026-10")
    assert explicit["plan_month"] == "2026-10"

    product = await _create_product(auth_client)
    workshop = await _create_workshop(auth_client)
    step = await _create_step(auth_client, product["id"])
    batch_size = await _create_batch_size(auth_client, workshop["id"], step["id"])
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])

    # 2026-11-30 不在滚动周期内，但属于 plan_month 自然月，可保存
    await _set_cells(auth_client, line["id"], {"2026-11-30": 1})
    natural = await _matrix(auth_client, plan["id"], "natural_month")
    rolling = await _matrix(auth_client, plan["id"], "rolling_window")
    assert natural["period"]["start"] == "2026-11-01"
    assert natural["total_batches"] == 1
    assert rolling["period"]["start"] == "2026-10-28"
    assert rolling["total_batches"] == 0

    # 不在周期也不在 plan_month 自然月 → 拦截
    await _set_cells(auth_client, line["id"], {"2026-12-01": 1}, expect=400)


# ── Phase 1 增量：矩阵行带车间区块 + 头孢 formal 计入达成率 ────────────────


async def test_matrix_workshop_block_and_formal_counts_in_achievement(auth_client: AsyncClient) -> None:
    plan, workshop, step, batch_size = await _basic_plan(auth_client)
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"], plan_nature="formal")
    await _set_cells(auth_client, line["id"], {"2026-12-01": 2})

    matrix = await _matrix(auth_client, plan["id"])
    assert matrix["lines"][0]["workshop_block"] == "non_cephalosporin"

    resp = await auth_client.get(f"{PREFIX}/plans/{plan['id']}/achievement")
    assert resp.status_code == 200, resp.text
    data = resp.json()["data"]
    assert data["mass_batches"] == 2
    assert data["mass_output_kg"] == "730.00"


# ── Phase 1 增量：跨月长周期事件下月可见并锁产（TC-PP-03） ─────────────────


async def test_cross_plan_event_visible_and_locks_next_month(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    workshop = await _create_workshop(auth_client)
    step = await _create_step(auth_client, product["id"])
    batch_size = await _create_batch_size(auth_client, workshop["id"], step["id"])

    plan_a = await _create_plan(auth_client, start=date(2026, 11, 1), end=date(2026, 11, 30))
    line_a = await _add_line(auth_client, plan_a["id"], workshop["id"], step["id"], batch_size["id"])
    event_resp = await auth_client.post(
        f"{PREFIX}/lines/{line_a['id']}/events",
        json={
            "event_type": "validation",
            "start_date": "2026-11-25",
            "end_date": "2026-12-05",
            "note": "长周期验证",
        },
    )
    assert event_resp.status_code == 200, event_resp.text

    plan_b = await _create_plan(auth_client, start=date(2026, 12, 1), end=date(2026, 12, 31))
    line_b = await _add_line(auth_client, plan_b["id"], workshop["id"], step["id"], batch_size["id"])

    matrix_b = await _matrix(auth_client, plan_b["id"])
    row_b = matrix_b["lines"][0]
    cell = next(item for item in row_b["cells"] if item["plan_date"] == "2026-12-03")
    assert cell["in_event"] is True
    assert len(row_b["events"]) == 1

    await _set_cells(auth_client, line_b["id"], {"2026-12-03": 1}, expect=400)
    # 有有效占产事件的整月 0 批行不再要求零计划状态
    validation = await _validation(auth_client, plan_b["id"])
    assert "zero_plan_status" not in {issue["code"] for issue in validation["issues"]}


# ── Phase 1 增量：锁定变更写回补齐校验（TC-PP-13） ────────────────────────


async def test_locked_change_writeback_validates(auth_client: AsyncClient) -> None:
    plan, workshop, step, batch_size = await _basic_plan(auth_client, daily_batch_limit=2)
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])
    await _set_cells(auth_client, line["id"], {"2026-12-01": 1})
    event_resp = await auth_client.post(
        f"{PREFIX}/lines/{line['id']}/events",
        json={"event_type": "maintenance", "start_date": "2026-12-05", "end_date": "2026-12-06"},
    )
    assert event_resp.status_code == 200, event_resp.text

    assert (await auth_client.post(f"{PREFIX}/plans/{plan['id']}/submit")).status_code == 200
    assert (await auth_client.post(f"{PREFIX}/plans/{plan['id']}/review")).status_code == 200
    assert (await auth_client.post(f"{PREFIX}/plans/{plan['id']}/approve")).status_code == 200

    async def _change_and_approve(field: str, old_value: str | None, new_value: str) -> int:
        created = await auth_client.post(
            f"{PREFIX}/plan-changes",
            json={
                "plan_id": plan["id"],
                "line_id": line["id"],
                "field": field,
                "old_value": old_value,
                "new_value": new_value,
                "reason": "设备故障",
                "affected_batches": "1 批",
            },
        )
        assert created.status_code == 200, created.text
        approved = await auth_client.post(f"{PREFIX}/plan-changes/{created.json()['data']['id']}/approve")
        return approved.status_code

    # 非整数批数变更直接拒绝（不得被 except ValueError: pass 绕过）
    invalid = await auth_client.post(
        f"{PREFIX}/plan-changes",
        json={
            "plan_id": plan["id"],
            "line_id": line["id"],
            "field": "cell.2026-12-01.batch_count",
            "old_value": "1",
            "new_value": "abc",
            "reason": "设备故障",
            "affected_batches": "1 批",
        },
    )
    assert invalid.status_code == 400, invalid.text

    # 超过日批上限 2 批 → 拦截
    assert await _change_and_approve("cell.2026-12-01.batch_count", "1", "3") == 400
    # 落在占产事件区间内 → 拦截
    assert await _change_and_approve("cell.2026-12-05.batch_count", None, "1") == 400
    # 不在周期与 plan_month 自然月内 → 拦截
    assert await _change_and_approve("cell.2027-01-01.batch_count", None, "1") == 400
    # 合规写回仍可成功
    assert await _change_and_approve("cell.2026-12-01.batch_count", "1", "2") == 200


# ── Phase 1 增量：委外放开执行期与自动核销状态（TC-PP-11） ────────────────


async def test_outsource_allowed_when_approved_and_auto_status(auth_client: AsyncClient) -> None:
    plan, workshop, step, batch_size = await _basic_plan(auth_client)
    line = await _add_line(
        auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"], plan_nature="outsourced"
    )
    await _set_cells(auth_client, line["id"], {"2026-12-01": 2})
    assert (await auth_client.post(f"{PREFIX}/plans/{plan['id']}/submit")).status_code == 200
    assert (await auth_client.post(f"{PREFIX}/plans/{plan['id']}/review")).status_code == 200
    assert (await auth_client.post(f"{PREFIX}/plans/{plan['id']}/approve")).status_code == 200

    created = await auth_client.post(
        f"{PREFIX}/lines/{line['id']}/outsource",
        json={"sent_batches": 2, "sent_qty_kg": "730.00"},
    )
    assert created.status_code == 200, created.text
    record = created.json()["data"]

    partial = await auth_client.put(
        f"{PREFIX}/plan-outsource/{record['id']}",
        json={"returned_batches": 1, "returned_qty_kg": "365.00", "returned_date": "2026-12-20"},
    )
    assert partial.status_code == 200, partial.text
    assert partial.json()["data"]["status"] == "partial"

    closed = await auth_client.put(
        f"{PREFIX}/plan-outsource/{record['id']}",
        json={"returned_batches": 2, "returned_qty_kg": "730.00"},
    )
    assert closed.status_code == 200, closed.text
    assert closed.json()["data"]["status"] == "closed"

    # 显式关闭但回货不一致、无差异说明 → 400
    created2 = await auth_client.post(
        f"{PREFIX}/lines/{line['id']}/outsource",
        json={"sent_batches": 2, "sent_qty_kg": "730.00"},
    )
    assert created2.status_code == 200, created2.text
    record2 = created2.json()["data"]
    rejected = await auth_client.put(
        f"{PREFIX}/plan-outsource/{record2['id']}",
        json={"returned_batches": 1, "status": "closed"},
    )
    assert rejected.status_code == 400, rejected.text


# ── Phase 1 增量：新增计划行校验主数据启用/审批状态 ────────────────────────


async def test_create_line_rejects_inactive_or_unapproved_master(auth_client: AsyncClient) -> None:
    plan = await _create_plan(auth_client)
    product = await _create_product(auth_client)
    workshop = await _create_workshop(auth_client)
    step = await _create_step(auth_client, product["id"])

    draft_size = await _create_batch_size(auth_client, workshop["id"], step["id"], status="draft")
    resp = await auth_client.post(
        f"{PREFIX}/plans/{plan['id']}/lines",
        json={
            "workshop_id": workshop["id"],
            "step_id": step["id"],
            "batch_size_id": draft_size["id"],
            "plan_nature": "mass_production",
        },
    )
    assert resp.status_code == 400, resp.text
    assert "未审批" in resp.json()["message"]

    inactive_workshop = await _create_workshop(auth_client, is_active=False)
    step2 = await _create_step(auth_client, product["id"])
    size2 = await _create_batch_size(auth_client, inactive_workshop["id"], step2["id"])
    resp = await auth_client.post(
        f"{PREFIX}/plans/{plan['id']}/lines",
        json={
            "workshop_id": inactive_workshop["id"],
            "step_id": step2["id"],
            "batch_size_id": size2["id"],
            "plan_nature": "mass_production",
        },
    )
    assert resp.status_code == 400, resp.text
    assert "停用" in resp.json()["message"]

    inactive_step = await _create_step(auth_client, product["id"], is_active=False)
    size3 = await _create_batch_size(auth_client, workshop["id"], inactive_step["id"])
    resp = await auth_client.post(
        f"{PREFIX}/plans/{plan['id']}/lines",
        json={
            "workshop_id": workshop["id"],
            "step_id": inactive_step["id"],
            "batch_size_id": size3["id"],
            "plan_nature": "mass_production",
        },
    )
    assert resp.status_code == 400, resp.text
    assert "停用" in resp.json()["message"]


# ── 参考上月锁定计划新建 ────────────────────────────────────────────────


async def test_create_plan_copies_previous_locked_line_structure(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    workshop = await _create_workshop(auth_client)
    step = await _create_step(auth_client, product["id"])
    batch_size = await _create_batch_size(auth_client, workshop["id"], step["id"])

    prev_resp = await auth_client.post(
        f"{PREFIX}/plans",
        json={
            "plan_no": f"PLAN-{_uid()}",
            "plan_name": "2026年11月生产计划",
            "plan_month": "2026-11",
            "period_start": "2026-11-01",
            "period_end": "2026-11-30",
            "period_type": "natural_month",
        },
    )
    assert prev_resp.status_code == 200, prev_resp.text
    prev_plan = prev_resp.json()["data"]
    prev_line = await _add_line(auth_client, prev_plan["id"], workshop["id"], step["id"], batch_size["id"])
    await _set_cells(auth_client, prev_line["id"], {"2026-11-01": 2})
    assert (await auth_client.post(f"{PREFIX}/plans/{prev_plan['id']}/submit")).status_code == 200
    assert (await auth_client.post(f"{PREFIX}/plans/{prev_plan['id']}/review")).status_code == 200
    assert (await auth_client.post(f"{PREFIX}/plans/{prev_plan['id']}/approve")).status_code == 200

    reference = await auth_client.get(f"{PREFIX}/plans/previous-locked", params={"plan_month": "2026-12"})
    assert reference.status_code == 200, reference.text
    ref_data = reference.json()["data"]
    assert ref_data["plan_id"] == prev_plan["id"]
    assert ref_data["line_count"] == 1

    created_resp = await auth_client.post(
        f"{PREFIX}/plans",
        json={
            "plan_no": f"PLAN-{_uid()}",
            "plan_name": "2026年12月生产计划",
            "plan_month": "2026-12",
            "period_start": "2026-12-01",
            "period_end": "2026-12-31",
            "period_type": "natural_month",
            "copy_from_previous": True,
        },
    )
    assert created_resp.status_code == 200, created_resp.text
    created = created_resp.json()["data"]
    matrix = await _matrix(auth_client, created["id"])
    assert len(matrix["lines"]) == 1
    row = matrix["lines"][0]
    assert row["workshop_id"] == workshop["id"]
    assert row["step_id"] == step["id"]
    assert row["batch_size_kg"] == "365.00"
    assert row["total_batches"] == 0
    assert all(cell["batch_count"] is None for cell in row["cells"])


# ── 导出模板格式与样式 ──────────────────────────────────────────────────


async def test_export_plan_matches_template_layout(auth_client: AsyncClient) -> None:
    from io import BytesIO

    import openpyxl

    plan, workshop, step, batch_size = await _basic_plan(auth_client)
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])
    await _set_cells(auth_client, line["id"], {"2026-12-01": 2})
    event_resp = await auth_client.post(
        f"{PREFIX}/lines/{line['id']}/events",
        json={
            "event_type": "清场",
            "start_date": "2026-12-02",
            "end_date": "2026-12-03",
            "note": None,
        },
    )
    assert event_resp.status_code == 200, event_resp.text

    resp = await auth_client.get(f"{PREFIX}/plans/{plan['id']}/export")
    assert resp.status_code == 200, resp.text
    wb = openpyxl.load_workbook(BytesIO(resp.content))
    ws = wb.active
    assert ws.title == "各车间每日计划签批表 "
    assert ws["A1"].value == "12月非头孢车间生产计划"
    assert ws["A1"].font.name == "隶书"
    assert ws["A1"].font.sz == 20
    assert "A1:S1" in {str(rng) for rng in ws.merged_cells.ranges}
    assert (ws["A2"].value, ws["B2"].value, ws["C2"].value) == ("车间", "生产步骤", "批量")
    assert ws["D2"].value.strftime("%Y-%m-%d") == "2026-12-01"
    assert ws["D2"].number_format == 'm"月"d"日"'
    assert (ws["A3"].value, ws["B3"].value, ws["C3"].value) == (workshop["code"], step["name"], "365Kg/批")
    assert ws["D3"].value == 730
    assert ws["D3"].fill.fgColor.rgb.endswith("92D050")
    assert ws["E3"].value == "清场"
    assert "E3:F3" in {str(rng) for rng in ws.merged_cells.ranges}
    assert ws["E3"].fill.fgColor.rgb.endswith("FFC000")
    assert ws["H3"].fill.fgColor.rgb.endswith("C0C0C0")
    assert ws["S5"].value == "合计产量（Kg)"
    assert ws["S6"].value == 730
    assert ws.page_setup.orientation == "landscape"
