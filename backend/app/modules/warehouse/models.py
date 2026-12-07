"""Warehouse ORM models live here."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    Uuid,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.base_model import BaseModel


class RawMaterialInventory(BaseModel):
    __tablename__ = "raw_material_inventories"
    __table_args__ = (
        Index("ix_warehouse_raw_materials_code", "code"),
        Index("ix_warehouse_raw_materials_product_line", "product_line"),
        Index("ix_warehouse_raw_materials_import_key", "import_key", unique=True),
        {"schema": "warehouse"},
    )

    source_id: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="来源记录 ID")
    code: Mapped[str] = mapped_column(String(64), nullable=False, comment="物料编码")
    name: Mapped[str] = mapped_column(String(255), nullable=False, comment="物料名称")
    spec: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="规格")
    unit: Mapped[str | None] = mapped_column(String(32), nullable=True, comment="单位")
    available: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="可用库存")
    safety: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="安全库存")
    last_month: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="上月库存/用量")
    two_months_ago: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="前月库存/用量")
    today_balance: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="今日结存")
    front_stock: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="前台库存")
    this_month_use: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="本月用量")
    warning: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="预警")
    product_line: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="使用产品/类别")
    erp_no: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="ERP 编号")
    delivery: Mapped[str | None] = mapped_column(Text, nullable=True, comment="到货时间")
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")
    import_key: Mapped[str] = mapped_column(String(64), nullable=False, comment="导入唯一键")
    source: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="数据来源")
    last_synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=datetime.utcnow,
        server_default=func.now(),
        comment="最近同步时间",
    )


class PackagingMaterialInventory(BaseModel):
    __tablename__ = "packaging_material_inventories"
    __table_args__ = (
        Index("ix_warehouse_packaging_materials_code", "code"),
        Index("ix_warehouse_packaging_materials_product_line", "product_line"),
        Index(
            "ix_warehouse_packaging_materials_import_key",
            "import_key",
            unique=True,
        ),
        {"schema": "warehouse"},
    )

    source_id: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="来源记录 ID")
    code: Mapped[str] = mapped_column(String(64), nullable=False, comment="包材编码")
    name: Mapped[str] = mapped_column(String(255), nullable=False, comment="名称")
    spec: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="规格")
    batch: Mapped[str | None] = mapped_column(Text, nullable=True, comment="批次")
    available: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="可用库存")
    safety: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="安全库存")
    last_month: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="上月库存/用量")
    two_months_ago: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="前月库存/用量")
    today_balance: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="今日结存")
    front_stock: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="前台库存")
    this_month_use: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="本月用量")
    warning: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="预警")
    product_line: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="使用产品")
    erp_no: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="ERP 编号")
    delivery: Mapped[str | None] = mapped_column(Text, nullable=True, comment="到货时间")
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")
    import_key: Mapped[str] = mapped_column(String(64), nullable=False, comment="导入唯一键")
    source: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="数据来源")
    last_synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=datetime.utcnow,
        server_default=func.now(),
        comment="最近同步时间",
    )


class ProductInventory(BaseModel):
    __tablename__ = "product_inventories"
    __table_args__ = (
        Index("ix_warehouse_products_name", "name"),
        Index("ix_warehouse_products_import_key", "import_key", unique=True),
        {"schema": "warehouse"},
    )

    source_id: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="来源记录 ID")
    name: Mapped[str] = mapped_column(String(255), nullable=False, comment="产品名称")
    spec: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="包装规格")
    order_quantity: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="订单量")
    pending_quantity: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="待检数量")
    qualified_quantity: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="合格数量")
    subtotal_quantity: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="小计")
    remaining_quantity: Mapped[float] = mapped_column(Float, nullable=False, default=0, comment="剩余量")
    unit: Mapped[str | None] = mapped_column(String(32), nullable=True, comment="单位")
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")
    import_key: Mapped[str] = mapped_column(String(64), nullable=False, comment="导入唯一键")
    source: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="数据来源")
    last_synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=datetime.utcnow,
        server_default=func.now(),
        comment="最近同步时间",
    )


class WarehouseFeishuConfig(BaseModel):
    __tablename__ = "feishu_configs"
    __table_args__ = (
        Index("ix_warehouse_feishu_configs_is_active", "is_active"),
        {"schema": "warehouse"},
    )

    config_name: Mapped[str] = mapped_column(
        String(128),
        nullable=False,
        default="仓储飞书配置",
        comment="配置名称",
    )
    app_id: Mapped[str] = mapped_column(String(128), nullable=False, comment="飞书应用 App ID")
    encrypted_app_secret: Mapped[str] = mapped_column(
        String(1024), nullable=False, comment="加密后的飞书应用 App Secret"
    )
    bitable_app_token: Mapped[str] = mapped_column(String(128), nullable=False, comment="飞书多维表格 app_token")
    finished_product_app_token: Mapped[str | None] = mapped_column(
        String(128), nullable=True, comment="成品多维表格 app_token"
    )
    materials_packaging_app_token: Mapped[str | None] = mapped_column(
        String(128), nullable=True, comment="原辅料及包材多维表格 app_token"
    )
    hardware_app_token: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="五金多维表格 app_token")
    raw_material_table_id: Mapped[str | None] = mapped_column(
        String(128), nullable=True, comment="原辅料库存表 table_id"
    )
    packaging_table_id: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="包材库存表 table_id")
    product_table_id: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="成品库存表 table_id")
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default="true",
        comment="是否启用",
    )
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class WarehouseFeishuTable(BaseModel):
    __tablename__ = "feishu_tables"
    __table_args__ = (
        Index(
            "uq_warehouse_feishu_tables_domain_app_token_table_id",
            "business_domain",
            "app_token",
            "table_id",
            unique=True,
        ),
        Index(
            "ix_warehouse_feishu_tables_domain_enabled",
            "business_domain",
            "is_enabled",
        ),
        Index("ix_warehouse_feishu_tables_app_token", "app_token"),
        {"schema": "warehouse"},
    )

    business_domain: Mapped[str] = mapped_column(String(64), nullable=False, comment="仓储业务域")
    app_token: Mapped[str] = mapped_column(String(128), nullable=False, comment="飞书多维表格 app_token")
    table_id: Mapped[str] = mapped_column(String(128), nullable=False, comment="飞书多维表格 table_id")
    name: Mapped[str] = mapped_column(String(255), nullable=False, comment="数据表名称")
    revision: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="飞书表 revision")
    last_discovered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=datetime.utcnow,
        server_default=func.now(),
        comment="最近发现时间",
    )
    last_event_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, comment="最近事件时间"
    )
    is_enabled: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default="false",
        comment="是否启用同步与监测",
    )
    field_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0", comment="字段数量")
    record_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0", comment="记录数量"
    )
    last_synced_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, comment="最近同步时间"
    )
    sync_status: Mapped[str | None] = mapped_column(String(32), nullable=True, comment="同步状态")
    sync_error: Mapped[str | None] = mapped_column(Text, nullable=True, comment="最近同步错误")


class WarehouseFeishuField(BaseModel):
    __tablename__ = "feishu_fields"
    __table_args__ = (
        Index(
            "uq_warehouse_feishu_fields_domain_table_field",
            "business_domain",
            "app_token",
            "table_id",
            "field_id",
            unique=True,
        ),
        Index(
            "ix_warehouse_feishu_fields_table",
            "business_domain",
            "app_token",
            "table_id",
        ),
        {"schema": "warehouse"},
    )

    business_domain: Mapped[str] = mapped_column(String(64), nullable=False, comment="仓储业务域")
    app_token: Mapped[str] = mapped_column(String(128), nullable=False, comment="飞书多维表格 app_token")
    table_id: Mapped[str] = mapped_column(String(128), nullable=False, comment="飞书多维表格 table_id")
    field_id: Mapped[str] = mapped_column(String(128), nullable=False, comment="飞书字段 ID")
    field_name: Mapped[str] = mapped_column(String(255), nullable=False, comment="飞书字段名称")
    field_type: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="飞书字段类型")
    property: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True, comment="飞书字段属性")
    last_synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=datetime.utcnow,
        server_default=func.now(),
        comment="最近同步时间",
    )


class WarehouseFeishuRecord(BaseModel):
    __tablename__ = "feishu_records"
    __table_args__ = (
        Index(
            "uq_warehouse_feishu_records_domain_table_record",
            "business_domain",
            "app_token",
            "table_id",
            "record_id",
            unique=True,
        ),
        Index(
            "ix_warehouse_feishu_records_table",
            "business_domain",
            "app_token",
            "table_id",
        ),
        Index("ix_warehouse_feishu_records_search_text", "search_text"),
        {"schema": "warehouse"},
    )

    business_domain: Mapped[str] = mapped_column(String(64), nullable=False, comment="仓储业务域")
    app_token: Mapped[str] = mapped_column(String(128), nullable=False, comment="飞书多维表格 app_token")
    table_id: Mapped[str] = mapped_column(String(128), nullable=False, comment="飞书多维表格 table_id")
    record_id: Mapped[str] = mapped_column(String(128), nullable=False, comment="飞书记录 ID")
    fields: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, default=dict, comment="飞书原始字段 JSON")
    search_text: Mapped[str] = mapped_column(Text, nullable=False, default="", server_default="", comment="检索文本")
    feishu_created_time: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="飞书创建时间")
    feishu_last_modified_time: Mapped[int | None] = mapped_column(Integer, nullable=True, comment="飞书最近修改时间")
    last_synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=datetime.utcnow,
        server_default=func.now(),
        comment="最近同步时间",
    )


# ── 原料入库自动化（一期）─────────────────────────────────────────────


class InboundRecordMixin:
    """常规入库与槽车入库共用的字段（两张表结构解耦，只共享列定义）。"""

    internal_batch_no: Mapped[str] = mapped_column(String(64), nullable=False, comment="厂内批号")
    material_code: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="物料编码")
    material_name: Mapped[str] = mapped_column(String(255), nullable=False, comment="物料名称")
    spec: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="规格")
    supplier_name: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="供应商名称")
    producer_name: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="生产商")
    supplier_batch_no: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="供应商批号")
    quantity: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True, comment="到货数量")
    batch_balance: Mapped[Decimal | None] = mapped_column(
        Numeric(18, 4), nullable=True, comment="批结存量（飞书实时结存，每次同步刷新）"
    )
    unit: Mapped[str | None] = mapped_column(String(32), nullable=True, comment="单位")
    warehouse_location: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="库位")
    material_attribute: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="物态/物料属性")
    belongs_to: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="所属（头孢/非头孢等）")
    quality_status: Mapped[str | None] = mapped_column(String(32), nullable=True, comment="质量状态（合格/放行等）")
    inbound_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="入库日期")
    production_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="生产日期")
    expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="有效期至")
    retest_date: Mapped[date | None] = mapped_column(Date, nullable=True, comment="复验期至")
    operator_name: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="操作人")
    workshop_code: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="车间编码（库存权限范围预留）")
    feishu_record_id: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="飞书记录 ID（幂等键）")
    source_table_id: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="来源飞书 table_id")
    report_extraction_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("warehouse.supplier_report_extractions.id"),
        nullable=True,
        comment="关联供应商报告单识别记录",
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="inbound",
        server_default="inbound",
        comment="状态：inbound/void（作废号不回收）",
    )
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")
    raw_fields: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True, comment="飞书原始字段 JSON")
    last_synced_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, comment="最近同步时间"
    )


class RawMaterialInboundRecord(InboundRecordMixin, BaseModel):
    """常规原料入库台账。槽车物料绝不写入本表。"""

    __tablename__ = "raw_material_inbound_records"
    __table_args__ = (
        Index(
            "uq_warehouse_raw_inbound_batch_no",
            "internal_batch_no",
            unique=True,
            postgresql_where=text("is_deleted = false"),
        ),
        Index(
            "uq_warehouse_raw_inbound_feishu_record",
            "feishu_record_id",
            unique=True,
            postgresql_where=text("is_deleted = false AND feishu_record_id IS NOT NULL"),
        ),
        Index("ix_warehouse_raw_inbound_material_name", "material_name"),
        Index("ix_warehouse_raw_inbound_inbound_date", "inbound_date"),
        Index("ix_warehouse_raw_inbound_quality_status", "quality_status"),
        {"schema": "warehouse", "comment": "原料入库-常规原料入库台账"},
    )


class TankerInboundRecord(InboundRecordMixin, BaseModel):
    """槽车溶剂台账。与常规入库表解耦，避免槽车物料混入常规台账。"""

    __tablename__ = "tanker_inbound_records"
    __table_args__ = (
        Index(
            "uq_warehouse_tanker_inbound_batch_no",
            "internal_batch_no",
            unique=True,
            postgresql_where=text("is_deleted = false"),
        ),
        Index(
            "uq_warehouse_tanker_inbound_feishu_record",
            "feishu_record_id",
            unique=True,
            postgresql_where=text("is_deleted = false AND feishu_record_id IS NOT NULL"),
        ),
        Index("ix_warehouse_tanker_inbound_material_name", "material_name"),
        Index("ix_warehouse_tanker_inbound_inbound_date", "inbound_date"),
        Index("ix_warehouse_tanker_inbound_quality_status", "quality_status"),
        {"schema": "warehouse", "comment": "原料入库-槽车专用管理表"},
    )

    vehicle_no: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="车牌号")
    tank_no: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="罐号")
    gross_weight: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True, comment="毛重")
    tare_weight: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True, comment="皮重")
    net_weight: Mapped[Decimal | None] = mapped_column(Numeric(18, 4), nullable=True, comment="净重")
    matched_rule_name: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="命中的槽车规则名称")


class TankerMaterialRule(BaseModel):
    """槽车物料名称规则：命中即分配到槽车溶剂台账。"""

    __tablename__ = "tanker_material_rules"
    __table_args__ = (
        Index(
            "uq_warehouse_tanker_rules_material_name",
            "material_name",
            unique=True,
            postgresql_where=text("is_deleted = false"),
        ),
        Index("ix_warehouse_tanker_rules_active", "is_active"),
        {"schema": "warehouse", "comment": "原料入库-槽车物料名称规则"},
    )

    material_name: Mapped[str] = mapped_column(String(255), nullable=False, comment="物料名称")
    match_mode: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="exact",
        server_default="exact",
        comment="匹配方式：exact/contains",
    )
    aliases: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
        comment="别名列表",
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default="true",
        comment="是否启用",
    )
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class MaterialMaster(BaseModel):
    """物料档案（物料主数据）：独立维护，不进入库台账、不同步飞书。"""

    __tablename__ = "material_masters"
    __table_args__ = (
        Index(
            "uq_warehouse_material_masters_code",
            "material_code",
            unique=True,
            postgresql_where=text("is_deleted = false AND material_code IS NOT NULL"),
        ),
        Index("ix_warehouse_material_masters_name", "name"),
        Index("ix_warehouse_material_masters_active", "is_active"),
        {"schema": "warehouse", "comment": "物料档案（物料主数据）"},
    )

    material_code: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="物料编码")
    name: Mapped[str] = mapped_column(String(255), nullable=False, comment="物料名称")
    spec: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="规格")
    unit: Mapped[str | None] = mapped_column(String(32), nullable=True, comment="单位")
    supplier_name: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="供应商名称")
    producer_name: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="生产商")
    material_attribute: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="物态/物料属性")
    belongs_to: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="所属（头孢/非头孢等）")
    source: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="manual",
        server_default="manual",
        comment="创建来源：manual/ocr",
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default="true",
        comment="是否启用",
    )
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class InboundBatchSequence(BaseModel):
    """厂内批号流水序列。按 sequence_key 原子递增，作废不回收。"""

    __tablename__ = "inbound_batch_sequences"
    __table_args__ = (
        Index("uq_warehouse_inbound_batch_sequences_key", "sequence_key", unique=True),
        {"schema": "warehouse", "comment": "原料入库-厂内批号流水序列"},
    )

    sequence_key: Mapped[str] = mapped_column(String(32), nullable=False, comment="序列键（按日/按年）")
    last_seq: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0", comment="最近流水号")


class SupplierReportExtraction(BaseModel):
    """供应商报告单识别记录：上传 → 识别 → 人工校对 → 写入请验表。"""

    __tablename__ = "supplier_report_extractions"
    __table_args__ = (
        Index("ix_warehouse_report_extractions_status", "status"),
        Index("ix_warehouse_report_extractions_job_id", "job_id"),
        {"schema": "warehouse", "comment": "原料入库-供应商报告单识别记录"},
    )

    file_name: Mapped[str] = mapped_column(String(255), nullable=False, comment="原始文件名")
    file_object_key: Mapped[str] = mapped_column(String(512), nullable=False, comment="MinIO 对象路径")
    file_mime_type: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="文件 MIME 类型")
    job_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True, comment="核心任务 ID")
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="pending",
        server_default="pending",
        comment="状态：pending/processing/extracted/confirmed/written_to_excel/failed",
    )
    extracted_data: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True, comment="识别原始字段")
    confirmed_data: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True, comment="人工校对后字段")
    excel_write_status: Mapped[str | None] = mapped_column(String(20), nullable=True, comment="写请验表状态")
    excel_row_ref: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="写请验表行引用")
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True, comment="失败原因")


class InboundSyncLog(BaseModel):
    """入库同步执行日志：Excel→飞书、飞书→入库两个方向共用。"""

    __tablename__ = "inbound_sync_logs"
    __table_args__ = (
        Index("ix_warehouse_inbound_sync_logs_direction_started", "direction", "started_at"),
        Index("ix_warehouse_inbound_sync_logs_status", "status"),
        {"schema": "warehouse", "comment": "原料入库-同步执行日志"},
    )

    direction: Mapped[str] = mapped_column(
        String(32), nullable=False, comment="方向：excel_to_feishu/feishu_to_inbound"
    )
    trigger_type: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="manual",
        server_default="manual",
        comment="触发方式：scheduled/manual",
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="running",
        server_default="running",
        comment="状态：running/success/failed",
    )
    total_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0", comment="总条数")
    inserted_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0", comment="新增条数"
    )
    updated_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0", comment="更新条数"
    )
    tanker_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0", comment="槽车分流条数"
    )
    skipped_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0", comment="跳过条数"
    )
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True, comment="失败原因")
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="开始时间")
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="结束时间")
