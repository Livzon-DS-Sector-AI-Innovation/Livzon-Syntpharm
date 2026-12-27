"""销售计划（M2）接口测试：TC-XS-01..15 逐条映射（开发计划 §10）。"""

from __future__ import annotations

import uuid
from datetime import date
from io import BytesIO
from typing import Any, cast

from httpx import AsyncClient
from openpyxl import load_workbook

PREFIX = "/api/v1/production"


def _uid() -> str:
    return uuid.uuid4().hex[:8]


def _month_str(year: int, month: int) -> str:
    return f"{year:04d}-{month:02d}"


def _shift_month(month: str, delta: int) -> tuple[int, int]:
    year, mon = int(month[:4]), int(month[5:7])
    index = year * 12 + (mon - 1) + delta
    return index // 12, index % 12 + 1


async def _create_product(
    client: AsyncClient,
    *,
    name: str | None = None,
    standard: str = "internal_normal",
) -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/product-catalog",
        json={
            "code": f"P-{_uid()}",
            "name": name or f"头孢曲松钠-{_uid()}",
            "standard": standard,
            "product_type": "finished",
            "block": "cephalosporin",
        },
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_customer(client: AsyncClient, customer_type: str = "external") -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/customers",
        json={
            "code": f"C-{_uid()}",
            "name": f"客户-{_uid()}",
            "customer_type": customer_type,
        },
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_salesperson(client: AsyncClient) -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/salespeople",
        json={"name": f"业务员-{_uid()}", "is_external": True},
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_plan(client: AsyncClient, plan_month: str = "2026-11") -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/sales-plans",
        json={"plan_no": f"XS-{_uid()}", "plan_month": plan_month},
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _add_line(
    client: AsyncClient,
    plan_id: str,
    product_id: str,
    customer_id: str,
    salesperson_id: str,
    planned_qty_kg: str = "1000.00",
    *,
    expect: int = 200,
    **overrides: Any,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "product_id": product_id,
        "customer_id": customer_id,
        "salesperson_id": salesperson_id,
        "planned_qty_kg": planned_qty_kg,
    }
    payload.update(overrides)
    resp = await client.post(f"{PREFIX}/sales-plans/{plan_id}/lines", json=payload)
    assert resp.status_code == expect, resp.text
    return cast(dict[str, Any], resp.json())


async def _basic(
    client: AsyncClient, *, standard: str = "internal_normal"
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], dict[str, Any]]:
    product = await _create_product(client, standard=standard)
    customer = await _create_customer(client)
    salesperson = await _create_salesperson(client)
    plan = await _create_plan(client)
    return plan, product, customer, salesperson


async def _summaries(client: AsyncClient, plan_id: str) -> dict[str, Any]:
    resp = await client.get(f"{PREFIX}/sales-plans/{plan_id}/summaries")
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _validation(client: AsyncClient, plan_id: str) -> dict[str, Any]:
    resp = await client.get(f"{PREFIX}/sales-plans/{plan_id}/validation")
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _update_summary(client: AsyncClient, summary_id: str, *, expect: int = 200, **fields: Any) -> dict[str, Any]:
    resp = await client.put(f"{PREFIX}/sales-summaries/{summary_id}", json=fields)
    assert resp.status_code == expect, resp.text
    return cast(dict[str, Any], resp.json())


async def _create_snapshot(
    client: AsyncClient, plan_month: str, product_id: str, closing_stock_kg: str
) -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/stock-snapshots",
        json={"plan_month": plan_month, "product_id": product_id, "closing_stock_kg": closing_stock_kg},
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _fill_confirmed(client: AsyncClient, plan_id: str) -> None:
    """提交前把每行汇总的已定量填为销量（已定+待定=销量），避免触发差异说明闸门。"""
    data = await _summaries(client, plan_id)
    for row in data["rows"]:
        await _update_summary(
            client,
            row["id"],
            confirmed_qty_kg=row["sales_qty_kg"],
            pending_qty_kg="0.00",
        )


# ── TC-XS-01 客户级明细录入 ──────────────────────────────────────────────


async def test_customer_line_create(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client, standard="export")
    created = await _add_line(
        auth_client,
        plan["id"],
        product["id"],
        customer["id"],
        salesperson["id"],
        "5000.00",
    )
    line = created["data"]
    assert line["standard"] == "export"  # 服务端从产品档案取快照
    assert line["planned_qty_kg"] == "5000.00"
    assert line["delivered_qty_kg"] == "0.00"
    assert line["delivery_date"] is None
    assert line["delivery_status"] == "pending_schedule"
    assert line["product_name"] == product["name"]
    assert line["customer_name"] == customer["name"]
    assert line["salesperson_name"] == salesperson["name"]

    # 明细增删改后自动 upsert 汇总行并重算自动列
    summary = await _summaries(auth_client, plan["id"])
    assert len(summary["rows"]) == 1
    row = summary["rows"][0]
    assert row["sales_qty_kg"] == "5000.00"
    assert row["external_qty_kg"] == "5000.00"
    assert row["internal_related_qty_kg"] == "0.00"
    assert row["available_qty_kg"] == "0.00"
    assert row["gap_qty_kg"] == "5000.00"
    # 第三级产品汇总
    assert len(summary["groups"]) == 1
    assert summary["groups"][0]["sales_qty_kg"] == "5000.00"
    assert len(summary["groups"][0]["rows"]) == 1


# ── TC-XS-02 出口差额提示（明细合计 ≠ 汇总销量） ────────────────────────


async def test_export_diff_warns(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client, standard="export")
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "13870.00")
    summary = await _summaries(auth_client, plan["id"])
    summary_id = summary["rows"][0]["id"]

    # 销量手工覆盖为 12870（差额 1000KG，差异率 7.2% > 5% → 标红），只提示不拦截
    row = await _update_summary(auth_client, summary_id, sales_qty_kg="12870.00")
    assert row["data"]["sales_qty_kg"] == "12870.00"
    assert row["data"]["requires_diff_note"] is True
    assert row["data"]["diff_red"] is True

    validation = await _validation(auth_client, plan["id"])
    assert validation["blocked"] is False
    issues = [issue for issue in validation["issues"] if issue["code"] == "sales_qty_diff"]
    assert len(issues) == 1
    assert issues[0]["level"] == "red"
    assert issues[0]["requires_note"] is True

    # 填差异说明后不再要求说明（仍保留提示，不拦截）
    row = await _update_summary(auth_client, summary_id, diff_note="出口意向客户 1000KG 未计入")
    assert row["data"]["requires_diff_note"] is False
    validation = await _validation(auth_client, plan["id"])
    issues = [issue for issue in validation["issues"] if issue["code"] == "sales_qty_diff"]
    assert issues[0]["requires_note"] is False
    assert validation["blocked"] is False


# ── TC-XS-03 内销差额提示 ────────────────────────────────────────────────


async def test_internal_sales_diff_warns(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client, standard="internal_normal")
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "7080.00")
    summary = await _summaries(auth_client, plan["id"])
    summary_id = summary["rows"][0]["id"]

    row = await _update_summary(auth_client, summary_id, sales_qty_kg="6080.00")
    assert row["data"]["requires_diff_note"] is True

    validation = await _validation(auth_client, plan["id"])
    issues = [issue for issue in validation["issues"] if issue["code"] == "sales_qty_diff"]
    assert len(issues) == 1
    assert issues[0]["level"] == "red"  # 1000/7080 ≈ 14% > 5%
    assert issues[0]["requires_note"] is True
    assert validation["blocked"] is False


# ── TC-XS-04 已定 + 待定 ≠ 销量 ──────────────────────────────────────────


async def test_confirmed_plus_pending_mismatch(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client)
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "7860.00")
    summary = await _summaries(auth_client, plan["id"])
    summary_id = summary["rows"][0]["id"]

    row = await _update_summary(auth_client, summary_id, confirmed_qty_kg="7760.00", pending_qty_kg="0.00")
    assert row["data"]["confirmed_pending_diff_kg"] == "-100.00"
    assert row["data"]["requires_diff_note"] is True

    validation = await _validation(auth_client, plan["id"])
    issues = [issue for issue in validation["issues"] if issue["code"] == "confirmed_pending_diff"]
    assert len(issues) == 1
    assert issues[0]["requires_note"] is True
    assert validation["blocked"] is False

    row = await _update_summary(auth_client, summary_id, diff_note="已定 7760，余 100KG 待客户确认")
    assert row["data"]["requires_diff_note"] is False


# ── TC-XS-05 销量按可供量倒填检测 ────────────────────────────────────────


async def test_backfill_from_available_detected(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client)
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "10000.00")
    summary = await _summaries(auth_client, plan["id"])
    summary_id = summary["rows"][0]["id"]

    # 结账库存 18760（M3 起由库存快照自动带出），产能 0 → 可供 18760
    await _create_snapshot(auth_client, plan["plan_month"], product["id"], "18760.00")
    summary_after = await _summaries(auth_client, plan["id"])
    assert summary_after["rows"][0]["available_qty_kg"] == "18760.00"

    # 销量恰好等于可供量（18760）且与明细差 > 容差 → 疑似倒填、标红
    row = await _update_summary(auth_client, summary_id, sales_qty_kg="18760.00")
    assert row["data"]["backfill_suspected"] is True
    assert row["data"]["diff_red"] is True

    validation = await _validation(auth_client, plan["id"])
    backfill = [issue for issue in validation["issues"] if issue["code"] == "backfill_suspected"]
    assert len(backfill) == 1
    assert backfill[0]["level"] == "red"
    assert validation["blocked"] is False


# ── TC-XS-06 全表 KG 两位小数（吨→KG 导入在 M3，M2 只保证展示与导出无吨） ──


async def test_ton_to_kg_import(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client)
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "1000.00")

    resp = await auth_client.get(f"{PREFIX}/sales-plans/{plan['id']}/export")
    assert resp.status_code == 200, resp.text
    assert "spreadsheetml" in resp.headers["content-type"]
    wb = load_workbook(BytesIO(resp.content))
    assert wb.sheetnames == ["明细", "汇总"]

    for ws in wb.worksheets:
        for row in ws.iter_rows():
            for cell in row:
                if cell.value is not None:
                    assert "吨" not in str(cell.value), f"导出出现「吨」：{cell.coordinate}={cell.value}"

    detail_ws = wb["明细"]
    assert detail_ws.cell(row=3, column=4).value == "计划数量(KG)"
    qty_cell = detail_ws.cell(row=4, column=4)
    assert qty_cell.value == 1000.0
    assert qty_cell.number_format == "0.00"

    summary_ws = wb["汇总"]
    assert "销量(KG)" in [cell.value for cell in summary_ws[1]]
    sales_cell = summary_ws.cell(row=2, column=4)
    assert sales_cell.value == 1000.0
    assert sales_cell.number_format == "0.00"


# ── TC-XS-07 两块共用同一表头（同品名多标准归到同一产品汇总） ──────────


async def test_both_blocks_same_header(auth_client: AsyncClient) -> None:
    name = f"头孢曲松钠-{_uid()}"
    product_a = await _create_product(auth_client, name=name, standard="internal_normal")
    product_b = await _create_product(auth_client, name=name, standard="export")
    customer = await _create_customer(auth_client)
    salesperson = await _create_salesperson(auth_client)
    plan = await _create_plan(auth_client)

    await _add_line(auth_client, plan["id"], product_a["id"], customer["id"], salesperson["id"], "2000.00")
    await _add_line(auth_client, plan["id"], product_b["id"], customer["id"], salesperson["id"], "3000.00")

    summary = await _summaries(auth_client, plan["id"])
    assert len(summary["rows"]) == 2
    assert len(summary["groups"]) == 1
    group = summary["groups"][0]
    assert group["product_name"] == name
    assert group["sales_qty_kg"] == "5000.00"
    assert {row["standard"] for row in group["rows"]} == {"internal_normal", "export"}


# ── TC-XS-08 空白行必须选 blank_status ──────────────────────────────────


async def test_blank_row_requires_status(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client)

    # 明细产生的汇总行销量不为 0，可正常保存
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "1000.00")
    summary = await _summaries(auth_client, plan["id"])
    summary_id = summary["rows"][0]["id"]

    # 把销量设为 0 但未选 blank_status → 拦截 400
    await _update_summary(auth_client, summary_id, expect=400, sales_qty_kg="0.00")

    # 选了 blank_status 后可保存为空白行
    row = await _update_summary(auth_client, summary_id, expect=200, sales_qty_kg="0.00", blank_status="no_demand")
    assert row["data"]["blank_status"] == "no_demand"

    # 再清空 blank_status → 拦截 400
    await _update_summary(auth_client, summary_id, expect=400, blank_status=None)

    # 手工新增空白汇总行：不选 blank_status → 422；选了 → 200
    blank_product = await _create_product(auth_client, standard="self_use")
    missing_status = await auth_client.post(
        f"{PREFIX}/sales-plans/{plan['id']}/summaries", json={"product_id": blank_product["id"]}
    )
    assert missing_status.status_code == 422, missing_status.text

    await _create_snapshot(auth_client, plan["plan_month"], blank_product["id"], "100.00")
    created = await auth_client.post(
        f"{PREFIX}/sales-plans/{plan['id']}/summaries",
        json={"product_id": blank_product["id"], "blank_status": "not_applicable"},
    )
    assert created.status_code == 200, created.text
    assert created.json()["data"]["blank_status"] == "not_applicable"
    assert created.json()["data"]["available_qty_kg"] == "100.00"


# ── TC-XS-09 交期为空 = 待排产：不判逾期 ─────────────────────────────────


async def test_pending_schedule_not_overdue(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client)
    # 计划月份取上个月，交期为空也仍然不进逾期清单
    today = date.today()
    prev_year, prev_month = _shift_month(_month_str(today.year, today.month), -1)
    past_plan = await _create_plan(auth_client, plan_month=_month_str(prev_year, prev_month))

    pending_line_resp = await _add_line(
        auth_client, past_plan["id"], product["id"], customer["id"], salesperson["id"], "500.00"
    )
    pending_line = pending_line_resp["data"]
    assert pending_line["delivery_status"] == "pending_schedule"

    # 已排产且交期已过、未发完 → 进入逾期清单（排产走独立接口，不能在建行时直传交期）
    scheduled_line_resp = await _add_line(
        auth_client,
        past_plan["id"],
        product["id"],
        customer["id"],
        salesperson["id"],
        "800.00",
    )
    scheduled_line = scheduled_line_resp["data"]
    assert scheduled_line["delivery_status"] == "pending_schedule"
    scheduled_resp = await auth_client.post(
        f"{PREFIX}/sales-lines/{scheduled_line['id']}/delivery",
        json={"delivery_date": "2020-01-01"},
    )
    assert scheduled_resp.status_code == 200, scheduled_resp.text
    assert scheduled_resp.json()["data"]["delivery_status"] == "scheduled"

    # 草稿计划不进催办/逾期清单
    draft_pending = await auth_client.get(f"{PREFIX}/sales-deliveries/pending", params={"plan_id": past_plan["id"]})
    assert draft_pending.status_code == 200
    assert draft_pending.json()["data"] == []
    draft_overdue = await auth_client.get(f"{PREFIX}/sales-deliveries/overdue", params={"plan_id": past_plan["id"]})
    assert draft_overdue.status_code == 200
    assert draft_overdue.json()["data"] == []

    submitted = await auth_client.post(f"{PREFIX}/sales-plans/{past_plan['id']}/submit")
    assert submitted.status_code == 400  # 已定+待定≠销量且未填差异说明，提交被拦

    await _fill_confirmed(auth_client, past_plan["id"])
    submitted = await auth_client.post(f"{PREFIX}/sales-plans/{past_plan['id']}/submit")
    assert submitted.status_code == 200, submitted.text

    overdue_resp = await auth_client.get(f"{PREFIX}/sales-deliveries/overdue", params={"plan_id": past_plan["id"]})
    assert overdue_resp.status_code == 200, overdue_resp.text
    overdue_ids = {item["line_id"] for item in overdue_resp.json()["data"]}
    assert scheduled_line["id"] in overdue_ids
    assert pending_line["id"] not in overdue_ids

    pending_resp = await auth_client.get(f"{PREFIX}/sales-deliveries/pending", params={"plan_id": past_plan["id"]})
    pending_ids = {item["line_id"] for item in pending_resp.json()["data"]}
    assert pending_line["id"] in pending_ids
    assert scheduled_line["id"] not in pending_ids

    # 未排产行也不进达成率口径（M2 仅保证清单口径：pending 不判逾期）
    plan_row = await auth_client.get(f"{PREFIX}/sales-plans/{past_plan['id']}")
    assert plan_row.status_code == 200


# ── TC-XS-10 首排交期写入留痕 ────────────────────────────────────────────


async def test_first_schedule_audit(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client)
    created = await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "1000.00")
    line_id = created["data"]["id"]

    resp = await auth_client.post(
        f"{PREFIX}/sales-lines/{line_id}/delivery",
        json={"delivery_date": "2026-12-20"},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["data"]["delivery_date"] == "2026-12-20"
    assert resp.json()["data"]["delivery_status"] == "scheduled"

    changes_resp = await auth_client.get(f"{PREFIX}/sales-lines/{line_id}/delivery-changes")
    assert changes_resp.status_code == 200, changes_resp.text
    changes = changes_resp.json()["data"]
    assert len(changes) == 1
    assert changes[0]["old_date"] is None
    assert changes[0]["new_date"] == "2026-12-20"
    assert changes[0]["changed_by_name"] == "Test User"

    # 首排只能一次，重复首排被拦截
    again = await auth_client.post(
        f"{PREFIX}/sales-lines/{line_id}/delivery",
        json={"delivery_date": "2026-12-25"},
    )
    assert again.status_code == 400, again.text


# ── TC-XS-11 交期变更保留原值 ────────────────────────────────────────────


async def test_delivery_change_keeps_old(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client)
    created = await _add_line(
        auth_client,
        plan["id"],
        product["id"],
        customer["id"],
        salesperson["id"],
        "1000.00",
    )
    line_id = created["data"]["id"]
    scheduled = await auth_client.post(
        f"{PREFIX}/sales-lines/{line_id}/delivery",
        json={"delivery_date": "2026-12-10"},
    )
    assert scheduled.status_code == 200, scheduled.text

    # 变更必须填原因
    missing_reason = await auth_client.put(
        f"{PREFIX}/sales-lines/{line_id}/delivery",
        json={"delivery_date": "2026-12-18"},
    )
    assert missing_reason.status_code == 422, missing_reason.text

    changed = await auth_client.put(
        f"{PREFIX}/sales-lines/{line_id}/delivery",
        json={"delivery_date": "2026-12-18", "reason": "客户要求延期"},
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["data"]["delivery_date"] == "2026-12-18"

    changes_resp = await auth_client.get(f"{PREFIX}/sales-lines/{line_id}/delivery-changes")
    changes = changes_resp.json()["data"]
    assert len(changes) == 2
    latest = changes[0]
    assert latest["old_date"] == "2026-12-10"
    assert latest["new_date"] == "2026-12-18"
    assert latest["reason"] == "客户要求延期"
    first = changes[1]
    assert first["old_date"] is None
    assert first["new_date"] == "2026-12-10"

    # 未变化不允许变更
    same = await auth_client.put(
        f"{PREFIX}/sales-lines/{line_id}/delivery",
        json={"delivery_date": "2026-12-18", "reason": "重复提交"},
    )
    assert same.status_code == 400, same.text


# ── TC-XS-12 缺口自动生成（可供 = 库存 + 产能，公式不可覆盖） ────────────


async def test_gap_auto_flagged(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client)
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "10000.00")
    summary = await _summaries(auth_client, plan["id"])
    summary_id = summary["rows"][0]["id"]

    # M3：结账库存由库存快照自动带出（3000），产能取生产下达量（无 → 0）
    await _create_snapshot(auth_client, plan["plan_month"], product["id"], "3000.00")
    summary_after = await _summaries(auth_client, plan["id"])
    assert summary_after["rows"][0]["available_qty_kg"] == "3000.00"
    assert summary_after["rows"][0]["gap_qty_kg"] == "7000.00"

    # 公式列不允许手工覆盖（含 M3 起只读的结账库存 / 产能）
    await _update_summary(auth_client, summary_id, expect=422, available_qty_kg="99999.00")
    await _update_summary(auth_client, summary_id, expect=422, gap_qty_kg="0.00")
    await _update_summary(auth_client, summary_id, expect=422, closing_stock_kg="1.00")
    await _update_summary(auth_client, summary_id, expect=422, capacity_qty_kg="1.00")


# ── TC-XS-13 内供 / 关联方 / 自用不计对外销量 ────────────────────────────


async def test_internal_supply_excluded_from_external(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    customer = await _create_customer(auth_client, "external")
    internal = await _create_customer(auth_client, "internal_supply")
    related = await _create_customer(auth_client, "related_party")
    self_use = await _create_customer(auth_client, "self_use")
    salesperson = await _create_salesperson(auth_client)
    sales_plan = await _create_plan(auth_client)

    await _add_line(auth_client, sales_plan["id"], product["id"], customer["id"], salesperson["id"], "6000.00")
    await _add_line(auth_client, sales_plan["id"], product["id"], internal["id"], salesperson["id"], "2000.00")
    await _add_line(auth_client, sales_plan["id"], product["id"], related["id"], salesperson["id"], "1000.00")
    await _add_line(auth_client, sales_plan["id"], product["id"], self_use["id"], salesperson["id"], "500.00")

    summary = await _summaries(auth_client, sales_plan["id"])
    row = summary["rows"][0]
    assert row["sales_qty_kg"] == "9500.00"
    assert row["internal_related_qty_kg"] == "3500.00"
    assert row["external_qty_kg"] == "6000.00"


# ── TC-XS-14 已发数量 > 计划数量拦截 ────────────────────────────────────


async def test_delivered_exceeds_plan_blocked(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client)

    # 新增时已发 > 计划 → 422
    await _add_line(
        auth_client,
        plan["id"],
        product["id"],
        customer["id"],
        salesperson["id"],
        "1000.00",
        expect=422,
        delivered_qty_kg="1200.00",
    )

    created = await _add_line(
        auth_client,
        plan["id"],
        product["id"],
        customer["id"],
        salesperson["id"],
        "1000.00",
        delivered_qty_kg="500.00",
    )
    line_id = created["data"]["id"]

    # 修改已发超过计划 → 400
    resp = await auth_client.put(f"{PREFIX}/sales-lines/{line_id}", json={"delivered_qty_kg": "1200.00"})
    assert resp.status_code == 400, resp.text

    # 计划量降到已发以下 → 400（须先变更计划量）
    resp = await auth_client.put(f"{PREFIX}/sales-lines/{line_id}", json={"planned_qty_kg": "400.00"})
    assert resp.status_code == 400, resp.text

    # 计划量等于已发 + 已发等于计划 → 200
    resp = await auth_client.put(f"{PREFIX}/sales-lines/{line_id}", json={"planned_qty_kg": "500.00"})
    assert resp.status_code == 200, resp.text


# ── TC-XS-15 26 日催办清单（未排定进清单，不判逾期） ────────────────────


async def test_26th_pending_list(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    customer = await _create_customer(auth_client)
    salesperson = await _create_salesperson(auth_client)

    today = date.today()
    current_month = _month_str(today.year, today.month)
    prev_year, prev_month = _shift_month(current_month, -1)
    previous_month = _month_str(prev_year, prev_month)
    next_year, next_month = _shift_month(current_month, 1)
    next_month_str = _month_str(next_year, next_month)

    current_plan = await _create_plan(auth_client, plan_month=current_month)
    previous_plan = await _create_plan(auth_client, plan_month=previous_month)
    future_plan = await _create_plan(auth_client, plan_month=next_month_str)

    current_line = (
        await _add_line(auth_client, current_plan["id"], product["id"], customer["id"], salesperson["id"], "100.00")
    )["data"]
    previous_line = (
        await _add_line(auth_client, previous_plan["id"], product["id"], customer["id"], salesperson["id"], "200.00")
    )["data"]
    future_line = (
        await _add_line(auth_client, future_plan["id"], product["id"], customer["id"], salesperson["id"], "300.00")
    )["data"]
    scheduled_line = (
        await _add_line(
            auth_client,
            current_plan["id"],
            product["id"],
            customer["id"],
            salesperson["id"],
            "400.00",
        )
    )["data"]
    scheduled_resp = await auth_client.post(
        f"{PREFIX}/sales-lines/{scheduled_line['id']}/delivery",
        json={"delivery_date": today.isoformat()},
    )
    assert scheduled_resp.status_code == 200, scheduled_resp.text

    for plan in (current_plan, previous_plan, future_plan):
        await _fill_confirmed(auth_client, plan["id"])
        submitted = await auth_client.post(f"{PREFIX}/sales-plans/{plan['id']}/submit")
        assert submitted.status_code == 200, submitted.text

    # 指定 plan_id 时不限制 plan_month（未来月份单列核对）
    future_resp = await auth_client.get(f"{PREFIX}/sales-deliveries/pending", params={"plan_id": future_plan["id"]})
    assert future_resp.status_code == 200, future_resp.text
    assert future_line["id"] in {item["line_id"] for item in future_resp.json()["data"]}

    resp = await auth_client.get(f"{PREFIX}/sales-deliveries/pending")
    assert resp.status_code == 200, resp.text
    items = {item["line_id"]: item for item in resp.json()["data"]}

    assert current_line["id"] in items
    assert previous_line["id"] in items
    assert future_line["id"] not in items  # 计划月份在当前月之后不进清单
    assert scheduled_line["id"] not in items  # 已排定不进清单

    deadline = date(today.year, today.month, 26)
    assert items[current_line["id"]]["deadline"] == deadline.isoformat()
    assert items[current_line["id"]]["past_deadline"] is (today >= deadline)

    prev_deadline = date(prev_year, prev_month, 26)
    assert items[previous_line["id"]]["deadline"] == prev_deadline.isoformat()
    assert items[previous_line["id"]]["past_deadline"] is True


# ── Phase 1 增量：建行不可直传交期、停用主数据拦截 ────────────────────────


async def test_create_line_rejects_delivery_date_and_inactive_master(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client)
    rejected = await auth_client.post(
        f"{PREFIX}/sales-plans/{plan['id']}/lines",
        json={
            "product_id": product["id"],
            "customer_id": customer["id"],
            "salesperson_id": salesperson["id"],
            "planned_qty_kg": "1000.00",
            "delivery_date": "2026-12-10",
        },
    )
    assert rejected.status_code == 422, rejected.text

    inactive_customer = await auth_client.post(
        f"{PREFIX}/customers",
        json={"code": f"C-{_uid()}", "name": f"停用客户-{_uid()}", "customer_type": "external", "is_active": False},
    )
    assert inactive_customer.status_code == 200, inactive_customer.text
    blocked = await auth_client.post(
        f"{PREFIX}/sales-plans/{plan['id']}/lines",
        json={
            "product_id": product["id"],
            "customer_id": inactive_customer.json()["data"]["id"],
            "salesperson_id": salesperson["id"],
            "planned_qty_kg": "1000.00",
        },
    )
    assert blocked.status_code == 400, blocked.text
    assert "停用" in blocked.json()["message"]

    inactive_product = await auth_client.post(
        f"{PREFIX}/product-catalog",
        json={
            "code": f"P-{_uid()}",
            "name": f"停用产品-{_uid()}",
            "standard": "internal_normal",
            "product_type": "finished",
            "block": "cephalosporin",
            "is_active": False,
        },
    )
    assert inactive_product.status_code == 200, inactive_product.text
    blocked = await auth_client.post(
        f"{PREFIX}/sales-plans/{plan['id']}/lines",
        json={
            "product_id": inactive_product.json()["data"]["id"],
            "customer_id": customer["id"],
            "salesperson_id": salesperson["id"],
            "planned_qty_kg": "1000.00",
        },
    )
    assert blocked.status_code == 400, blocked.text
    assert "停用" in blocked.json()["message"]


# ── Phase 1 增量：倒填检测实时可供量 + 容差（TC-XS-05） ────────────────────


async def test_backfill_detection_tolerance(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client)
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "60766.00")
    summary = await _summaries(auth_client, plan["id"])
    summary_id = summary["rows"][0]["id"]
    await _create_snapshot(auth_client, plan["plan_month"], product["id"], "60760.00")

    # 销量 60764 与可供 60760 相差 4KG（容差 max(10, 0.1%) 内）、与明细 60766 差 2KG → 疑似倒填
    row = await _update_summary(auth_client, summary_id, sales_qty_kg="60764.00")
    assert row["data"]["backfill_suspected"] is True
    validation = await _validation(auth_client, plan["id"])
    assert any(issue["code"] == "backfill_suspected" for issue in validation["issues"])
    assert validation["blocked"] is False

    # 与明细一致 → 不判定倒填
    row = await _update_summary(auth_client, summary_id, sales_qty_kg="60766.00")
    assert row["data"]["backfill_suspected"] is False


# ── Phase 1 增量：首排/变更交期同步批次号（TC-XS-10） ─────────────────────


async def test_schedule_and_change_sync_batch_ref(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client)
    created = await _add_line(
        auth_client,
        plan["id"],
        product["id"],
        customer["id"],
        salesperson["id"],
        "1000.00",
        batch_ref="B-OLD",
    )
    line_id = created["data"]["id"]

    scheduled = await auth_client.post(
        f"{PREFIX}/sales-lines/{line_id}/delivery",
        json={"delivery_date": "2026-12-20", "batch_ref": "B-100"},
    )
    assert scheduled.status_code == 200, scheduled.text
    assert scheduled.json()["data"]["batch_ref"] == "B-100"

    changed = await auth_client.put(
        f"{PREFIX}/sales-lines/{line_id}/delivery",
        json={"delivery_date": "2026-12-22", "reason": "客户要求延期", "batch_ref": "B-101"},
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["data"]["batch_ref"] == "B-101"


# ── 新建计划编号生成（next-no） ──────────────────────────────────────────


async def test_next_sales_plan_no_generates_month_sequence(auth_client: AsyncClient) -> None:
    month = "2031-07"
    first = await auth_client.get(f"{PREFIX}/sales-plans/next-no", params={"plan_month": month})
    assert first.status_code == 200, first.text
    assert first.json()["data"]["plan_no"] == "SAL-PLAN-203107-000"

    created = await auth_client.post(
        f"{PREFIX}/sales-plans",
        json={"plan_no": "SAL-PLAN-203107-000", "plan_month": month},
    )
    assert created.status_code == 200, created.text

    second = await auth_client.get(f"{PREFIX}/sales-plans/next-no", params={"plan_month": month})
    assert second.status_code == 200, second.text
    assert second.json()["data"]["plan_no"] == "SAL-PLAN-203107-001"

    # 软删除后不复用已占号
    deleted = await auth_client.delete(f"{PREFIX}/sales-plans/{created.json()['data']['id']}")
    assert deleted.status_code == 200, deleted.text
    third = await auth_client.get(f"{PREFIX}/sales-plans/next-no", params={"plan_month": month})
    assert third.status_code == 200, third.text
    assert third.json()["data"]["plan_no"] == "SAL-PLAN-203107-001"

    # 月份格式非法
    bad = await auth_client.get(f"{PREFIX}/sales-plans/next-no", params={"plan_month": "2031-13"})
    assert bad.status_code == 400, bad.text


# ── 补齐：交期取消 / 版本滚动 / 交期达成率 ───────────────────────────────


async def test_cancel_delivery_resets_pending_and_audits(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client)
    line = (await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "500.00"))[
        "data"
    ]
    first = await auth_client.post(f"{PREFIX}/sales-lines/{line['id']}/delivery", json={"delivery_date": "2026-11-20"})
    assert first.status_code == 200, first.text

    # 取消原因必填
    missing = await auth_client.post(f"{PREFIX}/sales-lines/{line['id']}/delivery/cancel", json={"reason": "  "})
    assert missing.status_code == 422

    cancelled = await auth_client.post(
        f"{PREFIX}/sales-lines/{line['id']}/delivery/cancel", json={"reason": "批次取消"}
    )
    assert cancelled.status_code == 200, cancelled.text
    data = cancelled.json()["data"]
    assert data["delivery_date"] is None
    assert data["delivery_status"] == "pending_schedule"

    changes = await auth_client.get(f"{PREFIX}/sales-lines/{line['id']}/delivery-changes")
    assert changes.status_code == 200, changes.text
    rows = changes.json()["data"]
    assert len(rows) == 2
    latest = next(row for row in rows if row["new_date"] is None)
    assert latest["old_date"] == "2026-11-20"
    assert latest["reason"] == "批次取消"

    # 待排产后不可再次取消，可重新首排
    again = await auth_client.post(f"{PREFIX}/sales-lines/{line['id']}/delivery/cancel", json={"reason": "重复"})
    assert again.status_code == 400
    rescheduled = await auth_client.post(
        f"{PREFIX}/sales-lines/{line['id']}/delivery", json={"delivery_date": "2026-11-25"}
    )
    assert rescheduled.status_code == 200, rescheduled.text
    assert rescheduled.json()["data"]["delivery_date"] == "2026-11-25"


async def test_revise_generates_new_version_and_supersedes_old(auth_client: AsyncClient) -> None:
    plan, product, customer, salesperson = await _basic(auth_client)
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "1000.00")
    await _fill_confirmed(auth_client, plan["id"])
    assert (await auth_client.post(f"{PREFIX}/sales-plans/{plan['id']}/submit")).status_code == 200
    approved = await auth_client.post(f"{PREFIX}/sales-plans/{plan['id']}/approve")
    assert approved.status_code == 200, approved.text

    revised = await auth_client.post(f"{PREFIX}/sales-plans/{plan['id']}/revise")
    assert revised.status_code == 200, revised.text
    new_plan = revised.json()["data"]
    assert new_plan["version"] == 2
    assert new_plan["plan_no"] == plan["plan_no"]
    assert new_plan["status"] == "draft"
    assert new_plan["parent_version_id"] == plan["id"]

    versions = await auth_client.get(f"{PREFIX}/sales-plans/{plan['id']}/versions")
    assert versions.status_code == 200, versions.text
    assert [row["version"] for row in versions.json()["data"]] == [1, 2]

    lines = (await auth_client.get(f"{PREFIX}/sales-plans/{new_plan['id']}/lines")).json()["data"]
    assert len(lines) == 1
    assert lines[0]["planned_qty_kg"] == "1000.00"

    # 旧版本不是最新版本，不可再滚动更新
    stale = await auth_client.post(f"{PREFIX}/sales-plans/{plan['id']}/revise")
    assert stale.status_code == 400

    # 新版本批准后旧版本自动置为已替代
    await _fill_confirmed(auth_client, new_plan["id"])
    assert (await auth_client.post(f"{PREFIX}/sales-plans/{new_plan['id']}/submit")).status_code == 200
    approved_v2 = await auth_client.post(f"{PREFIX}/sales-plans/{new_plan['id']}/approve")
    assert approved_v2.status_code == 200, approved_v2.text
    old_row = (await auth_client.get(f"{PREFIX}/sales-plans/{plan['id']}")).json()["data"]
    assert old_row["status"] == "superseded"


async def test_delivery_achievement_excludes_pending_schedule(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    customer = await _create_customer(auth_client)
    salesperson = await _create_salesperson(auth_client)
    today = date.today()
    current_month = _month_str(today.year, today.month)
    plan = await _create_plan(auth_client, plan_month=current_month)
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "100.00")
    scheduled_line = (
        await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "200.00")
    )["data"]
    scheduled = await auth_client.post(
        f"{PREFIX}/sales-lines/{scheduled_line['id']}/delivery", json={"delivery_date": today.isoformat()}
    )
    assert scheduled.status_code == 200, scheduled.text
    await _fill_confirmed(auth_client, plan["id"])
    assert (await auth_client.post(f"{PREFIX}/sales-plans/{plan['id']}/submit")).status_code == 200

    resp = await auth_client.get(f"{PREFIX}/analytics/delivery-achievement", params={"plan_month": current_month})
    assert resp.status_code == 200, resp.text
    rows = {row["plan_id"]: row for row in resp.json()["data"]["rows"]}
    row = rows[plan["id"]]
    # 待排产 1 行单列、不进达成率分母；已排定 1 行且未发完 → 达成率 0
    assert row["pending_schedule_lines"] == 1
    assert row["scheduled_lines"] == 1
    assert row["fulfilled_lines"] == 0
    assert row["achievement_rate"] == "0.0000"
