"""反应安全评估 API 汇总路由。"""

from fastapi import APIRouter

from app.modules.research.safety_assessment.api import assessment, files, hazop, projects, regulatory, report

router = APIRouter()
router.include_router(projects.router)
router.include_router(files.router)
router.include_router(assessment.router)
router.include_router(report.router)
router.include_router(regulatory.router)
router.include_router(hazop.router)

__all__ = ["router"]
