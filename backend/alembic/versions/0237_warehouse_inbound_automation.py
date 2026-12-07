"""warehouse inbound automation phase 1 tables

Revision ID: 0237_warehouse_inbound_automation
Revises: 0236_auto_close_pending_final_code_ledgers
Create Date: 2026-12-07

仓储原料入库自动化（一期）落库，全部在 warehouse schema 下，新建 6 张表：

- inbound_batch_sequences：厂内批号流水（按日/按年原子递增，作废不回收）
- tanker_material_rules：槽车物料名称规则，预置「二氯甲烷」「30% 液甲」
- supplier_report_extractions：供应商报告单识别记录
- raw_material_inbound_records：常规原料入库台账
- tanker_inbound_records：槽车专用管理表（与常规表解耦）
- inbound_sync_logs：两个方向的同步执行日志

唯一性约束用「仅未软删行唯一」的部分唯一索引，飞书记录幂等键额外要求非空。
"""

import uuid
from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID

from alembic import op

revision: str = "0237_warehouse_inbound_automation"
down_revision: str | None = "0236_auto_close_pending_final_code_ledgers"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "warehouse"
_NOT_DELETED = sa.text("is_deleted = false")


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


def _inbound_columns() -> list[sa.Column]:
    """常规入库与槽车入库共用的业务列。"""
    return [
        sa.Column("internal_batch_no", sa.String(64), nullable=False, comment="厂内批号"),
        sa.Column("material_code", sa.String(64), nullable=True, comment="物料编码"),
        sa.Column("material_name", sa.String(255), nullable=False, comment="物料名称"),
        sa.Column("spec", sa.String(255), nullable=True, comment="规格"),
        sa.Column("supplier_name", sa.String(255), nullable=True, comment="供应商名称"),
        sa.Column("supplier_batch_no", sa.String(128), nullable=True, comment="供应商批号"),
        sa.Column("quantity", sa.Numeric(18, 4), nullable=True, comment="到货数量"),
        sa.Column("unit", sa.String(32), nullable=True, comment="单位"),
        sa.Column("warehouse_location", sa.String(128), nullable=True, comment="库位"),
        sa.Column("material_attribute", sa.String(128), nullable=True, comment="物料属性"),
        sa.Column("inbound_date", sa.Date(), nullable=True, comment="入库日期"),
        sa.Column("workshop_code", sa.String(64), nullable=True, comment="车间编码（库存权限范围预留）"),
        sa.Column("feishu_record_id", sa.String(128), nullable=True, comment="飞书记录 ID（幂等键）"),
        sa.Column("source_table_id", sa.String(128), nullable=True, comment="来源飞书 table_id"),
        sa.Column(
            "report_extraction_id",
            UUID(as_uuid=True),
            sa.ForeignKey("warehouse.supplier_report_extractions.id"),
            nullable=True,
            comment="关联供应商报告单识别记录",
        ),
        sa.Column(
            "status",
            sa.String(20),
            server_default="inbound",
            nullable=False,
            comment="状态：inbound/void（作废号不回收）",
        ),
        sa.Column("remark", sa.Text(), nullable=True, comment="备注"),
        sa.Column("raw_fields", JSONB, nullable=True, comment="飞书原始字段 JSON"),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=True, comment="最近同步时间"),
    ]


def upgrade() -> None:
    # 1. 厂内批号流水
    op.create_table(
        "inbound_batch_sequences",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("sequence_key", sa.String(32), nullable=False, comment="序列键（按日/按年）"),
        sa.Column("last_seq", sa.Integer(), server_default="0", nullable=False, comment="最近流水号"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="原料入库-厂内批号流水序列",
    )
    op.create_index(
        "uq_warehouse_inbound_batch_sequences_key",
        "inbound_batch_sequences",
        ["sequence_key"],
        unique=True,
        schema=_SCHEMA,
    )

    # 2. 槽车物料名称规则
    op.create_table(
        "tanker_material_rules",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("material_name", sa.String(255), nullable=False, comment="物料名称"),
        sa.Column(
            "match_mode",
            sa.String(16),
            server_default="exact",
            nullable=False,
            comment="匹配方式：exact/contains",
        ),
        sa.Column(
            "aliases",
            JSONB,
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
            comment="别名列表",
        ),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False, comment="是否启用"),
        sa.Column("remark", sa.Text(), nullable=True, comment="备注"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="原料入库-槽车物料名称规则",
    )
    op.create_index(
        "uq_warehouse_tanker_rules_material_name",
        "tanker_material_rules",
        ["material_name"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )
    op.create_index("ix_warehouse_tanker_rules_active", "tanker_material_rules", ["is_active"], schema=_SCHEMA)

    # 3. 供应商报告单识别记录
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
        schema=_SCHEMA,
        comment="原料入库-供应商报告单识别记录",
    )
    op.create_index(
        "ix_warehouse_report_extractions_status",
        "supplier_report_extractions",
        ["status"],
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_warehouse_report_extractions_job_id",
        "supplier_report_extractions",
        ["job_id"],
        schema=_SCHEMA,
    )

    # 4. 常规原料入库台账
    op.create_table(
        "raw_material_inbound_records",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        *_inbound_columns(),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="原料入库-常规原料入库台账",
    )
    op.create_index(
        "uq_warehouse_raw_inbound_batch_no",
        "raw_material_inbound_records",
        ["internal_batch_no"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )
    op.create_index(
        "uq_warehouse_raw_inbound_feishu_record",
        "raw_material_inbound_records",
        ["feishu_record_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("is_deleted = false AND feishu_record_id IS NOT NULL"),
    )
    op.create_index(
        "ix_warehouse_raw_inbound_material_name",
        "raw_material_inbound_records",
        ["material_name"],
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_warehouse_raw_inbound_inbound_date",
        "raw_material_inbound_records",
        ["inbound_date"],
        schema=_SCHEMA,
    )

    # 5. 槽车专用管理表
    op.create_table(
        "tanker_inbound_records",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        *_inbound_columns(),
        sa.Column("vehicle_no", sa.String(64), nullable=True, comment="车牌号"),
        sa.Column("tank_no", sa.String(64), nullable=True, comment="罐号"),
        sa.Column("gross_weight", sa.Numeric(18, 4), nullable=True, comment="毛重"),
        sa.Column("tare_weight", sa.Numeric(18, 4), nullable=True, comment="皮重"),
        sa.Column("net_weight", sa.Numeric(18, 4), nullable=True, comment="净重"),
        sa.Column("matched_rule_name", sa.String(255), nullable=True, comment="命中的槽车规则名称"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="原料入库-槽车专用管理表",
    )
    op.create_index(
        "uq_warehouse_tanker_inbound_batch_no",
        "tanker_inbound_records",
        ["internal_batch_no"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=_NOT_DELETED,
    )
    op.create_index(
        "uq_warehouse_tanker_inbound_feishu_record",
        "tanker_inbound_records",
        ["feishu_record_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("is_deleted = false AND feishu_record_id IS NOT NULL"),
    )
    op.create_index(
        "ix_warehouse_tanker_inbound_material_name",
        "tanker_inbound_records",
        ["material_name"],
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_warehouse_tanker_inbound_inbound_date",
        "tanker_inbound_records",
        ["inbound_date"],
        schema=_SCHEMA,
    )

    # 6. 同步执行日志
    op.create_table(
        "inbound_sync_logs",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "direction",
            sa.String(32),
            nullable=False,
            comment="方向：excel_to_feishu/feishu_to_inbound",
        ),
        sa.Column(
            "trigger_type",
            sa.String(20),
            server_default="manual",
            nullable=False,
            comment="触发方式：scheduled/manual",
        ),
        sa.Column(
            "status",
            sa.String(20),
            server_default="running",
            nullable=False,
            comment="状态：running/success/failed",
        ),
        sa.Column("total_count", sa.Integer(), server_default="0", nullable=False, comment="总条数"),
        sa.Column("inserted_count", sa.Integer(), server_default="0", nullable=False, comment="新增条数"),
        sa.Column("updated_count", sa.Integer(), server_default="0", nullable=False, comment="更新条数"),
        sa.Column("tanker_count", sa.Integer(), server_default="0", nullable=False, comment="槽车分流条数"),
        sa.Column("skipped_count", sa.Integer(), server_default="0", nullable=False, comment="跳过条数"),
        sa.Column("error_message", sa.Text(), nullable=True, comment="失败原因"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True, comment="开始时间"),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True, comment="结束时间"),
        *_audit_columns(),
        schema=_SCHEMA,
        comment="原料入库-同步执行日志",
    )
    op.create_index(
        "ix_warehouse_inbound_sync_logs_direction_started",
        "inbound_sync_logs",
        ["direction", "started_at"],
        schema=_SCHEMA,
    )
    op.create_index("ix_warehouse_inbound_sync_logs_status", "inbound_sync_logs", ["status"], schema=_SCHEMA)

    # 槽车物料初始清单：页面可增删启停，这里只做幂等预置
    bind = op.get_bind()
    for material_name in ("二氯甲烷", "30% 液甲"):
        bind.execute(
            sa.text(
                """
                INSERT INTO warehouse.tanker_material_rules
                    (id, material_name, match_mode, aliases, is_active, remark,
                     created_at, updated_at, is_deleted)
                SELECT CAST(:id AS uuid), :material_name, 'exact', '[]'::jsonb, true, :remark,
                       now(), now(), false
                WHERE NOT EXISTS (
                    SELECT 1 FROM warehouse.tanker_material_rules
                    WHERE material_name = :material_name AND is_deleted = false
                )
                """
            ),
            {
                "id": str(uuid.uuid4()),
                "material_name": material_name,
                "remark": "一期预置槽车物料",
            },
        )


def downgrade() -> None:
    op.drop_index("ix_warehouse_inbound_sync_logs_status", table_name="inbound_sync_logs", schema=_SCHEMA)
    op.drop_index(
        "ix_warehouse_inbound_sync_logs_direction_started",
        table_name="inbound_sync_logs",
        schema=_SCHEMA,
    )
    op.drop_table("inbound_sync_logs", schema=_SCHEMA)

    for index_name, table_name in (
        ("ix_warehouse_tanker_inbound_inbound_date", "tanker_inbound_records"),
        ("ix_warehouse_tanker_inbound_material_name", "tanker_inbound_records"),
        ("uq_warehouse_tanker_inbound_feishu_record", "tanker_inbound_records"),
        ("uq_warehouse_tanker_inbound_batch_no", "tanker_inbound_records"),
        ("ix_warehouse_raw_inbound_inbound_date", "raw_material_inbound_records"),
        ("ix_warehouse_raw_inbound_material_name", "raw_material_inbound_records"),
        ("uq_warehouse_raw_inbound_feishu_record", "raw_material_inbound_records"),
        ("uq_warehouse_raw_inbound_batch_no", "raw_material_inbound_records"),
    ):
        op.drop_index(index_name, table_name=table_name, schema=_SCHEMA)
    op.drop_table("tanker_inbound_records", schema=_SCHEMA)
    op.drop_table("raw_material_inbound_records", schema=_SCHEMA)

    op.drop_index("ix_warehouse_report_extractions_job_id", table_name="supplier_report_extractions", schema=_SCHEMA)
    op.drop_index(
        "ix_warehouse_report_extractions_status",
        table_name="supplier_report_extractions",
        schema=_SCHEMA,
    )
    op.drop_table("supplier_report_extractions", schema=_SCHEMA)

    op.drop_index("ix_warehouse_tanker_rules_active", table_name="tanker_material_rules", schema=_SCHEMA)
    op.drop_index("uq_warehouse_tanker_rules_material_name", table_name="tanker_material_rules", schema=_SCHEMA)
    op.drop_table("tanker_material_rules", schema=_SCHEMA)

    op.drop_index(
        "uq_warehouse_inbound_batch_sequences_key",
        table_name="inbound_batch_sequences",
        schema=_SCHEMA,
    )
    op.drop_table("inbound_batch_sequences", schema=_SCHEMA)
