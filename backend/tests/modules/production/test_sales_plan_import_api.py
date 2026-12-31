"""销售计划整表导入接口测试：inspect / import（明细 + 汇总 + 库存快照 + 主数据自动补建）。"""

from __future__ import annotations

import uuid
from io import BytesIO
from pathlib import Path
from typing import Any, cast

from httpx import AsyncClient
from openpyxl import Workbook

PREFIX = "/api/v1/production"
XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
XLS_MIME = "application/vnd.ms-excel"
FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "production"

DETAIL_HEADERS = [
    "品名",
    "标准",
    "客户",
    "计划数量（KG）",
    "合同状态",
    "预计开票月份",
    "业务员",
    "工厂排产交货期（10天更新一次）",
    "已发数量",
]
SUMMARY_HEADERS = [
    "合成",
    "产品名称",
    "标准",
    "规格型号",
    "单位",
    "10月已发货未开票",
    "销量",
    "备注",
    "10月结账后库存",
    "11月产能",
    "本月可供销售",
    "10月实际入库产能",
]


def _uid() -> str:
    return uuid.uuid4().hex[:6]


async def _create_product(client: AsyncClient, name: str, standard: str = "internal_normal") -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/product-catalog",
        json={
            "code": f"P-{_uid()}",
            "name": name,
            "standard": standard,
            "product_type": "finished",
            "block": "cephalosporin",
        },
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_plan(client: AsyncClient, plan_month: str = "2026-11") -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/sales-plans",
        json={"plan_no": f"SAL-PLAN-{_uid()}", "plan_month": plan_month},
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


def _build_workbook(
    *,
    detail_rows: list[list[object]],
    summary_rows: list[list[object]] | None = None,
    title: str = "2026年11月销售计划表",
) -> bytes:
    workbook = Workbook()
    detail = workbook.active
    detail.title = "11月明细"
    detail.append([title])
    detail.append(DETAIL_HEADERS)
    for row in detail_rows:
        detail.append(row)
    if summary_rows is not None:
        summary = workbook.create_sheet("11月汇总")
        summary.append(["2026年11月产品销量计划统计表"])
        summary.append(SUMMARY_HEADERS)
        for row in summary_rows:
            summary.append(row)
    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


async def _inspect(client: AsyncClient, content: bytes) -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/sales-plans/import/inspect",
        files={"file": ("2026年合成11月计划.xlsx", content, XLSX_MIME)},
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _import_plan(client: AsyncClient, plan_id: str, content: bytes) -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/sales-plans/{plan_id}/import",
        files={"file": ("2026年合成11月计划.xlsx", content, XLSX_MIME)},
    )
    return cast(dict[str, Any], resp.json())


async def test_inspect_sales_plan_workbook(auth_client: AsyncClient) -> None:
    uid = _uid()
    product_name = f"头孢曲松钠-{uid}"
    await _create_product(auth_client, product_name)
    customer_name = f"客户-{uid}"
    salesperson_name = f"业务员-{uid}"
    content = _build_workbook(
        detail_rows=[
            [product_name, "曲松（内销 一致性）", customer_name, 5000, "已定", "11月", salesperson_name, None, None],
            ["小计：", None, None, 5000],
            ["产品名称", "标准", "客户", "计划数量（公斤）", "合同状态", "预计开票月份", "业务员", None, "已发数量"],
            [
                f"头孢曲松钠粗品-{uid}",
                "曲松（出口）",
                customer_name,
                None,
                "已定",
                "11月",
                salesperson_name,
                None,
                None,
            ],
        ],
        summary_rows=[
            [1, f"曲松钠-{uid}", "内销(普通)", None, "T", None, 4, "已定4 待定", 1.5, 2, 3.5, 3],
            ["小计（曲松钠）", None, None, None, "T", None, 4, None, 1.5, 2, 3.5, 3],
            [2, f"曲松钠-{uid}", "出口", None, "T", None, None, None, None, None, None, None],
        ],
    )

    data = await _inspect(auth_client, content)
    assert data["plan_month"] == "2026-11"
    assert data["plan_no"].startswith("SAL-PLAN-202611-")
    assert data["valid_line_count"] == 1
    assert data["summary_row_count"] == 1
    assert data["skipped_rows"] == 1  # 重复表头段里的空数量行被跳过（小计行与表头不计）
    assert customer_name in data["new_customers"]
    assert salesperson_name in data["new_salespeople"]
    assert data["new_products"] == []
    assert any("按内销普通归集" in issue["message"] for issue in data["issues"])


async def test_import_sales_plan_creates_lines_summaries_and_snapshots(auth_client: AsyncClient) -> None:
    uid = _uid()
    product_name = f"头孢曲松钠-{uid}"
    await _create_product(auth_client, product_name)
    customer_name = f"客户-{uid}"
    salesperson_name = f"业务员-{uid}"
    content = _build_workbook(
        detail_rows=[
            [product_name, "曲松（内销 一致性）", customer_name, 5000, "已定", "11月", salesperson_name, None, None],
            ["小计：", None, None, 5000],
        ],
        summary_rows=[
            [1, f"曲松钠-{uid}", "内销(普通)", None, "T", None, 4, "已定4 待定", 1.5, 2, 3.5, 3],
            ["小计（曲松钠）", None, None, None, "T", None, 4, None, 1.5, 2, 3.5, 3],
        ],
    )
    plan = await _create_plan(auth_client)
    body = await _import_plan(auth_client, plan["id"], content)
    assert body["code"] == 200, body
    data = body["data"]
    assert data["imported_lines"] == 1
    assert data["imported_summaries"] == 1
    assert data["created_customers"] == 1
    assert data["created_salespeople"] == 1
    assert data["created_products"] == 0
    assert data["created_snapshots"] == 1

    lines_resp = await auth_client.get(f"{PREFIX}/sales-plans/{plan['id']}/lines")
    assert lines_resp.status_code == 200, lines_resp.text
    lines = lines_resp.json()["data"]
    assert len(lines) == 1
    assert lines[0]["product_name"] == product_name
    assert lines[0]["standard"] == "internal_normal"  # 档案无一致性标准 → 按内销普通归集
    assert lines[0]["customer_name"] == customer_name
    assert lines[0]["salesperson_name"] == salesperson_name
    assert lines[0]["planned_qty_kg"] == "5000.00"

    summary_resp = await auth_client.get(f"{PREFIX}/sales-plans/{plan['id']}/summaries")
    assert summary_resp.status_code == 200, summary_resp.text
    rows = summary_resp.json()["data"]["rows"]
    assert len(rows) == 1
    row = rows[0]
    assert row["sales_qty_kg"] == "4000.00"  # 汇总销量 4T 覆盖明细合计 5000KG
    assert row["detail_qty_kg"] == "5000.00"
    assert row["confirmed_qty_kg"] == "4000.00"
    assert row["pending_qty_kg"] == "0.00"
    assert row["closing_stock_kg"] == "1500.00"
    assert row["capacity_qty_kg"] == "2000.00"
    assert row["last_month_inbound_kg"] == "3000.00"
    assert row["available_qty_kg"] == "3500.00"
    assert row["gap_qty_kg"] == "500.00"
    assert row["diff_note"]  # 差异自动生成说明，提交闸门不被拦
    assert row["requires_diff_note"] is False

    snapshot_resp = await auth_client.get(f"{PREFIX}/stock-snapshots", params={"plan_month": "2026-11"})
    assert snapshot_resp.status_code == 200, snapshot_resp.text
    snapshots = [
        item
        for item in snapshot_resp.json()["data"]
        if item["product_id"] == row["product_id"] and item["standard"] == "internal_normal"
    ]
    assert len(snapshots) == 1
    assert snapshots[0]["closing_stock_kg"] == "1500.00"

    # 已有明细的空白计划不可重复导入
    again = await _import_plan(auth_client, plan["id"], content)
    assert again["code"] != 200


async def test_import_sales_plan_creates_missing_product_and_checks_month(auth_client: AsyncClient) -> None:
    uid = _uid()
    product_name = f"新产品-{uid}"
    content = _build_workbook(
        detail_rows=[
            [product_name, "出口", f"客户-{uid}", 1000, "已定", "11月", f"业务员-{uid}", None, None],
        ],
    )
    month_plan = await _create_plan(auth_client, plan_month="2026-12")
    mismatch = await _import_plan(auth_client, month_plan["id"], content)
    assert mismatch["code"] != 200

    plan = await _create_plan(auth_client, plan_month="2026-11")
    body = await _import_plan(auth_client, plan["id"], content)
    assert body["code"] == 200, body
    data = body["data"]
    assert data["imported_lines"] == 1
    assert data["created_products"] == 1
    assert data["created_snapshots"] == 0

    products_resp = await auth_client.get(f"{PREFIX}/product-catalog", params={"page_size": 200})
    assert products_resp.status_code == 200, products_resp.text
    products = products_resp.json()["data"]
    created = next((item for item in products if item["name"] == product_name), None)
    assert created is not None
    assert created["standard"] == "export"
    assert created["product_type"] == "finished"


async def test_import_sales_plan_from_xls(auth_client: AsyncClient) -> None:
    content = (FIXTURES / "sales_plan_sample.xls").read_bytes()
    inspect_resp = await auth_client.post(
        f"{PREFIX}/sales-plans/import/inspect",
        files={"file": ("2026年11月销售计划.xls", content, XLS_MIME)},
    )
    assert inspect_resp.status_code == 200, inspect_resp.text
    inspect = inspect_resp.json()["data"]
    assert inspect["plan_month"] == "2026-11"
    assert inspect["valid_line_count"] == 1
    assert inspect["summary_row_count"] == 1
    assert "XLS客户" in inspect["new_customers"]
    assert "XLS业务员" in inspect["new_salespeople"]
    assert "头孢曲松钠-XLS / internal_normal" in inspect["new_products"]

    plan = await _create_plan(auth_client)
    import_resp = await auth_client.post(
        f"{PREFIX}/sales-plans/{plan['id']}/import",
        files={"file": ("2026年11月销售计划.xls", content, XLS_MIME)},
    )
    assert import_resp.status_code == 200, import_resp.text
    result = import_resp.json()["data"]
    assert result["imported_lines"] == 1
    assert result["imported_summaries"] == 1
    assert result["created_snapshots"] == 1

    lines_resp = await auth_client.get(f"{PREFIX}/sales-plans/{plan['id']}/lines")
    assert lines_resp.status_code == 200, lines_resp.text
    lines = lines_resp.json()["data"]
    assert lines[0]["product_name"] == "头孢曲松钠-XLS"
    assert lines[0]["planned_qty_kg"] == "5000.00"

    summary_resp = await auth_client.get(f"{PREFIX}/sales-plans/{plan['id']}/summaries")
    assert summary_resp.status_code == 200, summary_resp.text
    rows = summary_resp.json()["data"]["rows"]
    assert rows[0]["sales_qty_kg"] == "4000.00"
    assert rows[0]["closing_stock_kg"] == "1500.00"
