"""QC 报表结果表解析测试。

重点锁定两类行为：
1. 合并表头、三层标准行、批号列定位、逐列取值的语义；
2. 「空白样式单元格撑大 max_row」的膨胀表仍能快速、正确地解析（含回退路径）。
"""

from __future__ import annotations

import io
import time

import pytest
from openpyxl import Workbook
from openpyxl.styles import Font

from app.modules.quality.qc_report.service import xlsx_parser
from app.modules.quality.qc_report.service.xlsx_parser import parse_result_xlsx


def _build_workbook() -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "检验结果"

    sheet["A1"] = "批号"
    sheet["B1"] = "性状"
    sheet["D1"] = "含量"
    # 合并表头：B1:C1，C1 应沿用「性状」并共享 group_start
    sheet.merge_cells("B1:C1")

    sheet["A2"] = "检验依据：中国药典2020年版"
    sheet["A3"] = "法定标准"
    sheet["B3"] = "符合规定"
    sheet["A4"] = "3a"
    sheet["B4"] = "≥98.0"
    sheet["A5"] = "企业内控"
    sheet["B5"] = "≥99.0"
    sheet["A6"] = "考核标准"

    rows = [
        ["B001", "符合规定", None, 98.5],
        ["B002", "符合规定", None, 99.1],
        ["B003", "不符合规定", None, 97.2],
    ]
    for offset, values in enumerate(rows):
        for column, value in enumerate(values, start=1):
            sheet.cell(row=7 + offset, column=column, value=value)

    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def test_parse_result_xlsx_reads_headers_standards_and_rows() -> None:
    sheet = parse_result_xlsx(_build_workbook())

    assert sheet.sheet_title == "检验结果"
    assert sheet.batch_column == 1
    assert sheet.data_start_row == 7
    assert len(sheet.rows) == 3
    assert [row.batch_no for row in sheet.rows] == ["B001", "B002", "B003"]

    headers = {header.index: header for header in sheet.headers}
    assert headers[1].name == "批号"
    # 合并表头：续列沿用主表头名，并共享 group_start
    assert headers[2].name == "性状"
    assert headers[2].group_start == 2
    assert headers[3].name == "性状"
    assert headers[3].group_start == 2
    assert headers[3].merged_from == "性状"
    assert headers[4].name == "含量"

    # 三层标准取各自列的标准行
    assert headers[2].legal_text == "符合规定"
    assert headers[2].sigma_text == "≥98.0"
    assert headers[2].internal_text == "≥99.0"
    # 该列在标准行没有值且不在合并区，保持空
    assert headers[4].legal_text is None

    # 逐列取值：空单元格为 None，数值保持原样字符串
    assert sheet.rows[0].values[2] == "符合规定"
    assert sheet.rows[0].values[3] is None
    assert sheet.rows[0].values[4] == "98.5"


def _build_inflated_workbook(last_row: int = 2000) -> bytes:
    """数据只有 2 行，但空白单元格带样式，把 max_row 撑到 last_row。"""
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "检验结果"
    sheet["A1"] = "批号"
    sheet["B1"] = "性状"
    sheet["A2"] = "检验依据：中国药典2020年版"
    sheet["A3"] = "法定标准"
    sheet["B3"] = "符合规定"
    sheet["A4"] = "3a"
    sheet["A5"] = "企业内控"
    sheet["A6"] = "考核标准"
    for offset, values in enumerate([["B001", "符合规定"], ["B002", "符合规定"]]):
        for column, value in enumerate(values, start=1):
            sheet.cell(row=7 + offset, column=column, value=value)
    # 仅设置样式（无值）的空白单元格会被写进 xlsx，从而撑大 max_row
    for row in range(10, last_row + 1):
        for column in range(1, 4):
            sheet.cell(row=row, column=column).font = Font(bold=True)

    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def test_parse_result_xlsx_tolerates_blank_styled_cells() -> None:
    """空白样式单元格会让 max_row 远大于数据行，解析结果与耗时都不应受影响。"""
    content = _build_inflated_workbook()
    started = time.perf_counter()
    sheet = parse_result_xlsx(content)
    elapsed = time.perf_counter() - started

    assert [row.batch_no for row in sheet.rows] == ["B001", "B002"]
    assert sheet.rows[0].values[2] == "符合规定"
    # 软护栏：只遍历真实批号行，不应该再按 max_row 空转（CI 机器慢也留足余量）
    assert elapsed < 5.0


def test_parse_result_xlsx_falls_back_when_cells_unavailable(monkeypatch: pytest.MonkeyPatch) -> None:
    """拿不到 openpyxl 内部单元格表时，回退到逐行迭代且结果一致。"""
    monkeypatch.setattr(xlsx_parser, "_batch_row_numbers", lambda *_args, **_kwargs: None)
    sheet = parse_result_xlsx(_build_workbook())

    assert [row.batch_no for row in sheet.rows] == ["B001", "B002", "B003"]
    assert sheet.rows[0].values[2] == "符合规定"
