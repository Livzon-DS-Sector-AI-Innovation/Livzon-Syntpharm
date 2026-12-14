"""质量检验台账 API 汇总路由。"""

from fastapi import APIRouter

from app.modules.quality.qc_report.api import batches, cqa_group_rules, products, standards, stats

router = APIRouter()
router.include_router(products.router)
router.include_router(batches.router)
router.include_router(stats.router)
router.include_router(cqa_group_rules.router)
router.include_router(standards.router)

__all__ = ["router"]
