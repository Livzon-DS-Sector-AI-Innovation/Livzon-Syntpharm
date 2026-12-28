"""Environment module ORM models (schema: environment)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.base_model import BaseModel

_SCHEMA = "environment"


class EnvReportBatch(BaseModel):
    """检测报告批量上传批次。"""

    __tablename__ = "env_report_batches"
    __table_args__ = (
        Index("ix_env_report_batches_type_status", "report_type", "status"),
        {"schema": _SCHEMA},
    )

    report_type: Mapped[str] = mapped_column(String(20), nullable=False, comment="报告类型：gas/water/ldar")
    total_files: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    processed_files: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    failed_files: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="queued",
        server_default="queued",
        comment="批次状态：queued/processing/completed/partial_failed/failed",
    )
    job_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True, comment="后台任务ID")
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True, comment="批次级错误")


class EnvReportDocument(BaseModel):
    """检测报告 PDF 原件与单份识别结果。"""

    __tablename__ = "env_report_documents"
    __table_args__ = (
        Index("ix_env_report_docs_batch_id", "batch_id"),
        Index("ix_env_report_docs_sha256", "file_sha256"),
        {"schema": _SCHEMA},
    )

    batch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey(f"{_SCHEMA}.env_report_batches.id", ondelete="CASCADE"),
        nullable=False,
    )
    report_type: Mapped[str] = mapped_column(String(20), nullable=False, comment="报告类型：gas/water/ldar")
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    file_size: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    file_sha256: Mapped[str] = mapped_column(String(64), nullable=False, comment="文件SHA-256哈希")
    storage_key: Mapped[str | None] = mapped_column(String(512), nullable=True, comment="MinIO对象键")
    mime_type: Mapped[str] = mapped_column(String(100), nullable=False, default="application/pdf")
    parse_status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="pending",
        server_default="pending",
        comment="识别状态：pending/processing/parsed/failed",
    )
    parse_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    parse_channel: Mapped[str | None] = mapped_column(String(20), nullable=True, comment="识别通道：text/vision/mixed")
    is_duplicate_file: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false", comment="是否与历史文件哈希重复"
    )
    extracted_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    raw_llm_output: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)


class GasMonitoringRecord(BaseModel):
    """废气排放口检测台账。"""

    __tablename__ = "env_gas_monitoring_records"
    __table_args__ = (
        Index("ix_env_gas_records_status_year", "status", "report_year"),
        Index("ix_env_gas_records_outlet_item", "standard_outlet_name", "standard_item_name"),
        Index("ix_env_gas_records_test_date", "test_date"),
        Index("ix_env_gas_records_document_id", "document_id"),
        Index(
            "uq_env_gas_confirmed",
            "standard_outlet_name",
            "test_date",
            "standard_item_name",
            unique=True,
            postgresql_where=text("status = 'confirmed' AND is_deleted = false"),
        ),
        {"schema": _SCHEMA},
    )

    document_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey(f"{_SCHEMA}.env_report_documents.id"),
        nullable=True,
    )
    outlet_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="报告原始排放口名称")
    standard_outlet_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="标准化排放口名称")
    test_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="检测日期")
    report_year: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="归属年度")
    report_month: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="归属月份")
    report_no: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="报告编号")
    item_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="报告原始检测项目")
    standard_item_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="标准化检测项目")
    raw_value: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="原始结果文本")
    numeric_value: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True, comment="数值")
    is_below_detection: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false", comment="是否低于检出限/未检出"
    )
    detection_limit: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True, comment="检出限数值")
    value_type: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="measured",
        server_default="measured",
        comment="数值口径：measured/converted/rate",
    )
    unit: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="单位")
    remark: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="pending_review",
        server_default="pending_review",
        comment="状态：pending_review/confirmed/voided",
    )
    missing_fields: Mapped[list[str]] = mapped_column(
        JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"), comment="缺失/待补充字段"
    )
    void_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    voided_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("identity.users.id"), nullable=True)
    voided_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class WaterMonitoringRecord(BaseModel):
    """废水检测台账。"""

    __tablename__ = "env_water_monitoring_records"
    __table_args__ = (
        Index("ix_env_water_records_status_year", "status", "report_year"),
        Index("ix_env_water_records_outlet_item", "standard_outlet_name", "standard_item_name"),
        Index("ix_env_water_records_test_date", "test_date"),
        Index("ix_env_water_records_document_id", "document_id"),
        Index(
            "uq_env_water_confirmed",
            "standard_outlet_name",
            "test_date",
            "standard_item_name",
            unique=True,
            postgresql_where=text("status = 'confirmed' AND is_deleted = false"),
        ),
        {"schema": _SCHEMA},
    )

    document_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey(f"{_SCHEMA}.env_report_documents.id"),
        nullable=True,
    )
    outlet_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="报告原始监测点位/排放口")
    standard_outlet_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="标准化监测点位/排放口")
    test_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="检测日期")
    report_year: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="归属年度")
    report_month: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="归属月份")
    report_no: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="报告编号")
    item_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="报告原始检测项目")
    standard_item_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="标准化检测项目")
    raw_value: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="原始结果文本")
    numeric_value: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True, comment="数值")
    is_below_detection: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false", comment="是否低于检出限/未检出"
    )
    detection_limit: Mapped[Decimal | None] = mapped_column(Numeric(18, 6), nullable=True, comment="检出限数值")
    value_type: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="measured",
        server_default="measured",
        comment="数值口径：measured/converted/rate",
    )
    unit: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="单位")
    remark: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="pending_review",
        server_default="pending_review",
        comment="状态：pending_review/confirmed/voided",
    )
    missing_fields: Mapped[list[str]] = mapped_column(
        JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"), comment="缺失/待补充字段"
    )
    void_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    voided_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("identity.users.id"), nullable=True)
    voided_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class LdarRecord(BaseModel):
    """LDAR 季度检测台账。"""

    __tablename__ = "env_ldar_records"
    __table_args__ = (
        Index("ix_env_ldar_records_year_quarter", "year", "quarter"),
        Index("ix_env_ldar_records_document_id", "document_id"),
        Index(
            "uq_env_ldar_confirmed",
            "year",
            "quarter",
            unique=True,
            postgresql_where=text("status = 'confirmed' AND is_deleted = false"),
        ),
        {"schema": _SCHEMA},
    )

    document_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey(f"{_SCHEMA}.env_report_documents.id"),
        nullable=True,
    )
    year: Mapped[int] = mapped_column(Integer, nullable=False, comment="年度")
    quarter: Mapped[int] = mapped_column(Integer, nullable=False, comment="季度 1-4")
    report_no: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="报告编号")
    component_counts: Mapped[dict[str, int]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
        comment="各类组件数量字典（泵/法兰/阀门等）",
    )
    total_components: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0", comment="组件合计"
    )
    leak_rate: Mapped[Decimal | None] = mapped_column(Numeric(10, 4), nullable=True, comment="全厂泄漏率(%)")
    pre_repair_emission_kg: Mapped[Decimal | None] = mapped_column(
        Numeric(18, 4), nullable=True, comment="维修前排放量(kg)"
    )
    post_repair_emission_kg: Mapped[Decimal | None] = mapped_column(
        Numeric(18, 4), nullable=True, comment="维修后排放量(kg)"
    )
    voc_generation_kg: Mapped[Decimal | None] = mapped_column(
        Numeric(18, 4), nullable=True, comment="挥发性有机物产生量(kg)=维修前+维修后"
    )
    calculation_status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="uncalculable",
        server_default="uncalculable",
        comment="计算状态：calculated/uncalculable",
    )
    remark: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="pending_review",
        server_default="pending_review",
        comment="状态：pending_review/confirmed/voided",
    )
    missing_fields: Mapped[list[str]] = mapped_column(
        JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb")
    )
    void_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    voided_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("identity.users.id"), nullable=True)
    voided_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class DictionaryAlias(BaseModel):
    """统一别名对照字典（排放口/检测项目/危废名称/车间简称）。"""

    __tablename__ = "env_dictionary_aliases"
    __table_args__ = (
        Index("ix_env_dict_aliases_type", "dict_type"),
        Index(
            "uq_env_dict_alias_active",
            "dict_type",
            "alias_name",
            unique=True,
            postgresql_where=text("is_deleted = false"),
        ),
        {"schema": _SCHEMA},
    )

    dict_type: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        comment="字典类型：outlet/test_item/waste_name/workshop",
    )
    alias_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="简称/别名")
    standard_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="标准名称")
    standard_code: Mapped[str | None] = mapped_column(
        String(64), nullable=True, comment="标准编码（车间存hr.departments.code，危废可存废物代码）"
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    remark: Mapped[str | None] = mapped_column(Text, nullable=True)


class HazardousWasteRecord(BaseModel):
    """危废入库台账。"""

    __tablename__ = "env_hazardous_waste_records"
    __table_args__ = (
        Index("ix_env_waste_date", "inbound_date"),
        Index("ix_env_waste_workshop_code", "workshop_code"),
        Index("ix_env_waste_status", "status"),
        Index("ix_env_waste_dup_key", "inbound_date", "workshop_code", "standard_waste_name"),
        UniqueConstraint("feishu_message_id", name="uq_env_waste_feishu_message_id"),
        UniqueConstraint("feishu_record_id", name="uq_env_waste_feishu_record_id"),
        {"schema": _SCHEMA},
    )

    inbound_date: Mapped[date] = mapped_column(Date, nullable=False, comment="入库日期")
    workshop_code: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="车间部门编码（权限范围键）")
    workshop_name: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="车间名称")
    standard_waste_name: Mapped[str | None] = mapped_column(String(200), nullable=True, comment="标准危废名称")
    raw_waste_name: Mapped[str | None] = mapped_column(String(200), nullable=True, comment="原始危废名称/简称")
    raw_message: Mapped[str | None] = mapped_column(Text, nullable=True, comment="群消息原文")
    weight_kg: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True, comment="入库重量(kg)")
    unit: Mapped[str] = mapped_column(String(32), nullable=False, default="kg", server_default="kg")
    source: Mapped[str] = mapped_column(
        String(20), nullable=False, default="manual", server_default="manual", comment="来源：auto/manual"
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="pending",
        server_default="pending",
        comment="状态：pending/confirmed/voided",
    )
    is_possible_duplicate: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false", comment="是否疑似重复"
    )
    feishu_message_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    feishu_record_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    sync_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="pending_push",
        server_default="pending_push",
        comment="多维表同步状态：synced/pending_push/failed/bitable_deleted_review",
    )
    sync_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    remark: Mapped[str | None] = mapped_column(Text, nullable=True)
    void_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    voided_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("identity.users.id"), nullable=True)
    voided_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ActivatedCarbonRecord(BaseModel):
    """活性炭换炭台账。"""

    __tablename__ = "env_activated_carbon_records"
    __table_args__ = (
        Index("ix_env_carbon_workshop_code", "workshop_code"),
        Index("ix_env_carbon_next_due_date", "next_due_date"),
        Index("ix_env_carbon_status", "status"),
        {"schema": _SCHEMA},
    )

    workshop_code: Mapped[str] = mapped_column(String(64), nullable=False, comment="车间部门编码（权限范围键）")
    workshop_name: Mapped[str] = mapped_column(String(128), nullable=False, comment="车间名称")
    facility_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="吸附设施/点位")
    last_replaced_date: Mapped[date] = mapped_column(Date, nullable=False, comment="本次换炭日期")
    cycle_days: Mapped[int] = mapped_column(
        Integer, nullable=False, default=90, server_default="90", comment="换炭周期（天）"
    )
    next_due_date: Mapped[date] = mapped_column(Date, nullable=False, comment="下次换炭期限")
    owner_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("identity.users.id"), nullable=True)
    owner_name: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="负责人姓名快照")
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="not_due",
        server_default="not_due",
        comment="状态：not_due/reminded_30d/reminded_15d/replaced/overdue/voided",
    )
    remark: Mapped[str | None] = mapped_column(Text, nullable=True)
    void_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    voided_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("identity.users.id"), nullable=True)
    voided_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ActivatedCarbonHistory(BaseModel):
    """活性炭历次换炭记录。"""

    __tablename__ = "env_activated_carbon_histories"
    __table_args__ = (
        Index("ix_env_carbon_hist_record_id", "record_id"),
        {"schema": _SCHEMA},
    )

    record_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey(f"{_SCHEMA}.env_activated_carbon_records.id", ondelete="CASCADE"),
        nullable=False,
    )
    replaced_date: Mapped[date] = mapped_column(Date, nullable=False)
    previous_due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    new_due_date: Mapped[date] = mapped_column(Date, nullable=False)
    cycle_days: Mapped[int] = mapped_column(Integer, nullable=False)
    operator_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("identity.users.id"), nullable=True)
    operator_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    remark: Mapped[str | None] = mapped_column(Text, nullable=True)


class ActivatedCarbonReminderLog(BaseModel):
    """活性炭到期提醒发送防重日志。"""

    __tablename__ = "env_activated_carbon_reminder_logs"
    __table_args__ = (
        UniqueConstraint(
            "record_id",
            "next_due_date",
            "reminder_stage",
            name="uq_env_carbon_reminder_once",
        ),
        {"schema": _SCHEMA},
    )

    record_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey(f"{_SCHEMA}.env_activated_carbon_records.id", ondelete="CASCADE"),
        nullable=False,
    )
    next_due_date: Mapped[date] = mapped_column(Date, nullable=False)
    reminder_stage: Mapped[str] = mapped_column(String(16), nullable=False, comment="提醒阶段：30d/15d")
    recipient_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("identity.users.id"), nullable=True)
    recipient_open_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    send_status: Mapped[str] = mapped_column(String(32), nullable=False, comment="状态：sent/failed/skipped_no_openid")
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class MonitoringPlan(BaseModel):
    """年度自行监测计划主表（支持覆盖保留历史版本）。"""

    __tablename__ = "env_monitoring_plans"
    __table_args__ = (
        Index("ix_env_monitoring_plans_year_active", "year", "is_active"),
        {"schema": _SCHEMA},
    )

    year: Mapped[int] = mapped_column(Integer, nullable=False, comment="计划年度")
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    file_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    storage_key: Mapped[str | None] = mapped_column(String(512), nullable=True)
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("identity.users.id"), nullable=True)
    uploaded_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    remark: Mapped[str | None] = mapped_column(Text, nullable=True)


class MonitoringPlanItem(BaseModel):
    """年度自行监测计划明细（排放口×月份×项目）。"""

    __tablename__ = "env_monitoring_plan_items"
    __table_args__ = (
        Index("ix_env_plan_items_plan_type_month", "plan_id", "monitoring_type", "planned_month"),
        {"schema": _SCHEMA},
    )

    plan_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey(f"{_SCHEMA}.env_monitoring_plans.id", ondelete="CASCADE"),
        nullable=False,
    )
    monitoring_type: Mapped[str] = mapped_column(String(20), nullable=False, comment="类型：gas/water")
    outlet_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="原始排放口/点位")
    standard_outlet_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="标准化排放口/点位")
    item_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="原始检测项目")
    standard_item_name: Mapped[str] = mapped_column(String(200), nullable=False, comment="标准化检测项目")
    planned_month: Mapped[int] = mapped_column(Integer, nullable=False, comment="计划月份 1-12")
    remark: Mapped[str | None] = mapped_column(Text, nullable=True)
