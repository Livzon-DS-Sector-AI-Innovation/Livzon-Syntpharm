"""品种详情页双卡速览的响应模型。

CQA 行 = 一个考察项（多子项取最差子项），CPP 行 = 一个工艺参数。
"""

from __future__ import annotations

import uuid

from pydantic import BaseModel, Field

from app.shared.schemas import DataResponse


class CpvOverviewCqaRow(BaseModel):
    """考察项速览行。"""

    name: str
    order: int
    item_count: int = 1
    is_quant: bool = True
    # 定量项：代表子项（多子项时即 Cpk 最差的子项）
    item_id: uuid.UUID | None = None
    item_name: str | None = None
    cp: float | None = None
    cpk: float | None = None
    grade: str | None = None
    reason: str | None = None
    # 定性项：符合性统计
    qual_total: int = 0
    qual_ok: int = 0
    qual_bad: int = 0


class CpvOverviewCqa(BaseModel):
    batch_count: int = 0
    standard_code: str = ""
    rows: list[CpvOverviewCqaRow] = Field(default_factory=list)


class CpvOverviewCppRow(BaseModel):
    """工艺参数速览行。"""

    id: uuid.UUID
    name: str
    unit: str | None = None
    lower_limit: float | None = None
    upper_limit: float | None = None
    control_lower: float | None = None
    control_upper: float | None = None
    last_value: str | None = None
    last_batch_no: str | None = None
    over_control: int = 0
    over_internal: int = 0
    status: str = "正常"


class CpvOverviewCpp(BaseModel):
    batch_count: int = 0
    rows: list[CpvOverviewCppRow] = Field(default_factory=list)


class CpvOverview(BaseModel):
    cqa: CpvOverviewCqa | None = None
    cpp: CpvOverviewCpp | None = None


class CpvOverviewApiResponse(DataResponse[CpvOverview]):
    pass


__all__ = [
    "CpvOverviewCqaRow",
    "CpvOverviewCqa",
    "CpvOverviewCppRow",
    "CpvOverviewCpp",
    "CpvOverview",
    "CpvOverviewApiResponse",
]
