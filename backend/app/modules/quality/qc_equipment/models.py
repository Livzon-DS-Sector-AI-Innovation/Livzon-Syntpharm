"""QC 设备台账 ORM 模型（全部归属 quality schema）."""

from __future__ import annotations

import enum
import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    Uuid,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.base_model import Base, BaseModel


class QcEquipmentStatus(enum.StrEnum):
    """QC 设备生命周期状态（原需求 F5 + 确认表 Q7）."""

    NORMAL = "normal"  # 正常：可用
    RUNNING = "running"  # 运行：正在使用（如天平长期运行）
    MAINTENANCE = "maintenance"  # 维修
    RETIRED = "retired"  # 退役（默认隐藏、不计入到期与推送、编号永久不可复用）
    OTHER = "other"  # 其他


class QcEquipment(BaseModel):
    """QC 设备台账主表."""

    __tablename__ = "qc_equipments"
    __table_args__ = (
        # Q16：活跃设备（含退役）编号唯一；仅软删除（is_deleted=true）释放编号
        Index(
            "uq_qc_equipments_code_active",
            "equipment_code",
            unique=True,
            postgresql_where=text("is_deleted = false"),
        ),
        Index("ix_qc_equipments_deleted_status", "is_deleted", "status"),
        Index(
            "ix_qc_equipments_team_active",
            "team_dept_id",
            postgresql_where=text("is_deleted = false"),
        ),
        Index(
            "ix_qc_equipments_location_active",
            "location_id",
            postgresql_where=text("is_deleted = false"),
        ),
        Index(
            "ix_qc_equipments_owner_active",
            "owner_user_id",
            postgresql_where=text("is_deleted = false"),
        ),
        Index(
            "ix_qc_equipments_ext_due",
            "next_ext_cal_date",
            postgresql_where=text("is_deleted = false AND status != 'retired' AND need_ext_calibration = true"),
        ),
        Index(
            "ix_qc_equipments_int_due",
            "next_int_cal_date",
            postgresql_where=text("is_deleted = false AND status != 'retired' AND need_int_calibration = true"),
        ),
        CheckConstraint(
            "status IN ('normal', 'running', 'maintenance', 'retired', 'other')",
            name="ck_qc_equipments_status",
        ),
        {"schema": "quality"},
    )

    # ── 基础主数据（覆盖现行台账 15 列 + 原需求 F1–F5） ──
    equipment_code: Mapped[str] = mapped_column(String(100), nullable=False, comment="设备编号（活跃唯一）")
    name: Mapped[str] = mapped_column(String(200), nullable=False, comment="设备名称")
    manufacturer: Mapped[str | None] = mapped_column(String(200), nullable=True, comment="生产厂家")
    model_spec: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="规格型号")
    serial_no: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="出厂编号/序列号")
    asset_no: Mapped[str | None] = mapped_column(String(100), nullable=True, comment="固定资产编号")
    commissioning_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="启用日期")

    # ── 组织、位置与负责人（逻辑引用，保留名称快照兜底导入文本） ──
    team_dept_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), nullable=True, comment="归属班组/部门ID（逻辑引用 hr.departments.id）"
    )
    team_name: Mapped[str | None] = mapped_column(String(200), nullable=True, comment="归属班组名称快照")
    location_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), nullable=True, comment="存放位置ID（逻辑引用 equipment.locations.id）"
    )
    location_name: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="存放位置名称快照")
    owner_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), nullable=True, comment="QC设备负责人ID（逻辑引用 identity.users.id）"
    )
    owner_name: Mapped[str | None] = mapped_column(String(100), nullable=True, comment="QC设备负责人姓名快照")

    # ── 生命周期状态 ──
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=QcEquipmentStatus.NORMAL.value,
        server_default="normal",
        comment="设备状态：normal/running/maintenance/retired/other",
    )
    remarks: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")

    # ── 外部校准信息 ──
    need_ext_calibration: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true", comment="是否需要外部校准"
    )
    is_ext_physical_send: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
        comment="是否实物需送外校准（true 默认提前60天，false 默认提前30天）",
    )
    ext_cal_cycle_months: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="外部校准周期（月）")
    last_ext_cal_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="上次外部校准时间")
    next_ext_cal_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="下次外部校准时间")
    ext_cal_agency: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="外部校准机构")
    ext_cal_basis: Mapped[str | None] = mapped_column(Text, nullable=True, comment="外部校准依据")
    ext_cal_params: Mapped[str | None] = mapped_column(Text, nullable=True, comment="外部校准参数")
    ext_planned_cal_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="外部已安排校准计划日期")
    ext_planned_by_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), nullable=True, comment="外部校准安排人ID"
    )
    ext_planned_by_name: Mapped[str | None] = mapped_column(String(100), nullable=True, comment="外部校准安排人姓名")
    ext_planned_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, comment="外部校准标记安排时间"
    )
    ext_planned_note: Mapped[str | None] = mapped_column(String(500), nullable=True, comment="外部校准安排备注")
    ext_last_reminded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, comment="外部校准最近提醒时间"
    )

    # ── 内部校准信息 ──
    need_int_calibration: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false", comment="是否需要内部校准"
    )
    int_cal_cycle_months: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="内部校准周期（月）")
    last_int_cal_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="上次内部校准时间")
    next_int_cal_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="下次内部校准时间")
    int_cal_basis: Mapped[str | None] = mapped_column(Text, nullable=True, comment="内部校准依据")
    int_cal_params: Mapped[str | None] = mapped_column(Text, nullable=True, comment="内部校准参数")
    int_planned_cal_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="内部已安排校准计划日期")
    int_planned_by_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), nullable=True, comment="内部校准安排人ID"
    )
    int_planned_by_name: Mapped[str | None] = mapped_column(String(100), nullable=True, comment="内部校准安排人姓名")
    int_planned_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, comment="内部校准标记安排时间"
    )
    int_planned_note: Mapped[str | None] = mapped_column(String(500), nullable=True, comment="内部校准安排备注")
    int_last_reminded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, comment="内部校准最近提醒时间"
    )


class QcEquipmentAuditLog(Base):
    """ALCOA+ 永久只增不改业务审计表（不受平台 7 天清理影响）."""

    __tablename__ = "qc_equipment_audit_logs"
    __table_args__ = (
        Index("ix_qc_eq_audit_equipment_created", "equipment_id", "created_at"),
        Index("ix_qc_eq_audit_action_created", "action", "created_at"),
        Index("ix_qc_eq_audit_code", "equipment_code"),
        {"schema": "quality"},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    equipment_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), nullable=True, comment="关联设备ID（批量导入/导出可为空）"
    )
    equipment_code: Mapped[str | None] = mapped_column(String(100), nullable=True, comment="设备编号快照")
    equipment_name: Mapped[str | None] = mapped_column(String(200), nullable=True, comment="设备名称快照")
    action: Mapped[str] = mapped_column(
        String(40),
        nullable=False,
        comment=(
            "create/update/calibration_update/status_change/retire/reactivate/"
            "soft_delete/batch_import/export/schedule_marked/reminder_pushed"
        ),
    )
    operator_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True, comment="操作人ID")
    operator_name: Mapped[str] = mapped_column(String(100), nullable=False, default="系统", comment="操作人姓名快照")
    source: Mapped[str] = mapped_column(
        String(30), nullable=False, default="web", server_default="web", comment="web/feishu_card/scheduler/import"
    )
    changed_fields: Mapped[list[dict[str, Any]] | None] = mapped_column(
        JSONB, nullable=True, comment="字段级变更 [{field, label, old, new}]"
    )
    summary: Mapped[str | None] = mapped_column(Text, nullable=True, comment="操作摘要")
    batch_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True, comment="关联批次/任务ID")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), comment="操作时间"
    )


class QcEquipmentImportBatch(Base):
    """QC 设备批量导入两阶段批次表."""

    __tablename__ = "qc_equipment_import_batches"
    __table_args__ = (
        Index("ix_qc_eq_import_batch_creator", "created_by", "created_at"),
        {"schema": "quality"},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False, comment="原始文件名")
    file_object_key: Mapped[str] = mapped_column(String(500), nullable=False, comment="MinIO 对象键")
    parse_job_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), nullable=True, comment="阶段一解析任务ID"
    )
    commit_job_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), nullable=True, comment="阶段二入库任务ID"
    )
    status: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default="parsing",
        server_default="parsing",
        comment="parsing/validated/importing/completed/failed/cancelled",
    )
    total_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    valid_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    warning_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    error_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    imported_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True, comment="批次级异常信息")
    created_by: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    created_by_name: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    confirmed_by: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class QcEquipmentImportRow(Base):
    """QC 设备批量导入逐行校验暂存表."""

    __tablename__ = "qc_equipment_import_rows"
    __table_args__ = (
        Index("ix_qc_eq_import_rows_batch_status_no", "batch_id", "status", "row_no"),
        {"schema": "quality"},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    batch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("quality.qc_equipment_import_batches.id", ondelete="CASCADE"),
        nullable=False,
    )
    row_no: Mapped[int] = mapped_column(Integer, nullable=False, comment="Excel 原始行号（从2开始）")
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="valid", comment="valid/warning/error/imported"
    )
    equipment_code: Mapped[str | None] = mapped_column(String(100), nullable=True)
    equipment_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    raw_data: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, default=dict)
    normalized_data: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    errors: Mapped[list[str]] = mapped_column(JSONB, nullable=False, default=list)
    warnings: Mapped[list[str]] = mapped_column(JSONB, nullable=False, default=list)


class QcEquipmentExportTask(Base):
    """QC 设备异步导出任务记录表."""

    __tablename__ = "qc_equipment_export_tasks"
    __table_args__ = (
        Index("ix_qc_eq_export_creator_created", "created_by", "created_at"),
        {"schema": "quality"},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    job_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    mode: Mapped[str] = mapped_column(
        String(30), nullable=False, default="ledger", comment="ledger/due_external/due_internal"
    )
    filters_snapshot: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, default=dict)
    columns: Mapped[list[str]] = mapped_column(JSONB, nullable=False, default=list)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending", server_default="pending", comment="pending/running/done/failed"
    )
    row_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    file_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    file_object_key: Mapped[str | None] = mapped_column(String(500), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    created_by_name: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class QcEquipmentReminderRecipient(BaseModel):
    """QC 设备校准提醒接收人映射表（按班组/全局工程部配置）."""

    __tablename__ = "qc_equipment_reminder_recipients"
    __table_args__ = (
        Index(
            "ix_qc_eq_recipients_active_scope",
            "scope_type",
            "team_dept_id",
            postgresql_where=text("is_deleted = false AND is_active = true"),
        ),
        CheckConstraint(
            "scope_type IN ('team', 'global_engineering')",
            name="ck_qc_eq_recipients_scope_type",
        ),
        CheckConstraint(
            "cal_type IN ('all', 'external', 'internal')",
            name="ck_qc_eq_recipients_cal_type",
        ),
        CheckConstraint(
            "role_tag IN ('qc_owner', 'engineering_calibrator')",
            name="ck_qc_eq_recipients_role_tag",
        ),
        {"schema": "quality"},
    )

    scope_type: Mapped[str] = mapped_column(
        String(30), nullable=False, default="team", comment="team（按班组）/ global_engineering（全局工程部）"
    )
    team_dept_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True, comment="归属班组ID")
    team_name: Mapped[str | None] = mapped_column(String(200), nullable=True, comment="班组名称快照")
    cal_type: Mapped[str] = mapped_column(
        String(20), nullable=False, default="all", server_default="all", comment="all/external/internal"
    )
    role_tag: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="qc_owner",
        server_default="qc_owner",
        comment="qc_owner/engineering_calibrator",
    )
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), nullable=False, comment="接收人 user_id")
    user_name: Mapped[str] = mapped_column(String(100), nullable=False, comment="接收人姓名快照")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")


class QcEquipmentReminderLog(Base):
    """QC 设备校准提醒推送留痕表（不可篡改）."""

    __tablename__ = "qc_equipment_reminder_logs"
    __table_args__ = (
        Index("ix_qc_eq_reminder_logs_eq_cal_created", "equipment_id", "cal_type", "created_at"),
        Index("ix_qc_eq_reminder_logs_round", "reminder_round_id"),
        Index("ix_qc_eq_reminder_logs_created", "created_at"),
        {"schema": "quality"},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    reminder_round_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), nullable=False, default=uuid.uuid4, comment="同次同设备推送轮次ID（用于多人并发作废）"
    )
    equipment_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    equipment_code: Mapped[str] = mapped_column(String(100), nullable=False)
    equipment_name: Mapped[str] = mapped_column(String(200), nullable=False)
    cal_type: Mapped[str] = mapped_column(String(20), nullable=False, comment="external/internal")
    trigger_type: Mapped[str] = mapped_column(
        String(40),
        nullable=False,
        comment="scheduled_due/scheduled_overdue/scheduled_planned_overdue/manual_single/manual_batch",
    )
    due_date_snapshot: Mapped[date | None] = mapped_column(Date, nullable=True)
    days_remaining: Mapped[int | None] = mapped_column(Integer, nullable=True)
    recipient_user_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    recipient_name: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    feishu_open_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    feishu_message_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    feishu_card_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="sent", comment="sent/failed")
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    triggered_by: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    triggered_by_name: Mapped[str] = mapped_column(String(100), nullable=False, default="系统定时任务")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class QcEquipmentUserView(Base):
    """QC 设备台账个人自定义显示列视图（每人 1 套，独立于 identity.users）."""

    __tablename__ = "qc_equipment_user_views"
    __table_args__ = (
        Index("uq_qc_eq_user_views_user_id", "user_id", unique=True),
        {"schema": "quality"},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    visible_columns: Mapped[list[str]] = mapped_column(JSONB, nullable=False, default=list)
    column_widths: Mapped[dict[str, int] | None] = mapped_column(JSONB, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
