"""法规清单导入的解析与校验测试（纯函数，不碰数据库）。"""

from __future__ import annotations

import json

import pytest

from app.core.exceptions import AppException
from app.modules.research.safety_assessment.service import regulatory


# ---------------------------------------------------------------- CAS 归一化
def test_normalize_cas_accepts_plain() -> None:
    assert regulatory.normalize_cas("67-56-1") == "67-56-1"


def test_normalize_cas_handles_fullwidth_and_spaces() -> None:
    """名录里常见全角横线与全角数字（1031－47－6）。"""
    assert regulatory.normalize_cas("1031－47－6") == "1031-47-6"
    assert regulatory.normalize_cas(" 67 - 56 - 1 ") == "67-56-1"


def test_normalize_cas_rejects_bad_checksum() -> None:
    """日期长得像 CAS（2026-10-2），必须靠校验位挡掉。"""
    assert regulatory.normalize_cas("2026-10-2") is None
    assert regulatory.normalize_cas("1234-56-7") is None


def test_normalize_cas_rejects_empty_and_text() -> None:
    assert regulatory.normalize_cas("") is None
    assert regulatory.normalize_cas("甲醇") is None


# ---------------------------------------------------------------- CSV 解析
def test_parse_csv_maps_columns_by_header() -> None:
    content = "CAS号,物质名称,类别,限值\n67-56-1,甲醇,第三类,-".encode()
    rows = regulatory.parse_csv(content)

    assert len(rows) == 1
    assert rows[0].row_no == 2
    assert rows[0].cas == "67-56-1"
    assert rows[0].name == "甲醇"
    assert rows[0].category == "第三类"


def test_parse_csv_supports_english_header() -> None:
    content = b"CAS,Name,Category\n7732-18-5,Water,-\n"
    rows = regulatory.parse_csv(content)

    assert rows[0].name == "Water"


def test_parse_csv_requires_header() -> None:
    with pytest.raises(AppException):
        regulatory.parse_csv(b"foo,bar\n1,2\n")


def test_parse_csv_skips_blank_lines() -> None:
    content = "CAS号,物质名称\n67-56-1,甲醇\n,\n7732-18-5,水\n".encode()
    rows = regulatory.parse_csv(content)

    assert len(rows) == 2


# ---------------------------------------------------------------- JSON 解析
def test_parse_json_accepts_entries_object() -> None:
    payload = {
        "name": "测试清单",
        "entries": [
            {"cas_number": "67-56-1", "name": "甲醇", "category": "甲类", "limit_value": "0.1"},
        ],
    }
    rows = regulatory.parse_json(json.dumps(payload).encode())

    assert rows[0].cas == "67-56-1"
    assert rows[0].limit == "0.1"


def test_parse_json_accepts_bare_array() -> None:
    payload = [{"cas": "7732-18-5", "chinese_name": "水"}]
    rows = regulatory.parse_json(json.dumps(payload).encode())

    assert rows[0].name == "水"


def test_parse_json_rejects_bad_json() -> None:
    with pytest.raises(AppException):
        regulatory.parse_json(b"{not json")


def test_parse_upload_rejects_pdf() -> None:
    """PDF 先另存为 Excel：原系统那套正则解析表格名录并不可靠。"""
    with pytest.raises(AppException):
        regulatory.parse_upload(b"%PDF", "名录.pdf")


# ---------------------------------------------------------------- 行校验
def _row(row_no: int, cas: str, name: str = "某物质") -> regulatory.RawRow:
    return regulatory.RawRow(row_no=row_no, cas=cas, name=name)


def test_validate_rows_reports_bad_cas_with_row_number() -> None:
    valid, skipped = regulatory.validate_rows([_row(2, "67-56-1"), _row(3, "1234-56-7")])

    assert len(valid) == 1
    assert skipped[0]["row"] == 3
    assert "校验位" in skipped[0]["reason"]


def test_validate_rows_rejects_missing_name() -> None:
    valid, skipped = regulatory.validate_rows([_row(2, "67-56-1", name="")])

    assert valid == []
    assert "缺少物质名称" in skipped[0]["reason"]


def test_validate_rows_dedupes_same_cas() -> None:
    valid, skipped = regulatory.validate_rows([_row(2, "67-56-1"), _row(4, "67-56-1")])

    assert len(valid) == 1
    assert skipped[0]["row"] == 4
    assert "重复" in skipped[0]["reason"]


def test_validate_rows_normalizes_cas() -> None:
    valid, _ = regulatory.validate_rows([_row(2, "1031－47－6")])

    assert valid[0].cas == "1031-47-6"


def test_validate_rows_rejects_too_many_rows() -> None:
    rows = [_row(index, "67-56-1") for index in range(regulatory.MAX_ROWS + 1)]

    with pytest.raises(AppException):
        regulatory.validate_rows(rows)
