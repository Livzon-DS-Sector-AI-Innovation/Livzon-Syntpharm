# mypy: ignore-errors
"""产量记录 Excel 导入解析测试（parse_import_file）。"""

from __future__ import annotations

import io
import uuid
from datetime import datetime

from fastapi import UploadFile
from openpyxl import Workbook
from starlette.datastructures import Headers

from app.modules.production.product.models import Product
from app.modules.production.product.output_api import parse_import_file

HEADERS = ["车间", "产品名称", "批号", "生产日期", "结束日期", "重量", "单位", "备注"]


def _build_xlsx(rows: list[list[object]]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.append(HEADERS)
    for row in rows:
        ws.append(row)
    output = io.BytesIO()
    wb.save(output)
    return output.getvalue()


def _upload(content: bytes) -> UploadFile:
    return UploadFile(
        filename="output.xlsx",
        file=io.BytesIO(content),
        headers=Headers({}),
    )


async def test_parse_formula_end_date_not_treated_as_text(db_session):
    """结束日期为公式时按 data_only 读取，不应把公式文本当日期字符串判错。"""
    content = _build_xlsx(
        [
            ["201车间", "头孢他啶盐酸盐", "TDC12611001", datetime(2026, 11, 28), "=D2+1", 161, "KG", None],
        ]
    )
    records, invalid = await parse_import_file(_upload(content), db_session)
    assert invalid == []
    assert len(records) == 1
    record = records[0]
    # 公式没有缓存值时 end_date 为空（可选字段），不影响该行有效
    assert record["batch_no"] == "TDC12611001"
    assert record["end_date"] is None
    assert record["weight"] == 161.0


async def test_parse_empty_weight_is_invalid(db_session):
    """重量为空必须判为无效行，不得按 0 导入。"""
    content = _build_xlsx(
        [
            ["201车间", "头孢他啶盐酸盐", "TDC12612088", datetime(2026, 12, 22), None, None, None, None],
        ]
    )
    records, invalid = await parse_import_file(_upload(content), db_session)
    assert records == []
    assert len(invalid) == 1
    assert invalid[0]["error"] == "重量不能为空"


async def test_parse_valid_rows(db_session):
    """正常行解析成功并带出字段。"""
    content = _build_xlsx(
        [
            [
                "201车间",
                "头孢他啶盐酸盐",
                "TDC12611001",
                datetime(2026, 11, 28),
                datetime(2026, 11, 29),
                161,
                "KG",
                None,
            ],
            ["201车间", "头孢他啶盐酸盐", "TDC12611002", datetime(2026, 11, 28), None, 162, "KG", "备注"],
        ]
    )
    records, invalid = await parse_import_file(_upload(content), db_session)
    assert invalid == []
    assert [r["batch_no"] for r in records] == ["TDC12611001", "TDC12611002"]
    assert records[0]["end_date"].isoformat() == "2026-11-29"
    assert records[1]["end_date"] is None
    assert records[1]["notes"] == "备注"


async def test_preview_import_returns_object_data(auth_client, db_session):
    """预览接口的 data 必须是对象（前端按字段读取），不能是键值对数组。"""
    suffix = uuid.uuid4().hex[:8]
    product_name = f"导入预览产品-{suffix}"
    batch_no = f"TDC{suffix}"
    db_session.add(Product(workshop="201车间", name=product_name))
    await db_session.flush()
    content = _build_xlsx(
        [
            [
                "201车间",
                product_name,
                batch_no,
                datetime(2026, 11, 28),
                datetime(2026, 11, 29),
                161,
                "KG",
                None,
            ],
        ]
    )
    resp = await auth_client.post(
        "/api/v1/production/product-output/import/preview",
        files={"file": ("output.xlsx", content, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["code"] == 200
    assert isinstance(body["data"], dict)
    assert body["data"]["total_rows"] == 1
    assert body["data"]["new_records"] == 1
    assert body["data"]["records"][0]["batch_no"] == batch_no
