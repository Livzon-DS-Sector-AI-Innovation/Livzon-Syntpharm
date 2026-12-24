"""Production ORM models live here."""

import uuid
from datetime import date, datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.modules.production.master_data.models import (  # noqa: F401
    CustomerCatalog,
    PlanStep,
    PlanStepLink,
    PlanWorkshop,
    PlanWorkshopStep,
    ProductCatalog,
    Salesperson,
    StepBatchSize,
)
from app.modules.production.plan.models import (  # noqa: F401
    PlanCell,
    PlanChangeLog,
    PlanEvent,
    PlanLine,
    PlanOutsourceRecord,
)
from app.modules.production.product.models import Product  # noqa: F401
from app.modules.production.product.output_models import ProductOutput  # noqa: F401
from app.modules.production.product.sync_config_models import ProductSyncConfig  # noqa: F401
from app.modules.production.sales_plan.models import (  # noqa: F401
    InvoiceRecord,
    PlanGapItem,
    SalesDeliveryChange,
    SalesPlan,
    SalesPlanLine,
    SalesPlanSummary,
    SalesStockSnapshot,
    ShipmentRecord,
)
from app.shared.base_model import BaseModel


class BatchStatus(StrEnum):
    """批次状态枚举"""

    DRAFT = "draft"  # 草稿
    RELEASED = "released"  # 已下达
    IN_PROGRESS = "in_progress"  # 执行中
    COMPLETED = "completed"  # 已完成
    CANCELLED = "cancelled"  # 已取消


class PlanStatus(StrEnum):
    """计划状态枚举"""

    DRAFT = "draft"  # 草稿
    SUBMITTED = "submitted"  # 已提交
    REVIEWED = "reviewed"  # 已审核
    APPROVED = "approved"  # 已批准
    EXECUTING = "executing"  # 执行中
    COMPLETED = "completed"  # 已完成
    CANCELLED = "cancelled"  # 已取消
    SUPERSEDED = "superseded"  # 已被新版本替代


class TaskStatus(StrEnum):
    """任务状态枚举"""

    PENDING = "pending"  # 待执行
    ASSIGNED = "assigned"  # 已分配
    IN_PROGRESS = "in_progress"  # 执行中
    COMPLETED = "completed"  # 已完成


class Batch(BaseModel):
    """批次主表"""

    __tablename__ = "batches"
    __table_args__ = (
        UniqueConstraint("batch_no", name="uq_batches_batch_no"),
        {"schema": "production"},
    )

    batch_no: Mapped[str] = mapped_column(String(64), nullable=False, comment="批次号")
    product_code: Mapped[str] = mapped_column(String(64), nullable=False, comment="产品编码")
    product_name: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="产品名称")
    specification: Mapped[str | None] = mapped_column(String(100), nullable=True, comment="规格")
    unit: Mapped[str | None] = mapped_column(String(20), nullable=True, comment="单位")
    status: Mapped[str] = mapped_column(
        String(32),
        default="draft",
        server_default="draft",
        nullable=False,
        comment="状态",
    )
    planned_qty: Mapped[float | None] = mapped_column(Float, nullable=True, comment="计划数量")
    actual_qty: Mapped[float | None] = mapped_column(Float, nullable=True, comment="实际产出数量")
    input_qty: Mapped[float | None] = mapped_column(Float, nullable=True, comment="实际投入数量")
    production_line: Mapped[str | None] = mapped_column(String(100), nullable=True, comment="生产线")
    start_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="开始时间")
    end_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="结束时间")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")

    # 关系
    materials: Mapped[list["BatchMaterial"]] = relationship("BatchMaterial", back_populates="batch", lazy="selectin")


class BatchMaterial(BaseModel):
    """批次物料表"""

    __tablename__ = "batch_materials"
    __table_args__ = {"schema": "production"}

    batch_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("production.batches.id"),
        nullable=False,
        comment="批次ID",
    )
    material_code: Mapped[str] = mapped_column(String(64), nullable=False, comment="物料编码")
    material_name: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="物料名称")
    material_type: Mapped[str | None] = mapped_column(String(50), nullable=True, comment="物料类型")
    unit: Mapped[str | None] = mapped_column(String(20), nullable=True, comment="单位")
    planned_qty: Mapped[float | None] = mapped_column(Float, nullable=True, comment="计划用量")
    actual_qty: Mapped[float | None] = mapped_column(Float, nullable=True, comment="实际用量")
    lot_no: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="批号/批次")
    stage: Mapped[str | None] = mapped_column(String(50), nullable=True, comment="工序阶段")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")

    # 关系
    batch: Mapped["Batch"] = relationship("Batch", back_populates="materials")


class ProductionPlan(BaseModel):
    """生产计划表"""

    __tablename__ = "production_plans"
    __table_args__ = (
        UniqueConstraint("plan_no", name="uq_production_plans_plan_no"),
        {"schema": "production"},
    )

    plan_no: Mapped[str] = mapped_column(String(64), nullable=False, comment="计划编号")
    plan_name: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="计划名称")
    plan_type: Mapped[str | None] = mapped_column(String(50), nullable=True, comment="计划类型:月计划/周计划")
    plan_month: Mapped[str | None] = mapped_column(String(7), nullable=True, comment="计划月份YYYY-MM")
    status: Mapped[str] = mapped_column(
        String(32),
        default="draft",
        server_default="draft",
        nullable=False,
        comment="状态",
    )
    total_batches: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="总批次")
    completed_batches: Mapped[int | None] = mapped_column(Integer, nullable=True, default=0, comment="已完成批次")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")

    # M1：计划头扩展（周期 / 版本 / 签批 / 锁定）
    period_start: Mapped[date] = mapped_column(Date, nullable=False, comment="周期开始")
    period_end: Mapped[date] = mapped_column(Date, nullable=False, comment="周期结束")
    period_type: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="natural_month",
        server_default="natural_month",
        comment="natural_month/rolling_window",
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1", comment="版本号")
    parent_version_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("production.production_plans.id"),
        nullable=True,
        comment="上一版本计划",
    )
    prepared_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("identity.users.id"), nullable=True, comment="制表人"
    )
    prepared_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="制表人姓名")
    prepared_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="制表时间")
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("identity.users.id"), nullable=True, comment="审核人"
    )
    reviewed_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="审核人姓名")
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="审核时间")
    approved_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("identity.users.id"), nullable=True, comment="批准人"
    )
    approved_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="批准人姓名")
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="批准时间")
    is_locked: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false"), comment="签批后锁定"
    )

    # 关系
    tasks: Mapped[list["PlanTask"]] = relationship("PlanTask", back_populates="plan", lazy="selectin")


class PlanTask(BaseModel):
    """计划任务表"""

    __tablename__ = "plan_tasks"
    __table_args__ = {"schema": "production"}

    plan_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("production.production_plans.id"),
        nullable=False,
        comment="计划ID",
    )
    product_code: Mapped[str] = mapped_column(String(64), nullable=False, comment="产品编码")
    product_name: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="产品名称")
    batch_qty: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="批次数量")
    assigned_to: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("identity.users.id"),
        nullable=True,
        comment="负责人",
    )
    assigned_to_name: Mapped[str | None] = mapped_column(String(100), nullable=True, comment="负责人姓名")
    due_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="计划完成日期")
    status: Mapped[str] = mapped_column(
        String(32),
        default="pending",
        server_default="pending",
        nullable=False,
        comment="状态",
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")

    # 关系
    plan: Mapped["ProductionPlan"] = relationship("ProductionPlan", back_populates="tasks")


class LabelVerification(BaseModel):
    """标签复核记录表"""

    __tablename__ = "label_verifications"
    __table_args__ = ({"schema": "production"},)

    # 基础信息
    batch_number: Mapped[str] = mapped_column(String(32), nullable=False, comment="批号，如 QS32603006")
    product_name: Mapped[str] = mapped_column(String(128), nullable=False, comment="产品名称")
    production_date: Mapped[date] = mapped_column(Date, nullable=False, comment="生产日期")
    expiry_date: Mapped[date] = mapped_column(Date, nullable=False, comment="有效期至")

    # 桶数与重量信息
    total_barrels: Mapped[int] = mapped_column(Integer, nullable=False, comment="总桶数")
    standard_barrels: Mapped[int] = mapped_column(Integer, nullable=False, comment="整桶数")
    remainder_barrel: Mapped[int] = mapped_column(Integer, nullable=False, comment="零头桶数（0或1）")
    standard_weight: Mapped[float] = mapped_column(Float, nullable=False, comment="整桶重量（kg）")
    remainder_weight: Mapped[float] = mapped_column(Float, nullable=False, comment="零头重量（kg）")
    total_weight: Mapped[float] = mapped_column(Float, nullable=False, comment="总重量（kg）")

    # 8项结论状态（True=一致，False=不一致）
    check_batch_number: Mapped[bool] = mapped_column(Boolean, nullable=False, comment="批号对比结果")
    check_production_date: Mapped[bool] = mapped_column(Boolean, nullable=False, comment="生产日期对比结果")
    check_expiry_date: Mapped[bool] = mapped_column(Boolean, nullable=False, comment="有效期至对比结果")
    check_standard_barrels: Mapped[bool] = mapped_column(Boolean, nullable=False, comment="整桶信息对比结果")
    check_remainder_barrel: Mapped[bool] = mapped_column(Boolean, nullable=False, comment="零头信息对比结果")
    check_total_weight: Mapped[bool] = mapped_column(Boolean, nullable=False, comment="总重量对比结果")
    check_all_barrels_identified: Mapped[bool] = mapped_column(Boolean, nullable=False, comment="是否识别到每一桶")
    check_exception_handled: Mapped[bool] = mapped_column(Boolean, nullable=False, comment="异常处理结果")

    # 总体结论
    result_status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="全部一致",
        server_default="全部一致",
        comment="总体结论：全部一致/存在差异",
    )
    result_summary: Mapped[str] = mapped_column(Text, nullable=False, comment="结论摘要，如 ✅✅✅ 全部一致")

    # 视频来源信息
    video_file_key: Mapped[str] = mapped_column(String(256), nullable=False, comment="视频文件 key（用于去重）")
    video_file_name: Mapped[str] = mapped_column(String(256), nullable=True, comment="视频文件名")
    video_frame_count: Mapped[int] = mapped_column(Integer, nullable=True, comment="提取帧数")
    video_fps: Mapped[float] = mapped_column(Float, nullable=True, comment="帧率（2.0 或 3.0）")

    # 复核时间
    verification_date: Mapped[date] = mapped_column(Date, nullable=False, comment="复核日期")
    verification_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, comment="复核时间")

    # 备注
    remarks: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")
