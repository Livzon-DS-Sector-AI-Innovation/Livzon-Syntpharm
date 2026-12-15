"""销售计划（M2）。

计划头 / 客户明细 / 品名+标准汇总行 / 交期变更留痕。
明细不设合同状态、不设备货缺口字段；已定 / 待定在汇总层拆两个数值列。
全表统一 KG、两位小数，不出现「吨」。
"""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.base_model import BaseModel

SCHEMA = "production"

# 软删除行不参与唯一性判断，与 master_data / plan 先例一致。
_NOT_DELETED = text("is_deleted = false")


class SalesPlanStatus(StrEnum):
    """销售计划状态（4 值，与生产计划 8 状态不同，不复用 PLAN_STATUS）。"""

    DRAFT = "draft"
    SUBMITTED = "submitted"
    APPROVED = "approved"
    SUPERSEDED = "superseded"


class DeliveryStatus(StrEnum):
    """交期状态：由服务端按 delivery_date 是否为空派生。"""

    PENDING_SCHEDULE = "pending_schedule"
    SCHEDULED = "scheduled"


class BlankStatus(StrEnum):
    """空白行状态：无销售明细的汇总行必填。"""

    NO_DEMAND = "no_demand"
    PENDING = "pending"
    STOPPED = "stopped"
    NOT_APPLICABLE = "not_applicable"


class SalesPlan(BaseModel):
    """销售计划头。"""

    __tablename__ = "sales_plans"
    __table_args__ = (
        Index("uq_production_sales_plans_plan_no", "plan_no", unique=True, postgresql_where=_NOT_DELETED),
        {"schema": SCHEMA, "comment": "销售计划头"},
    )

    plan_no: Mapped[str] = mapped_column(String(64), nullable=False, comment="计划编号")
    plan_month: Mapped[str] = mapped_column(String(7), nullable=False, comment="计划月份 YYYY-MM")
    status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="draft",
        server_default="draft",
        comment="draft/submitted/approved/superseded",
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1", comment="版本号")
    parent_version_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("production.sales_plans.id"),
        nullable=True,
        comment="上一版本计划",
    )
    prepared_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("identity.users.id"), nullable=True, comment="制表人"
    )
    prepared_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="制表人姓名")
    prepared_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="制表时间")
    approved_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("identity.users.id"), nullable=True, comment="批准人"
    )
    approved_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="批准人姓名")
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="批准时间")
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class SalesPlanLine(BaseModel):
    """客户明细：品名 / 标准 / 客户 / 计划数量 / 业务员 / 交期 / 已发。"""

    __tablename__ = "sales_plan_lines"
    __table_args__ = (
        CheckConstraint("planned_qty_kg > 0", name="ck_production_sales_plan_lines_planned_qty_positive"),
        CheckConstraint("delivered_qty_kg >= 0", name="ck_production_sales_plan_lines_delivered_non_negative"),
        CheckConstraint(
            "delivered_qty_kg <= planned_qty_kg",
            name="ck_production_sales_plan_lines_delivered_within_planned",
        ),
        {"schema": SCHEMA, "comment": "销售计划客户明细"},
    )

    plan_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.sales_plans.id"), nullable=False, comment="计划头"
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("production.product_catalog.id"),
        nullable=False,
        comment="产品档案",
    )
    standard: Mapped[str] = mapped_column(String(32), nullable=False, comment="标准（冗余快照自产品档案）")
    customer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("production.customer_catalog.id"),
        nullable=False,
        comment="客户（只能来自客户档案，禁止内联新建）",
    )
    planned_qty_kg: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, comment="计划数量 KG")
    salesperson_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("production.salespeople.id"),
        nullable=False,
        comment="业务员档案",
    )
    delivery_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="工厂排产交货期（空=待排产）")
    delivery_status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="pending_schedule",
        server_default="pending_schedule",
        comment="pending_schedule/scheduled（服务端派生）",
    )
    batch_ref: Mapped[str | None] = mapped_column(
        String(64), nullable=True, comment="批次号（行上文本，不与批次表关联）"
    )
    delivered_qty_kg: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0.00"), server_default="0", comment="已发数量 KG"
    )
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class SalesPlanSummary(BaseModel):
    """汇总行（品名 + 标准）：自动列由服务端计算，手工列可维护。"""

    __tablename__ = "sales_plan_summaries"
    __table_args__ = (
        Index(
            "uq_production_sales_plan_summaries_scope",
            "plan_id",
            "product_id",
            "standard",
            unique=True,
            postgresql_where=_NOT_DELETED,
        ),
        {"schema": SCHEMA, "comment": "销售计划汇总行（品名+标准）"},
    )

    plan_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.sales_plans.id"), nullable=False, comment="计划头"
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("production.product_catalog.id"),
        nullable=False,
        comment="产品档案",
    )
    standard: Mapped[str] = mapped_column(String(32), nullable=False, comment="标准")
    sales_qty_kg: Mapped[Decimal] = mapped_column(
        Numeric(14, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default="0",
        comment="销量 KG（默认=明细合计，允许手工覆盖）",
    )
    internal_related_qty_kg: Mapped[Decimal] = mapped_column(
        Numeric(14, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default="0",
        comment="内供+关联方+自用 KG（自动）",
    )
    external_qty_kg: Mapped[Decimal] = mapped_column(
        Numeric(14, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default="0",
        comment="对外销量 KG（自动=销量-内供关联方）",
    )
    confirmed_qty_kg: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0.00"), server_default="0", comment="已定 KG（手工）"
    )
    pending_qty_kg: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, default=Decimal("0.00"), server_default="0", comment="待定 KG（手工）"
    )
    closing_stock_kg: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 2), nullable=True, comment="上月末结账库存 KG（M2 手工，M3 接库存快照）"
    )
    capacity_qty_kg: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 2), nullable=True, comment="本月产能 KG（M2 手工，M3 接生产下达量）"
    )
    available_qty_kg: Mapped[Decimal] = mapped_column(
        Numeric(14, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default="0",
        comment="本月可供销售 KG（自动=结账库存+本月产能，不可覆盖）",
    )
    gap_qty_kg: Mapped[Decimal] = mapped_column(
        Numeric(14, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default="0",
        comment="缺口 KG（自动=销量-可供）",
    )
    last_month_inbound_kg: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 2), nullable=True, comment="上月实际入库产能 KG（手动）"
    )
    diff_note: Mapped[str | None] = mapped_column(Text, nullable=True, comment="差异说明（超容差必填）")
    blank_status: Mapped[str | None] = mapped_column(
        String(32),
        nullable=True,
        comment="no_demand/pending/stopped/not_applicable（空白行必填）",
    )
    row_remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="行备注")


class SalesDeliveryChange(BaseModel):
    """交期留痕：首排 old_date 为空，变更保留原值；只增不删。"""

    __tablename__ = "sales_delivery_changes"
    __table_args__ = {"schema": SCHEMA, "comment": "销售计划交期变更留痕（只增不删）"}

    line_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("production.sales_plan_lines.id"),
        nullable=False,
        comment="销售明细行",
    )
    old_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="原交期（首排为空）")
    new_date: Mapped[date] = mapped_column(Date, nullable=False, comment="新交期")
    reason: Mapped[str | None] = mapped_column(Text, nullable=True, comment="变更原因（变更时必填）")
    batch_ref: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="批次号（快照）")
    changed_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("identity.users.id"), nullable=True, comment="变更人"
    )
    changed_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="变更人姓名")
    changed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()"), comment="变更时间"
    )
