"""内网 Excel 请验表读写适配器（非覆盖式写入）。

核心约束：
- 只写入配置映射列，前置列、公式列与样式一律不动；
- 目标文件被 Excel 打开（存在 ``~$`` 锁文件或写入报占用）时给出中文可读错误，绝不强写；
- 写前备份原文件，写临时文件 → 回读校验 → 原子替换；
- 路径、工作表、列映射全部来自 ``inbound_config.ExcelConfig``，不含硬编码。

存储后端：``local``（本地挂载/SMB 挂载点，默认）与 ``smb``（直连 SMB，
需环境安装 ``smbclient``，未安装时明确报错而不是静默降级）。
"""

from __future__ import annotations

import io
import logging
import os
import tempfile
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, Protocol

from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string

from app.core.exceptions import AppException

logger = logging.getLogger(__name__)

MODULE = "warehouse"
BACKUP_DIR_NAME = "warehouse-excel-backups"


class ExcelWriteError(AppException):
    """请验表写入失败（面向业务人员的可读错误）。"""

    def __init__(self, message: str, *, status_code: int = 400) -> None:
        super().__init__(status_code=status_code, message=message)


@dataclass(frozen=True)
class ExcelWriteResult:
    """写入结果。"""

    row_number: int
    updated_fields: list[str] = field(default_factory=list)
    skipped_fields: list[str] = field(default_factory=list)
    backup_path: str | None = None
    location: str = ""


class ExcelStore(Protocol):
    """请验表存储后端。"""

    def describe(self) -> str: ...

    def exists(self) -> bool: ...

    def read_bytes(self) -> bytes: ...

    def write_bytes(self, data: bytes) -> None: ...


def _lock_file_path(path: str) -> str:
    directory, name = os.path.split(path)
    return os.path.join(directory, f"~${name}")


class LocalMountExcelStore:
    """本地挂载或已挂载的 SMB 共享目录。"""

    def __init__(self, path: str) -> None:
        self.path = path

    def describe(self) -> str:
        return self.path

    def exists(self) -> bool:
        return bool(self.path) and os.path.isfile(self.path)

    def _check_lock(self) -> None:
        lock_path = _lock_file_path(self.path)
        if os.path.exists(lock_path):
            raise ExcelWriteError("请验表正被他人打开，请关闭后重试", status_code=409)

    def read_bytes(self) -> bytes:
        if not self.exists():
            raise ExcelWriteError("请验表不存在，请检查共享盘路径配置")
        try:
            with open(self.path, "rb") as handle:
                return bytes(handle.read())
        except PermissionError as exc:
            raise ExcelWriteError("请验表正被他人打开，请关闭后重试", status_code=409) from exc
        except OSError as exc:
            logger.exception("excel read failed")
            raise ExcelWriteError("请验表读取失败，请检查共享盘连接") from exc

    def write_bytes(self, data: bytes) -> None:
        self._check_lock()
        directory = os.path.dirname(self.path) or "."
        try:
            fd, temp_path = tempfile.mkstemp(prefix=".warehouse-", suffix=".xlsx", dir=directory)
            with os.fdopen(fd, "wb") as handle:
                handle.write(data)
            os.replace(temp_path, self.path)
        except PermissionError as exc:
            raise ExcelWriteError("请验表正被他人打开，请关闭后重试", status_code=409) from exc
        except OSError as exc:
            logger.exception("excel write failed")
            raise ExcelWriteError("请验表写入失败，请检查共享盘连接与文件权限") from exc


class SmbExcelStore:
    """直连 SMB 共享（依赖可选的 ``smbclient`` 包）。"""

    def __init__(self, path: str) -> None:
        self.path = path

    def describe(self) -> str:
        return self.path

    @staticmethod
    def _smbclient() -> Any:
        try:
            import smbclient  # type: ignore[import-not-found]
        except ImportError as exc:
            raise ExcelWriteError(
                "SMB 直连模式不可用：运行环境未安装 smbclient，请改用本地挂载模式",
                status_code=500,
            ) from exc
        return smbclient

    def exists(self) -> bool:
        client = self._smbclient()
        try:
            return bool(client.path.exists(self.path))
        except Exception as exc:  # noqa: BLE001 - SMB 异常类型不稳定
            logger.exception("smb path check failed")
            raise ExcelWriteError("共享盘连接失败，请检查网络与账号配置") from exc

    def read_bytes(self) -> bytes:
        client = self._smbclient()
        try:
            with client.open_file(self.path, mode="rb") as handle:
                return bytes(handle.read())
        except PermissionError as exc:
            raise ExcelWriteError("请验表正被他人打开，请关闭后重试", status_code=409) from exc
        except Exception as exc:  # noqa: BLE001
            logger.exception("smb read failed")
            raise ExcelWriteError("请验表读取失败，请检查共享盘连接与账号权限") from exc

    def write_bytes(self, data: bytes) -> None:
        client = self._smbclient()
        try:
            if client.path.exists(_lock_file_path(self.path)):
                raise ExcelWriteError("请验表正被他人打开，请关闭后重试", status_code=409)
            temp_path = f"{self.path}.tmp-{os.getpid()}"
            with client.open_file(temp_path, mode="wb") as handle:
                handle.write(data)
            try:
                client.replace(temp_path, self.path)
            except AttributeError:  # 旧版 smbclient 无 replace
                client.rename(temp_path, self.path)
        except ExcelWriteError:
            raise
        except PermissionError as exc:
            raise ExcelWriteError("请验表正被他人打开，请关闭后重试", status_code=409) from exc
        except Exception as exc:  # noqa: BLE001
            logger.exception("smb write failed")
            raise ExcelWriteError("请验表写入失败，请检查共享盘连接与账号权限") from exc
        finally:
            try:
                if "temp_path" in locals() and client.path.exists(temp_path):
                    client.remove(temp_path)
            except Exception:  # noqa: BLE001 - 清理失败不影响主流程
                logger.debug("smb temp cleanup failed", exc_info=True)


def build_excel_store(config: Any) -> ExcelStore:
    """按配置构造存储后端。"""
    from app.modules.warehouse.inbound_config import EXCEL_BACKEND_SMB

    if not config.path:
        raise ExcelWriteError("请验表路径未配置，请联系仓储管理员在模块配置中填写")
    if config.backend == EXCEL_BACKEND_SMB:
        return SmbExcelStore(config.path)
    return LocalMountExcelStore(config.path)


def _cell_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d")
    if isinstance(value, date):
        return value.isoformat()
    return str(value).strip()


def _to_cell_value(value: Any) -> Any:
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, datetime | date):
        return value
    if isinstance(value, bool | int | float | str):
        return value
    return str(value)


def _load_workbook(data: bytes, *, read_only: bool, data_only: bool) -> Any:
    try:
        return load_workbook(io.BytesIO(data), read_only=read_only, data_only=data_only)
    except Exception as exc:  # noqa: BLE001 - 损坏文件统一转业务错误
        logger.exception("excel load failed")
        raise ExcelWriteError("请验表文件已损坏或格式不受支持，请联系管理员") from exc


def _resolve_sheet(workbook: Any, sheet_name: str) -> Any:
    if sheet_name and sheet_name in workbook.sheetnames:
        return workbook[sheet_name]
    if sheet_name:
        logger.warning("configured sheet missing, fallback to active sheet", extra={"biz_module": MODULE})
    return workbook.active


def _row_is_empty(worksheet: Any, columns: list[str], row: int) -> bool:
    return all(not _cell_text(worksheet[f"{column}{row}"].value) for column in columns)


def _find_target_row(
    worksheet: Any,
    *,
    config: Any,
    columns: list[str],
    row_key_column: str,
    row_key_value: str | None,
) -> int:
    max_row = max(int(worksheet.max_row or 0), int(config.row_start))
    if row_key_column and row_key_value:
        for row in range(config.row_start, max_row + 1):
            if _cell_text(worksheet[f"{row_key_column}{row}"].value) == row_key_value.strip():
                return row
    for row in range(config.row_start, max_row + 1):
        if _row_is_empty(worksheet, columns, row):
            return row
    return max_row + 1


def _backup(original: bytes, config: Any) -> str | None:
    """写前备份；备份目录不可用时退回系统临时目录。"""
    file_name = os.path.basename(config.path) or "请验表.xlsx"
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    target_dir = config.backup_dir
    if not target_dir:
        target_dir = os.path.join(tempfile.gettempdir(), BACKUP_DIR_NAME)
    try:
        Path(target_dir).mkdir(parents=True, exist_ok=True)
        backup_path = os.path.join(target_dir, f"{stamp}-{file_name}")
        with open(backup_path, "wb") as handle:
            handle.write(original)
        return backup_path
    except OSError:
        logger.warning("excel backup failed, continue writing", extra={"biz_module": MODULE}, exc_info=True)
        return None


def write_confirmed_values(
    config: Any,
    values: dict[str, Any],
    *,
    row_key_value: str | None = None,
) -> ExcelWriteResult:
    """把校对后的字段写入请验表映射列（非覆盖式）。"""
    writable = {key: value for key, value in values.items() if value not in (None, "")}
    if not writable:
        raise ExcelWriteError("没有可写入请验表的字段，请先完成人工校对")

    mapped_columns = [column for column in (config.column_letter(field) for field in writable) if column]
    if not mapped_columns:
        raise ExcelWriteError("请验表列映射未配置，请联系仓储管理员在模块配置中填写")

    store = build_excel_store(config)
    original = store.read_bytes()
    workbook = _load_workbook(original, read_only=False, data_only=False)
    try:
        worksheet = _resolve_sheet(workbook, config.sheet_name)
        columns = [
            column
            for column in (config.column_letter(field) for field in writable)
            if column and not config.protected(column)
        ]
        if not columns:
            raise ExcelWriteError("目标列均为受保护列，拒绝写入")

        row = _find_target_row(
            worksheet,
            config=config,
            columns=columns,
            row_key_column=config.row_key_column,
            row_key_value=row_key_value,
        )

        updated: list[str] = []
        skipped: list[str] = []
        for business_field, value in writable.items():
            column = config.column_letter(business_field)
            if not column or config.protected(column):
                skipped.append(business_field)
                continue
            worksheet[f"{column}{row}"].value = _to_cell_value(value)
            updated.append(business_field)

        if not updated:
            raise ExcelWriteError("目标列均为受保护列，拒绝写入")

        buffer = io.BytesIO()
        workbook.save(buffer)
    finally:
        workbook.close()

    payload = buffer.getvalue()
    _verify_payload(payload, config=config, row=row, values=writable)
    backup_path = _backup(original, config)
    store.write_bytes(payload)

    logger.info(
        "excel row written",
        extra={"biz_module": MODULE, "row": row, "field_count": len(updated), "location": store.describe()},
    )
    return ExcelWriteResult(
        row_number=row,
        updated_fields=updated,
        skipped_fields=skipped,
        backup_path=backup_path,
        location=store.describe(),
    )


def _verify_payload(payload: bytes, *, config: Any, row: int, values: dict[str, Any]) -> None:
    """回读校验：工作表存在且目标单元格值与预期一致。"""
    workbook = _load_workbook(payload, read_only=False, data_only=True)
    try:
        worksheet = _resolve_sheet(workbook, config.sheet_name)
        for business_field, value in values.items():
            column = config.column_letter(business_field)
            if not column or config.protected(column):
                continue
            actual = _cell_text(worksheet[f"{column}{row}"].value)
            expected = _cell_text(_to_cell_value(value))
            if expected and actual != expected:
                raise ExcelWriteError("请验表写入校验失败，文件未被修改，请重试")
    finally:
        workbook.close()


def read_rows(config: Any, *, row_key_column: str | None = None) -> list[dict[str, Any]]:
    """读取请验表数据行，返回业务字段映射后的字典列表。"""
    store = build_excel_store(config)
    data = store.read_bytes()
    workbook = _load_workbook(data, read_only=True, data_only=True)
    try:
        worksheet = _resolve_sheet(workbook, config.sheet_name)
        field_indexes: dict[str, int] = {}
        key_index: int | None = None
        for business_field in config.column_mapping:
            column = config.column_letter(business_field)
            if column:
                field_indexes[business_field] = column_index_from_string(column)
        resolved_key_column = row_key_column or config.row_key_column
        if resolved_key_column:
            key_index = column_index_from_string(resolved_key_column)

        rows: list[dict[str, Any]] = []
        max_index = max([*field_indexes.values(), key_index or 0], default=0)
        if max_index <= 0:
            return rows

        row_number = config.row_start - 1
        for values_row in worksheet.iter_rows(min_row=config.row_start, max_col=max_index, values_only=True):
            row_number += 1
            item: dict[str, Any] = {"row_number": row_number}
            for business_field in config.column_mapping:
                index = field_indexes.get(business_field)
                item[business_field] = values_row[index - 1] if index and index <= len(values_row) else None
            if all(item.get(field) in (None, "") for field in config.column_mapping):
                continue
            if key_index is not None and key_index <= len(values_row):
                item["row_key"] = _cell_text(values_row[key_index - 1])
            rows.append(item)
        return rows
    finally:
        workbook.close()


def parse_excel_date(value: Any) -> date | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value).strip().replace("/", "-").replace(".", "-")
    for fmt in ("%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%Y%m%d"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None
