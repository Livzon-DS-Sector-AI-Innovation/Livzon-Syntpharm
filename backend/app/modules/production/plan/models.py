"""生产计划矩阵（M1）。

行 = 车间 + 生产步骤，列 = 逐日；单元格只存整数批数，产量由服务端按
``batch_count × batch_size_kg`` 计算，计划表不出现批号。
事件（清场换批 / 验证与确认 / 检修与设备更换 / 外部占用）占产不计产量，支持跨月。

数量列一律 Numeric，与 production 老表的 Float 不混算。
"""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint,
    Date,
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

# 软删除行不参与唯一性判断，与 master_data / warehouse 先例一致。
_NOT_DELETED = text("is_deleted = false")


class PlanPeriodType(StrEnum):
    """周期口径：自然月 / 滚动窗口。"""

    NATURAL_MONTH = "natural_month"
    ROLLING_WINDOW = "rolling_window"


class PlanNature(StrEnum):
    """计划性质：仅量产（mass_production）计入销售达成与下限校验。"""

    FORMAL = "formal"
    MASS_PRODUCTION = "mass_production"
    TRIAL = "trial"
    RD_SAMPLE = "rd_sample"
    CONTRACT_PROCESSING = "contract_processing"
    OUTSOURCED = "outsourced"


# 计入产销比对（销售下限校验 / 达成率 / 销售侧产能聚合）的计划性质：量产 + 正式（头孢 formal）
DELIVERY_NATURES: set[str] = {str(PlanNature.MASS_PRODUCTION), str(PlanNature.FORMAL)}


class ZeroStatus(StrEnum):
    """零计划状态：全月 0 批的行必填。"""

    NO_DEMAND = "no_demand"
    STOPPED = "stopped"
    TO_SCHEDULE = "to_schedule"
    MAINTENANCE = "maintenance"


class PlanEventType(StrEnum):
    """占产事件类型（4 类，不多不少）。"""

    CLEANING = "cleaning"
    VALIDATION = "validation"
    MAINTENANCE = "maintenance"
    EXTERNAL = "external"


class OutsourceStatus(StrEnum):
    """委外状态：发出 / 部分回货 / 已核销。"""

    SENT = "sent"
    PARTIAL = "partial"
    CLOSED = "closed"


class ShortageReason(StrEnum):
    """欠产原因：与下调计划量原因同一字典，无「其他」。"""

    EQUIPMENT_FAILURE = "equipment_failure"
    MATERIAL_SHORTAGE = "material_shortage"
    STAFF_SHORTAGE = "staff_shortage"
    VALIDATION_OCCUPIED = "validation_occupied"


class PlanLine(BaseModel):
    """计划行：车间 + 生产步骤 + 批量快照。"""

    __tablename__ = "plan_lines"
    __table_args__ = (
        Index(
            "uq_production_plan_lines_scope",
            "plan_id",
            "workshop_id",
            "step_id",
            unique=True,
            postgresql_where=_NOT_DELETED,
        ),
        {"schema": SCHEMA, "comment": "生产计划行（车间 + 工序）"},
    )

    plan_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.production_plans.id"), nullable=False, comment="计划头"
    )
    workshop_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.plan_workshops.id"), nullable=False, comment="车间"
    )
    step_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.plan_steps.id"), nullable=False, comment="工序"
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.product_catalog.id"), nullable=False, comment="产出物产品档案"
    )
    batch_size_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("production.step_batch_sizes.id"),
        nullable=False,
        comment="批量配置来源",
    )
    batch_size_kg: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), nullable=False, comment="批量 KG（快照，主数据变更不影响历史计划）"
    )
    unit: Mapped[str] = mapped_column(
        String(16), nullable=False, default="KG", server_default="KG", comment="单位（固定 KG）"
    )
    plan_nature: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        comment="formal/mass_production/trial/rd_sample/contract_processing/outsourced",
    )
    zero_status: Mapped[str | None] = mapped_column(
        String(32), nullable=True, comment="no_demand/stopped/to_schedule/maintenance（全月 0 批必填）"
    )
    row_note: Mapped[str | None] = mapped_column(Text, nullable=True, comment="行备注")
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0", comment="排序")


class PlanCell(BaseModel):
    """日单元格：只存整数批数与实际批数，产量由服务端算。"""

    __tablename__ = "plan_cells"
    __table_args__ = (
        Index(
            "uq_production_plan_cells_scope",
            "line_id",
            "plan_date",
            unique=True,
            postgresql_where=_NOT_DELETED,
        ),
        {"schema": SCHEMA, "comment": "生产计划日单元格（整数批数）"},
    )

    line_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.plan_lines.id"), nullable=False, comment="计划行"
    )
    plan_date: Mapped[date] = mapped_column(Date, nullable=False, comment="日期")
    batch_count: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="计划批数（整数）")
    actual_batch_count: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="实际批数（车间填报）")
    shortage_reason: Mapped[str | None] = mapped_column(
        String(32),
        nullable=True,
        comment="欠产原因：equipment_failure/material_shortage/staff_shortage/validation_occupied",
    )
    note: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注（阶段标记等，不占产不计产量）")


class PlanEvent(BaseModel):
    """占产事件：区间内同一行不得有批数。"""

    __tablename__ = "plan_events"
    __table_args__ = (
        CheckConstraint("end_date >= start_date", name="ck_production_plan_events_date_range"),
        {"schema": SCHEMA, "comment": "计划占产事件（不计产量）"},
    )

    line_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.plan_lines.id"), nullable=False, comment="计划行"
    )
    event_type: Mapped[str] = mapped_column(
        String(32), nullable=False, comment="cleaning/validation/maintenance/external"
    )
    start_date: Mapped[date] = mapped_column(Date, nullable=False, comment="开始日期")
    end_date: Mapped[date] = mapped_column(Date, nullable=False, comment="结束日期（可跨月）")
    note: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class PlanOutsourceRecord(BaseModel):
    """委外发出 / 回货登记：不一致必须留差异说明，不自动平账。"""

    __tablename__ = "plan_outsource_records"
    __table_args__ = {"schema": SCHEMA, "comment": "计划委外发出与回货登记"}

    line_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.plan_lines.id"), nullable=False, comment="计划行"
    )
    sent_batches: Mapped[int] = mapped_column(Integer, nullable=False, comment="发出批数")
    sent_qty_kg: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, comment="发出数量 KG")
    returned_batches: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="回货批数")
    returned_qty_kg: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True, comment="回货数量 KG")
    returned_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="回货日期")
    diff_note: Mapped[str | None] = mapped_column(Text, nullable=True, comment="回货与发出差异说明")
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="sent", server_default="sent", comment="sent/partial/closed"
    )


class PlanChangeLog(BaseModel):
    """计划变更留痕：只增不删。"""

    __tablename__ = "plan_change_logs"
    __table_args__ = {"schema": SCHEMA, "comment": "计划变更留痕（只增不删）"}

    plan_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.production_plans.id"), nullable=False, comment="计划头"
    )
    line_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.plan_lines.id"), nullable=True, comment="计划行（可空）"
    )
    field: Mapped[str] = mapped_column(String(64), nullable=False, comment="变更字段")
    old_value: Mapped[str | None] = mapped_column(Text, nullable=True, comment="变更前")
    new_value: Mapped[str | None] = mapped_column(Text, nullable=True, comment="变更后")
    reason: Mapped[str] = mapped_column(Text, nullable=False, comment="变更原因")
    affected_batches: Mapped[str] = mapped_column(Text, nullable=False, comment="影响批次")
    created_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="变更人姓名")
