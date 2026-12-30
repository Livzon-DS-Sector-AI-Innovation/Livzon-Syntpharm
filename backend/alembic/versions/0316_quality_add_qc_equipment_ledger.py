"""add qc equipment ledger tables and seed reminder settings in quality schema

1. 创建 quality.qc_equipments（含活跃编号部分唯一索引 WHERE is_deleted = false 与到期看板索引）；
2. 创建 quality.qc_equipment_audit_logs（ALCOA+ 永久只增不改审计表）；
3. 创建导入批次/暂存行、异步导出任务、提醒接收人、推送日志、个人列视图表；
4. 幂等补种 7 项 quality.module_settings 校准提醒运行参数。

Revision ID: 0316_quality_add_qc_equipment_ledger
Revises: 0315_core_rename_module_settings_to_platform_settings
Create Date: 2026-12-29
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0316_quality_add_qc_equipment_ledger"
down_revision: str | None = "0315_core_rename_module_settings_to_platform_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_QC_EQUIPMENT_SETTINGS: tuple[tuple[str, str, str, str, str, str], ...] = (
    (
        "QC_EQUIPMENT_EXT_REMIND_DAYS",
        "30",
        "int",
        "QC设备非实物送外（现场外校）提前提醒天数",
        "QC设备非实物送外提前提醒天数",
        "可选 7 / 15 / 30 / 60 / 90",
    ),
    (
        "QC_EQUIPMENT_EXT_PHYSICAL_REMIND_DAYS",
        "60",
        "int",
        "QC设备实物需送外校准提前提醒天数",
        "QC设备实物送外提前提醒天数",
        "可选 7 / 15 / 30 / 60 / 90",
    ),
    (
        "QC_EQUIPMENT_INT_REMIND_DAYS",
        "30",
        "int",
        "QC设备内部校准提前提醒天数",
        "QC设备内部校准提前提醒天数",
        "可选 7 / 15 / 30 / 60 / 90",
    ),
    (
        "QC_EQUIPMENT_REMINDER_ENABLED",
        "true",
        "bool",
        "QC设备校准到期自动推送总开关",
        "QC设备校准自动提醒开关",
        "true / false",
    ),
    (
        "QC_EQUIPMENT_DAILY_REMIND_TIME",
        "09:00",
        "string",
        "QC设备每日定时扫描推送时间（Asia/Shanghai）",
        "QC设备每日提醒时间",
        "HH:MM，如 09:00",
    ),
    (
        "QC_EQUIPMENT_OVERDUE_REPEAT_FREQ",
        "weekly_mon",
        "string",
        "QC设备超期未闭环再次自动催办频次",
        "QC设备超期再催频次",
        "daily / every_3_days / weekly_mon",
    ),
    (
        "QC_EQUIPMENT_CYCLE_DEVIATION_WARN_DAYS",
        "15",
        "int",
        "QC设备下次校准日期与周期推算偏差提示阈值（天）",
        "QC设备周期偏差提示阈值(天)",
        "≥1 的整数，默认 15",
    ),
)


def upgrade() -> None:
    op.create_table(
        "qc_equipments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        sa.Column("updated_by", sa.Uuid(), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("equipment_code", sa.String(length=100), nullable=False, comment="设备编号（活跃唯一）"),
        sa.Column("name", sa.String(length=200), nullable=False, comment="设备名称"),
        sa.Column("manufacturer", sa.String(length=200), nullable=True, comment="生产厂家"),
        sa.Column("model_spec", sa.String(length=255), nullable=True, comment="规格型号"),
        sa.Column("serial_no", sa.String(length=128), nullable=True, comment="出厂编号/序列号"),
        sa.Column("asset_no", sa.String(length=100), nullable=True, comment="固定资产编号"),
        sa.Column("commissioning_date", sa.Date(), nullable=True, comment="启用日期"),
        sa.Column("team_dept_id", sa.Uuid(), nullable=True, comment="归属班组/部门ID（逻辑引用 hr.departments.id）"),
        sa.Column("team_name", sa.String(length=200), nullable=True, comment="归属班组名称快照"),
        sa.Column("location_id", sa.Uuid(), nullable=True, comment="存放位置ID（逻辑引用 equipment.locations.id）"),
        sa.Column("location_name", sa.String(length=255), nullable=True, comment="存放位置名称快照"),
        sa.Column("owner_user_id", sa.Uuid(), nullable=True, comment="QC设备负责人ID（逻辑引用 identity.users.id）"),
        sa.Column("owner_name", sa.String(length=100), nullable=True, comment="QC设备负责人姓名快照"),
        sa.Column("status", sa.String(length=20), server_default="normal", nullable=False),
        sa.Column("remarks", sa.Text(), nullable=True, comment="备注"),
        sa.Column("need_ext_calibration", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("is_ext_physical_send", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("ext_cal_cycle_months", sa.Integer(), nullable=True),
        sa.Column("last_ext_cal_date", sa.Date(), nullable=True),
        sa.Column("next_ext_cal_date", sa.Date(), nullable=True),
        sa.Column("ext_cal_agency", sa.String(length=255), nullable=True),
        sa.Column("ext_cal_basis", sa.Text(), nullable=True),
        sa.Column("ext_cal_params", sa.Text(), nullable=True),
        sa.Column("ext_planned_cal_date", sa.Date(), nullable=True),
        sa.Column("ext_planned_by_id", sa.Uuid(), nullable=True),
        sa.Column("ext_planned_by_name", sa.String(length=100), nullable=True),
        sa.Column("ext_planned_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ext_planned_note", sa.String(length=500), nullable=True),
        sa.Column("ext_last_reminded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("need_int_calibration", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("int_cal_cycle_months", sa.Integer(), nullable=True),
        sa.Column("last_int_cal_date", sa.Date(), nullable=True),
        sa.Column("next_int_cal_date", sa.Date(), nullable=True),
        sa.Column("int_cal_basis", sa.Text(), nullable=True),
        sa.Column("int_cal_params", sa.Text(), nullable=True),
        sa.Column("int_planned_cal_date", sa.Date(), nullable=True),
        sa.Column("int_planned_by_id", sa.Uuid(), nullable=True),
        sa.Column("int_planned_by_name", sa.String(length=100), nullable=True),
        sa.Column("int_planned_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("int_planned_note", sa.String(length=500), nullable=True),
        sa.Column("int_last_reminded_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('normal', 'running', 'maintenance', 'retired', 'other')",
            name="ck_qc_equipments_status",
        ),
        sa.ForeignKeyConstraint(["created_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["updated_by"], ["identity.users.id"]),
        sa.PrimaryKeyConstraint("id"),
        schema="quality",
    )
    op.create_index(
        "uq_qc_equipments_code_active",
        "qc_equipments",
        ["equipment_code"],
        unique=True,
        schema="quality",
        postgresql_where=sa.text("is_deleted = false"),
    )
    op.create_index(
        "ix_qc_equipments_deleted_status",
        "qc_equipments",
        ["is_deleted", "status"],
        unique=False,
        schema="quality",
    )
    op.create_index(
        "ix_qc_equipments_team_active",
        "qc_equipments",
        ["team_dept_id"],
        unique=False,
        schema="quality",
        postgresql_where=sa.text("is_deleted = false"),
    )
    op.create_index(
        "ix_qc_equipments_location_active",
        "qc_equipments",
        ["location_id"],
        unique=False,
        schema="quality",
        postgresql_where=sa.text("is_deleted = false"),
    )
    op.create_index(
        "ix_qc_equipments_owner_active",
        "qc_equipments",
        ["owner_user_id"],
        unique=False,
        schema="quality",
        postgresql_where=sa.text("is_deleted = false"),
    )
    op.create_index(
        "ix_qc_equipments_ext_due",
        "qc_equipments",
        ["next_ext_cal_date"],
        unique=False,
        schema="quality",
        postgresql_where=sa.text("is_deleted = false AND status != 'retired' AND need_ext_calibration = true"),
    )
    op.create_index(
        "ix_qc_equipments_int_due",
        "qc_equipments",
        ["next_int_cal_date"],
        unique=False,
        schema="quality",
        postgresql_where=sa.text("is_deleted = false AND status != 'retired' AND need_int_calibration = true"),
    )

    op.create_table(
        "qc_equipment_audit_logs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("equipment_id", sa.Uuid(), nullable=True),
        sa.Column("equipment_code", sa.String(length=100), nullable=True),
        sa.Column("equipment_name", sa.String(length=200), nullable=True),
        sa.Column("action", sa.String(length=40), nullable=False),
        sa.Column("operator_id", sa.Uuid(), nullable=True),
        sa.Column("operator_name", sa.String(length=100), nullable=False),
        sa.Column("source", sa.String(length=30), server_default="web", nullable=False),
        sa.Column("changed_fields", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("batch_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        schema="quality",
    )
    op.create_index(
        "ix_qc_eq_audit_equipment_created",
        "qc_equipment_audit_logs",
        ["equipment_id", "created_at"],
        unique=False,
        schema="quality",
    )
    op.create_index(
        "ix_qc_eq_audit_action_created",
        "qc_equipment_audit_logs",
        ["action", "created_at"],
        unique=False,
        schema="quality",
    )
    op.create_index(
        "ix_qc_eq_audit_code",
        "qc_equipment_audit_logs",
        ["equipment_code"],
        unique=False,
        schema="quality",
    )

    op.create_table(
        "qc_equipment_import_batches",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("file_name", sa.String(length=255), nullable=False),
        sa.Column("file_object_key", sa.String(length=500), nullable=False),
        sa.Column("parse_job_id", sa.Uuid(), nullable=True),
        sa.Column("commit_job_id", sa.Uuid(), nullable=True),
        sa.Column("status", sa.String(length=24), server_default="parsing", nullable=False),
        sa.Column("total_rows", sa.Integer(), server_default="0", nullable=False),
        sa.Column("valid_rows", sa.Integer(), server_default="0", nullable=False),
        sa.Column("warning_rows", sa.Integer(), server_default="0", nullable=False),
        sa.Column("error_rows", sa.Integer(), server_default="0", nullable=False),
        sa.Column("imported_rows", sa.Integer(), server_default="0", nullable=False),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        sa.Column("created_by_name", sa.String(length=100), nullable=False),
        sa.Column("confirmed_by", sa.Uuid(), nullable=True),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        schema="quality",
    )
    op.create_index(
        "ix_qc_eq_import_batch_creator",
        "qc_equipment_import_batches",
        ["created_by", "created_at"],
        unique=False,
        schema="quality",
    )

    op.create_table(
        "qc_equipment_import_rows",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("batch_id", sa.Uuid(), nullable=False),
        sa.Column("row_no", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("equipment_code", sa.String(length=100), nullable=True),
        sa.Column("equipment_name", sa.String(length=200), nullable=True),
        sa.Column("raw_data", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("normalized_data", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("errors", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("warnings", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.ForeignKeyConstraint(
            ["batch_id"],
            ["quality.qc_equipment_import_batches.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        schema="quality",
    )
    op.create_index(
        "ix_qc_eq_import_rows_batch_status_no",
        "qc_equipment_import_rows",
        ["batch_id", "status", "row_no"],
        unique=False,
        schema="quality",
    )

    op.create_table(
        "qc_equipment_export_tasks",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("job_id", sa.Uuid(), nullable=True),
        sa.Column("mode", sa.String(length=30), nullable=False),
        sa.Column("filters_snapshot", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("columns", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="pending", nullable=False),
        sa.Column("row_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("file_name", sa.String(length=255), nullable=True),
        sa.Column("file_object_key", sa.String(length=500), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        sa.Column("created_by_name", sa.String(length=100), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        schema="quality",
    )
    op.create_index(
        "ix_qc_eq_export_creator_created",
        "qc_equipment_export_tasks",
        ["created_by", "created_at"],
        unique=False,
        schema="quality",
    )

    op.create_table(
        "qc_equipment_reminder_recipients",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        sa.Column("updated_by", sa.Uuid(), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("scope_type", sa.String(length=30), nullable=False),
        sa.Column("team_dept_id", sa.Uuid(), nullable=True),
        sa.Column("team_name", sa.String(length=200), nullable=True),
        sa.Column("cal_type", sa.String(length=20), server_default="all", nullable=False),
        sa.Column("role_tag", sa.String(length=30), server_default="qc_owner", nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("user_name", sa.String(length=100), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.CheckConstraint(
            "scope_type IN ('team', 'global_engineering')",
            name="ck_qc_eq_recipients_scope_type",
        ),
        sa.CheckConstraint(
            "cal_type IN ('all', 'external', 'internal')",
            name="ck_qc_eq_recipients_cal_type",
        ),
        sa.CheckConstraint(
            "role_tag IN ('qc_owner', 'engineering_calibrator')",
            name="ck_qc_eq_recipients_role_tag",
        ),
        sa.ForeignKeyConstraint(["created_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["updated_by"], ["identity.users.id"]),
        sa.PrimaryKeyConstraint("id"),
        schema="quality",
    )
    op.create_index(
        "ix_qc_eq_recipients_active_scope",
        "qc_equipment_reminder_recipients",
        ["scope_type", "team_dept_id"],
        unique=False,
        schema="quality",
        postgresql_where=sa.text("is_deleted = false AND is_active = true"),
    )

    op.create_table(
        "qc_equipment_reminder_logs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("reminder_round_id", sa.Uuid(), nullable=False),
        sa.Column("equipment_id", sa.Uuid(), nullable=False),
        sa.Column("equipment_code", sa.String(length=100), nullable=False),
        sa.Column("equipment_name", sa.String(length=200), nullable=False),
        sa.Column("cal_type", sa.String(length=20), nullable=False),
        sa.Column("trigger_type", sa.String(length=40), nullable=False),
        sa.Column("due_date_snapshot", sa.Date(), nullable=True),
        sa.Column("days_remaining", sa.Integer(), nullable=True),
        sa.Column("recipient_user_id", sa.Uuid(), nullable=True),
        sa.Column("recipient_name", sa.String(length=100), nullable=False),
        sa.Column("feishu_open_id", sa.String(length=128), nullable=True),
        sa.Column("feishu_message_id", sa.String(length=128), nullable=True),
        sa.Column("feishu_card_id", sa.String(length=128), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("triggered_by", sa.Uuid(), nullable=True),
        sa.Column("triggered_by_name", sa.String(length=100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        schema="quality",
    )
    op.create_index(
        "ix_qc_eq_reminder_logs_eq_cal_created",
        "qc_equipment_reminder_logs",
        ["equipment_id", "cal_type", "created_at"],
        unique=False,
        schema="quality",
    )
    op.create_index(
        "ix_qc_eq_reminder_logs_round",
        "qc_equipment_reminder_logs",
        ["reminder_round_id"],
        unique=False,
        schema="quality",
    )
    op.create_index(
        "ix_qc_eq_reminder_logs_created",
        "qc_equipment_reminder_logs",
        ["created_at"],
        unique=False,
        schema="quality",
    )

    op.create_table(
        "qc_equipment_user_views",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("visible_columns", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("column_widths", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        schema="quality",
    )
    op.create_index(
        "uq_qc_eq_user_views_user_id",
        "qc_equipment_user_views",
        ["user_id"],
        unique=True,
        schema="quality",
    )

    # 幂等补种 7 项 QC 设备提醒运行时配置至 quality.module_settings
    for key, val, val_type, desc, label, hint in _QC_EQUIPMENT_SETTINGS:
        op.execute(
            sa.text(
                """
                INSERT INTO quality.module_settings (
                    id, key, value, value_type, description, label, group_name, is_secret, value_hint, is_deleted
                )
                VALUES (
                    gen_random_uuid(), :key, :val, :val_type, :desc, :label, '通知与提醒', false, :hint, false
                )
                ON CONFLICT (key) DO NOTHING
                """
            ).bindparams(key=key, val=val, val_type=val_type, desc=desc, label=label, hint=hint)
        )


def downgrade() -> None:
    keys = [item[0] for item in _QC_EQUIPMENT_SETTINGS]
    op.execute(sa.text("DELETE FROM quality.module_settings WHERE key = ANY(:keys)").bindparams(keys=keys))
    op.drop_index("uq_qc_eq_user_views_user_id", table_name="qc_equipment_user_views", schema="quality")
    op.drop_table("qc_equipment_user_views", schema="quality")
    op.drop_index("ix_qc_eq_reminder_logs_created", table_name="qc_equipment_reminder_logs", schema="quality")
    op.drop_index("ix_qc_eq_reminder_logs_round", table_name="qc_equipment_reminder_logs", schema="quality")
    op.drop_index("ix_qc_eq_reminder_logs_eq_cal_created", table_name="qc_equipment_reminder_logs", schema="quality")
    op.drop_table("qc_equipment_reminder_logs", schema="quality")
    op.drop_index("ix_qc_eq_recipients_active_scope", table_name="qc_equipment_reminder_recipients", schema="quality")
    op.drop_table("qc_equipment_reminder_recipients", schema="quality")
    op.drop_index("ix_qc_eq_export_creator_created", table_name="qc_equipment_export_tasks", schema="quality")
    op.drop_table("qc_equipment_export_tasks", schema="quality")
    op.drop_index("ix_qc_eq_import_rows_batch_status_no", table_name="qc_equipment_import_rows", schema="quality")
    op.drop_table("qc_equipment_import_rows", schema="quality")
    op.drop_index("ix_qc_eq_import_batch_creator", table_name="qc_equipment_import_batches", schema="quality")
    op.drop_table("qc_equipment_import_batches", schema="quality")
    op.drop_index("ix_qc_eq_audit_code", table_name="qc_equipment_audit_logs", schema="quality")
    op.drop_index("ix_qc_eq_audit_action_created", table_name="qc_equipment_audit_logs", schema="quality")
    op.drop_index("ix_qc_eq_audit_equipment_created", table_name="qc_equipment_audit_logs", schema="quality")
    op.drop_table("qc_equipment_audit_logs", schema="quality")
    op.drop_index("ix_qc_equipments_int_due", table_name="qc_equipments", schema="quality")
    op.drop_index("ix_qc_equipments_ext_due", table_name="qc_equipments", schema="quality")
    op.drop_index("ix_qc_equipments_owner_active", table_name="qc_equipments", schema="quality")
    op.drop_index("ix_qc_equipments_location_active", table_name="qc_equipments", schema="quality")
    op.drop_index("ix_qc_equipments_team_active", table_name="qc_equipments", schema="quality")
    op.drop_index("ix_qc_equipments_deleted_status", table_name="qc_equipments", schema="quality")
    op.drop_index("uq_qc_equipments_code_active", table_name="qc_equipments", schema="quality")
    op.drop_table("qc_equipments", schema="quality")
