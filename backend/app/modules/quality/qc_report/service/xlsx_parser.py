"""检验结果表 xlsx 解析。

样本结构：单 sheet，A 列批号，第 1 行表头，第 3/4/5 行分别是
**法定标准 / 3σ 标准 / 企业内控标准**，第 7 行起为数据。

每列读它**自己那一列**的标准（而不是按项目名去别处找），
这是「溶液颜色」色系列能拿到「黄色、黄绿色或橙黄色」、
色号列拿到「≤Y7/YG7/OY7」的原因。

合并表头（K1:L1、S1:V1、W1:Z1）按列展开：每个物理列都保留，
合并区内后续列沿用主表头名，并记录 `column_group_start` 供前端跨列渲染。

标准行同样存在合并（K4:N4），合并区内非左上角的单元格读不到值，
因此标准取值走 `_merged_value()`，合并区内各列共享左上角的值。
"""

from __future__ import annotations

import io
import logging
import re
import time
from dataclasses import dataclass, field

import openpyxl
from openpyxl.utils import get_column_letter
from openpyxl.workbook.workbook import Workbook
from openpyxl.worksheet.worksheet import Worksheet

from app.modules.quality.qc_report.service.sub_label_rules import fallback_sub_label

logger = logging.getLogger(__name__)

# A 列出现这些内容说明不是数据行
_MARKER_KEYWORDS = ("法定标准", "企业内控", "考核标准", "年版", "药典", "标准依据")

_BATCH_COLUMN_CANDIDATES = ("批号", "batch_no", "批 号", "lot_no")


class XlsxParseError(ValueError):
    """结果表结构不符合预期。"""


@dataclass
class ColumnHeader:
    """结果表的一列。"""

    index: int  # 1-based 列号
    letter: str
    name: str  # 用于展示与匹配的列名（= Excel 表头原文）
    raw_name: str | None = None  # 表头原始值
    merged_from: str | None = None  # 若来自合并表头，记录主表头名
    # 所属表头组的首列列号：合并区内取合并区首列，其余取自身列号。
    # 前端据此把同一组的相邻列画成一个跨列大表头。
    group_start: int | None = None
    # 合并组内续列的子列名（如 毛 / 点（总数≤5个）/ 备注），非续列或该格是标准文本则为空
    sub_label: str | None = None
    # 该列自己的三层标准，取本列第 3/4/5 行的原文（不是按项目名去别处找）
    legal_text: str | None = None  # 第 3 行：法定标准
    sigma_text: str | None = None  # 第 4 行：3σ 标准
    internal_text: str | None = None  # 第 5 行：企业内控标准


@dataclass
class ParsedBatchRow:
    """结果表的一行数据。"""

    row_number: int
    batch_no: str
    values: dict[int, str | None] = field(default_factory=dict)  # 列号 -> 原文


@dataclass
class ParsedSheet:
    headers: list[ColumnHeader]
    rows: list[ParsedBatchRow]
    sheet_title: str
    batch_column: int
    data_start_row: int


def _stringify(value: object) -> str | None:
    """把单元格值转成干净字符串，整数型浮点去掉 .0。"""
    if value is None:
        return None
    if isinstance(value, bool):
        return "是" if value else "否"
    if isinstance(value, float):
        if value != value:  # NaN
            return None
        if value.is_integer():
            return str(int(value))
        text = f"{value:.10f}".rstrip("0").rstrip(".")
        return text or "0"
    text = str(value).replace("\u3000", " ").strip()
    return text or None


def _load_first_sheet(content: bytes) -> tuple[Workbook, Worksheet]:
    try:
        workbook = openpyxl.load_workbook(io.BytesIO(content), data_only=True, read_only=False)
    except Exception as exc:  # openpyxl 对损坏文件抛的异常类型不统一
        raise XlsxParseError("文件不是有效的 Excel（xlsx），或文件已损坏") from exc
    if not workbook.sheetnames:
        raise XlsxParseError("Excel 里没有工作表")
    return workbook, workbook[workbook.sheetnames[0]]


_STANDARD_PREFIXES = ("≤", "≥", "＜", "＞", "<", ">", "=", "±")


def _read_sub_label(ws: Worksheet, col: int, row: int = 5) -> str | None:
    """合并组的子列名：默认取第 5 行（如 毛 / 点（总数≤5个）/ 备注）。

    组首列的第 5 行往往是标准值，真实名称写在第 6 行（如「色系」），调用方传 row=6。
    该格若是标准文本（`一致`、`/`、比较符开头、纯数字），说明是限值而不是子列名，返回 None。
    """
    value = _stringify(ws.cell(row, col).value)
    if not value:
        return None
    if value in ("/", "／", "一致") or value.startswith("一致"):
        return None
    if value.startswith(_STANDARD_PREFIXES):
        return None
    if re.fullmatch(r"[\d.\s%％]+", value):
        return None
    return value[:64]


def _header_upper_column(ws: Worksheet, probe_rows: int = 6) -> int:
    """表头区真实用到的最后一列（仅用于识别「样式列膨胀」）。

    正常表直接返回 `ws.max_column`，保持与历史行为完全一致（避免漏掉
    表头为空但有数据的列）。只有 `max_column` 明显远超表头实际宽度
    （>4 倍且 >256 列）时，才判定为纯样式列膨胀并收窄到表头宽度。
    """
    header_upper = 0
    for row_values in ws.iter_rows(min_row=1, max_row=min(probe_rows, ws.max_row), values_only=True):
        for index, value in enumerate(row_values, start=1):
            if _stringify(value) is not None:
                header_upper = max(header_upper, index)
    for merged in ws.merged_cells.ranges:
        if merged.min_row <= probe_rows:
            header_upper = max(header_upper, int(merged.max_col))

    max_column = int(ws.max_column)
    if header_upper and max_column > max(header_upper * 4, 256):
        logger.warning(
            "qc_report result xlsx has many blank styled columns: max_col=%s header_col=%s; "
            "按表头宽度收窄，避免为纯样式列建表头",
            max_column,
            header_upper,
        )
        return header_upper
    return max_column


def _build_headers(ws: Worksheet, upper_column: int | None = None) -> list[ColumnHeader]:
    """构建每列的表头。

    列名一律取 Excel 表头原文，不自造 `-2`、`（AC列）` 这类后缀：

    - 第 1 行有值：用它，`group_start` = 自身列号
    - 落在第 1 行合并区：沿用合并区首列的表头名，`group_start` = 合并区首列，
      续列从第 5 行读子列名（毛 / 点 / 备注）
    - 表头为空且不在合并区：沿用上一列表头名（Excel 里是视觉延续），
      `group_start` = 自身列号，因此**不会被并进上一组**（如不溶性微粒的 AB / AC）

    `upper_column` 为表头区真实最右列，缺省时退化为 `ws.max_column`
    （调用方应传 `_header_upper_column()` 的结果，避免样式列膨胀）。
    """
    merged_anchor: dict[int, tuple[str, int, int]] = {}
    for merged in ws.merged_cells.ranges:
        if merged.min_row != 1 or merged.max_row != 1:
            continue
        anchor_value = _stringify(ws.cell(1, merged.min_col).value) or ""
        if not anchor_value:
            continue
        for col in range(merged.min_col, merged.max_col + 1):
            merged_anchor[col] = (anchor_value, merged.min_col, col - merged.min_col)

    headers: list[ColumnHeader] = []
    last_name: str | None = None
    for col in range(1, (upper_column or ws.max_column) + 1):
        raw = _stringify(ws.cell(1, col).value)
        sub_label: str | None = None
        if raw:
            name = raw
            group_start = col
            merged_from = None
        elif col in merged_anchor:
            anchor, group_min, offset = merged_anchor[col]
            name = anchor
            group_start = group_min
            merged_from = anchor
            if offset > 0:
                sub_label = _read_sub_label(ws, col)
        elif last_name:
            name = last_name
            group_start = col
            merged_from = last_name
        else:
            name = f"{get_column_letter(col)}列"
            group_start = col
            merged_from = None
        last_name = name
        headers.append(
            ColumnHeader(
                index=col,
                letter=get_column_letter(col),
                name=name,
                raw_name=raw,
                merged_from=merged_from,
                group_start=group_start,
                sub_label=sub_label,
            )
        )

    # 合并组的每一列都要有子列名，包括组首列。
    # 以前只给续列取值，导致「溶液颜色」「可见异物初检/复检」的首格永远是空的。
    grouped: dict[int, list[ColumnHeader]] = {}
    for header in headers:
        if header.group_start is not None:
            grouped.setdefault(header.group_start, []).append(header)
    for members in grouped.values():
        if len(members) < 2:
            continue
        group_name = members[0].name
        for offset, member in enumerate(members):
            if member.sub_label:
                # Excel 第 5 行真实写了名称（毛 / 点 / 备注），不覆盖
                continue
            # 组首列读第 6 行（考核标准行），续列读第 5 行（内控行）
            source_row = 6 if offset == 0 else 5
            label = _read_sub_label(ws, member.index, source_row) or fallback_sub_label(group_name, offset)
            if label:
                member.sub_label = label[:64]

    return headers


def _locate_batch_column(headers: list[ColumnHeader]) -> int:
    for header in headers:
        compact = header.name.replace(" ", "")
        for candidate in _BATCH_COLUMN_CANDIDATES:
            if compact == candidate.replace(" ", ""):
                return header.index
    # 默认第一列
    return headers[0].index if headers else 1


def _locate_data_start(ws: Worksheet, batch_col: int) -> int:
    """跳过药典来源行与三层标准行，找到第一条数据行的行号。

    样本第 4 行 A 列有个 `3a`（补充标准标记），不能被当成批号，
    所以前 10 行额外排除过短的值。
    """
    for row in range(2, min(ws.max_row, 40) + 1):
        value = _stringify(ws.cell(row, batch_col).value)
        if not value:
            continue
        if any(keyword in value for keyword in _MARKER_KEYWORDS):
            continue
        if row <= 10 and len(value) < 4:
            continue
        return row
    return int(ws.max_row) + 1


def _merged_value(ws: Worksheet, row: int, column: int) -> str | None:
    """取单元格文本；若为空且落在合并区内，取合并区左上角的值。

    样本里 `K4:N4` 是合并单元格，3σ 的值写在 K4，
    色号列（L）要能读到它，所以合并区内各列共享左上角的值。
    """
    value = _stringify(ws.cell(row, column).value)
    if value is not None:
        return value
    for merged in ws.merged_cells.ranges:
        if merged.min_row <= row <= merged.max_row and merged.min_col <= column <= merged.max_col:
            return _stringify(ws.cell(merged.min_row, merged.min_col).value)
    return None


def _locate_standard_rows(ws: Worksheet, data_start_row: int) -> dict[str, int]:
    """按 A 列关键词定位三层标准行，不硬编码行号。

    样本里 A3=`法定标准`、A4=`3a`、A5=`企业内控`、A6=`考核标准`。
    定义为空或识别不到时该层整体留空，绝不因此阻塞导入。
    """
    found: dict[str, int] = {}
    last_row = min(data_start_row - 1, ws.max_row)
    for row in range(1, last_row + 1):
        raw = _stringify(ws.cell(row, 1).value)
        if not raw:
            continue
        text = raw.replace(" ", "").replace("\u3000", "")
        # 第 2 行是药典来源，长句里也含「企业内控标准」字样，必须先排除，
        # 否则会被误认成内控行（样本原文含「企业内控标准QS-C011014-04」）。
        if len(text) > 8 or "药典" in text or "年版" in text:
            continue
        if "考核" in text:
            # 考核标准不属于三层体系，直接跳过
            continue
        if "法定" in text:
            found.setdefault("legal", row)
        elif "内控" in text:
            found.setdefault("internal", row)
        elif "3σ" in text or re.fullmatch(r"3[σaA]?", text):
            found.setdefault("sigma", row)
    return found


def _cell_value(ws: Worksheet, row: int, column: int) -> object:
    """读取已存在单元格的值，不新建 Cell 对象。

    `ws.cell(row, col)` 会为不存在的坐标创建并注册 Cell，遍历大范围空行时
    既慢又涨内存。这里只查 openpyxl 已解析出的单元格表（`_cells`），
    读不到就返回 None —— 语义与「空格子」一致。
    """
    cells = getattr(ws, "_cells", None)
    if not isinstance(cells, dict):
        return None
    cell = cells.get((row, column))
    return cell.value if cell is not None else None


def _batch_row_numbers(ws: Worksheet, batch_col: int, start_row: int) -> list[int] | None:
    """批号列真实有值的行号（升序）。

    结果表常把整片区域套上格式，导致 `ws.max_row` 远大于真实数据行
    （例如只有 1140 行数据但 max_row 是几十万），逐行迭代会在空行上空转几十秒。
    这里直接按批号列已有单元格定位候选行，行数等于真实批次数。

    返回 None 表示拿不到 openpyxl 内部表（版本差异），调用方回退到逐行迭代。
    """
    cells = getattr(ws, "_cells", None)
    if not isinstance(cells, dict):
        return None
    return sorted(
        row
        for (row, column), cell in cells.items()
        if column == batch_col and row >= start_row and _stringify(cell.value) is not None
    )


def parse_result_xlsx(content: bytes) -> ParsedSheet:
    """解析检验结果表。"""
    load_started = time.perf_counter()
    workbook, ws = _load_first_sheet(content)
    load_ms = int((time.perf_counter() - load_started) * 1000)
    rows_started = time.perf_counter()
    # 整表单元格数：与「真实数据行 × 列数」差异悬殊时说明存在大量空白格式单元格，
    # 这是解析慢的典型原因（加载阶段要为每个单元格建对象）。
    cell_count = len(getattr(ws, "_cells", {}) or {})
    try:
        headers = _build_headers(ws, _header_upper_column(ws))
        batch_col = _locate_batch_column(headers)
        start_row = _locate_data_start(ws, batch_col)
        if start_row > ws.max_row:
            raise XlsxParseError("结果表里没有找到数据行（批号列全为空或只有标准行）")

        # 每列读自己那一列的法定 / 3σ / 内控标准
        standard_rows = _locate_standard_rows(ws, start_row)
        for header in headers:
            if header.index == batch_col:
                continue
            if "legal" in standard_rows:
                header.legal_text = _merged_value(ws, standard_rows["legal"], header.index)
            if "sigma" in standard_rows:
                header.sigma_text = _merged_value(ws, standard_rows["sigma"], header.index)
            if "internal" in standard_rows:
                header.internal_text = _merged_value(ws, standard_rows["internal"], header.index)

        target_columns = [header.index for header in headers if header.index != batch_col]
        rows: list[ParsedBatchRow] = []
        row_numbers = _batch_row_numbers(ws, batch_col, start_row)
        if row_numbers is None:
            # 回退路径：拿不到内部单元格表时，按行区间迭代（行为与改造前一致）
            row_stream = ws.iter_rows(
                min_row=start_row,
                max_row=ws.max_row,
                min_col=1,
                max_col=ws.max_column,
                values_only=True,
            )
            batch_position = batch_col - 1
            for offset, row_values in enumerate(row_stream):
                width = len(row_values)
                batch_no = _stringify(row_values[batch_position]) if batch_position < width else None
                if not batch_no:
                    continue
                if any(keyword in batch_no for keyword in _MARKER_KEYWORDS):
                    continue
                values: dict[int, str | None] = {
                    column: (_stringify(row_values[column - 1]) if column - 1 < width else None)
                    for column in target_columns
                }
                rows.append(ParsedBatchRow(row_number=start_row + offset, batch_no=batch_no, values=values))
        else:
            # 只遍历批号列真实有值的行：空白行原本就会被跳过，结果集不变
            for row_number in row_numbers:
                batch_no = _stringify(_cell_value(ws, row_number, batch_col))
                if not batch_no:
                    continue
                if any(keyword in batch_no for keyword in _MARKER_KEYWORDS):
                    continue
                values = {column: _stringify(_cell_value(ws, row_number, column)) for column in target_columns}
                rows.append(ParsedBatchRow(row_number=row_number, batch_no=batch_no, values=values))

        if not rows:
            raise XlsxParseError("结果表里没有解析到任何批次数据")
    finally:
        workbook.close()

    rows_ms = int((time.perf_counter() - rows_started) * 1000)
    # 关键观测值放进消息正文：开发环境 ConsoleFormatter 不打印 extra 字段
    logger.info(
        "qc_report result xlsx parsed sheet=%s max_row=%s max_col=%s cells=%s "
        "data_start_row=%s rows=%s cols=%s load_ms=%s rows_ms=%s",
        ws.title,
        ws.max_row,
        ws.max_column,
        cell_count,
        start_row,
        len(rows),
        len(headers),
        load_ms,
        rows_ms,
    )
    # 膨胀检测：单元格数远超真实数据规模，说明整片空白区域被套了格式
    if cell_count > 10 * max(len(rows), 1) * max(len(headers), 1) and cell_count > 50000:
        logger.warning(
            "qc_report result xlsx has many blank styled cells: cells=%s rows=%s cols=%s max_row=%s load_ms=%s; "
            "整片空白格式会显著拖慢解析，建议清理结果表的多余格式或仅保留数据区域",
            cell_count,
            len(rows),
            len(headers),
            ws.max_row,
            load_ms,
        )
    return ParsedSheet(
        headers=headers,
        rows=rows,
        sheet_title=ws.title,
        batch_column=batch_col,
        data_start_row=start_row,
    )


__all__ = [
    "ColumnHeader",
    "ParsedBatchRow",
    "ParsedSheet",
    "XlsxParseError",
    "parse_result_xlsx",
]
