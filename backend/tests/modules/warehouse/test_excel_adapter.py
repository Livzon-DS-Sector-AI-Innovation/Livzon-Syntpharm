"""内网 Excel 适配器：非覆盖写入、受保护列、占用检测与备份。"""

from __future__ import annotations

from pathlib import Path

import pytest
from openpyxl import Workbook, load_workbook

from app.modules.warehouse.excel_adapter import ExcelWriteError, read_rows, write_confirmed_values
from app.modules.warehouse.inbound_config import ExcelConfig


def _make_table(path: Path) -> None:
    workbook = Workbook()
    worksheet = workbook.active
    worksheet.title = "请验表"
    headers = ["厂内批号", "物料名称", "供应商批号", "数量", "单位", "供应商", "规格", "入库日期", "公式列"]
    for index, title in enumerate(headers, start=1):
        worksheet.cell(row=1, column=index, value=title)
    worksheet["A2"] = "KEEP-001"
    worksheet["I2"] = "=1+1"
    worksheet["I3"] = "=2+2"
    workbook.save(path)


def _config(path: Path, backup_dir: Path) -> ExcelConfig:
    return ExcelConfig(
        backend="local",
        path=str(path),
        sheet_name="请验表",
        header_row=1,
        row_start=2,
        column_mapping={
            "material_name": "B",
            "supplier_batch_no": "C",
            "quantity": "D",
            "unit": "E",
            "supplier_name": "F",
            "spec": "G",
            "inbound_date": "H",
        },
        protected_columns={"A", "I"},
        backup_dir=str(backup_dir),
        row_key_column="A",
        sync_mode="platform",
    )


def test_write_keeps_prefix_and_formula_columns(tmp_path: Path) -> None:
    table = tmp_path / "请验表.xlsx"
    _make_table(table)
    config = _config(table, tmp_path / "backup")

    result = write_confirmed_values(
        config,
        {
            "material_name": "阿莫西林",
            "supplier_batch_no": "SUP-77",
            "quantity": 120.5,
            "unit": "kg",
            "supplier_name": "华北制药",
        },
    )

    assert result.row_number == 2
    workbook = load_workbook(table)
    worksheet = workbook["请验表"]
    assert worksheet["A2"].value == "KEEP-001"
    assert worksheet["I2"].value == "=1+1"
    assert worksheet["I3"].value == "=2+2"
    assert worksheet["B2"].value == "阿莫西林"
    assert worksheet["C2"].value == "SUP-77"
    assert worksheet["D2"].value == 120.5
    workbook.close()

    backups = list((tmp_path / "backup").glob("*.xlsx"))
    assert len(backups) == 1


def test_write_with_row_key_updates_same_row(tmp_path: Path) -> None:
    table = tmp_path / "请验表.xlsx"
    _make_table(table)
    config = _config(table, tmp_path / "backup")

    first = write_confirmed_values(config, {"material_name": "葡萄糖"}, row_key_value=None)
    second = write_confirmed_values(config, {"material_name": "葡萄糖（改）"}, row_key_value="KEEP-001")

    assert first.row_number == second.row_number == 2
    workbook = load_workbook(table)
    worksheet = workbook["请验表"]
    assert worksheet["B2"].value == "葡萄糖（改）"
    assert worksheet["B3"].value is None
    workbook.close()


def test_protected_column_mapping_is_rejected(tmp_path: Path) -> None:
    table = tmp_path / "请验表.xlsx"
    _make_table(table)
    base = _config(table, tmp_path / "backup")
    config = ExcelConfig(
        backend=base.backend,
        path=base.path,
        sheet_name=base.sheet_name,
        header_row=base.header_row,
        row_start=base.row_start,
        column_mapping={"internal_batch_no": "A"},
        protected_columns={"A"},
        backup_dir=base.backup_dir,
        row_key_column="A",
        sync_mode=base.sync_mode,
    )

    with pytest.raises(ExcelWriteError) as excinfo:
        write_confirmed_values(config, {"internal_batch_no": "20261207001"})

    assert "受保护列" in str(excinfo.value.detail)


def test_excel_lock_file_returns_conflict(tmp_path: Path) -> None:
    table = tmp_path / "请验表.xlsx"
    _make_table(table)
    (tmp_path / "~$请验表.xlsx").write_bytes(b"locked")
    config = _config(table, tmp_path / "backup")

    with pytest.raises(ExcelWriteError) as excinfo:
        write_confirmed_values(config, {"material_name": "卡住"})

    assert excinfo.value.status_code == 409
    assert "正被他人打开" in str(excinfo.value.detail)


def test_read_rows_maps_configured_columns(tmp_path: Path) -> None:
    table = tmp_path / "请验表.xlsx"
    _make_table(table)
    config = _config(table, tmp_path / "backup")
    write_confirmed_values(config, {"material_name": "对乙酰氨基酚", "quantity": 10})

    rows = read_rows(config)

    assert len(rows) == 1
    assert rows[0]["row_number"] == 2
    assert rows[0]["material_name"] == "对乙酰氨基酚"
    assert rows[0]["quantity"] == 10
    assert rows[0]["row_key"] == "KEEP-001"


def test_read_rows_allowed_while_file_open(tmp_path: Path) -> None:
    """仓库人员打开请验表时，定时同步仍应能读取（锁只约束写入）。"""
    table = tmp_path / "请验表.xlsx"
    _make_table(table)
    config = _config(table, tmp_path / "backup")
    write_confirmed_values(config, {"material_name": "可读行"})
    (tmp_path / "~$请验表.xlsx").write_bytes(b"locked")

    rows = read_rows(config)

    assert rows and rows[0]["material_name"] == "可读行"
