"""生产计划主数据子包：车间 / 工序 / 工序链 / 产品档案 / 客户 / 业务员 / 批量与日批上限。"""

from __future__ import annotations

from .api import router as master_data_router

__all__ = ["master_data_router"]
