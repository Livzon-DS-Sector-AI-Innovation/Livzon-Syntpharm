"""反应安全评估 API 汇总路由。"""

from fastapi import APIRouter

from app.modules.research.safety_assessment.api import assessment, files, jobs, projects, regulatory, report

router = APIRouter()
router.include_router(projects.router)
router.include_router(files.router)
router.include_router(assessment.router)
router.include_router(jobs.router)
router.include_router(report.router)
router.include_router(regulatory.router)
# HAZOP 已按需求 #255 剔除（文档决策 4）：路由不再挂载，访问返回 404。
# 表 sa_hazop_nodes / sa_hazop_deviations / sa_hazop_jobs 与数据保留，
# 需要恢复时把下面两行注释放开并恢复上方 import 中的 hazop 即可。
# from app.modules.research.safety_assessment.api import hazop
# router.include_router(hazop.router)

__all__ = ["router"]
