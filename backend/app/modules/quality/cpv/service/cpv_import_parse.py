"""CPP 车间 Excel 表头解析。

与质量检验的 `xlsx_parser` 完全解耦：CPP 表是单行表头、没有三层标准行，
限值直接在表里（「控制下限 / 控制上限」列，或表头自带数值区间）。

解析规则：
1. 表头 NFKC 归一化、去空白；
2. 识别批号列与生产日期列（不建参数）；
3. 含「控制下限 / 控制上限」的列不建参数，作为同基名实测列的限值；
4. 其余每列一个参数，括号内文字为单价，表头自带区间解析为上下限；
5. 「最大 / 最小」保留在参数名里，但归簇时去掉，使两者共用同一组控制限。
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any

BATCH_HEADERS = ("批号", "产品批号", "batch_no", "lot_no", "batchno")
DATE_HEADERS = ("生产日期", "制造日期", "生产时间", "production_date", "mfg_date")
# 这些列是描述/判定类，不建参数，也不参与数值校验
IGNORE_KEYWORDS = ("状态", "备注", "结论", "判定", "操作", "检验人", "复核", "审核", "说明")
CONTROL_LOWER_SUFFIX = "控制下限"
CONTROL_UPPER_SUFFIX = "控制上限"

_INTERVAL_PATTERN = re.compile(r"(\d+(?:\.\d+)?)\s*[～~\-—至]\s*(\d+(?:\.\d+)?)")
_UNIT_PATTERN = re.compile(r"[（(]([^）)]*)[）)]")
_SIZE_SUFFIX = re.compile(r"(最大|最小)$")


def normalize_header(value: Any) -> str:
    """全角转半角、去空白，便于比较。"""
    if value is None:
        return ""
    text = unicodedata.normalize("NFKC", str(value))
    return re.sub(r"\s+", "", text).strip()


def _split_unit(header: str) -> tuple[str, str | None]:
    """拆出参数名与单位：`溶解温度（℃）` -> (`溶解温度`, `℃`)。

    有的车间导出工具会把单位重复拼两次（`批量(kg)(kg)`），这里循环剥离所有单位括号。
    """
    unit: str | None = None
    name = header
    while True:
        match = _UNIT_PATTERN.search(name)
        if not match:
            break
        candidate = match.group(1).strip()
        # 括号里是数字区间时不算单位（如「批量 221～260kg」）
        if not candidate or _INTERVAL_PATTERN.search(candidate) or candidate.replace(".", "").isdigit():
            break
        unit = unit or candidate
        name = (name[: match.start()] + name[match.end() :]).strip()
    if unit is None:
        return header, None
    return name or header, unit


def _parse_header_range(header: str) -> tuple[float | None, float | None]:
    """表头自带区间：`批量（kg）221～260kg` -> (221.0, 260.0)。"""
    match = _INTERVAL_PATTERN.search(header)
    if not match:
        return None, None
    return float(match.group(1)), float(match.group(2))


def _strip_range(header: str) -> str:
    match = _INTERVAL_PATTERN.search(header)
    if not match:
        return header
    return (header[: match.start()] + header[match.end() :]).strip()


@dataclass
class CppColumn:
    """CPP 表的一列。"""

    column_index: int
    raw_header: str
    kind: str  # measure / control_lower / control_upper / batch / date / ignore
    param_name: str | None = None
    group_key: str | None = None
    unit: str | None = None
    range_lower: float | None = None
    range_upper: float | None = None
    lower_limit: float | None = None
    upper_limit: float | None = None
    sample_values: list[str] = field(default_factory=list)

    @property
    def action(self) -> str:
        if self.kind == "batch":
            return "batch"
        if self.kind == "date":
            return "date"
        if self.kind in ("control_lower", "control_upper"):
            return "limit"
        return "measure"


def parse_headers(
    headers: list[str],
    sample_rows: list[tuple[Any, ...]] | None = None,
    sample_size: int = 3,
) -> list[CppColumn]:
    """解析表头为列定义列表。"""
    columns: list[CppColumn] = []
    for index, raw in enumerate(headers):
        header = normalize_header(raw)
        if not header:
            columns.append(CppColumn(column_index=index, raw_header=raw or "", kind="ignore"))
            continue

        compact = header.replace("（", "(").replace("）", ")")
        if compact in BATCH_HEADERS:
            columns.append(CppColumn(column_index=index, raw_header=raw, kind="batch"))
            continue
        if compact in DATE_HEADERS:
            columns.append(CppColumn(column_index=index, raw_header=raw, kind="date"))
            continue

        if CONTROL_LOWER_SUFFIX in header:
            base = header.split(CONTROL_LOWER_SUFFIX)[0]
            name, _unit = _split_unit(base)
            columns.append(
                CppColumn(
                    column_index=index,
                    raw_header=raw,
                    kind="control_lower",
                    group_key=_strip_size(_strip_range(name)),
                )
            )
            continue
        if CONTROL_UPPER_SUFFIX in header:
            base = header.split(CONTROL_UPPER_SUFFIX)[0]
            name, _unit = _split_unit(base)
            columns.append(
                CppColumn(
                    column_index=index,
                    raw_header=raw,
                    kind="control_upper",
                    group_key=_strip_size(_strip_range(name)),
                )
            )
            continue

        # 描述/判定类列（状态、备注等）直接忽略，不建参数
        if any(keyword in header for keyword in IGNORE_KEYWORDS):
            columns.append(CppColumn(column_index=index, raw_header=raw, kind="ignore"))
            continue
        # 样本全为非数字文本的列（如「正常」）同样忽略，避免导入时被当成数值参数报错
        if _samples_all_non_numeric(sample_rows or [], index):
            columns.append(CppColumn(column_index=index, raw_header=raw, kind="ignore"))
            continue

        range_lower, range_upper = _parse_header_range(header)
        # 先拆单位再削区间：`批量（kg）221～260kg` 先得 (批量221～260kg, kg)，削区间后再去掉尾部单位
        name, unit = _split_unit(header)
        name = _strip_range(name).strip()
        if unit and name.endswith(unit):
            name = name[: -len(unit)].strip()
        name = name or compact
        columns.append(
            CppColumn(
                column_index=index,
                raw_header=raw,
                kind="measure",
                param_name=name,
                group_key=_strip_size(name),
                unit=unit,
                range_lower=range_lower,
                range_upper=range_upper,
            )
        )

    _attach_limits(columns, sample_rows or [], sample_size)
    return columns


def _strip_size(name: str) -> str:
    return _SIZE_SUFFIX.sub("", name) or name


def _to_number(value: Any) -> float | None:
    if value is None or value == "":
        return None
    try:
        return float(str(value).replace(",", "").strip())
    except (TypeError, ValueError):
        return None


def _samples_all_non_numeric(sample_rows: list[tuple[Any, ...]], index: int) -> bool:
    """前几行样本都取不到数字时判为描述列（空列不算，避免误杀后面才有值的参数）。"""
    values = [
        row[index]
        for row in sample_rows[:5]
        if index < len(row) and row[index] not in (None, "")
    ]
    if not values:
        return False
    return all(_to_number(value) is None for value in values)


def _attach_limits(
    columns: list[CppColumn],
    sample_rows: list[tuple[Any, ...]],
    sample_size: int,
) -> None:
    """把控制限列并入同基名的实测列，并补齐样本值。"""
    limits: dict[str, dict[str, float | None]] = {}
    for column in columns:
        if column.kind not in ("control_lower", "control_upper") or not column.group_key:
            continue
        value = _first_number(sample_rows, column.column_index)
        bucket = limits.setdefault(column.group_key, {"lower": None, "upper": None})
        if column.kind == "control_lower":
            bucket["lower"] = value
        else:
            bucket["upper"] = value

    for column in columns:
        if column.kind == "measure":
            bucket = limits.get(column.group_key or "") or {}
            if column.lower_limit is None:
                column.lower_limit = bucket.get("lower") if bucket.get("lower") is not None else column.range_lower
            if column.upper_limit is None:
                column.upper_limit = bucket.get("upper") if bucket.get("upper") is not None else column.range_upper
        if column.kind in ("measure", "control_lower", "control_upper", "ignore"):
            column.sample_values = [
                str(row[column.column_index])
                for row in sample_rows[:sample_size]
                if column.column_index < len(row) and row[column.column_index] not in (None, "")
            ][:sample_size]


def _first_number(rows: list[tuple[Any, ...]], index: int) -> float | None:
    for row in rows:
        if index >= len(row) or row[index] in (None, ""):
            continue
        try:
            return float(str(row[index]).replace(",", "").strip())
        except (TypeError, ValueError):
            continue
    return None


__all__ = [
    "BATCH_HEADERS",
    "DATE_HEADERS",
    "CppColumn",
    "normalize_header",
    "parse_headers",
]
