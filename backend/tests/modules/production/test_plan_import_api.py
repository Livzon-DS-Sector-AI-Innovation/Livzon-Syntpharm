"""生产计划 Excel 导入接口测试：预览、确认保存、清除/追加与越界日期处理。"""

from __future__ import annotations

import uuid
from datetime import date, timedelta
from io import BytesIO
from pathlib import Path
from typing import Any, cast

from httpx import AsyncClient
from openpyxl import Workbook
from openpyxl.utils.datetime import to_excel

PREFIX = "/api/v1/production"
XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
XLS_MIME = "application/vnd.ms-excel"
FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "production"


def _uid() -> str:
    return uuid.uuid4().hex[:6]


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


async def _create_workshop(
    client: AsyncClient, code: str | None = None, block: str = "cephalosporin"
) -> dict[str, Any]:
    """车间编码默认随机生成：dev 库可能已有历史数据，硬编码编码会 409 冲突。"""
    code = code or f"W{_uid()}"
    resp = await client.post(
        f"{PREFIX}/plan-workshops",
        json={
            "code": code,
            "name": f"{code}车间",
            "block": block,
            "sort_order": 1,
        },
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_step(client: AsyncClient, product_id: str, name: str | None = None) -> dict[str, Any]:
    """工序名默认随机生成：工序按名称全局匹配，重名会串到历史工序上。"""
    name = name or f"脱乙酰-{_uid()}"
    resp = await client.post(
        f"{PREFIX}/plan-steps",
        json={
            "code": f"S-{_uid()}",
            "name": name,
            "product_id": product_id,
            "step_type": "intermediate",
        },
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_batch_size(
    client: AsyncClient,
    workshop_id: str,
    step_id: str,
    *,
    batch_size_kg: str = "365.00",
    daily_batch_limit: int = 4,
) -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/batch-sizes",
        json={
            "workshop_id": workshop_id,
            "step_id": step_id,
            "batch_size_kg": batch_size_kg,
            "daily_batch_limit": daily_batch_limit,
            "status": "approved",
            "effective_from": "2026-01-01",
        },
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _create_plan(client: AsyncClient, *, start: date, end: date, plan_month: str = "2026-11") -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/plans",
        json={
            "plan_no": f"PLAN-{_uid()}",
            "plan_name": "11月生产计划",
            "plan_month": plan_month,
            "period_start": start.isoformat(),
            "period_end": end.isoformat(),
            "period_type": "natural_month",
        },
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _add_line(
    client: AsyncClient,
    plan_id: str,
    workshop_id: str,
    step_id: str,
    batch_size_id: str,
) -> dict[str, Any]:
    resp = await client.post(
        f"{PREFIX}/plans/{plan_id}/lines",
        json={
            "workshop_id": workshop_id,
            "step_id": step_id,
            "batch_size_id": batch_size_id,
            "plan_nature": "formal",
        },
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


def _build_workbook(rows: list[list[object]], merges: list[str] | None = None) -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    for row in rows:
        sheet.append(row)
    for merged in merges or []:
        sheet.merge_cells(merged)
    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def _serial(day: date) -> int:
    return int(to_excel(day))


async def _preview(client: AsyncClient, plan_id: str, content: bytes, *, filename: str = "plan.xlsx") -> dict[str, Any]:
    mime = XLS_MIME if filename.endswith(".xls") else XLSX_MIME
    resp = await client.post(
        f"{PREFIX}/plans/{plan_id}/import/preview",
        files={"file": (filename, content, mime)},
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _commit(
    client: AsyncClient,
    plan_id: str,
    content: bytes,
    *,
    replace: bool = False,
    filename: str = "plan.xlsx",
) -> dict[str, Any]:
    mime = XLS_MIME if filename.endswith(".xls") else XLSX_MIME
    resp = await client.post(
        f"{PREFIX}/plans/{plan_id}/import/commit",
        files={"file": (filename, content, mime)},
        data={"replace": "true" if replace else "false"},
    )
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def _matrix(client: AsyncClient, plan_id: str) -> dict[str, Any]:
    resp = await client.get(f"{PREFIX}/plans/{plan_id}/matrix")
    assert resp.status_code == 200, resp.text
    return cast(dict[str, Any], resp.json()["data"])


async def test_import_preview_and_commit_merges_blocks_and_events(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    workshop = await _create_workshop(auth_client)
    step = await _create_step(auth_client, product["id"])
    await _create_batch_size(auth_client, workshop["id"], step["id"])
    plan = await _create_plan(auth_client, start=date(2026, 11, 1), end=date(2026, 11, 30))

    d1 = date(2026, 11, 1)
    d2 = date(2026, 11, 2)
    d3 = date(2026, 11, 3)
    d4 = date(2026, 11, 4)
    d5 = date(2026, 11, 5)
    content = _build_workbook(
        [
            ["11月头孢车间生产计划"],
            ["车间", "生产步骤", "批量", _serial(d1), _serial(d2), _serial(d3), _serial(d4), _serial(d5)],
            [workshop["code"], step["name"], "365Kg/批", 365, 730, "清场", 365, "给研究院"],
            # 第二个区块重复同一计划行，按计划行合并
            ["车间", "生产步骤", "批量", _serial(d1 + timedelta(days=5))] + [None] * 2,
            [workshop["code"], step["name"], "365Kg/批", 1095, None, None],
        ],
    )

    preview = await _preview(auth_client, plan["id"], content)
    assert preview["total_rows"] == 1
    assert preview["matched_rows"] == 0
    assert preview["new_rows"] == 1
    assert preview["event_count"] == 1
    assert preview["note_count"] == 1
    assert preview["cell_count"] == 4
    assert preview["has_existing_data"] is False
    assert preview["issues"] == []
    assert len(preview["lines"]) == 1
    line_preview = preview["lines"][0]
    assert line_preview["action"] == "create"
    assert line_preview["batch_size_kg"] == "365.00"
    assert [cell["batch_count"] for cell in line_preview["cells"] if cell["batch_count"] is not None] == [1, 2, 1, 3]
    assert [event["event_type"] for event in line_preview["events"]] == ["清场"]

    result = await _commit(auth_client, plan["id"], content, replace=False)
    assert result["created_lines"] == 1
    assert result["written_cells"] == 4
    assert result["written_events"] == 1
    assert result["written_notes"] == 1
    assert result["skipped_cells"] == 0

    matrix = await _matrix(auth_client, plan["id"])
    assert len(matrix["lines"]) == 1
    row = matrix["lines"][0]
    cells = {cell["plan_date"]: cell for cell in row["cells"]}
    assert cells[d1.isoformat()]["batch_count"] == 1
    assert cells[d2.isoformat()]["batch_count"] == 2
    assert cells[d4.isoformat()]["batch_count"] == 1
    assert cells[(d1 + timedelta(days=5)).isoformat()]["batch_count"] == 3
    assert len(row["events"]) == 1
    assert cells[d5.isoformat()]["note"] == "给研究院"

    preview_after = await _preview(auth_client, plan["id"], content)
    assert preview_after["has_existing_data"] is True
    assert preview_after["matched_rows"] == 1


async def test_import_replace_clears_existing_and_append_keeps(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    workshop = await _create_workshop(auth_client)
    step = await _create_step(auth_client, product["id"])
    batch_size = await _create_batch_size(auth_client, workshop["id"], step["id"], batch_size_kg="250.00")
    plan = await _create_plan(auth_client, start=date(2026, 11, 1), end=date(2026, 11, 30))
    line = await _add_line(auth_client, plan["id"], workshop["id"], step["id"], batch_size["id"])

    cell_resp = await auth_client.put(
        f"{PREFIX}/lines/{line['id']}/cells",
        json={"cells": [{"plan_date": "2026-11-01", "batch_count": 1}]},
    )
    assert cell_resp.status_code == 200, cell_resp.text

    d2 = date(2026, 11, 2)
    content = _build_workbook(
        [
            ["11月生产计划"],
            ["车间", "生产步骤", "批量", _serial(d2)],
            [workshop["code"], step["name"], "250Kg/批", 500],
        ]
    )

    await _commit(auth_client, plan["id"], content, replace=False)
    matrix_append = await _matrix(auth_client, plan["id"])
    cells_append = {cell["plan_date"]: cell["batch_count"] for cell in matrix_append["lines"][0]["cells"]}
    assert cells_append["2026-11-01"] == 1
    assert cells_append["2026-11-02"] == 2

    d3 = date(2026, 11, 3)
    content_replace = _build_workbook(
        [
            ["11月生产计划"],
            ["车间", "生产步骤", "批量", _serial(d3)],
            [workshop["code"], step["name"], "250Kg/批", 250],
        ]
    )
    await _commit(auth_client, plan["id"], content_replace, replace=True)
    matrix_replace = await _matrix(auth_client, plan["id"])
    cells_replace = {cell["plan_date"]: cell["batch_count"] for cell in matrix_replace["lines"][0]["cells"]}
    assert cells_replace["2026-11-01"] is None
    assert cells_replace["2026-11-02"] is None
    assert cells_replace["2026-11-03"] == 1


async def test_import_rejects_invalid_and_out_of_period_dates(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    workshop = await _create_workshop(auth_client)
    step = await _create_step(auth_client, product["id"])
    await _create_batch_size(auth_client, workshop["id"], step["id"], batch_size_kg="250.00")
    plan = await _create_plan(auth_client, start=date(2026, 11, 1), end=date(2026, 11, 30))

    content = _build_workbook(
        [
            ["11月生产计划"],
            ["车间", "生产步骤", "批量", 1, 31, "2026-12-01"],
            [workshop["code"], step["name"], "250Kg/批", 500, 500, 500],
        ]
    )
    preview = await _preview(auth_client, plan["id"], content)
    messages = " ".join(issue["message"] for issue in preview["issues"])
    assert "无效" in messages
    assert "不在计划周期内" in messages
    assert preview["cell_count"] == 1
    preview_cells = [cell for cell in preview["lines"][0]["cells"] if cell["batch_count"] is not None]
    assert preview_cells[0]["plan_date"] == "2026-11-01"
    assert preview_cells[0]["batch_count"] == 2


async def test_import_export_style_batch_counts_without_workshop_column(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    workshop = await _create_workshop(auth_client)
    step = await _create_step(auth_client, product["id"])
    await _create_batch_size(auth_client, workshop["id"], step["id"], daily_batch_limit=5)
    plan = await _create_plan(auth_client, start=date(2026, 11, 1), end=date(2026, 11, 30))

    content = _build_workbook(
        [
            ["生产计划签批单 PLAN-X"],
            [f"{workshop['name']}（{workshop['code']}）（上半月）"],
            ["生产步骤", "批量(KG)", 1, 2, "合计批数", "合计产量(KG)", "行备注"],
            [step["name"], 365, 1, "清场", 1, 365, None],
            [f"{workshop['name']}（{workshop['code']}）（下半月）"],
            ["生产步骤", "批量(KG)", 16, 17, "合计批数", "合计产量(KG)", "行备注"],
            [step["name"], 365, 1, 2, 3, 1095, None],
        ]
    )
    preview = await _preview(auth_client, plan["id"], content)
    assert preview["issues"] == []
    assert len(preview["lines"]) == 1
    line = preview["lines"][0]
    assert line["action"] == "create"
    batch_cells = {cell["plan_date"]: cell["batch_count"] for cell in line["cells"] if cell["batch_count"] is not None}
    assert batch_cells == {"2026-11-01": 1, "2026-11-16": 1, "2026-11-17": 2}
    assert [(event["event_type"], event["start_date"]) for event in line["events"]] == [("清场", "2026-11-02")]


async def test_next_plan_no_generates_month_sequence(auth_client: AsyncClient) -> None:
    month = "2026-11"
    prefix = "PRD-PLAN-202611-"
    first = await auth_client.get(f"{PREFIX}/plans/next-no", params={"plan_month": month})
    assert first.status_code == 200, first.text
    data = first.json()["data"]
    assert data["plan_no"].startswith(prefix)
    assert data["plan_name"] == "2026年11月生产计划"
    seq = int(data["plan_no"].rsplit("-", 1)[1])

    create_resp = await auth_client.post(
        f"{PREFIX}/plans",
        json={
            "plan_no": data["plan_no"],
            "plan_name": data["plan_name"],
            "plan_month": month,
            "period_start": "2026-11-01",
            "period_end": "2026-11-30",
            "period_type": "natural_month",
        },
    )
    assert create_resp.status_code == 200, create_resp.text

    second = await auth_client.get(f"{PREFIX}/plans/next-no", params={"plan_month": month})
    assert second.status_code == 200, second.text
    expected_next = f"{prefix}{seq + 1:03d}"
    assert second.json()["data"]["plan_no"] == expected_next

    delete_resp = await auth_client.delete(f"{PREFIX}/plans/{create_resp.json()['data']['id']}")
    assert delete_resp.status_code == 200, delete_resp.text
    third = await auth_client.get(f"{PREFIX}/plans/next-no", params={"plan_month": month})
    assert third.status_code == 200, third.text
    assert third.json()["data"]["plan_no"] == expected_next
    recreated = await auth_client.post(
        f"{PREFIX}/plans",
        json={
            "plan_no": third.json()["data"]["plan_no"],
            "plan_name": third.json()["data"]["plan_name"],
            "plan_month": month,
            "period_start": "2026-11-01",
            "period_end": "2026-11-30",
            "period_type": "natural_month",
        },
    )
    assert recreated.status_code == 200, recreated.text


async def test_inspect_detects_plan_info_from_workbook(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    workshop = await _create_workshop(auth_client)
    step = await _create_step(auth_client, product["id"])
    await _create_batch_size(auth_client, workshop["id"], step["id"])

    d_start = date(2026, 10, 28)
    d_end = date(2026, 11, 27)
    rolling_content = _build_workbook(
        [
            ["2026年11月头孢车间生产计划"],
            ["车间", "生产步骤", "批量", _serial(d_start), _serial(d_end)],
            [workshop["code"], step["name"], "365Kg/批", 365, 730],
        ]
    )
    resp = await auth_client.post(
        f"{PREFIX}/plans/import/inspect",
        files={"file": ("2026年11月生产计划（实际）.xlsx", rolling_content, XLSX_MIME)},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()["data"]
    assert data["plan_month"] == "2026-11"
    assert data["plan_name"] == "2026年11月生产计划"
    assert data["plan_no"].startswith("PRD-PLAN-202611-")
    assert data["period_start"] == "2026-10-28"
    assert data["period_end"] == "2026-11-27"
    assert data["period_type"] == "rolling_window"
    assert data["new_rows"] == 1
    assert data["cell_count"] == 2
    assert data["issues"] == []

    natural_content = _build_workbook(
        [
            ["2026年12月生产计划"],
            ["车间", "生产步骤", "批量", 1, 2],
            [workshop["code"], step["name"], "365Kg/批", 365, 730],
        ]
    )
    natural = await auth_client.post(
        f"{PREFIX}/plans/import/inspect",
        files={"file": ("plan.xlsx", natural_content, XLSX_MIME)},
    )
    assert natural.status_code == 200, natural.text
    natural_data = natural.json()["data"]
    assert natural_data["plan_month"] == "2026-12"
    assert natural_data["plan_no"].startswith("PRD-PLAN-202612-")
    assert natural_data["period_start"] == "2026-12-01"
    assert natural_data["period_end"] == "2026-12-31"
    assert natural_data["period_type"] == "natural_month"


async def test_import_auto_creates_missing_master_data(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    workshop = await _create_workshop(auth_client)
    step = await _create_step(auth_client, product["id"])
    plan = await _create_plan(auth_client, start=date(2026, 11, 1), end=date(2026, 11, 30))

    auto_code = f"9{_uid()[:3]}"
    new_step = f"新工序-{_uid()}"
    d1 = date(2026, 11, 1)
    d2 = date(2026, 11, 2)
    content = _build_workbook(
        [
            ["2026年11月头孢车间生产计划"],
            ["车间", "生产步骤", "批量", _serial(d1), _serial(d2)],
            [auto_code, new_step, "100Kg/批", 200, 100],
            [workshop["code"], step["name"], "250Kg/批", 500, 250],
        ]
    )
    preview = await _preview(auth_client, plan["id"], content)
    assert preview["issues"] == []
    assert preview["new_rows"] == 2
    assert preview["new_workshops"] == [f"{auto_code}（{auto_code}车间）"]
    assert preview["new_steps"] == [new_step]
    assert len(preview["new_batch_sizes"]) == 2
    assert any(f"{workshop['code']} · {step['name']} · 250Kg/批" in label for label in preview["new_batch_sizes"])

    result = await _commit(auth_client, plan["id"], content, replace=False)
    assert result["created_workshops"] == 1
    assert result["created_products"] == 1
    assert result["created_steps"] == 1
    assert result["created_batch_sizes"] == 2
    assert result["created_lines"] == 2
    assert result["written_cells"] == 4

    matrix = await _matrix(auth_client, plan["id"])
    assert len(matrix["lines"]) == 2
    by_step = {line["step_name"]: line for line in matrix["lines"]}
    assert by_step[new_step]["workshop_code"] == auto_code
    assert by_step[new_step]["batch_size_kg"] == "100.00"
    assert by_step[step["name"]]["workshop_code"] == workshop["code"]
    assert by_step[step["name"]]["batch_size_kg"] == "250.00"
    new_line = by_step[new_step]
    cells = {cell["plan_date"]: cell["batch_count"] for cell in new_line["cells"]}
    assert cells["2026-11-01"] == 2
    assert cells["2026-11-02"] == 1


async def test_import_skips_non_integer_cell(auth_client: AsyncClient) -> None:
    product = await _create_product(auth_client)
    workshop = await _create_workshop(auth_client, block="non_cephalosporin")
    step = await _create_step(auth_client, product["id"])
    await _create_batch_size(auth_client, workshop["id"], step["id"], batch_size_kg="365.00")
    plan = await _create_plan(auth_client, start=date(2026, 11, 1), end=date(2026, 11, 30))

    d1 = date(2026, 11, 1)
    content = _build_workbook(
        [
            ["11月非头孢车间生产计划"],
            ["车间", "生产步骤", "批量", _serial(d1)],
            [workshop["code"], step["name"], "365Kg/批", 400],
        ]
    )
    preview = await _preview(auth_client, plan["id"], content)
    assert preview["cell_count"] == 0
    assert any("整除" in issue["message"] for issue in preview["issues"])


async def test_xls_import_inspect_and_preview(auth_client: AsyncClient) -> None:
    content = (FIXTURES / "production_plan_sample.xls").read_bytes()
    resp = await auth_client.post(
        f"{PREFIX}/plans/import/inspect",
        files={"file": ("2026年11月生产计划.xls", content, XLS_MIME)},
    )
    assert resp.status_code == 200, resp.text
    inspect = resp.json()["data"]
    assert inspect["plan_month"] == "2026-11"
    assert inspect["period_start"] == "2026-10-28"
    assert inspect["period_end"] == "2026-11-27"
    assert inspect["period_type"] == "rolling_window"
    assert inspect["cell_count"] == 2
    assert inspect["issues"] == []

    plan = await _create_plan(auth_client, start=date(2026, 10, 28), end=date(2026, 11, 27))
    preview = await _preview(auth_client, plan["id"], content, filename="production_plan_sample.xls")
    assert preview["issues"] == []
    assert preview["cell_count"] == 2
    assert preview["new_rows"] == 1
