"""CPV · CQA 分析服务。

数据全部来自质量检验台账（qc_report.public_api），CPV 只保存「绑定哪个 QC 品种」，
不复制批次、不维护固定 CQA 清单。清单按 qc_items 的 cqa_name 归簇。
"""

from __future__ import annotations

import logging
import uuid
from collections import Counter, defaultdict
from datetime import date
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException, NotFoundException
from app.modules.quality.cpv.models.cpv_product import CpvProduct
from app.modules.quality.cpv.models.cpv_product_standard import CpvProductStandard
from app.modules.quality.cpv.schemas.cpv_cqa import (
    CpvCqaAnalysis,
    CpvCqaChip,
    CpvCqaChipsData,
    CpvCqaItem,
    CpvCqaPoint,
    CpvCqaQualRow,
    CpvCqaStats,
    CpvQcStandardOption,
)
from app.modules.quality.qc_report import public_api as qc_api
from app.modules.quality.qc_report.public_api import QcItemBrief

logger = logging.getLogger(__name__)

# Cpk 评级阈值（终稿口径）
GRADE_THRESHOLDS: tuple[tuple[float, str], ...] = (
    (1.67, "优"),
    (1.33, "良"),
    (1.00, "一般"),
    (0.67, "需改进"),
)
GRADE_LOW = "不足"
TREND_FLAT = "平稳"
TREND_UP = "上升"
TREND_DOWN = "下降"
TREND_THRESHOLD = 0.1
MIN_STD = 1e-12


def _to_float(value: Any) -> float | None:
    if value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def stage_of(item_name: str | None) -> str | None:
    """检验阶段：项目名含「初检」或「复检」时返回该阶段，否则 None。

    考察项角标与子项页签都依赖这一判断，统一放这里避免多处口径漂移。
    """
    if not item_name:
        return None
    if "初检" in item_name:
        return "初检"
    if "复检" in item_name:
        return "复检"
    return None


def _stats(values: list[float]) -> dict[str, float | None]:
    n = len(values)
    if n == 0:
        return {"n": 0, "min": None, "max": None, "median": None, "mean": None, "std": None}
    ordered = sorted(values)
    mean = sum(ordered) / n
    if n % 2:
        median = ordered[n // 2]
    else:
        median = (ordered[n // 2 - 1] + ordered[n // 2]) / 2
    if n > 1:
        variance = sum((value - mean) ** 2 for value in ordered) / (n - 1)
        std = variance**0.5
    else:
        std = None
    return {
        "n": n,
        "min": ordered[0],
        "max": ordered[-1],
        "median": median,
        "mean": mean,
        "std": std,
    }


def _capability(
    mean: float | None,
    std: float | None,
    usl: float | None,
    lsl: float | None,
) -> tuple[float | None, float | None, str | None, str | None]:
    """返回 (Cp, Cpk, 评级, 不评级原因)。"""
    if mean is None or std is None or std <= MIN_STD:
        if std is not None and std <= MIN_STD:
            return None, None, None, "数据无波动（标准差为 0），无法计算能力指数"
        return None, None, None, "样本不足（少于 2 批），无法计算能力指数"
    if usl is None and lsl is None:
        return None, None, None, "限值未识别，无法计算能力指数"

    cp: float | None = None
    if usl is not None and lsl is not None:
        cp = (usl - lsl) / (6 * std)

    upper_cpk = (usl - mean) / (3 * std) if usl is not None else None
    lower_cpk = (mean - lsl) / (3 * std) if lsl is not None else None
    candidates = [value for value in (upper_cpk, lower_cpk) if value is not None]
    if not candidates:
        return cp, None, None, "限值未识别，无法计算能力指数"
    cpk = min(candidates)

    grade = GRADE_LOW
    for threshold, label in GRADE_THRESHOLDS:
        if cpk >= threshold:
            grade = label
            break
    return cp, cpk, grade, None


def _trend(values: list[float]) -> str:
    """按批次顺序做最小二乘拟合，用「跨度 / 实测范围」归一化判定方向。"""
    n = len(values)
    if n < 3:
        return TREND_FLAT
    sx = sum(range(n))
    sy = sum(values)
    sxy = sum(index * value for index, value in enumerate(values))
    sxx = sum(index * index for index in range(n))
    denominator = n * sxx - sx * sx
    if denominator == 0:
        return TREND_FLAT
    slope = (n * sxy - sx * sy) / denominator
    span = max(values) - min(values)
    if span <= MIN_STD:
        return TREND_FLAT
    relative = abs(slope * n) / span
    if relative < TREND_THRESHOLD:
        return TREND_FLAT
    return TREND_UP if slope > 0 else TREND_DOWN


def _over_internal(value: float | None, upper: float | None, lower: float | None) -> bool:
    """是否超出内控上下限；任一限值缺失则忽略该侧。"""
    if value is None:
        return False
    if upper is not None and value > upper:
        return True
    return lower is not None and value < lower


def _judge(value: float | None, actual: str | None, usl: float | None, lsl: float | None) -> str:
    """按当前标准限值实时判定，口径与质量检验一致（超法定 / 超内控 / 正常）。"""
    if value is None:
        if actual and any(key in actual for key in ("不符合", "不呈", "阴性")):
            return "超法定"
        return "正常"
    if (usl is not None and value > usl) or (lsl is not None and value < lsl):
        return "超法定"
    return "正常"


async def _require_product(db: AsyncSession, cpv_product_id: uuid.UUID) -> CpvProduct:
    product = await db.get(CpvProduct, cpv_product_id)
    if product is None or product.is_deleted:
        raise NotFoundException("CPV 品种不存在")
    if not product.qc_product_id:
        raise AppException(status_code=400, message="该 CPV 品种尚未绑定质量检验品种，无法进行 CQA 分析")
    # 来源品种被删后，页面上没有可分析的数据，直接给出可操作的提示，
    # 避免用户在空页签上反复点「添加标准」
    brief = await qc_api.get_product_brief(db, product.qc_product_id)
    if brief is None:
        raise AppException(
            status_code=400,
            message="该 CPV 品种绑定的质量检验品种已被删除，请重新选择品种后再查看 CQA 分析",
        )
    return product


async def _resolve_standard(
    db: AsyncSession,
    qc_product_id: uuid.UUID,
    standard_id: uuid.UUID | None,
    cpv_product_id: uuid.UUID | None = None,
) -> tuple[uuid.UUID | None, str]:
    """解析要使用的标准：优先已关联到该 CPV 品种的标准。

    QC 台账里新建的标准不会自动参与 CPV 的计算，必须先通过「＋ 添加标准」关联。
    """
    standards = await qc_api.list_standards(db, qc_product_id)
    if not standards:
        return None, ""

    if cpv_product_id is not None:
        linked_ids = set(
            (
                await db.execute(
                    select(CpvProductStandard.qc_standard_id).where(
                        CpvProductStandard.cpv_product_id == cpv_product_id,
                        CpvProductStandard.is_deleted == False,  # noqa: E712
                    )
                )
            )
            .scalars()
            .all()
        )
        # 绑定为空就是没绑定：不再回退「品种全部标准」，
        # 否则删掉标准或删掉品种后，CPV 会继续显示早已不存在的页签
        standards = [standard for standard in standards if standard.id in linked_ids]
        if not standards:
            return None, ""

    if standard_id is not None:
        for standard in standards:
            if standard.id == standard_id:
                return standard.id, standard.code
        # 前端可能持有过期/虚拟的标准 id：回退到默认标准继续出图，而不是整页 404
        logger.warning(
            "cqa standard fallback",
            extra={"qc_product": str(qc_product_id), "requested": str(standard_id)},
        )
    default = next((item for item in standards if item.is_default), standards[0])
    return default.id, default.code


def _is_quant_item(item: QcItemBrief, has_numeric: bool) -> bool:
    """定量判定：声明为数值型，且至少一条记录能解析出数字。

    不看有没有合格限值：粒度这类只记录数值、不判合格的项目仍是定量，
    趋势图照常出图，只是没有参考线；而「可见异物初检」这类标为数值型、
    值却是缺陷编码的项目没有数值，按定性看待。
    """
    return item.value_type == "quant" and has_numeric


async def list_chips(
    db: AsyncSession,
    cpv_product_id: uuid.UUID,
    standard_id: uuid.UUID | None = None,
) -> CpvCqaChipsData:
    """按品种档案返回 CQA 胶囊清单（同名子项归为一簇）。"""
    product = await _require_product(db, cpv_product_id)
    qc_product_id = product.qc_product_id
    assert qc_product_id is not None
    resolved_standard_id, standard_code = await _resolve_standard(db, qc_product_id, standard_id, cpv_product_id)
    if resolved_standard_id is None:
        # 没有绑定任何标准：页签与考察项都为空，交给界面走空态，
        # 不能拿「品种全部项目」凑出内容
        return CpvCqaChipsData(standard_code="", standard_id=None, standards=[], chips=[])
    items = await qc_api.list_items(db, qc_product_id, resolved_standard_id)
    numeric_item_ids = await qc_api.list_numeric_item_ids(db, qc_product_id, [item.id for item in items])

    grouped: dict[str, list[CpvCqaItem]] = defaultdict(list)
    orders: dict[str, int] = {}
    for item in items:
        if not item.is_cqa or not item.cqa_name or not item.is_applicable:
            continue
        limits = qc_api.item_limits(item.legal_text, item.internal_text)
        stage = stage_of(item.item_name)
        grouped[item.cqa_name].append(
            CpvCqaItem(
                id=item.id,
                name=item.item_name,
                unit=item.unit,
                value_type=item.value_type,
                is_quant=_is_quant_item(item, item.id in numeric_item_ids),
                usl=limits["usl"],
                lsl=limits["lsl"],
                internal_upper=limits["internal_upper"],
                internal_lower=limits["internal_lower"],
                stage=stage,
                sub_label=(item.sub_label or "").replace("\n", "").replace("\r", "").strip() or None,
                sort_order=item.sort_order,
            )
        )
        orders.setdefault(item.cqa_name, item.cqa_order)

    chips = [
        CpvCqaChip(name=name, order=orders.get(name, 99), item_count=len(values), items=values)
        for name, values in grouped.items()
    ]
    chips.sort(key=lambda chip: (chip.order, chip.name))
    # 页签只显示该 CPV 品种已关联的标准：QC 台账里新建的标准不会自动出现在这里，
    # 必须先在 CQA 页走「＋ 添加标准」关联并勾选考察项。
    linked_ids = set(
        (
            await db.execute(
                select(CpvProductStandard.qc_standard_id).where(
                    CpvProductStandard.cpv_product_id == cpv_product_id,
                    CpvProductStandard.is_deleted == False,  # noqa: E712
                )
            )
        )
        .scalars()
        .all()
    )
    all_standards = await qc_api.list_standards(db, qc_product_id)
    # 没有绑定就没有页签（可用性由 list_standards 保证：品种已删时它返回空）
    standards = [standard for standard in all_standards if standard.id in linked_ids]
    return CpvCqaChipsData(
        standard_code=standard_code,
        standard_id=resolved_standard_id,
        standards=[CpvQcStandardOption(id=standard.id, code=standard.code) for standard in standards],
        chips=chips,
    )


async def analyze(
    db: AsyncSession,
    cpv_product_id: uuid.UUID,
    cqa_name: str,
    standard_id: uuid.UUID | None = None,
    item_id: uuid.UUID | None = None,
    batch_from: str | None = None,
    batch_to: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> CpvCqaAnalysis:
    """分析一个 CQA 考察项：默认取组内第一个定量子项出统计与趋势，定性子项出汇总表。"""
    product = await _require_product(db, cpv_product_id)
    qc_product_id = product.qc_product_id
    assert qc_product_id is not None
    resolved_standard_id, standard_code = await _resolve_standard(db, qc_product_id, standard_id, cpv_product_id)
    if resolved_standard_id is None:
        raise AppException(
            status_code=400,
            message="该品种还没有绑定任何质量标准，请先添加标准并勾选考察项",
        )
    items = await qc_api.list_items(db, qc_product_id, resolved_standard_id)

    group = [item for item in items if item.is_cqa and item.cqa_name == cqa_name and item.is_applicable]
    if not group:
        raise NotFoundException("该 CQA 考察项在品种档案中没有对应检验项目")

    group.sort(key=lambda item: item.sort_order)

    # 先取全部 CQA 项目的数值：「定量」是否名副其实要看有没有可解析的数字，
    # 所以这段必须在构造 ui_items 之前完成（如「可见异物初检」标为 quant 但值是缺陷编码）
    candidates = [item for item in items if item.is_cqa and item.is_applicable]
    grouped_series, truncated = await qc_api.get_series_by_item(
        db,
        qc_product_id,
        [item.id for item in candidates],
        standard_id=resolved_standard_id,
        batch_from=batch_from,
        batch_to=batch_to,
        date_from=date_from,
        date_to=date_to,
        max_rows=50000,
    )

    def _has_numeric(target_id: uuid.UUID) -> bool:
        return any(row.numeric_value is not None for row in grouped_series.get(target_id, []))

    ui_items = []
    for item in group:
        limits = qc_api.item_limits(item.legal_text, item.internal_text)
        ui_items.append(
            CpvCqaItem(
                id=item.id,
                name=item.item_name,
                unit=item.unit,
                value_type=item.value_type,
                is_quant=_is_quant_item(item, _has_numeric(item.id)),
                usl=limits["usl"],
                lsl=limits["lsl"],
                internal_upper=limits["internal_upper"],
                internal_lower=limits["internal_lower"],
            )
        )

    # 只有 item_id 确实属于当前考察项时才视为"用户明确选择"；
    # 从别的考察项/标准带过来的旧 id 一律当作未指定，交给下面的自动选优
    requested = next((item for item in ui_items if item.id == item_id), None)
    current = requested or next((item for item in ui_items if item.is_quant), ui_items[0])

    # 定性汇总表覆盖：文字型项目 + 带子列的数值项（如「点」）+ 标为数值但实际没有数值的项目（如细菌内毒素）。
    # 真正有数值的项目（不溶性微粒、酸碱度等）只在趋势图里出现，不重复进表格
    all_qual_items = [
        item for item in candidates if item.value_type != "quant" or bool(item.sub_label) or not _has_numeric(item.id)
    ]
    all_qual_items.sort(key=lambda item: (item.cqa_order, item.sort_order))
    # 有检验阶段的按「阶段 + 子列名」展示；无阶段、无子列且同名的（如两个不溶性微粒）用序号区分，
    # 有子列的（溶液颜色的「色系」「标准」）保持同名，前端才能合并成一个大表头
    plain_items = [
        item
        for item in all_qual_items
        if "初检" not in item.item_name and "复检" not in item.item_name and not item.sub_label
    ]
    name_counts = Counter(item.item_name for item in plain_items)
    seen_names: dict[str, int] = {}
    qual_ui_items: list[CpvCqaItem] = []
    for item in all_qual_items:
        base_name = item.item_name.replace("\n", "").strip()
        stage = stage_of(item.item_name)
        sub_label = (item.sub_label or "").replace("\n", "").replace("\r", "").strip() or None
        if stage is None and sub_label is None and name_counts[item.item_name] > 1:
            seen_names[item.item_name] = seen_names.get(item.item_name, 0) + 1
            index = seen_names[item.item_name] - 1
            circle = "①②③④⑤⑥⑦⑧⑨⑩"[index] if index < 10 else f"({index + 1})"
            display_name = f"{base_name} {circle}"
        else:
            display_name = base_name
        qual_ui_items.append(
            CpvCqaItem(
                id=item.id,
                name=display_name,
                unit=item.unit,
                value_type=item.value_type,
                # 本集合本身就是「进定性汇总表」的项目，字段固定 False，避免自相矛盾
                is_quant=False,
                stage=stage,
                sub_label=sub_label,
                sort_order=item.sort_order,
            )
        )

    # 未指定子项时，若默认子项数值最少（残留溶剂多数溶剂长期「未检出」），自动切到组内数值最多的子项；
    # 用户明确点了某个子项就尊重选择，不再自动切换
    numeric_counts = {
        item.id: sum(1 for row in grouped_series.get(item.id, []) if row.numeric_value is not None) for item in group
    }
    if requested is None and numeric_counts:
        best_id = max(numeric_counts, key=lambda item_id: numeric_counts[item_id])
        if numeric_counts.get(current.id, 0) < numeric_counts[best_id]:
            switched = next((item for item in ui_items if item.id == best_id), None)
            if switched is not None:
                current = switched

    # 批次顺序：按批号升序，前端横轴即批次顺序
    batch_nos: list[str] = []
    date_by_batch: dict[str, date | None] = {}
    for rows in grouped_series.values():
        for row in rows:
            if row.batch_no not in date_by_batch:
                batch_nos.append(row.batch_no)
                date_by_batch[row.batch_no] = row.production_date
    batch_nos.sort()

    series_rows = grouped_series.get(current.id, [])
    points: list[CpvCqaPoint] = []
    numeric_values: list[float] = []
    over_internal = 0
    over_legal = 0
    for row in series_rows:
        judge = _judge(row.numeric_value, row.actual_value, current.usl, current.lsl)
        if judge == "超法定":
            over_legal += 1
            over_internal += 1
        elif _over_internal(row.numeric_value, current.internal_upper, current.internal_lower):
            over_internal += 1
            judge = "超内控"
        if row.numeric_value is not None:
            numeric_values.append(row.numeric_value)
        points.append(
            CpvCqaPoint(
                batch_no=row.batch_no,
                production_date=row.production_date,
                value=row.numeric_value,
                actual_value=row.actual_value,
                judge=judge,
            )
        )

    missing_date = sum(1 for value in date_by_batch.values() if value is None)

    stats: CpvCqaStats | None = None
    if current.is_quant:
        computed = _stats(numeric_values)
        cp, cpk, grade, reason = _capability(
            _to_float(computed["mean"]), _to_float(computed["std"]), current.usl, current.lsl
        )
        stats = CpvCqaStats(
            sample_count=int(computed["n"] or 0),
            minimum=_to_float(computed["min"]),
            maximum=_to_float(computed["max"]),
            median=_to_float(computed["median"]),
            mean=_to_float(computed["mean"]),
            std_dev=_to_float(computed["std"]),
            usl=current.usl,
            lsl=current.lsl,
            internal_upper=current.internal_upper,
            internal_lower=current.internal_lower,
            cp=cp,
            cpk=cpk,
            grade=grade or ("不评级" if reason else None),
            grade_reason=reason,
            over_internal_count=over_internal,
            over_legal_count=over_legal,
            trend_direction=_trend(numeric_values),
            missing_date_count=missing_date,
        )

    qual_rows: list[CpvCqaQualRow] = []
    if qual_ui_items:
        value_by_batch: dict[str, dict[str, str | None]] = defaultdict(dict)
        for qual_item in qual_ui_items:
            for row in grouped_series.get(qual_item.id, []):
                value_by_batch[row.batch_no][str(qual_item.id)] = row.actual_value
        for batch_no in batch_nos:
            qual_rows.append(
                CpvCqaQualRow(
                    batch_no=batch_no,
                    production_date=date_by_batch.get(batch_no),
                    values=value_by_batch.get(batch_no, {}),
                )
            )

    logger.info(
        "cpv cqa analyzed",
        extra={
            "cpv_product_id": str(cpv_product_id),
            "cqa_name": cqa_name,
            "item": current.name,
            "samples": stats.sample_count if stats else 0,
            "truncated": truncated,
        },
    )

    return CpvCqaAnalysis(
        cqa_name=cqa_name,
        standard_code=standard_code,
        standard_id=resolved_standard_id,
        item=current,
        items=ui_items,
        stats=stats,
        series=points,
        qual_items=qual_ui_items,
        qual_rows=qual_rows,
        batch_count=len(batch_nos),
        truncated=truncated,
        missing_date_count=missing_date,
    )


async def list_bound_products(db: AsyncSession) -> list[CpvProduct]:
    """已绑定 QC 品种的 CPV 品种（列表页用）。"""
    from sqlalchemy import select

    result = await db.execute(
        select(CpvProduct).where(
            CpvProduct.is_deleted == False,  # noqa: E712
            CpvProduct.qc_product_id.is_not(None),
        )
    )
    return list(result.scalars().all())


__all__ = [
    "GRADE_THRESHOLDS",
    "list_chips",
    "analyze",
    "list_bound_products",
]
