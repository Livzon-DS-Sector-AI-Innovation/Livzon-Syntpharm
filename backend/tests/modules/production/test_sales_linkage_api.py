"""产销衔接与导入（M3）接口测试：发货/开票导入、库存快照、缺口、产能联动、分析。"""

from __future__ import annotations

import uuid
from decimal import Decimal
from io import BytesIO
from typing import Any, cast

from httpx import AsyncClient
from openpyxl import Workbook, load_workbook

PREFIX = "/api/v1/production"

SHIPMENT_HEADERS = ["发货单号", "客户", "品名", "标准", "数量", "单位", "发货日期", "批号"]
INVOICE_HEADERS = ["发票号", "客户", "品名", "标准", "数量", "单位", "开票日期"]
STOCK_HEADERS = ["计划月份", "品名", "标准", "结账库存", "单位", "备注"]
SALES_LINE_HEADERS = ["品名", "标准", "客户", "计划数量", "单位", "业务员", "备注"]


def _uid() -> str:
    return uuid.uuid4().hex[:8]


def _xlsx(headers: list[str], rows: list[list[object]]) -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    sheet.append(headers)
    for row in rows:
        sheet.append(row)
    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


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
        json={"code": f"C-{_uid()}", "name": f"客户-{_uid()}", "customer_type": customer_type},
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_salesperson(client: AsyncClient) -> dict[str, Any]:
    resp = await client.post(f"{PREFIX}/salespeople", json={"name": f"业务员-{_uid()}", "is_external": True})
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_plan(client: AsyncClient, plan_month: str = "2026-11") -> dict[str, Any]:
    resp = await client.post(f"{PREFIX}/sales-plans", json={"plan_no": f"XS-{_uid()}", "plan_month": plan_month})
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _add_line(
    client: AsyncClient,
    plan_id: str,
    product_id: str,
    customer_id: str,
    salesperson_id: str,
    planned_qty_kg: str = "1000.00",
) -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/sales-plans/{plan_id}/lines",
        json={
            "product_id": product_id,
            "customer_id": customer_id,
            "salesperson_id": salesperson_id,
            "planned_qty_kg": planned_qty_kg,
        },
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _post_file(client: AsyncClient, path: str, content: bytes, filename: str = "import.xlsx"):
    return await client.post(
        path,
        files={"file": (filename, content, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )


async def _summaries(client: AsyncClient, plan_id: str) -> dict[str, Any]:
    resp = await client.get(f"{PREFIX}/sales-plans/{plan_id}/summaries")
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _lines(client: AsyncClient, plan_id: str) -> list[dict[str, Any]]:
    resp = await client.get(f"{PREFIX}/sales-plans/{plan_id}/lines")
    assert resp.status_code == 200, resp.text
    return cast(list[dict[str, Any]], resp.json()["data"])


async def _create_production_output(
    client: AsyncClient,
    product_id: str,
    *,
    month_start: str,
    month_end: str,
    plan_date: str,
    batch_count: int,
    batch_size_kg: str = "1000.00",
    plan_nature: str = "mass_production",
    approve: bool = True,
) -> dict[str, Any]:
    workshop_resp = await client.post(
        f"{PREFIX}/plan-workshops",
        json={
            "code": f"WS{_uid()[:5]}",
            "name": f"合成车间-{_uid()}",
            "block": "non_cephalosporin",
            "sort_order": 1,
        },
    )
    assert workshop_resp.status_code == 200, workshop_resp.text
    workshop = workshop_resp.json()["data"]
    step_resp = await client.post(
        f"{PREFIX}/plan-steps",
        json={
            "code": f"S-{_uid()}",
            "name": f"工序-{_uid()}",
            "product_id": product_id,
            "step_type": "finished",
            "yield_rate": "0.8500",
        },
    )
    assert step_resp.status_code == 200, step_resp.text
    step = step_resp.json()["data"]
    batch_resp = await client.post(
        f"{PREFIX}/batch-sizes",
        json={
            "workshop_id": workshop["id"],
            "step_id": step["id"],
            "batch_size_kg": batch_size_kg,
            "daily_batch_limit": 10,
            "status": "approved",
            "effective_from": "2026-01-01",
        },
    )
    assert batch_resp.status_code == 200, batch_resp.text
    batch_size = batch_resp.json()["data"]
    plan_resp = await client.post(
        f"{PREFIX}/plans",
        json={
            "plan_no": f"PLAN-{_uid()}",
            "plan_name": "月度生产计划",
            "period_start": month_start,
            "period_end": month_end,
            "period_type": "natural_month",
        },
    )
    assert plan_resp.status_code == 200, plan_resp.text
    plan = plan_resp.json()["data"]
    line_resp = await client.post(
        f"{PREFIX}/plans/{plan['id']}/lines",
        json={
            "workshop_id": workshop["id"],
            "step_id": step["id"],
            "batch_size_id": batch_size["id"],
            "plan_nature": plan_nature,
        },
    )
    assert line_resp.status_code == 200, line_resp.text
    line = line_resp.json()["data"]
    cells_resp = await client.put(
        f"{PREFIX}/lines/{line['id']}/cells",
        json={"cells": [{"plan_date": plan_date, "batch_count": batch_count}]},
    )
    assert cells_resp.status_code == 200, cells_resp.text
    if approve:
        assert (await client.post(f"{PREFIX}/plans/{plan['id']}/submit")).status_code == 200
        assert (await client.post(f"{PREFIX}/plans/{plan['id']}/review")).status_code == 200
        approved = await client.post(f"{PREFIX}/plans/{plan['id']}/approve")
        assert approved.status_code == 200, approved.text
    return cast(dict[str, Any], plan)


# ── TC-XS-06 吨→KG 导入、已发回填与已发货未开票 ──────────────────────────


async def test_shipment_and_invoice_import_ton_to_kg_and_undo(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client, standard="export")
    customer = await _create_customer(auth_client)
    salesperson = await _create_salesperson(auth_client)
    plan = await _create_plan(auth_client)
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "5000.00")

    # 发货单模板：1.5 T → 1500 KG；500 KG 原值
    shipment_file = _xlsx(
        SHIPMENT_HEADERS,
        [
            ["SH-001", customer["name"], product["name"], "export", 1.5, "T", "2026-11-10", "B-01"],
            ["SH-002", customer["name"], product["name"], "export", 500, "KG", "2026-11-12", ""],
        ],
    )
    preview = await _post_file(auth_client, f"{PREFIX}/sales-imports/shipments/preview", shipment_file)
    assert preview.status_code == 200, preview.text
    data = preview.json()["data"]
    assert data["total_count"] == 2
    assert data["valid_count"] == 2
    assert data["error_count"] == 0
    assert data["records"][0]["shipped_qty_kg"] == "1500.00"
    assert data["records"][0]["unit"] == "T"
    assert data["records"][1]["shipped_qty_kg"] == "500.00"

    imported = await _post_file(auth_client, f"{PREFIX}/sales-imports/shipments/import", shipment_file)
    assert imported.status_code == 200, imported.text
    result = imported.json()["data"]
    assert result["imported"] == 2
    assert result["total_count"] == 2
    shipment_batch = result["import_batch_id"]

    lines = await _lines(auth_client, plan["id"])
    assert lines[0]["delivered_qty_kg"] == "2000.00"
    summary = await _summaries(auth_client, plan["id"])
    row = summary["rows"][0]
    assert row["delivered_qty_kg"] == "2000.00"
    assert row["invoiced_qty_kg"] == "0.00"
    assert row["shipped_not_invoiced_kg"] == "2000.00"

    # 开票记录导入：1200 KG
    invoice_file = _xlsx(
        INVOICE_HEADERS,
        [["INV-001", customer["name"], product["name"], "export", 1200, "KG", "2026-11-15"]],
    )
    invoice_preview = await _post_file(auth_client, f"{PREFIX}/sales-imports/invoices/preview", invoice_file)
    assert invoice_preview.status_code == 200, invoice_preview.text
    assert invoice_preview.json()["data"]["records"][0]["invoiced_qty_kg"] == "1200.00"
    invoice_import = await _post_file(auth_client, f"{PREFIX}/sales-imports/invoices/import", invoice_file)
    assert invoice_import.status_code == 200, invoice_import.text
    invoice_batch = invoice_import.json()["data"]["import_batch_id"]

    summary = await _summaries(auth_client, plan["id"])
    row = summary["rows"][0]
    assert row["delivered_qty_kg"] == "2000.00"
    assert row["invoiced_qty_kg"] == "1200.00"
    assert row["shipped_not_invoiced_kg"] == "800.00"

    # 撤销发货批次：明细已发数量回落
    undo = await auth_client.delete(f"{PREFIX}/sales-imports/{shipment_batch}")
    assert undo.status_code == 200, undo.text
    assert undo.json()["data"]["shipment_deleted"] == 2
    lines = await _lines(auth_client, plan["id"])
    assert lines[0]["delivered_qty_kg"] == "0.00"
    summary = await _summaries(auth_client, plan["id"])
    assert summary["rows"][0]["delivered_qty_kg"] == "0.00"

    # 撤销开票批次
    undo_invoice = await auth_client.delete(f"{PREFIX}/sales-imports/{invoice_batch}")
    assert undo_invoice.status_code == 200, undo_invoice.text
    assert undo_invoice.json()["data"]["invoice_deleted"] == 1
    summary = await _summaries(auth_client, plan["id"])
    assert summary["rows"][0]["invoiced_qty_kg"] == "0.00"


async def test_import_rejects_error_rows_and_keeps_count(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    customer = await _create_customer(auth_client)
    salesperson = await _create_salesperson(auth_client)
    plan = await _create_plan(auth_client)
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "100.00")

    # 含错误行（客户不存在）：preview 报错，import 整体拒绝（条数必须一致）
    bad_file = _xlsx(
        SHIPMENT_HEADERS,
        [
            ["SH-001", customer["name"], product["name"], "internal_normal", 50, "KG", "2026-11-05", ""],
            ["SH-002", "不存在的客户", product["name"], "internal_normal", 50, "KG", "2026-11-06", ""],
        ],
    )
    preview = await _post_file(auth_client, f"{PREFIX}/sales-imports/shipments/preview", bad_file)
    assert preview.status_code == 200, preview.text
    assert preview.json()["data"]["error_count"] == 1
    assert preview.json()["data"]["valid_count"] == 1

    imported = await _post_file(auth_client, f"{PREFIX}/sales-imports/shipments/import", bad_file)
    assert imported.status_code == 400, imported.text
    lines = await _lines(auth_client, plan["id"])
    assert lines[0]["delivered_qty_kg"] == "0.00"

    # 表头缺列
    missing_header = _xlsx(["发货单号", "客户"], [["SH-001", customer["name"]]])
    resp = await _post_file(auth_client, f"{PREFIX}/sales-imports/shipments/preview", missing_header)
    assert resp.status_code == 400, resp.text

    # 发货超过计划数量 → 拦截（须先变更计划），且导入整体回滚
    over_file = _xlsx(
        SHIPMENT_HEADERS,
        [["SH-003", customer["name"], product["name"], "internal_normal", 200, "KG", "2026-11-05", ""]],
    )
    over = await _post_file(auth_client, f"{PREFIX}/sales-imports/shipments/import", over_file)
    assert over.status_code == 400, over.text
    lines = await _lines(auth_client, plan["id"])
    assert lines[0]["delivered_qty_kg"] == "0.00"

    # 撤销不存在的批次
    missing = await auth_client.delete(f"{PREFIX}/sales-imports/not-exist-batch")
    assert missing.status_code == 404


async def test_download_import_templates(auth_client: AsyncClient) -> None:
    for kind, filename in (
        ("shipments", "sales_shipments_template.xlsx"),
        ("invoices", "sales_invoices_template.xlsx"),
        ("stock-snapshots", "sales_stock_snapshots_template.xlsx"),
    ):
        resp = await auth_client.get(f"{PREFIX}/sales-imports/templates/{kind}")
        assert resp.status_code == 200, resp.text
        assert "spreadsheetml" in resp.headers["content-type"]
        assert filename in resp.headers["content-disposition"]
    bad = await auth_client.get(f"{PREFIX}/sales-imports/templates/unknown")
    assert bad.status_code == 400


# ── 结账库存快照 CRUD 与导入 ──────────────────────────────────────────────


async def test_stock_snapshot_crud_and_import(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    created = await auth_client.post(
        f"{PREFIX}/stock-snapshots",
        json={"plan_month": "2026-11", "product_id": product["id"], "closing_stock_kg": "3000.00"},
    )
    assert created.status_code == 200, created.text
    snapshot = created.json()["data"]
    assert snapshot["source"] == "manual"
    assert snapshot["standard"] == "internal_normal"

    duplicate = await auth_client.post(
        f"{PREFIX}/stock-snapshots",
        json={"plan_month": "2026-11", "product_id": product["id"], "closing_stock_kg": "1.00"},
    )
    assert duplicate.status_code == 409

    listed = await auth_client.get(f"{PREFIX}/stock-snapshots", params={"plan_month": "2026-11"})
    assert listed.status_code == 200, listed.text
    assert snapshot["id"] in {item["id"] for item in listed.json()["data"]}

    updated = await auth_client.put(
        f"{PREFIX}/stock-snapshots/{snapshot['id']}", json={"closing_stock_kg": "4000.00", "remark": "复核"}
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["data"]["closing_stock_kg"] == "4000.00"
    assert updated.json()["data"]["remark"] == "复核"

    # 导入模板：2 T → 2000 KG，另一产品新增
    product2 = await _create_product(auth_client, standard="export")
    stock_file = _xlsx(
        STOCK_HEADERS,
        [
            ["2026-11", product["name"], "internal_normal", 2, "T", "导入覆盖"],
            ["2026-11", product2["name"], "export", 800, "KG", ""],
        ],
    )
    preview = await _post_file(auth_client, f"{PREFIX}/sales-imports/stock-snapshots/preview", stock_file)
    assert preview.status_code == 200, preview.text
    assert preview.json()["data"]["records"][0]["closing_stock_kg"] == "2000.00"
    imported = await _post_file(auth_client, f"{PREFIX}/sales-imports/stock-snapshots/import", stock_file)
    assert imported.status_code == 200, imported.text
    assert imported.json()["data"]["imported"] == 2

    listed = await auth_client.get(f"{PREFIX}/stock-snapshots", params={"plan_month": "2026-11"})
    items = {item["product_id"]: item for item in listed.json()["data"]}
    assert items[product["id"]]["closing_stock_kg"] == "2000.00"
    assert items[product["id"]]["source"] == "import"
    assert items[product2["id"]]["closing_stock_kg"] == "800.00"


# ── 缺口自动生成 / 推送 / 自动 resolved；产能取生产下达量 ────────────────


async def test_capacity_from_production_plan_and_gap_lifecycle(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    customer = await _create_customer(auth_client)
    salesperson = await _create_salesperson(auth_client)
    plan = await _create_plan(auth_client, plan_month="2026-10")
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "5000.00")

    # 无库存无产能：可供 0，缺口 5000 → 自动生成 open 缺口项
    summary = await _summaries(auth_client, plan["id"])
    assert summary["rows"][0]["available_qty_kg"] == "0.00"
    assert summary["rows"][0]["gap_qty_kg"] == "5000.00"
    gaps = await auth_client.get(f"{PREFIX}/sales-gaps", params={"plan_id": plan["id"]})
    assert gaps.status_code == 200, gaps.text
    items = [item for item in gaps.json()["data"] if item["product_id"] == product["id"]]
    assert len(items) == 1
    gap = items[0]
    assert gap["status"] == "open"
    assert gap["gap_qty_kg"] == "5000.00"
    assert gap["affected_customers"][0]["customer_id"] == customer["id"]
    assert gap["affected_customers"][0]["planned_qty_kg"] == "5000.00"

    # 已批准生产计划量产下达量 3 批 × 1000 = 3000 → 产能自动覆盖
    await _create_production_output(
        auth_client,
        product["id"],
        month_start="2026-10-01",
        month_end="2026-10-31",
        plan_date="2026-10-15",
        batch_count=3,
    )
    # 试用（trial）计划的产出不计入产能（另起产品验证）
    trial_product = await _create_product(auth_client)
    await _create_production_output(
        auth_client,
        trial_product["id"],
        month_start="2026-10-01",
        month_end="2026-10-31",
        plan_date="2026-10-16",
        batch_count=2,
        plan_nature="trial",
    )
    trial_plan = await _create_plan(auth_client, plan_month="2026-10")
    await _add_line(auth_client, trial_plan["id"], trial_product["id"], customer["id"], salesperson["id"], "1000.00")
    trial_summary = await _summaries(auth_client, trial_plan["id"])
    assert trial_summary["rows"][0]["capacity_qty_kg"] == "0.00"

    summary = await _summaries(auth_client, plan["id"])
    assert summary["rows"][0]["capacity_qty_kg"] == "3000.00"
    assert summary["rows"][0]["gap_qty_kg"] == "2000.00"

    # 推送缺口（open → pushed），缺口未消除前可推送
    gaps = await auth_client.get(f"{PREFIX}/sales-gaps", params={"plan_id": plan["id"]})
    gap = next(item for item in gaps.json()["data"] if item["product_id"] == product["id"])
    pushed = await auth_client.post(f"{PREFIX}/sales-gaps/{gap['id']}/push")
    assert pushed.status_code == 200, pushed.text
    assert pushed.json()["data"]["status"] == "pushed"
    assert pushed.json()["data"]["pushed_at"] is not None

    # 结账库存快照 2000 → 可供 5000，缺口消除自动 resolved
    snap = await auth_client.post(
        f"{PREFIX}/stock-snapshots",
        json={"plan_month": "2026-10", "product_id": product["id"], "closing_stock_kg": "2000.00"},
    )
    assert snap.status_code == 200, snap.text
    summary = await _summaries(auth_client, plan["id"])
    assert summary["rows"][0]["available_qty_kg"] == "5000.00"
    assert summary["rows"][0]["gap_qty_kg"] == "0.00"

    gaps = await auth_client.get(f"{PREFIX}/sales-gaps", params={"plan_id": plan["id"]})
    gap = next(item for item in gaps.json()["data"] if item["product_id"] == product["id"])
    assert gap["status"] == "resolved"
    assert gap["resolved_at"] is not None
    assert gap["gap_qty_kg"] == "0.00"

    # resolved 不可人工推送（不可人工改写）
    rejected = await auth_client.post(f"{PREFIX}/sales-gaps/{gap['id']}/push")
    assert rejected.status_code == 400, rejected.text


# ── 分析三接口 ────────────────────────────────────────────────────────────


async def test_shipment_import_chinese_standard_and_multi_line_allocation(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client, standard="internal_normal")
    customer = await _create_customer(auth_client)
    salesperson = await _create_salesperson(auth_client)
    plan = await _create_plan(auth_client, plan_month="2026-11")
    first = await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "1000.00")
    second = await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "1000.00")

    # 中文标准写法（内销·普通）+ 同客户同品名两行：按行顺序分配，前一行满额后余量落下一行
    shipment_file = _xlsx(
        SHIPMENT_HEADERS,
        [["SH-101", customer["name"], product["name"], "内销·普通", 1.5, "T", "2026-11-10", ""]],
    )
    preview = await _post_file(auth_client, f"{PREFIX}/sales-imports/shipments/preview", shipment_file)
    assert preview.status_code == 200, preview.text
    assert preview.json()["data"]["valid_count"] == 1
    imported = await _post_file(auth_client, f"{PREFIX}/sales-imports/shipments/import", shipment_file)
    assert imported.status_code == 200, imported.text

    lines = {line["id"]: line for line in await _lines(auth_client, plan["id"])}
    assert {lines[first["id"]]["delivered_qty_kg"], lines[second["id"]]["delivered_qty_kg"]} == {"1000.00", "500.00"}

    # 累计发货超过两行计划合计（2000）→ 拦截
    over_file = _xlsx(
        SHIPMENT_HEADERS,
        [["SH-102", customer["name"], product["name"], "内销(普通)", 600, "KG", "2026-11-12", ""]],
    )
    over = await _post_file(auth_client, f"{PREFIX}/sales-imports/shipments/import", over_file)
    assert over.status_code == 400, over.text


async def test_plan_accuracy_uses_external_qty(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client, standard="internal_normal")
    customer = await _create_customer(auth_client)
    internal = await _create_customer(auth_client, "internal_supply")
    salesperson = await _create_salesperson(auth_client)
    plan = await _create_plan(auth_client, plan_month="2026-08")
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "1000.00")
    await _add_line(auth_client, plan["id"], product["id"], internal["id"], salesperson["id"], "500.00")

    shipment_file = _xlsx(
        SHIPMENT_HEADERS,
        [["SH-801", customer["name"], product["name"], "internal_normal", 800, "KG", "2026-08-20", ""]],
    )
    imported = await _post_file(auth_client, f"{PREFIX}/sales-imports/shipments/import", shipment_file)
    assert imported.status_code == 200, imported.text

    accuracy = await auth_client.get(f"{PREFIX}/analytics/plan-accuracy", params={"plan_month": "2026-08"})
    assert accuracy.status_code == 200, accuracy.text
    rows = {row["product_id"]: row for row in accuracy.json()["data"]["rows"]}
    # 计划销量取对外口径 1000（不含内供 500）
    assert rows[product["id"]]["planned_qty_kg"] == "1000.00"
    assert rows[product["id"]]["actual_qty_kg"] == "800.00"
    assert rows[product["id"]]["achievement_rate"] == "0.8000"


async def test_analytics_endpoints(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    customer = await _create_customer(auth_client)
    salesperson = await _create_salesperson(auth_client)
    plan = await _create_plan(auth_client, plan_month="2026-09")
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "1000.00")

    shipment_file = _xlsx(
        SHIPMENT_HEADERS,
        [["SH-900", customer["name"], product["name"], "internal_normal", 800, "KG", "2026-09-20", ""]],
    )
    imported = await _post_file(auth_client, f"{PREFIX}/sales-imports/shipments/import", shipment_file)
    assert imported.status_code == 200, imported.text

    accuracy = await auth_client.get(f"{PREFIX}/analytics/plan-accuracy", params={"plan_month": "2026-09"})
    assert accuracy.status_code == 200, accuracy.text
    acc_rows = {row["product_id"]: row for row in accuracy.json()["data"]["rows"]}
    assert acc_rows[product["id"]]["planned_qty_kg"] == "1000.00"
    assert acc_rows[product["id"]]["actual_qty_kg"] == "800.00"
    assert acc_rows[product["id"]]["achievement_rate"] == "0.8000"

    structure = await auth_client.get(f"{PREFIX}/analytics/customer-structure", params={"plan_month": "2026-09"})
    assert structure.status_code == 200, structure.text
    data = structure.json()["data"]
    assert data["total_qty_kg"] == "1000.00"
    assert any(row["customer_id"] == customer["id"] for row in data["by_customer"])
    assert all(row["ratio"] is not None for row in data["by_customer"])
    assert any(row["customer_type"] == "external" for row in data["by_customer_type"])
    assert any(row["salesperson_id"] == salesperson["id"] for row in data["by_salesperson"])

    utilization = await auth_client.get(f"{PREFIX}/analytics/capacity-utilization", params={"plan_month": "2026-09"})
    assert utilization.status_code == 200, utilization.text
    util_rows = {row["product_id"]: row for row in utilization.json()["data"]["rows"]}
    assert util_rows[product["id"]]["sales_qty_kg"] == "1000.00"
    assert util_rows[product["id"]]["capacity_qty_kg"] == "0.00"
    assert util_rows[product["id"]]["gap_qty_kg"] == "1000.00"


# ── TC-XS-06 销售计划明细导入（吨→KG）与撤销 ─────────────────────────────


async def test_sales_lines_import_ton_to_kg_and_undo(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client, standard="internal_normal")
    customer = await _create_customer(auth_client)
    salesperson = await _create_salesperson(auth_client)
    plan = await _create_plan(auth_client, plan_month="2026-10")

    template = await auth_client.get(f"{PREFIX}/sales-imports/templates/sales-lines")
    assert template.status_code == 200, template.text
    headers = [
        cell.value for cell in next(load_workbook(BytesIO(template.content)).active.iter_rows(min_row=1, max_row=1))
    ]
    assert headers == SALES_LINE_HEADERS

    content = _xlsx(
        SALES_LINE_HEADERS,
        [[product["name"], "内销 普通", customer["name"], 30.62, "T", salesperson["name"], "历史表导入"]],
    )
    preview = await _post_file(auth_client, f"{PREFIX}/sales-imports/sales-lines/preview", content)
    assert preview.status_code == 200, preview.text
    pdata = preview.json()["data"]
    assert pdata["valid_count"] == 1
    assert pdata["error_count"] == 0
    assert pdata["records"][0]["planned_qty_kg"] == "30620.00"
    assert pdata["records"][0]["unit"] == "T"

    imported = await _post_file(auth_client, f"{PREFIX}/sales-plans/{plan['id']}/lines-import", content)
    assert imported.status_code == 200, imported.text
    result = imported.json()["data"]
    assert result["imported"] == 1
    batch_id = result["import_batch_id"]

    lines = await _lines(auth_client, plan["id"])
    assert len(lines) == 1
    assert lines[0]["planned_qty_kg"] == "30620.00"
    summaries = await _summaries(auth_client, plan["id"])
    assert len(summaries["rows"]) == 1
    assert summaries["rows"][0]["sales_qty_kg"] == "30620.00"

    # 错误行：客户不存在 / 单位无效 → 预览报错、导入拒绝
    bad = _xlsx(
        SALES_LINE_HEADERS,
        [[product["name"], "内销 普通", "不存在客户", 10, "BOX", salesperson["name"], ""]],
    )
    bad_preview = await _post_file(auth_client, f"{PREFIX}/sales-imports/sales-lines/preview", bad)
    assert bad_preview.status_code == 200, bad_preview.text
    assert bad_preview.json()["data"]["error_count"] == 1
    bad_import = await _post_file(auth_client, f"{PREFIX}/sales-plans/{plan['id']}/lines-import", bad)
    assert bad_import.status_code == 400

    # 撤销导入批次：明细软删、汇总同步清理
    undo = await auth_client.delete(f"{PREFIX}/sales-imports/{batch_id}")
    assert undo.status_code == 200, undo.text
    assert undo.json()["data"]["line_deleted"] == 1
    assert await _lines(auth_client, plan["id"]) == []
    assert (await _summaries(auth_client, plan["id"]))["rows"] == []


async def test_shipment_import_allocates_across_multiple_plans(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    customer = await _create_customer(auth_client)
    salesperson = await _create_salesperson(auth_client)
    plan_a = await _create_plan(auth_client, plan_month="2026-07")
    plan_b = await _create_plan(auth_client, plan_month="2026-07")
    await _add_line(auth_client, plan_a["id"], product["id"], customer["id"], salesperson["id"], "300.00")
    await _add_line(auth_client, plan_b["id"], product["id"], customer["id"], salesperson["id"], "200.00")

    content = _xlsx(
        SHIPMENT_HEADERS,
        [["SH-777", customer["name"], product["name"], "internal_normal", 500, "KG", "2026-07-10", ""]],
    )
    resp = await _post_file(auth_client, f"{PREFIX}/sales-imports/shipments/import", content)
    assert resp.status_code == 200, resp.text

    lines_a = await _lines(auth_client, plan_a["id"])
    lines_b = await _lines(auth_client, plan_b["id"])
    delivered = [Decimal(str(line["delivered_qty_kg"])) for line in lines_a + lines_b]
    # 月发货 500 = 两张计划总计划 500，按行顺序分配，不重复计数、不误报超计划
    assert sum(delivered) == Decimal("500.00")


async def test_export_summary_has_shipped_and_invoice_columns(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    customer = await _create_customer(auth_client)
    salesperson = await _create_salesperson(auth_client)
    plan = await _create_plan(auth_client, plan_month="2026-06")
    await _add_line(auth_client, plan["id"], product["id"], customer["id"], salesperson["id"], "1000.00")

    resp = await auth_client.get(f"{PREFIX}/sales-plans/{plan['id']}/export")
    assert resp.status_code == 200, resp.text
    workbook = load_workbook(BytesIO(resp.content))
    summary_headers = [cell.value for cell in next(workbook["汇总"].iter_rows(min_row=1, max_row=1))]
    for name in ("已发(KG)", "已开票(KG)", "已发货未开票(KG)"):
        assert name in summary_headers
    detail_text = " ".join(
        str(cell.value) for row in workbook["明细"].iter_rows() for cell in row if cell.value is not None
    )
    assert "吨" not in detail_text
