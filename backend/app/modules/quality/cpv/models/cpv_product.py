"""CPV Product ORM model."""

import uuid

from sqlalchemy import ForeignKey, Index, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.base_model import BaseModel


class CpvProduct(BaseModel):
    """持续工艺验证产品表（品种来自质量检验台账，不再独立维护）"""

    __tablename__ = "cpv_products"
    __table_args__ = (
        Index(
            "uq_cpv_products_qc_product",
            "qc_product_id",
            unique=True,
            postgresql_where=text("is_deleted = false AND qc_product_id IS NOT NULL"),
        ),
        {"schema": "quality", "comment": "CPV产品表"},
    )

    name: Mapped[str] = mapped_column(String(200), nullable=False, comment="产品名称")
    qc_product_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("quality.qc_products.id"), nullable=True, comment="绑定的质量检验品种"
    )
    specification: Mapped[str | None] = mapped_column(String(200), nullable=True, comment="规格")
    process_version: Mapped[str | None] = mapped_column(String(50), nullable=True, comment="工艺版本")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active", comment="状态: active/inactive")
    description: Mapped[str | None] = mapped_column(Text, nullable=True, comment="备注描述")
