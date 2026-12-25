"""生产计划主数据（M0）。

车间 / 工序 / 车间可用工序 / 工序链 / 产品档案 / 客户 / 业务员 / 批量与日批上限。
全部落在 ``production`` schema，供生产计划矩阵与销售计划引用。
"""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum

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
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.base_model import BaseModel

SCHEMA = "production"

# 软删除行不参与唯一性判断：删掉「P001」后允许再次新建同编码记录，列表里也不会出现两条同码。
_NOT_DELETED = text("is_deleted = false")


class PlanBlock(StrEnum):
    """头孢 / 非头孢。"""

    CEPHALOSPORIN = "cephalosporin"
    NON_CEPHALOSPORIN = "non_cephalosporin"


class ProductStandard(StrEnum):
    """产品标准（销售计划按「品名 + 标准」小计）。"""

    INTERNAL_NORMAL = "internal_normal"
    INTERNAL_CONSISTENCY = "internal_consistency"
    EXPORT = "export"
    SELF_USE = "self_use"
    INTERNAL_SUPPLY = "internal_supply"


class ProductType(StrEnum):
    """成品 / 中间体。"""

    FINISHED = "finished"
    INTERMEDIATE = "intermediate"


class CustomerType(StrEnum):
    """客户类型：外部 / 内供 / 关联方 / 自用。"""

    EXTERNAL = "external"
    INTERNAL_SUPPLY = "internal_supply"
    RELATED_PARTY = "related_party"
    SELF_USE = "self_use"


class PlanStepType(StrEnum):
    """工序产出物类型：中间体 / 成品。"""

    INTERMEDIATE = "intermediate"
    FINISHED = "finished"


class BatchSizeStatus(StrEnum):
    """批量配置状态。"""

    DRAFT = "draft"
    APPROVED = "approved"
    ARCHIVED = "archived"


class ProductCatalog(BaseModel):
    """产品档案：计划与销售明细共用的产品编码 / 标准 / 规格。"""

    __tablename__ = "product_catalog"
    __table_args__ = (
        Index("uq_production_product_catalog_code", "code", unique=True, postgresql_where=_NOT_DELETED),
        Index(
            "uq_production_product_catalog_name_standard",
            "name",
            "standard",
            unique=True,
            postgresql_where=_NOT_DELETED,
        ),
        {"schema": SCHEMA, "comment": "产品档案（计划用产品编码/标准/规格）"},
    )

    code: Mapped[str] = mapped_column(String(64), nullable=False, comment="产品编码")
    name: Mapped[str] = mapped_column(String(255), nullable=False, comment="品名")
    standard: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        comment="标准：internal_normal/internal_consistency/export/self_use/internal_supply",
    )
    spec: Mapped[str | None] = mapped_column(String(255), nullable=True, comment="规格")
    unit: Mapped[str] = mapped_column(
        String(16), nullable=False, default="KG", server_default="KG", comment="单位（固定 KG）"
    )
    product_type: Mapped[str] = mapped_column(String(16), nullable=False, comment="finished/intermediate")
    block: Mapped[str] = mapped_column(String(32), nullable=False, comment="cephalosporin/non_cephalosporin")
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true"), comment="是否启用"
    )
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class PlanWorkshop(BaseModel):
    """生产车间（计划侧主数据，不复用 energy 车间表）。"""

    __tablename__ = "plan_workshops"
    __table_args__ = (
        Index("uq_production_plan_workshops_code", "code", unique=True, postgresql_where=_NOT_DELETED),
        {"schema": SCHEMA, "comment": "生产计划车间"},
    )

    code: Mapped[str] = mapped_column(String(16), nullable=False, comment="车间编码")
    name: Mapped[str] = mapped_column(String(255), nullable=False, comment="车间名称")
    block: Mapped[str] = mapped_column(String(32), nullable=False, comment="cephalosporin/non_cephalosporin")
    clean_grade: Mapped[str | None] = mapped_column(String(32), nullable=True, comment="洁净级别")
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0", comment="排序")
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true"), comment="是否启用"
    )
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class PlanStep(BaseModel):
    """工序：产出物指向产品档案。"""

    __tablename__ = "plan_steps"
    __table_args__ = (
        Index("uq_production_plan_steps_code", "code", unique=True, postgresql_where=_NOT_DELETED),
        {"schema": SCHEMA, "comment": "生产计划工序"},
    )

    code: Mapped[str] = mapped_column(String(64), nullable=False, comment="工序编码")
    name: Mapped[str] = mapped_column(String(255), nullable=False, comment="工序名称")
    product_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("production.product_catalog.id"),
        nullable=False,
        comment="产出物产品档案",
    )
    step_type: Mapped[str] = mapped_column(String(16), nullable=False, comment="intermediate/finished")
    unit: Mapped[str] = mapped_column(
        String(16), nullable=False, default="KG", server_default="KG", comment="单位（固定 KG）"
    )
    yield_rate: Mapped[Decimal | None] = mapped_column(Numeric(6, 4), nullable=True, comment="收率（0-1）")
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true"), comment="是否启用"
    )
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class PlanWorkshopStep(BaseModel):
    """车间可执行的工序。"""

    __tablename__ = "plan_workshop_steps"
    __table_args__ = (
        Index(
            "uq_production_plan_workshop_steps_scope",
            "workshop_id",
            "step_id",
            unique=True,
            postgresql_where=_NOT_DELETED,
        ),
        {"schema": SCHEMA, "comment": "车间可用工序"},
    )

    workshop_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.plan_workshops.id"), nullable=False, comment="车间"
    )
    step_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.plan_steps.id"), nullable=False, comment="工序"
    )


class PlanStepLink(BaseModel):
    """工序链：下游单批耗用上游数量。"""

    __tablename__ = "plan_step_links"
    __table_args__ = (
        Index(
            "uq_production_plan_step_links_scope",
            "upstream_step_id",
            "downstream_step_id",
            unique=True,
            postgresql_where=_NOT_DELETED,
        ),
        {"schema": SCHEMA, "comment": "工序前后道关系"},
    )

    upstream_step_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.plan_steps.id"), nullable=False, comment="上游工序"
    )
    downstream_step_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.plan_steps.id"), nullable=False, comment="下游工序"
    )
    consumption_kg_per_batch: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False, comment="下游每批耗用上游 KG"
    )
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class CustomerCatalog(BaseModel):
    """客户档案（销售计划明细只能选本表客户）。"""

    __tablename__ = "customer_catalog"
    __table_args__ = (
        Index("uq_production_customer_catalog_code", "code", unique=True, postgresql_where=_NOT_DELETED),
        {"schema": SCHEMA, "comment": "销售客户档案"},
    )

    code: Mapped[str] = mapped_column(String(64), nullable=False, comment="客户编码")
    name: Mapped[str] = mapped_column(String(255), nullable=False, comment="客户名称")
    customer_type: Mapped[str] = mapped_column(
        String(32), nullable=False, comment="external/internal_supply/related_party/self_use"
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true"), comment="是否启用"
    )
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class Salesperson(BaseModel):
    """业务员档案：外部业务员无系统账号，只存姓名。"""

    __tablename__ = "salespeople"
    __table_args__ = (
        Index("uq_production_salespeople_name", "name", unique=True, postgresql_where=_NOT_DELETED),
        {"schema": SCHEMA, "comment": "销售业务员档案"},
    )

    name: Mapped[str] = mapped_column(String(64), nullable=False, comment="业务员姓名")
    identity_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("identity.users.id"), nullable=True, comment="关联系统账号"
    )
    is_external: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true"), comment="是否外部业务员"
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true"), comment="是否启用"
    )
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")


class StepBatchSize(BaseModel):
    """批量与日批上限：按「车间 + 工序 + 设备」维护，按生效日期留版本。"""

    __tablename__ = "step_batch_sizes"
    __table_args__ = (
        Index(
            "uq_production_step_batch_sizes_scope",
            "workshop_id",
            "step_id",
            text("COALESCE(equipment_code, '')"),
            "effective_from",
            unique=True,
            postgresql_where=_NOT_DELETED,
        ),
        {"schema": SCHEMA, "comment": "批量与日批上限（后台配置，计划页不展示上限）"},
    )

    workshop_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.plan_workshops.id"), nullable=False, comment="车间"
    )
    step_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("production.plan_steps.id"), nullable=False, comment="工序"
    )
    equipment_code: Mapped[str | None] = mapped_column(
        String(64), nullable=True, comment="设备编码（文本，不建跨模块外键）"
    )
    equipment_name: Mapped[str | None] = mapped_column(String(128), nullable=True, comment="设备名称")
    batch_size_kg: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, comment="批量 KG")
    daily_batch_limit: Mapped[int] = mapped_column(Integer, nullable=False, comment="日批上限（仅后台配置可见）")
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="draft", server_default="draft", comment="draft/approved/archived"
    )
    effective_from: Mapped[date] = mapped_column(Date, nullable=False, comment="生效日期")
    approved_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("identity.users.id"), nullable=True, comment="审批人"
    )
    approved_by_name: Mapped[str | None] = mapped_column(String(64), nullable=True, comment="审批人姓名")
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, comment="审批时间")
    remark: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注")
