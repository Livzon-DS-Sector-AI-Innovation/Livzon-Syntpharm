"""反应安全评估子包（research 模块内，需求 #255）。

分层与 quality/qc_report 保持一致：
- models / schemas / repository：数据与契约
- service：解析、评级、投料、三废、报告
- api：路由与权限，统一挂在 /api/v1/research/safety-assessment 下
"""

from app.modules.research.safety_assessment import constants

__all__ = ["constants"]
