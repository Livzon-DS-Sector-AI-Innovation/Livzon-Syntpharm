"""品种详情页速览聚合：CQA 能力速览 + CPP 参数监控速览。

一次取全量数据在内存里算，避免逐个子项调用 analyze 造成几十次重复查询。
计算口径完全复用 cpv_cqa 的 `_stats` / `_capability` 与 CPP 页的限值判定顺序。
"""

from __future__ import annotations

import logging
import uuid
from collections import defaultdict

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.cpv import repository as repo
from app.modules.quality.cpv.schemas.cpv_overview import (
    CpvOverview,
    CpvOverviewCpp,
    CpvOverviewCppRow,
    CpvOverviewCqa,
    CpvOverviewCqaRow,
)
from app.modules.quality.cpv.service.cpv_batch import get_batches_wide
from app.modules.quality.cpv.service.cpv_cqa import (
    _capability,
    _require_product,
    _resolve_standard,
    _stats,
    stage_of,
)
from app.modules.quality.qc_report import public_api as qc_api
from app.modules.quality.qc_report.public_api import QcItemBrief

logger = logging.getLogger(__name__)

MAX_OVERVIEW_ROWS = 50000
QUAL_BAD_KEYWORDS = ("不符合", "不呈")


async def build_overview(db: AsyncSession, cpv_product_id: uuid.UUID) -> CpvOverview:
    """构建双卡速览，任一分支失败都不影响另一分支。"""
    cqa: CpvOverviewCqa | None = None
    cpp: CpvOverviewCpp | None = None

    try:
        cqa = await _build_cqa_overview(db, cpv_product_id)
    except Exception:  # noqa: BLE001 - 速览失败不应拖垮详情页
        logger.exception("cpv overview cqa failed", extra={"cpv_product_id": str(cpv_product_id)})

    try:
        cpp = await _build_cpp_overview(db, cpv_product_id)
    except Exception:  # noqa: BLE001
        logger.exception("cpv overview cpp failed", extra={"cpv_product_id": str(cpv_product_id)})

    return CpvOverview(cqa=cqa, cpp=cpp)


async def _build_cqa_overview(db: AsyncSession, cpv_product_id: uuid.UUID) -> CpvOverviewCqa:
    product = await _require_product(db, cpv_product_id)
    qc_product_id = product.qc_product_id
    if qc_product_id is None:
        return CpvOverviewCqa()

    standard_id, standard_code = await _resolve_standard(db, qc_product_id, None, cpv_product_id)
    if standard_id is None:
        # 没有任何绑定标准就没有考察项：否则会拿品种全部项目凑出内容
        return CpvOverviewCqa()
    items = await qc_api.list_items(db, qc_product_id, standard_id)
    cqa_items = [item for item in items if item.is_cqa and item.is_applicable]
    if not cqa_items:
        return CpvOverviewCqa(standard_code=standard_code)

    grouped_series, _ = await qc_api.get_series_by_item(
        db,
        qc_product_id,
        [item.id for item in cqa_items],
        standard_id=standard_id,
        max_rows=MAX_OVERVIEW_ROWS,
    )

    # 按考察项分组，组内按档案顺序排
    groups: dict[str, list[QcItemBrief]] = defaultdict(list)
    order_map: dict[str, int] = {}
    for item in cqa_items:
        name = item.cqa_name or item.item_name
        groups[name].append(item)
        order_map.setdefault(name, int(item.cqa_order or 0))

    rows: list[CpvOverviewCqaRow] = []
    # 批次数按批号去重（多个子项会重复出现同一批号）
    batch_count = len({row.batch_no for series in grouped_series.values() for row in series})

    for name in sorted(groups, key=lambda key: (order_map.get(key, 0), key)):
        members = sorted(groups[name], key=lambda entry: int(entry.sort_order or 0))
        # (item, cp, cpk, grade, reason)
        quant_rows: list[tuple[QcItemBrief, float | None, float | None, str | None, str | None]] = []
        qual_batches: set[str] = set()
        qual_bad_batches: set[str] = set()

        for item in members:
            records = grouped_series.get(item.id, [])
            values = [float(row.numeric_value) for row in records if row.numeric_value is not None]
            if values:
                limits = qc_api.item_limits(item.legal_text, item.internal_text)
                stats = _stats(values)
                cp, cpk, grade, reason = _capability(stats["mean"], stats["std"], limits["usl"], limits["lsl"])
                quant_rows.append((item, cp, cpk, grade, reason))
            else:
                for record in records:
                    actual = (record.actual_value or "").strip()
                    if not actual:
                        continue
                    qual_batches.add(record.batch_no)
                    if any(key in actual for key in QUAL_BAD_KEYWORDS):
                        qual_bad_batches.add(record.batch_no)

        qual_total = len(qual_batches)
        qual_bad = len(qual_bad_batches)
        qual_ok = qual_total - qual_bad

        if quant_rows:
            # 不评级的排在后面，其余按 Cpk 升序取最差
            quant_rows.sort(key=lambda entry: (entry[2] is None, entry[2] if entry[2] is not None else 0.0))
            item, cp, cpk, grade, reason = quant_rows[0]
            rows.append(
                CpvOverviewCqaRow(
                    name=name,
                    order=order_map.get(name, 0),
                    item_count=_logical_item_count(members),
                    is_quant=True,
                    item_id=getattr(item, "id", None),
                    item_name=getattr(item, "item_name", None),
                    cp=cp,
                    cpk=cpk,
                    grade=grade,
                    reason=reason,
                )
            )
        else:
            rows.append(
                CpvOverviewCqaRow(
                    name=name,
                    order=order_map.get(name, 0),
                    item_count=_logical_item_count(members),
                    is_quant=False,
                    qual_total=qual_total,
                    qual_ok=qual_ok,
                    qual_bad=qual_bad,
                )
            )

    return CpvOverviewCqa(batch_count=batch_count, standard_code=standard_code, rows=rows)


async def _build_cpp_overview(db: AsyncSession, cpv_product_id: uuid.UUID) -> CpvOverviewCpp:
    product = await repo.get_product_by_id(db, cpv_product_id)
    if product is None:
        return CpvOverviewCpp()

    parameters = await repo.get_parameters(db, cpv_product_id, "CPP")
    if not parameters:
        return CpvOverviewCpp()

    batches, total = await get_batches_wide(
        db,
        cpv_product_id,
        "CPP",
        None,
        None,
        None,
        1,
        MAX_OVERVIEW_ROWS,
    )
    batches = sorted(batches, key=lambda batch: batch.batch_no)

    rows: list[CpvOverviewCppRow] = []
    for parameter in parameters:
        last_value: str | None = None
        last_batch: str | None = None
        over_control = 0
        over_internal = 0

        for batch in batches:
            cell = batch.parameters.get(parameter.name) or {}
            raw = cell.get("value")
            if raw is None or raw == "":
                continue
            last_value = str(raw)
            last_batch = batch.batch_no
            try:
                numeric = float(str(raw).replace(",", "").strip())
            except (TypeError, ValueError):
                continue
            if _outside(numeric, parameter.lower_limit, parameter.upper_limit):
                over_control += 1
            elif _outside(numeric, parameter.control_lower, parameter.control_upper):
                over_internal += 1

        if over_control:
            status = "超控制限"
        elif over_internal:
            status = "超内控"
        else:
            status = "正常"

        rows.append(
            CpvOverviewCppRow(
                id=parameter.id,
                name=parameter.name,
                unit=parameter.unit,
                lower_limit=parameter.lower_limit,
                upper_limit=parameter.upper_limit,
                control_lower=parameter.control_lower,
                control_upper=parameter.control_upper,
                last_value=last_value,
                last_batch_no=last_batch,
                over_control=over_control,
                over_internal=over_internal,
                status=status,
            )
        )

    return CpvOverviewCpp(batch_count=total, rows=rows)


def _logical_item_count(members: list[QcItemBrief]) -> int:
    """逻辑考察项个数：初检、复检各算 1 项，其余物理项各 1 项。

    与 CQA 分析页子项页签的口径一致（可见异物 11 个物理列 → 5 个逻辑项）。
    """
    stages: set[str] = set()
    plain = 0
    for item in members:
        stage = stage_of(item.item_name)
        if stage is None:
            plain += 1
        else:
            stages.add(stage)
    return len(stages) + plain


def _outside(value: float, lower: float | None, upper: float | None) -> bool:
    if upper is not None and value > upper:
        return True
    return lower is not None and value < lower


__all__ = ["build_overview"]
