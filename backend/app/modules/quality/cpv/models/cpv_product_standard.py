"""CPV 品种启用的质量标准。"""

from __future__ import annotations

import uuid

from sqlalchemy import ForeignKey, Index, Integer, text
from sqlalchemy.orm import Mapped, mapped_column

from app.shared.base_model import BaseModel

_SCHEMA = "quality"


class CpvProductStandard(BaseModel):
    """CPV 品种 × 质量标准（勾选启用后即可切换分析）。"""

    __tablename__ = "cpv_product_standards"
    __table_args__ = (
        Index(
            "uq_cpv_product_standards_product_standard",
            "cpv_product_id",
            "qc_standard_id",
            unique=True,
            postgresql_where=text("is_deleted = false"),
        ),
        Index("ix_cpv_product_standards_product", "cpv_product_id"),
        {"schema": _SCHEMA, "comment": "CPV-品种启用的质量标准"},
    )

    cpv_product_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("quality.cpv_products.id"), nullable=False, comment="CPV 品种ID"
    )
    qc_standard_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("quality.qc_standards.id"), nullable=False, comment="质量检验标准ID"
    )
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, comment="展示排序")


__all__ = ["CpvProductStandard"]
