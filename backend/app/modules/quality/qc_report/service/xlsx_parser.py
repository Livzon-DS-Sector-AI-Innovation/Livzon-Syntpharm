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
from datetime import date, datetime

import openpyxl
from openpyxl.utils import get_column_letter
from openpyxl.workbook.workbook import Workbook
from openpyxl.worksheet.worksheet import Worksheet

from app.modules.quality.qc_report.constants import RESULT_TABLE_SKIP_COLUMN_HEADERS
from app.modules.quality.qc_report.service.sub_label_rules import fallback_sub_label

logger = logging.getLogger(__name__)

# A 列出现这些内容说明不是数据行
# 结果表里的说明行/表头行：批号列出现这些字样说明这一行不是批次数据
_MARKER_KEYWORDS = (
    "法定标准",
    "企业内控",
    "考核标准",
    "年版",
    "药典",
    "标准依据",
    "结果项",
    "检验项目",
    "项目名称",
    "贮存期限",
    "取样日期",
    "报告日期",
)


def _looks_like_batch_no(value: str) -> bool:
    """批号应是一串紧凑的字母数字；带空白、换行或过长说明是说明行而不是批次。"""
    compact = value.strip()
    if not compact or len(compact) > 40:
        return False
    if any(ch.isspace() for ch in compact):
        return False
    return True


_BATCH_COLUMN_CANDIDATES = ("批号", "batch_no", "批 号", "lot_no")

# 生产日期列候选：命中后该列不建参数、不参与列位置匹配，只写入 qc_batches
_DATE_COLUMN_CANDIDATES = (
    "生产日期",
    "制造日期",
    "生产时间",
    "productiondate",
    "mfdate",
    "mfg.date",
    "mfgdate",
    "mfg",
    "mfd",
    "manufacture",
)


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
    production_date: date | None = None  # 生产日期（仅 CPV 使用，台账不展示）


@dataclass
class ParsedSheet:
    headers: list[ColumnHeader]
    rows: list[ParsedBatchRow]
    sheet_title: str
    batch_column: int
    data_start_row: int
    # 生产日期可能有多列（每个项目组各带一个同名表头），必须全部排除，
    # 否则除第一列外都会被当成检验项目建出来，报表上出现一串同名列。
    production_date_columns: list[int] = field(default_factory=list)
    # 结果表自带的信息列（来源、收样日期等），不建项目但值仍保留在行数据里
    skipped_columns: list[int] = field(default_factory=list)

    @property
    def production_date_column(self) -> int | None:
        """第一个生产日期列，供需要单值的调用方使用。"""
        return self.production_date_columns[0] if self.production_date_columns else None

    @property
    def data_columns(self) -> list[ColumnHeader]:
        """参与「按列位置对应项目」的列：剔除批号列、生产日期列与默认忽略列。"""
        excluded = {self.batch_column, *self.production_date_columns, *self.skipped_columns}
        return [header for header in self.headers if header.index not in excluded]


def data_columns(sheet: ParsedSheet) -> list[ColumnHeader]:
    """返回参与项目匹配的列（剔除批号列与生产日期列）。

    导入按列位置对应项目且会校验列数，生产日期列必须先从列集合中剔除，
    否则整表列数对不上会被拒绝，或数据整体错位。
    """
    return sheet.data_columns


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


def _build_headers(ws: Worksheet) -> list[ColumnHeader]:
    """构建每列的表头。

    列名一律取 Excel 表头原文，不自造 `-2`、`（AC列）` 这类后缀：

    - 第 1 行有值：用它，`group_start` = 自身列号
    - 落在第 1 行合并区：沿用合并区首列的表头名，`group_start` = 合并区首列，
      续列从第 5 行读子列名（毛 / 点 / 备注）
    - 表头为空且不在合并区：沿用上一列表头名（Excel 里是视觉延续），
      `group_start` = 自身列号，因此**不会被并进上一组**（如不溶性微粒的 AB / AC）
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
    for col in range(1, ws.max_column + 1):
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


def _locate_date_columns(headers: list[ColumnHeader], batch_column: int) -> list[int]:
    """返回所有生产日期列的列号；找不到返回空列表（不阻塞导入）。

    表头写法不固定（`生产日期`、`生产日期/Mfg. Date`、`Mfg Date` 等），用包含匹配。
    一张表里同名日期列可能出现多次，所以必须返回全部，不能命中一个就返回。
    """
    found: list[int] = []
    for header in headers:
        if header.index == batch_column:
            continue
        compact = header.name.replace(" ", "").replace("（", "(").replace("）", ")").lower()
        for candidate in _DATE_COLUMN_CANDIDATES:
            key = candidate.replace(" ", "").lower()
            if key and key in compact:
                found.append(header.index)
                break
    return found


def _locate_skip_columns(headers: list[ColumnHeader], batch_column: int) -> list[int]:
    """返回默认不建项目的列（来源、收样日期等结果表自带信息列）。"""
    found: list[int] = []
    for header in headers:
        if header.index == batch_column:
            continue
        compact = header.name.replace(" ", "").replace("（", "(").replace("）", ")").lower()
        for candidate in RESULT_TABLE_SKIP_COLUMN_HEADERS:
            if candidate.replace(" ", "").lower() in compact:
                found.append(header.index)
                break
    return found


def _parse_date(value: object) -> date | None:
    """把单元格解析成日期；无法解析返回 None。"""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value).strip()
    if not text:
        return None
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%Y%m%d", "%Y.%m.%d", "%Y年%m月%d日"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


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


def parse_result_xlsx(content: bytes) -> ParsedSheet:
    """解析检验结果表。"""
    load_started = time.perf_counter()
    workbook, ws = _load_first_sheet(content)
    load_ms = int((time.perf_counter() - load_started) * 1000)
    rows_started = time.perf_counter()
    try:
        headers = _build_headers(ws)
        batch_col = _locate_batch_column(headers)
        start_row = _locate_data_start(ws, batch_col)
        if start_row > ws.max_row:
            raise XlsxParseError("结果表里没有找到数据行（批号列全为空或只有标准行）")

        # 生产日期列：可能有多列，全部不建项目、不参与列位置匹配
        date_cols = _locate_date_columns(headers, batch_col)
        date_col_set = set(date_cols)
        # 结果表自带信息列（来源、收样日期）：同样不建项目
        skip_cols = _locate_skip_columns(headers, batch_col)

        # 每列读自己那一列的法定 / 3σ / 内控标准
        standard_rows = _locate_standard_rows(ws, start_row)
        for header in headers:
            if header.index == batch_col or header.index in date_col_set:
                continue
            if "legal" in standard_rows:
                header.legal_text = _merged_value(ws, standard_rows["legal"], header.index)
            if "sigma" in standard_rows:
                header.sigma_text = _merged_value(ws, standard_rows["sigma"], header.index)
            if "internal" in standard_rows:
                header.internal_text = _merged_value(ws, standard_rows["internal"], header.index)

        # 逐格 `ws.cell(row, col)` 是 openpyxl 里最慢的随机访问方式：数万行 × 数十列
        # 就是上百万次调用。改为按行批量取值（values_only 不构造 Cell 对象），
        # 语义与逐格读取一致，且内层循环只做元组下标访问。
        # 预先把「列号 → 行元组下标」算好，避免内层循环里反复做减法。
        target_columns = [
            (header.index, header.index - 1)
            for header in headers
            if header.index != batch_col and header.index not in date_col_set
        ]
        batch_position = batch_col - 1
        # 日期列的行内下标，取第一个用于写入批次的 production_date
        date_positions = [column - 1 for column in date_cols]
        rows: list[ParsedBatchRow] = []
        row_stream = ws.iter_rows(
            min_row=start_row,
            max_row=ws.max_row,
            min_col=1,
            max_col=ws.max_column,
            values_only=True,
        )
        for offset, row_values in enumerate(row_stream):
            width = len(row_values)
            batch_no = _stringify(row_values[batch_position]) if batch_position < width else None
            if not batch_no:
                continue
            if any(keyword in batch_no for keyword in _MARKER_KEYWORDS):
                continue
            if not _looks_like_batch_no(batch_no):
                continue
            # 日期列不写入 values（不建项目），但要从行里取出第一个日期给 CPV 用
            production_date = None
            if date_positions:
                date_position = date_positions[0]
                if date_position < width:
                    production_date = _parse_date(row_values[date_position])
            values: dict[int, str | None] = {
                column: (_stringify(row_values[position]) if position < width else None)
                for column, position in target_columns
            }
            rows.append(
                ParsedBatchRow(
                    row_number=start_row + offset,
                    batch_no=batch_no,
                    values=values,
                    production_date=production_date,
                )
            )

        if not rows:
            raise XlsxParseError("结果表里没有解析到任何批次数据")
    finally:
        workbook.close()

    logger.info(
        "qc_report result xlsx parsed",
        extra={
            "sheet": ws.title,
            "column_count": len(headers),
            "row_count": len(rows),
            "data_start_row": start_row,
            "sheet_max_row": ws.max_row,
            "standard_rows": standard_rows,
            # 分段耗时：load_ms 是整簿加载，rows_ms 是表头/标准行/数据行处理。
            # 结果表变大后先看这两个数，才知道该优化加载还是优化遍历。
            "load_ms": load_ms,
            "rows_ms": int((time.perf_counter() - rows_started) * 1000),
        },
    )
    return ParsedSheet(
        headers=headers,
        rows=rows,
        sheet_title=ws.title,
        batch_column=batch_col,
        data_start_row=start_row,
        production_date_columns=date_cols,
        skipped_columns=skip_cols,
    )


__all__ = [
    "ColumnHeader",
    "ParsedBatchRow",
    "ParsedSheet",
    "XlsxParseError",
    "data_columns",
    "parse_result_xlsx",
]
