"""CQA 明细导出：批次 × 检验项目宽表。

CQA 数据不在 cpv_parameters/cpv_batches 里，而是实时取自质量检验台账，
所以这里走 `qc_report.public_api` 的跨模块契约，不复用 CPP 的 `export_wide_xlsx`。
"""

from __future__ import annotations

import asyncio
import io
import logging
import uuid
from collections.abc import Sequence
from datetime import date, datetime

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException, NotFoundException
from app.modules.quality.cpv.models.cpv_product import CpvProduct
from app.modules.quality.cpv.service.cpv_cqa import _resolve_standard
from app.modules.quality.qc_report import public_api as qc_api

logger = logging.getLogger(__name__)

MAX_EXPORT_ROWS = 50000
HEADER_FILL = PatternFill("solid", fgColor="EFEDFA")


async def export_cqa_xlsx(
    db: AsyncSession,
    cpv_product_id: uuid.UUID,
    cqa_name: str | None = None,
    standard_id: uuid.UUID | None = None,
    batch_from: str | None = None,
    batch_to: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> tuple[bytes, str]:
    """导出 CQA 明细，返回 (文件内容, 文件名)。

    cqa_name 为空时导出该标准下全部 CQA 项目；批次范围与页面筛选口径一致。
    """
    product = (
        await db.execute(
            select(CpvProduct).where(
                CpvProduct.id == cpv_product_id,
                CpvProduct.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one_or_none()
    if product is None:
        raise NotFoundException("品种", str(cpv_product_id))
    qc_product_id = product.qc_product_id
    if qc_product_id is None:
        raise AppException(status_code=400, message="该品种尚未绑定质量检验品种，无法导出 CQA 数据")

    resolved_standard_id, standard_code = await _resolve_standard(db, qc_product_id, standard_id)
    if resolved_standard_id is None:
        raise AppException(status_code=400, message="该品种还没有绑定任何质量标准，无法导出 CQA 数据")
    items = await qc_api.list_items(db, qc_product_id, resolved_standard_id)

    selected = [
        item for item in items if item.is_cqa and item.is_applicable and (cqa_name is None or item.cqa_name == cqa_name)
    ]
    if not selected:
        raise AppException(status_code=400, message="当前条件下没有可导出的 CQA 项目")

    selected.sort(key=lambda item: (item.cqa_order, item.sort_order))

    grouped_series, truncated = await qc_api.get_series_by_item(
        db,
        qc_product_id,
        [item.id for item in selected],
        standard_id=standard_id,
        batch_from=batch_from,
        batch_to=batch_to,
        date_from=date_from,
        date_to=date_to,
        max_rows=MAX_EXPORT_ROWS,
    )
    if truncated:
        raise AppException(
            status_code=400,
            message=f"数据超过 {MAX_EXPORT_ROWS} 批，请缩小批号或生产日期范围后再导出",
        )

    # 批次顺序按批号升序，与页面表格一致；顺手建「批号 → 项目 → 原值」索引，
    # 避免写表时对每格做线性查找
    batch_nos: set[str] = set()
    date_by_batch: dict[str, date | None] = {}
    value_by_batch_item: dict[str, dict[uuid.UUID, str]] = {}
    for item_id, rows in grouped_series.items():
        for row in rows:
            batch_nos.add(row.batch_no)
            date_by_batch.setdefault(row.batch_no, row.production_date)
            if row.actual_value is not None:
                value_by_batch_item.setdefault(row.batch_no, {})[item_id] = str(row.actual_value)
    ordered = sorted(batch_nos)

    content = await asyncio.to_thread(
        _build_workbook,
        product.name,
        standard_code,
        cqa_name,
        selected,
        ordered,
        date_by_batch,
        value_by_batch_item,
    )

    scope = cqa_name or "全部CQA"
    stamp = datetime.now().strftime("%Y%m%d")
    file_name = f"{product.name}_{standard_code}_{scope}_CQA明细_{stamp}.xlsx"
    logger.info(
        "cpv cqa export built",
        extra={
            "cpv_product_id": str(cpv_product_id),
            "cqa_name": cqa_name,
            "batches": len(ordered),
            "items": len(selected),
        },
    )
    return content, file_name


def _column_label(item: object) -> str:
    """列名：优先「阶段-子列名」，其次「子列名」，最后项目名。"""
    name = getattr(item, "item_name", "").replace("\n", " ").strip()
    sub_label = (getattr(item, "sub_label", None) or "").replace("\n", "").strip()
    if "初检" in name:
        return f"初检-{sub_label}" if sub_label else "初检"
    if "复检" in name:
        return f"复检-{sub_label}" if sub_label else "复检"
    return name


def _build_workbook(
    product_name: str,
    standard_code: str,
    cqa_name: str | None,
    items: Sequence[object],
    batch_nos: list[str],
    date_by_batch: dict[str, date | None],
    value_by_batch_item: dict[str, dict[uuid.UUID, str]],
) -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "CQA明细"

    labels: list[str] = []
    seen: dict[str, int] = {}
    for item in items:
        base = _column_label(item)
        count = seen.get(base, 0) + 1
        seen[base] = count
        labels.append(base if count == 1 else f"{base}({count})")

    header = ["批号", "生产日期", *labels]
    sheet.append(header)
    sheet.append([f"{product_name} · {standard_code} · {cqa_name or '全部CQA'}"] + [""] * (len(header) - 1))

    for batch_no in batch_nos:
        produced = date_by_batch.get(batch_no)
        row = [batch_no, produced.isoformat() if produced else ""]
        values = value_by_batch_item.get(batch_no, {})
        for item in items:
            row.append(values.get(getattr(item, "id"), ""))
        sheet.append(row)

    for cell in sheet[1]:
        cell.font = Font(bold=True)
        cell.fill = HEADER_FILL
        cell.alignment = Alignment(horizontal="center")
    sheet.cell(row=2, column=1).font = Font(italic=True, color="9CA3AF")
    for row in sheet.iter_rows(min_row=3, max_row=2 + len(batch_nos)):
        for cell in row:
            cell.alignment = Alignment(horizontal="center")

    sheet.freeze_panes = "C3"
    sheet.column_dimensions["A"].width = 16
    sheet.column_dimensions["B"].width = 13

    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


__all__ = ["export_cqa_xlsx", "MAX_EXPORT_ROWS"]
