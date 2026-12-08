"""drop warehouse supplier report extractions table

Revision ID: 0241_drop_supplier_report_extractions
Revises: 0240_warehouse_material_master
Create Date: 2026-12-08

下线「入库管理 → 报告单识别」功能并补齐台账字段注释漂移：
- 移除 raw_material_inbound_records 与 tanker_inbound_records 的 report_extraction_id 外键列；
- 删除 warehouse.supplier_report_extractions 表及索引；
- 同步 0238 遗留的 material_attribute 列注释（物料属性 → 物态/物料属性）。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID

from alembic import op

revision: str = "0241_drop_supplier_report_extractions"
down_revision: str | None = "0240_warehouse_material_master"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _audit_columns() -> list[sa.Column]:
    """BaseModel 的公共列。"""
    return [
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("created_by", UUID(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("updated_by", UUID(as_uuid=True), sa.ForeignKey("identity.users.id"), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    ]


def upgrade() -> None:
    op.drop_column("raw_material_inbound_records", "report_extraction_id", schema="warehouse")
    op.drop_column("tanker_inbound_records", "report_extraction_id", schema="warehouse")
    op.drop_index(
        "ix_warehouse_report_extractions_job_id",
        table_name="supplier_report_extractions",
        schema="warehouse",
    )
    op.drop_index(
        "ix_warehouse_report_extractions_status",
        table_name="supplier_report_extractions",
        schema="warehouse",
    )
    op.drop_table("supplier_report_extractions", schema="warehouse")
    for table_name in ("raw_material_inbound_records", "tanker_inbound_records"):
        op.alter_column(
            table_name,
            "material_attribute",
            existing_type=sa.String(128),
            existing_nullable=True,
            comment="物态/物料属性",
            existing_comment="物料属性",
            schema="warehouse",
        )


def downgrade() -> None:
    for table_name in ("raw_material_inbound_records", "tanker_inbound_records"):
        op.alter_column(
            table_name,
            "material_attribute",
            existing_type=sa.String(128),
            existing_nullable=True,
            comment="物料属性",
            existing_comment="物态/物料属性",
            schema="warehouse",
        )
    op.create_table(
        "supplier_report_extractions",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("file_name", sa.String(255), nullable=False, comment="原始文件名"),
        sa.Column("file_object_key", sa.String(512), nullable=False, comment="MinIO 对象路径"),
        sa.Column("file_mime_type", sa.String(128), nullable=True, comment="文件 MIME 类型"),
        sa.Column("job_id", UUID(as_uuid=True), nullable=True, comment="核心任务 ID"),
        sa.Column(
            "status",
            sa.String(20),
            server_default="pending",
            nullable=False,
            comment="状态：pending/processing/extracted/confirmed/written_to_excel/failed",
        ),
        sa.Column("extracted_data", JSONB, nullable=True, comment="识别原始字段"),
        sa.Column("confirmed_data", JSONB, nullable=True, comment="人工校对后字段"),
        sa.Column("excel_write_status", sa.String(20), nullable=True, comment="写请验表状态"),
        sa.Column("excel_row_ref", sa.String(64), nullable=True, comment="写请验表行引用"),
        sa.Column("error_message", sa.Text(), nullable=True, comment="失败原因"),
        *_audit_columns(),
        schema="warehouse",
        comment="原料入库-供应商报告单识别记录",
    )
    op.create_index(
        "ix_warehouse_report_extractions_status",
        "supplier_report_extractions",
        ["status"],
        schema="warehouse",
    )
    op.create_index(
        "ix_warehouse_report_extractions_job_id",
        "supplier_report_extractions",
        ["job_id"],
        schema="warehouse",
    )
    for table_name in ("raw_material_inbound_records", "tanker_inbound_records"):
        op.add_column(
            table_name,
            sa.Column(
                "report_extraction_id",
                UUID(as_uuid=True),
                sa.ForeignKey("warehouse.supplier_report_extractions.id"),
                nullable=True,
                comment="关联供应商报告单识别记录",
            ),
            schema="warehouse",
        )
