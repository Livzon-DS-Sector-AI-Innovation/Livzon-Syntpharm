"""create environment monitoring and ledger tables

新增环保管理模块 12 张业务表（schema: environment），覆盖：
- 检测报告批次与原件（env_report_batches、env_report_documents）
- 废气/废水/LDAR 检测台账（env_gas_monitoring_records、env_water_monitoring_records、env_ldar_records）
- 统一别名标准字典（env_dictionary_aliases）
- 危废入库台账（env_hazardous_waste_records）
- 活性炭换炭台账、历史记录与提醒防重日志
- 年度自行监测计划主表与明细表

Revision ID: 0300_environment_monitoring_and_ledger
Revises: 0299_add_operator_id_to_rd_research_findings
Create Date: 2026-12-27
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0300_environment_monitoring_and_ledger"
down_revision: str | None = "0299_add_operator_id_to_rd_research_findings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "environment"


def _base_columns() -> list[sa.Column]:
    return [
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("created_by", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("updated_by", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), server_default="false", nullable=False),
    ]


def _base_fks() -> list[sa.ForeignKeyConstraint]:
    return [
        sa.ForeignKeyConstraint(["created_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["updated_by"], ["identity.users.id"]),
    ]


def upgrade() -> None:
    op.execute("CREATE SCHEMA IF NOT EXISTS environment")

    op.create_table(
        "env_report_batches",
        *_base_columns(),
        sa.Column("report_type", sa.String(20), nullable=False, comment="报告类型：gas/water/ldar"),
        sa.Column("total_files", sa.Integer(), server_default="0", nullable=False),
        sa.Column("processed_files", sa.Integer(), server_default="0", nullable=False),
        sa.Column("failed_files", sa.Integer(), server_default="0", nullable=False),
        sa.Column(
            "status",
            sa.String(32),
            server_default="queued",
            nullable=False,
            comment="批次状态：queued/processing/completed/partial_failed/failed",
        ),
        sa.Column("job_id", sa.Uuid(as_uuid=True), nullable=True, comment="后台任务ID"),
        sa.Column("error_message", sa.Text(), nullable=True, comment="批次级错误"),
        *_base_fks(),
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_env_report_batches_type_status",
        "env_report_batches",
        ["report_type", "status"],
        schema=_SCHEMA,
    )

    op.create_table(
        "env_report_documents",
        *_base_columns(),
        sa.Column("batch_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("report_type", sa.String(20), nullable=False, comment="报告类型：gas/water/ldar"),
        sa.Column("file_name", sa.String(255), nullable=False),
        sa.Column("file_size", sa.Integer(), server_default="0", nullable=False),
        sa.Column("file_sha256", sa.String(64), nullable=False, comment="文件SHA-256哈希"),
        sa.Column("storage_key", sa.String(512), nullable=True, comment="MinIO对象键"),
        sa.Column("mime_type", sa.String(100), nullable=False),
        sa.Column(
            "parse_status",
            sa.String(20),
            server_default="pending",
            nullable=False,
            comment="识别状态：pending/processing/parsed/failed",
        ),
        sa.Column("parse_error", sa.Text(), nullable=True),
        sa.Column("parse_channel", sa.String(20), nullable=True, comment="识别通道：text/vision/mixed"),
        sa.Column(
            "is_duplicate_file",
            sa.Boolean(),
            server_default="false",
            nullable=False,
            comment="是否与历史文件哈希重复",
        ),
        sa.Column("extracted_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("raw_llm_output", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        *_base_fks(),
        sa.ForeignKeyConstraint(["batch_id"], [f"{_SCHEMA}.env_report_batches.id"], ondelete="CASCADE"),
        schema=_SCHEMA,
    )
    op.create_index("ix_env_report_docs_batch_id", "env_report_documents", ["batch_id"], schema=_SCHEMA)
    op.create_index("ix_env_report_docs_sha256", "env_report_documents", ["file_sha256"], schema=_SCHEMA)

    for table_name, ix_prefix, uq_name, outlet_comment in [
        (
            "env_gas_monitoring_records",
            "ix_env_gas_records",
            "uq_env_gas_confirmed",
            "报告原始排放口名称",
        ),
        (
            "env_water_monitoring_records",
            "ix_env_water_records",
            "uq_env_water_confirmed",
            "报告原始监测点位/排放口",
        ),
    ]:
        op.create_table(
            table_name,
            *_base_columns(),
            sa.Column("document_id", sa.Uuid(as_uuid=True), nullable=True),
            sa.Column("outlet_name", sa.String(200), nullable=False, comment=outlet_comment),
            sa.Column("standard_outlet_name", sa.String(200), nullable=False, comment="标准化排放口名称"),
            sa.Column("test_date", sa.Date(), nullable=True, comment="检测日期"),
            sa.Column("report_year", sa.Integer(), nullable=True, comment="归属年度"),
            sa.Column("report_month", sa.Integer(), nullable=True, comment="归属月份"),
            sa.Column("report_no", sa.String(128), nullable=True, comment="报告编号"),
            sa.Column("item_name", sa.String(200), nullable=False, comment="报告原始检测项目"),
            sa.Column("standard_item_name", sa.String(200), nullable=False, comment="标准化检测项目"),
            sa.Column("raw_value", sa.String(128), nullable=True, comment="原始结果文本"),
            sa.Column("numeric_value", sa.Numeric(18, 6), nullable=True, comment="数值"),
            sa.Column(
                "is_below_detection",
                sa.Boolean(),
                server_default="false",
                nullable=False,
                comment="是否低于检出限/未检出",
            ),
            sa.Column("detection_limit", sa.Numeric(18, 6), nullable=True, comment="检出限数值"),
            sa.Column(
                "value_type",
                sa.String(20),
                server_default="measured",
                nullable=False,
                comment="数值口径：measured/converted/rate",
            ),
            sa.Column("unit", sa.String(64), nullable=True, comment="单位"),
            sa.Column("remark", sa.Text(), nullable=True),
            sa.Column(
                "status",
                sa.String(20),
                server_default="pending_review",
                nullable=False,
                comment="状态：pending_review/confirmed/voided",
            ),
            sa.Column(
                "missing_fields",
                postgresql.JSONB(astext_type=sa.Text()),
                server_default=sa.text("'[]'::jsonb"),
                nullable=False,
                comment="缺失/待补充字段",
            ),
            sa.Column("void_reason", sa.Text(), nullable=True),
            sa.Column("voided_by", sa.Uuid(as_uuid=True), nullable=True),
            sa.Column("voided_by_name", sa.String(64), nullable=True),
            sa.Column("voided_at", sa.DateTime(timezone=True), nullable=True),
            *_base_fks(),
            sa.ForeignKeyConstraint(["document_id"], [f"{_SCHEMA}.env_report_documents.id"]),
            sa.ForeignKeyConstraint(["voided_by"], ["identity.users.id"]),
            schema=_SCHEMA,
        )
        op.create_index(f"{ix_prefix}_status_year", table_name, ["status", "report_year"], schema=_SCHEMA)
        op.create_index(
            f"{ix_prefix}_outlet_item",
            table_name,
            ["standard_outlet_name", "standard_item_name"],
            schema=_SCHEMA,
        )
        op.create_index(f"{ix_prefix}_test_date", table_name, ["test_date"], schema=_SCHEMA)
        op.create_index(f"{ix_prefix}_document_id", table_name, ["document_id"], schema=_SCHEMA)
        op.create_index(
            uq_name,
            table_name,
            ["standard_outlet_name", "test_date", "standard_item_name"],
            unique=True,
            postgresql_where=sa.text("status = 'confirmed' AND is_deleted = false"),
            schema=_SCHEMA,
        )

    op.create_table(
        "env_ldar_records",
        *_base_columns(),
        sa.Column("document_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("year", sa.Integer(), nullable=False, comment="年度"),
        sa.Column("quarter", sa.Integer(), nullable=False, comment="季度 1-4"),
        sa.Column("report_no", sa.String(128), nullable=True, comment="报告编号"),
        sa.Column(
            "component_counts",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
            comment="各类组件数量字典（泵/法兰/阀门等）",
        ),
        sa.Column("total_components", sa.Integer(), server_default="0", nullable=False, comment="组件合计"),
        sa.Column("leak_rate", sa.Numeric(10, 4), nullable=True, comment="全厂泄漏率(%)"),
        sa.Column("pre_repair_emission_kg", sa.Numeric(18, 4), nullable=True, comment="维修前排放量(kg)"),
        sa.Column("post_repair_emission_kg", sa.Numeric(18, 4), nullable=True, comment="维修后排放量(kg)"),
        sa.Column(
            "voc_generation_kg",
            sa.Numeric(18, 4),
            nullable=True,
            comment="挥发性有机物产生量(kg)=维修前+维修后",
        ),
        sa.Column(
            "calculation_status",
            sa.String(20),
            server_default="uncalculable",
            nullable=False,
            comment="计算状态：calculated/uncalculable",
        ),
        sa.Column("remark", sa.Text(), nullable=True),
        sa.Column(
            "status",
            sa.String(20),
            server_default="pending_review",
            nullable=False,
            comment="状态：pending_review/confirmed/voided",
        ),
        sa.Column(
            "missing_fields",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("void_reason", sa.Text(), nullable=True),
        sa.Column("voided_by", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("voided_by_name", sa.String(64), nullable=True),
        sa.Column("voided_at", sa.DateTime(timezone=True), nullable=True),
        *_base_fks(),
        sa.ForeignKeyConstraint(["document_id"], [f"{_SCHEMA}.env_report_documents.id"]),
        sa.ForeignKeyConstraint(["voided_by"], ["identity.users.id"]),
        schema=_SCHEMA,
    )
    op.create_index("ix_env_ldar_records_year_quarter", "env_ldar_records", ["year", "quarter"], schema=_SCHEMA)
    op.create_index("ix_env_ldar_records_document_id", "env_ldar_records", ["document_id"], schema=_SCHEMA)
    op.create_index(
        "uq_env_ldar_confirmed",
        "env_ldar_records",
        ["year", "quarter"],
        unique=True,
        postgresql_where=sa.text("status = 'confirmed' AND is_deleted = false"),
        schema=_SCHEMA,
    )

    op.create_table(
        "env_dictionary_aliases",
        *_base_columns(),
        sa.Column(
            "dict_type",
            sa.String(32),
            nullable=False,
            comment="字典类型：outlet/test_item/waste_name/workshop",
        ),
        sa.Column("alias_name", sa.String(200), nullable=False, comment="简称/别名"),
        sa.Column("standard_name", sa.String(200), nullable=False, comment="标准名称"),
        sa.Column(
            "standard_code",
            sa.String(64),
            nullable=True,
            comment="标准编码（车间存hr.departments.code，危废可存废物代码）",
        ),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("remark", sa.Text(), nullable=True),
        *_base_fks(),
        schema=_SCHEMA,
    )
    op.create_index("ix_env_dict_aliases_type", "env_dictionary_aliases", ["dict_type"], schema=_SCHEMA)
    op.create_index(
        "uq_env_dict_alias_active",
        "env_dictionary_aliases",
        ["dict_type", "alias_name"],
        unique=True,
        postgresql_where=sa.text("is_deleted = false"),
        schema=_SCHEMA,
    )

    op.create_table(
        "env_hazardous_waste_records",
        *_base_columns(),
        sa.Column("inbound_date", sa.Date(), nullable=False, comment="入库日期"),
        sa.Column("workshop_code", sa.String(64), nullable=True, comment="车间部门编码（权限范围键）"),
        sa.Column("workshop_name", sa.String(128), nullable=True, comment="车间名称"),
        sa.Column("standard_waste_name", sa.String(200), nullable=True, comment="标准危废名称"),
        sa.Column("raw_waste_name", sa.String(200), nullable=True, comment="原始危废名称/简称"),
        sa.Column("raw_message", sa.Text(), nullable=True, comment="群消息原文"),
        sa.Column("weight_kg", sa.Numeric(18, 4), nullable=True, comment="入库重量(kg)"),
        sa.Column("unit", sa.String(32), server_default="kg", nullable=False),
        sa.Column("source", sa.String(20), server_default="manual", nullable=False, comment="来源：auto/manual"),
        sa.Column(
            "status",
            sa.String(20),
            server_default="pending",
            nullable=False,
            comment="状态：pending/confirmed/voided",
        ),
        sa.Column(
            "is_possible_duplicate",
            sa.Boolean(),
            server_default="false",
            nullable=False,
            comment="是否疑似重复",
        ),
        sa.Column("feishu_message_id", sa.String(128), nullable=True),
        sa.Column("feishu_record_id", sa.String(128), nullable=True),
        sa.Column(
            "sync_status",
            sa.String(32),
            server_default="pending_push",
            nullable=False,
            comment="多维表同步状态：synced/pending_push/failed/bitable_deleted_review",
        ),
        sa.Column("sync_error", sa.Text(), nullable=True),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("remark", sa.Text(), nullable=True),
        sa.Column("void_reason", sa.Text(), nullable=True),
        sa.Column("voided_by", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("voided_by_name", sa.String(64), nullable=True),
        sa.Column("voided_at", sa.DateTime(timezone=True), nullable=True),
        *_base_fks(),
        sa.ForeignKeyConstraint(["voided_by"], ["identity.users.id"]),
        sa.UniqueConstraint("feishu_message_id", name="uq_env_waste_feishu_message_id"),
        sa.UniqueConstraint("feishu_record_id", name="uq_env_waste_feishu_record_id"),
        schema=_SCHEMA,
    )
    op.create_index("ix_env_waste_date", "env_hazardous_waste_records", ["inbound_date"], schema=_SCHEMA)
    op.create_index("ix_env_waste_workshop_code", "env_hazardous_waste_records", ["workshop_code"], schema=_SCHEMA)
    op.create_index("ix_env_waste_status", "env_hazardous_waste_records", ["status"], schema=_SCHEMA)
    op.create_index(
        "ix_env_waste_dup_key",
        "env_hazardous_waste_records",
        ["inbound_date", "workshop_code", "standard_waste_name"],
        schema=_SCHEMA,
    )

    op.create_table(
        "env_activated_carbon_records",
        *_base_columns(),
        sa.Column("workshop_code", sa.String(64), nullable=False, comment="车间部门编码（权限范围键）"),
        sa.Column("workshop_name", sa.String(128), nullable=False, comment="车间名称"),
        sa.Column("facility_name", sa.String(200), nullable=False, comment="吸附设施/点位"),
        sa.Column("last_replaced_date", sa.Date(), nullable=False, comment="本次换炭日期"),
        sa.Column("cycle_days", sa.Integer(), server_default="90", nullable=False, comment="换炭周期（天）"),
        sa.Column("next_due_date", sa.Date(), nullable=False, comment="下次换炭期限"),
        sa.Column("owner_user_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("owner_name", sa.String(64), nullable=True, comment="负责人姓名快照"),
        sa.Column(
            "status",
            sa.String(20),
            server_default="not_due",
            nullable=False,
            comment="状态：not_due/reminded_30d/reminded_15d/replaced/overdue/voided",
        ),
        sa.Column("remark", sa.Text(), nullable=True),
        sa.Column("void_reason", sa.Text(), nullable=True),
        sa.Column("voided_by", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("voided_by_name", sa.String(64), nullable=True),
        sa.Column("voided_at", sa.DateTime(timezone=True), nullable=True),
        *_base_fks(),
        sa.ForeignKeyConstraint(["owner_user_id"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["voided_by"], ["identity.users.id"]),
        schema=_SCHEMA,
    )
    op.create_index("ix_env_carbon_workshop_code", "env_activated_carbon_records", ["workshop_code"], schema=_SCHEMA)
    op.create_index("ix_env_carbon_next_due_date", "env_activated_carbon_records", ["next_due_date"], schema=_SCHEMA)
    op.create_index("ix_env_carbon_status", "env_activated_carbon_records", ["status"], schema=_SCHEMA)

    op.create_table(
        "env_activated_carbon_histories",
        *_base_columns(),
        sa.Column("record_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("replaced_date", sa.Date(), nullable=False),
        sa.Column("previous_due_date", sa.Date(), nullable=True),
        sa.Column("new_due_date", sa.Date(), nullable=False),
        sa.Column("cycle_days", sa.Integer(), nullable=False),
        sa.Column("operator_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("operator_name", sa.String(64), nullable=True),
        sa.Column("remark", sa.Text(), nullable=True),
        *_base_fks(),
        sa.ForeignKeyConstraint(["record_id"], [f"{_SCHEMA}.env_activated_carbon_records.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["operator_id"], ["identity.users.id"]),
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_env_carbon_hist_record_id",
        "env_activated_carbon_histories",
        ["record_id"],
        schema=_SCHEMA,
    )

    op.create_table(
        "env_activated_carbon_reminder_logs",
        *_base_columns(),
        sa.Column("record_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("next_due_date", sa.Date(), nullable=False),
        sa.Column("reminder_stage", sa.String(16), nullable=False, comment="提醒阶段：30d/15d"),
        sa.Column("recipient_user_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("recipient_open_id", sa.String(128), nullable=True),
        sa.Column("send_status", sa.String(32), nullable=False, comment="状态：sent/failed/skipped_no_openid"),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        *_base_fks(),
        sa.ForeignKeyConstraint(["record_id"], [f"{_SCHEMA}.env_activated_carbon_records.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["recipient_user_id"], ["identity.users.id"]),
        sa.UniqueConstraint("record_id", "next_due_date", "reminder_stage", name="uq_env_carbon_reminder_once"),
        schema=_SCHEMA,
    )

    op.create_table(
        "env_monitoring_plans",
        *_base_columns(),
        sa.Column("year", sa.Integer(), nullable=False, comment="计划年度"),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("file_name", sa.String(255), nullable=True),
        sa.Column("storage_key", sa.String(512), nullable=True),
        sa.Column("uploaded_by", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("uploaded_by_name", sa.String(64), nullable=True),
        sa.Column("remark", sa.Text(), nullable=True),
        *_base_fks(),
        sa.ForeignKeyConstraint(["uploaded_by"], ["identity.users.id"]),
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_env_monitoring_plans_year_active",
        "env_monitoring_plans",
        ["year", "is_active"],
        schema=_SCHEMA,
    )

    op.create_table(
        "env_monitoring_plan_items",
        *_base_columns(),
        sa.Column("plan_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("monitoring_type", sa.String(20), nullable=False, comment="类型：gas/water"),
        sa.Column("outlet_name", sa.String(200), nullable=False, comment="原始排放口/点位"),
        sa.Column("standard_outlet_name", sa.String(200), nullable=False, comment="标准化排放口/点位"),
        sa.Column("item_name", sa.String(200), nullable=False, comment="原始检测项目"),
        sa.Column("standard_item_name", sa.String(200), nullable=False, comment="标准化检测项目"),
        sa.Column("planned_month", sa.Integer(), nullable=False, comment="计划月份 1-12"),
        sa.Column("remark", sa.Text(), nullable=True),
        *_base_fks(),
        sa.ForeignKeyConstraint(["plan_id"], [f"{_SCHEMA}.env_monitoring_plans.id"], ondelete="CASCADE"),
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_env_plan_items_plan_type_month",
        "env_monitoring_plan_items",
        ["plan_id", "monitoring_type", "planned_month"],
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_table("env_monitoring_plan_items", schema=_SCHEMA)
    op.drop_table("env_monitoring_plans", schema=_SCHEMA)
    op.drop_table("env_activated_carbon_reminder_logs", schema=_SCHEMA)
    op.drop_table("env_activated_carbon_histories", schema=_SCHEMA)
    op.drop_table("env_activated_carbon_records", schema=_SCHEMA)
    op.drop_table("env_hazardous_waste_records", schema=_SCHEMA)
    op.drop_table("env_dictionary_aliases", schema=_SCHEMA)
    op.drop_table("env_ldar_records", schema=_SCHEMA)
    op.drop_table("env_water_monitoring_records", schema=_SCHEMA)
    op.drop_table("env_gas_monitoring_records", schema=_SCHEMA)
    op.drop_table("env_report_documents", schema=_SCHEMA)
    op.drop_table("env_report_batches", schema=_SCHEMA)
    op.execute("DROP SCHEMA IF EXISTS environment")
