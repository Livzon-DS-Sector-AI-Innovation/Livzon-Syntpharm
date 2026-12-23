"""综合评价：反应级风险等级。

口径按需求 #255（ADR：剔除 HAZOP，综合评级仅取热释放）：

- 热释放维度取 **风险矩阵** 等级（I / II / III → 低 / 中 / 高）；
- **综合等级 = 热释放评级**（HAZOP 已剔除，不再参与取更差）；
- 工艺危险度（1~5 级）与投料风险**不参与**综合等级，只作单独展示——
  它们是不同量纲的判断，混进同一等级会让结论无法解释。

`worst_grade` / `hazop_rollup` 保留：HAZOP 只是路由下线、表与数据仍在，
将来恢复时可直接复用；返回值里的 HAZOP 字段为空壳，避免契约变化。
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


def overall_from_heat(heat_grade: str | None) -> str:
    """综合等级 = 热释放评级（需求 #255：HAZOP 已剔除，不再取更差）。

    没有热释放参数时返回 `unknown`——表示「未评估」，**不能**当成「低风险」。
    """
    return heat_grade or GRADE_UNKNOWN


def current_judgment(deviation: SaHazopDeviation) -> tuple[int, str] | None:
    """当前生效判断：有削减后用削减后，否则用原有；半截判断不算。"""
    for stage in ("reduced", "original"):
        likelihood = getattr(deviation, f"{stage}_likelihood")
        severity = getattr(deviation, f"{stage}_severity")
        if hazop_risk.is_valid_pair(likelihood, severity):
            return likelihood, severity
    return None


def hazop_rollup(deviations: Sequence[SaHazopDeviation]) -> dict[str, Any]:
    """HAZOP 维度汇总：评级、最高档位、当前档位分布。"""
    counts = {band: 0 for band in hazop_risk.BANDS}
    top_band: str | None = None
    rating: str | None = None

    for deviation in deviations:
        if not deviation.applicable:
            continue
        judgment = current_judgment(deviation)
        if judgment is None:
            continue
        band = hazop_risk.band_for(hazop_risk.score_for(*judgment))
        if band is None:
            continue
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

    return {"rating": rating, "top_band": top_band, "counts": counts}


async def sync_grade(db: AsyncSession, reaction_id: uuid.UUID) -> str | None:
    """把综合评价写回 `reaction.latest_grade`。

    之前综合评价只在页面上现算，总览页的「高风险反应」计数读的是 latest_grade，
    于是出现「综合评价=高风险、总览统计里不算高风险」的不一致。热释放或 HAZOP
    一变就调用本函数同步一次；算不出结论（unknown）时不动已有等级。
    """
    data = await compute(db, reaction_id)
    raw_grade = data.get("overall_grade")
    grade = str(raw_grade) if raw_grade else None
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

    # 综合等级 = 热释放评级（HAZOP 已按需求 #255 剔除，不再取两者更差）
    return {
        "reaction_id": str(reaction_id),
        "overall_grade": overall_from_heat(heat_grade),
        "heat_grade": heat_grade,
        # 以下 HAZOP 字段保留空壳：前端不用，但保持响应结构不变，便于回归与将来恢复
        "hazop_grade": None,
        "hazard_level": hazard_level,
        "hazop_top_band": None,
        "hazop_counts": {},
        "has_thermal": bool(gbt.has_params),
        #: 免于量热测试（低热风险步骤不做量热）——概览据此显示「免评估」而不是「未评估」
        "thermal_waived": bool(getattr(reaction, "thermal_waived", False)),
        "has_hazop": False,
        "hazop_deviations": 0,
    }
