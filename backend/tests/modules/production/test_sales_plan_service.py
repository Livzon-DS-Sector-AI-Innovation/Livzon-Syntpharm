# mypy: ignore-errors
"""销售计划（M2）服务层纯逻辑测试：标红阈值与 26 日截止日口径。"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.modules.production.sales_plan.service import _month_deadline
from app.modules.production.sales_plan.validators import QTY_TOLERANCE, is_diff_red


def test_diff_red_thresholds() -> None:
    # 差异率 > 5% 标红（500/10000 = 5% 不标红，501/10000 > 5% 标红）
    assert is_diff_red(Decimal("500.00"), Decimal("10000.00")) is False
    assert is_diff_red(Decimal("501.00"), Decimal("10000.00")) is True
    # 绝对量 > 1000KG 标红（恰好 1000 且比率不足 5% 时不标红）
    assert is_diff_red(Decimal("1000.00"), Decimal("100000.00")) is False
    assert is_diff_red(Decimal("1000.01"), Decimal("100000.00")) is True
    # 两位小数容差
    assert QTY_TOLERANCE == Decimal("0.01")


def test_month_deadline_is_26th() -> None:
    assert _month_deadline("2026-11") == date(2026, 11, 26)
    assert _month_deadline("2026-02") == date(2026, 2, 26)
