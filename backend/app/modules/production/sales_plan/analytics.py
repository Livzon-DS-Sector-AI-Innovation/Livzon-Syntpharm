"""销售分析查询（M3）：计划准确率 / 客户与业务员结构 / 产能利用率。

口径（2026-12-15 用户确认）：
- plan-accuracy：按 product + standard，计划销量（有效销售计划汇总行的对外销量）vs 实际销量（发货导入量）达成率；
- customer-structure：按客户类型 / 客户 / 业务员的销量与占比；
- capacity-utilization：按产品，结账库存 + 生产下达产能 vs 销量与缺口，利用率 = 销量 / 产能。
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.production.sales_plan.repository import SalesPlanRepository
from app.modules.production.sales_plan.schemas import (
    CapacityUtilizationResponse,
    CapacityUtilizationRow,
    CustomerStructureResponse,
    CustomerStructureRow,
    CustomerTypeStructureRow,
    PlanAccuracyResponse,
    PlanAccuracyRow,
    SalespersonStructureRow,
)
from app.modules.production.sales_plan.service import _month_range

_QUANT = Decimal("0.01")
_RATE_QUANT = Decimal("0.0001")
_ZERO = Decimal("0.00")
_WIDE_START = date(1900, 1, 1)
_WIDE_END = date(9999, 12, 31)


def _qty(value: Decimal) -> Decimal:
    return value.quantize(_QUANT, rounding=ROUND_HALF_UP)


def _rate(numerator: Decimal, denominator: Decimal) -> Decimal | None:
    if denominator <= 0:
        return None
    return (numerator / denominator).quantize(_RATE_QUANT, rounding=ROUND_HALF_UP)


class SalesAnalyticsService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repository = SalesPlanRepository(session)

    async def plan_accuracy(self, plan_month: str | None) -> PlanAccuracyResponse:
        """计划准确率：计划销量按对外销量口径（排除内供 / 关联方 / 自用），实际销量为发货导入量。"""
        summaries = await self.repository.list_summaries_by_month(plan_month)
        planned_by_scope: dict[tuple[uuid.UUID, str], Decimal] = defaultdict(lambda: _ZERO)
        for summary, _plan in summaries:
            planned_by_scope[(summary.product_id, summary.standard)] += summary.external_qty_kg
        if plan_month:
            start, end = _month_range(plan_month)
        else:
            start, end = _WIDE_START, _WIDE_END
        actual_by_scope = await self.repository.sum_shipments_by_scope(start, end)
        scopes = set(planned_by_scope) | set(actual_by_scope)
        products = {
            row.id: row for row in await self.repository.list_products_by_ids(list({scope[0] for scope in scopes}))
        }
        rows: list[PlanAccuracyRow] = []
        for product_id, standard in scopes:
            product = products.get(product_id)
            planned = _qty(planned_by_scope.get((product_id, standard), _ZERO))
            actual = _qty(actual_by_scope.get((product_id, standard), _ZERO))
            rows.append(
                PlanAccuracyRow(
                    product_id=product_id,
                    product_code=product.code if product is not None else "",
                    product_name=product.name if product is not None else "",
                    standard=standard,
                    planned_qty_kg=planned,
                    actual_qty_kg=actual,
                    achievement_rate=_rate(actual, planned),
                )
            )
        rows.sort(key=lambda row: (row.product_name, row.product_code, row.standard))
        return PlanAccuracyResponse(plan_month=plan_month, rows=rows)

    async def customer_structure(self, plan_month: str | None) -> CustomerStructureResponse:
        lines = await self.repository.list_lines_detail_by_month(plan_month)
        customers = {row.id: row for row in await self.repository.list_customers()}
        salespeople = {
            row.id: row
            for row in await self.repository.list_salespeople_by_ids(list({line.salesperson_id for line in lines}))
        }
        total = _qty(sum((line.planned_qty_kg for line in lines), _ZERO))

        by_type: dict[str, Decimal] = defaultdict(lambda: _ZERO)
        by_customer: dict[uuid.UUID, Decimal] = defaultdict(lambda: _ZERO)
        by_salesperson: dict[uuid.UUID, Decimal] = defaultdict(lambda: _ZERO)
        for line in lines:
            customer = customers.get(line.customer_id)
            customer_type = customer.customer_type if customer is not None else "unknown"
            by_type[customer_type] += line.planned_qty_kg
            by_customer[line.customer_id] += line.planned_qty_kg
            by_salesperson[line.salesperson_id] += line.planned_qty_kg

        type_rows = [
            CustomerTypeStructureRow(customer_type=key, qty_kg=_qty(value), ratio=_rate(value, total))
            for key, value in by_type.items()
        ]
        type_rows.sort(key=lambda row: (-row.qty_kg, row.customer_type))

        customer_rows = [
            CustomerStructureRow(
                customer_id=customer_id,
                customer_name=customers[customer_id].name if customer_id in customers else "",
                qty_kg=_qty(value),
                ratio=_rate(value, total),
            )
            for customer_id, value in by_customer.items()
        ]
        customer_rows.sort(key=lambda row: (-row.qty_kg, row.customer_name))

        salesperson_rows = [
            SalespersonStructureRow(
                salesperson_id=salesperson_id,
                salesperson_name=salespeople[salesperson_id].name if salesperson_id in salespeople else "",
                qty_kg=_qty(value),
                ratio=_rate(value, total),
            )
            for salesperson_id, value in by_salesperson.items()
        ]
        salesperson_rows.sort(key=lambda row: (-row.qty_kg, row.salesperson_name))

        return CustomerStructureResponse(
            plan_month=plan_month,
            total_qty_kg=total,
            by_customer_type=type_rows,
            by_customer=customer_rows,
            by_salesperson=salesperson_rows,
        )

    async def capacity_utilization(self, plan_month: str | None) -> CapacityUtilizationResponse:
        summaries = await self.repository.list_summaries_by_month(plan_month)
        sales_by_product: dict[uuid.UUID, Decimal] = defaultdict(lambda: _ZERO)
        for summary, _plan in summaries:
            sales_by_product[summary.product_id] += summary.sales_qty_kg
        stock_by_product: dict[uuid.UUID, Decimal] = defaultdict(lambda: _ZERO)
        for snapshot in await self.repository.list_snapshots_by_month(plan_month):
            stock_by_product[snapshot.product_id] += snapshot.closing_stock_kg
        capacity_by_product = await self.repository.production_capacity_by_product(plan_month)
        product_ids = set(sales_by_product) | set(stock_by_product) | set(capacity_by_product)
        products = {row.id: row for row in await self.repository.list_products_by_ids(list(product_ids))}
        rows: list[CapacityUtilizationRow] = []
        for product_id in product_ids:
            product = products.get(product_id)
            stock = _qty(stock_by_product.get(product_id, _ZERO))
            capacity = _qty(capacity_by_product.get(product_id, _ZERO))
            sales = _qty(sales_by_product.get(product_id, _ZERO))
            available = _qty(stock + capacity)
            gap = _qty(sales - available)
            rows.append(
                CapacityUtilizationRow(
                    product_id=product_id,
                    product_code=product.code if product is not None else "",
                    product_name=product.name if product is not None else "",
                    closing_stock_kg=stock,
                    capacity_qty_kg=capacity,
                    sales_qty_kg=sales,
                    gap_qty_kg=gap if gap > 0 else _ZERO,
                    utilization_rate=_rate(sales, capacity),
                )
            )
        rows.sort(key=lambda row: (row.product_name, row.product_code))
        return CapacityUtilizationResponse(plan_month=plan_month, rows=rows)
