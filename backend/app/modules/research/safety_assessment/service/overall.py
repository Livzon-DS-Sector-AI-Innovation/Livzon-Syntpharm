"""综合评价：把热释放与 HAZOP 两个维度合成一个反应级风险等级。

口径与安全评估（原 safety-assessment 的 `overall_rating_service`）一致：

- 热释放维度取 **风险矩阵** 等级（I / II / III → 低 / 中 / 高）；
- HAZOP 维度取最新一轮网格里**适用偏差**的当前判断（有削减后就用削减后，
  否则用原有），按 很高/高→高、中→中、低→低 折叠后取最差；
- 综合等级 = 两者中更差的一个；
- 工艺危险度（1~5 级）与投料风险**不参与**综合等级，只作单独展示——
  它们是不同量纲的判断，混进同一等级会让结论无法解释。
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Sequence
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment.constants import (
    GBT_RATING_HAZARD,
    GRADE_HIGH,
    GRADE_LOW,
    GRADE_MEDIUM,
    GRADE_UNKNOWN,
)
from app.modules.research.safety_assessment.models import SaHazopDeviation
from app.modules.research.safety_assessment.service import hazop_risk
from app.modules.research.safety_assessment.service import thermal as thermal_service

logger = logging.getLogger(__name__)

#: 风险等级的排序（越大越严重）；unknown 不参与比较
RATING_ORDER: dict[str, int] = {GRADE_LOW: 1, GRADE_MEDIUM: 2, GRADE_HIGH: 3}

#: HAZOP 档位折叠到三级：现场口径下「很高」与「高」都属不可接受（ALARP）
HAZOP_BAND_TO_GRADE: dict[str, str] = {
    "很高": GRADE_HIGH,
    "高": GRADE_HIGH,
    "中": GRADE_MEDIUM,
    "低": GRADE_LOW,
}


def worst_grade(*grades: str | None) -> str | None:
    """取最严重的等级；全部缺失时返回 None（表示"评不出"，不是"低风险"）。"""
    worst: str | None = None
    worst_order = 0
    for grade in grades:
        if grade is None:
            continue
        order = RATING_ORDER.get(grade, 0)
        if order > worst_order:
            worst_order = order
            worst = grade
    return worst


def current_judgment(deviation: SaHazopDeviation) -> tuple[int, str] | None:
    """当前生效判断：有削减后用削减后，否则用原有；半截判断不算。"""
    for stage in ("reduced", "original"):
        likelihood = getattr(deviation, f"{stage}_likelihood")
        severity = getattr(deviation, f"{stage}_severity")
        if hazop_risk.is_valid_pair(likelihood, severity):
            return likelihood, severity
    return None


def _rollup_of(deviations: Sequence[SaHazopDeviation], *, confirmed_only: bool) -> dict[str, Any]:
    counts = {band: 0 for band in hazop_risk.BANDS}
    top_band: str | None = None
    rating: str | None = None
    total = 0

    for deviation in deviations:
        if not deviation.applicable:
            continue
        if confirmed_only and not deviation.edited:
            continue
        judgment = current_judgment(deviation)
        if judgment is None:
            continue
        band = hazop_risk.band_for(hazop_risk.score_for(*judgment))
        if band is None:
            continue
        total += 1
        counts[band] = counts.get(band, 0) + 1
        grade = HAZOP_BAND_TO_GRADE.get(band)
        if grade is None:
            continue
        candidate = worst_grade(rating, grade)
        if candidate is not None and candidate != rating:
            rating = candidate
        # 记录最严重档位（BANDS 是「很高」在前，索引越小越严重）
        if top_band is None or hazop_risk.BANDS.index(band) < hazop_risk.BANDS.index(top_band):
            top_band = band

    return {"rating": rating, "top_band": top_band, "counts": counts, "total": total}


def hazop_rollup(deviations: Sequence[SaHazopDeviation]) -> dict[str, Any]:
    """HAZOP 维度汇总。

    **只统计人工确认过的偏差**：网格生成时模型会给每条偏差一个建议判据
    （大量默认 (2, D)），未确认就把它们算成「高风险」，等于让模型结论冒充评审结论。
    未确认的另给一份参考（suggested_*），页面上提示「待确认 N 条」。
    """
    confirmed = _rollup_of(deviations, confirmed_only=True)
    suggested = _rollup_of(deviations, confirmed_only=False)
    applicable = sum(1 for item in deviations if item.applicable)
    confirmed_count = sum(1 for item in deviations if item.applicable and item.edited)

    return {
        "rating": confirmed["rating"],
        "top_band": confirmed["top_band"],
        "counts": confirmed["counts"],
        "confirmed_total": confirmed["total"],
        "unconfirmed": max(applicable - confirmed_count, 0),
        "applicable_total": applicable,
        "suggested_rating": suggested["rating"],
        "suggested_top_band": suggested["top_band"],
        "suggested_counts": suggested["counts"],
    }


async def sync_grade(db: AsyncSession, reaction_id: uuid.UUID) -> str | None:
    """把综合评价写回 `reaction.latest_grade`。

    之前综合评价只在页面上现算，总览页的「高风险反应」计数读的是 latest_grade，
    于是出现「综合评价=高风险、总览统计里不算高风险」的不一致。热释放或 HAZOP
    一变就调用本函数同步一次；算不出结论（unknown）时不动已有等级。
    """
    data = await compute(db, reaction_id)
    grade = data.get("overall_grade")
    if not grade or grade == GRADE_UNKNOWN:
        return None

    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        return None
    if reaction.latest_grade != grade:
        reaction.latest_grade = grade
        await db.flush()
        logger.info(
            "overall grade synced to reaction",
            extra={"biz_module": "research", "reaction_id": str(reaction_id), "grade": grade},
        )
    return grade


async def compute(db: AsyncSession, reaction_id: uuid.UUID) -> dict[str, Any]:
    """算一次综合评价（纯读，不写库）。"""
    reaction = await repo.get_reaction(db, reaction_id)
    if reaction is None:
        raise AppException(status_code=404, message="反应评估不存在或已删除")

    # 热释放维度：有参数才有等级，没有就是 None（不是"低风险"）
    study = await repo.get_thermal_study(db, reaction_id)
    params = study.params if study is not None else None
    gbt = thermal_service.derive_gbt_ratings(params)
    heat_grade = gbt.risk_grade if gbt.has_params else None
    hazard_level = next(
        (item.level for item in gbt.ratings if item.key == GBT_RATING_HAZARD and item.level),
        None,
    )

    # HAZOP 维度：取最新一轮网格（重新生成会覆盖旧的，所以库里只有一轮）
    nodes = await repo.list_hazop_nodes(db, reaction_id)
    deviations = await repo.list_hazop_deviations(db, [node.id for node in nodes]) if nodes else []
    applicable = [item for item in deviations if item.applicable]
    rollup = hazop_rollup(deviations)

    overall = worst_grade(heat_grade, rollup["rating"])

    return {
        "reaction_id": str(reaction_id),
        "overall_grade": overall or GRADE_UNKNOWN,
        "heat_grade": heat_grade,
        "hazop_grade": rollup["rating"],
        "hazard_level": hazard_level,
        "hazop_top_band": rollup["top_band"],
        "hazop_counts": rollup["counts"],
        "has_thermal": bool(gbt.has_params),
        #: 免于量热测试（低热风险步骤不做量热）——概览据此显示「免评估」而不是「未评估」
        "thermal_waived": bool(getattr(reaction, "thermal_waived", False)),
        "has_hazop": bool(nodes),
        # 档位分布只统计适用项，这里的条数也跟它保持同一口径
        "hazop_deviations": len(applicable),
        # ---- 确认制：结论只用人工确认过的偏差，未确认的作为参考单独给 ----
        "hazop_confirmed": rollup["confirmed_total"],
        "hazop_unconfirmed": rollup["unconfirmed"],
        "hazop_applicable": rollup["applicable_total"],
        "hazop_suggested_grade": rollup["suggested_rating"],
        "hazop_suggested_top_band": rollup["suggested_top_band"],
    }
