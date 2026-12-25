"""add hr offboarding workflow tables and ledger link columns

Revision ID: 0297_hr_offboarding_workflow
Revises: 0296_add_deviation_production_head_status
Create Date: 2026-12-24
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0297_hr_offboarding_workflow"
down_revision: str | None = "0296_add_deviation_production_head_status"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "hr"


def _base_columns() -> list[sa.Column | sa.ForeignKeyConstraint]:
    return [
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("updated_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.ForeignKeyConstraint(["created_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["updated_by"], ["identity.users.id"]),
    ]


def upgrade() -> None:
    op.create_table(
        "offboarding_flows",
        *_base_columns(),
        sa.Column("flow_no", sa.String(length=40), nullable=False, comment="流程编号"),
        sa.Column("flow_type", sa.String(length=32), server_default="resignation", nullable=False),
        sa.Column("source", sa.String(length=32), server_default="feishu_approval", nullable=False),
        sa.Column("feishu_instance_code", sa.String(length=128), nullable=True),
        sa.Column("feishu_approval_code", sa.String(length=128), nullable=True),
        sa.Column("feishu_serial_number", sa.String(length=64), nullable=True),
        sa.Column("parent_flow_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("departure_record_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("employee_profile_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("onboarding_record_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("applicant_open_id", sa.String(length=128), server_default="", nullable=False),
        sa.Column("name", sa.String(length=64), server_default="", nullable=False),
        sa.Column("gender", sa.String(length=8), nullable=True),
        sa.Column("position", sa.String(length=64), nullable=True),
        sa.Column("department_level1", sa.String(length=64), nullable=True),
        sa.Column("department_level2", sa.String(length=64), nullable=True),
        sa.Column("hire_date", sa.Date(), nullable=True),
        sa.Column("position_level", sa.String(length=16), nullable=True),
        sa.Column("personnel_identity", sa.String(length=16), nullable=True),
        sa.Column("group_classification", sa.String(length=32), nullable=True),
        sa.Column("education", sa.String(length=16), nullable=True),
        sa.Column("age", sa.Integer(), nullable=True),
        sa.Column("id_card_no_enc", sa.Text(), nullable=True, comment="身份证号（加密存储）"),
        sa.Column("org_snapshot", postgresql.JSONB(astext_type=sa.Text()), nullable=True, comment="提交时组织快照"),
        sa.Column("leave_category", sa.String(length=32), nullable=True),
        sa.Column("leave_reason", sa.String(length=255), nullable=True),
        sa.Column("resignation_file_key", sa.String(length=512), nullable=True),
        sa.Column("expect_leave_date", sa.Date(), nullable=True),
        sa.Column("leave_date", sa.Date(), nullable=True),
        sa.Column("social_insurance_end_month", sa.String(length=16), nullable=True),
        sa.Column("housing_fund_end_month", sa.String(length=16), nullable=True),
        sa.Column("status", sa.String(length=32), server_default="draft", nullable=False),
        sa.Column("raw_status", sa.String(length=64), nullable=True),
        sa.Column("current_round", sa.Integer(), server_default="1", nullable=False),
        sa.Column("current_node_scope", sa.String(length=24), nullable=True),
        sa.Column("current_node_code", sa.String(length=64), nullable=True),
        sa.Column("current_node_name", sa.String(length=128), nullable=True),
        sa.Column("current_node_entered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("current_node_deadline_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("sla_paused_reason", sa.String(length=255), nullable=True),
        sa.Column("next_owner_open_ids", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("next_owner_names", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("missing_fields", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("sync_error", sa.Text(), nullable=True),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["parent_flow_id"], [f"{_SCHEMA}.offboarding_flows.id"]),
        sa.ForeignKeyConstraint(["departure_record_id"], [f"{_SCHEMA}.departure_records.id"]),
        sa.ForeignKeyConstraint(["employee_profile_id"], [f"{_SCHEMA}.employee_profiles.id"]),
        sa.ForeignKeyConstraint(["onboarding_record_id"], [f"{_SCHEMA}.onboarding_records.id"]),
        sa.UniqueConstraint("flow_no", name="uq_hr_offboarding_flows_flow_no"),
        schema=_SCHEMA,
    )
    op.create_index(
        "uq_hr_offboarding_flows_instance_code",
        "offboarding_flows",
        ["feishu_instance_code"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("feishu_instance_code IS NOT NULL AND is_deleted = false"),
    )
    op.create_index(
        "uq_hr_offboarding_flows_departure_record_id",
        "offboarding_flows",
        ["departure_record_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("departure_record_id IS NOT NULL AND is_deleted = false"),
    )
    op.create_index(
        "ix_hr_offboarding_flows_status_entered",
        "offboarding_flows",
        ["status", "current_node_entered_at"],
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_hr_offboarding_flows_dept",
        "offboarding_flows",
        ["department_level1", "department_level2"],
        schema=_SCHEMA,
    )
    op.create_index("ix_hr_offboarding_flows_applicant", "offboarding_flows", ["applicant_open_id"], schema=_SCHEMA)
    op.create_index("ix_hr_offboarding_flows_leave_date", "offboarding_flows", ["leave_date"], schema=_SCHEMA)

    op.create_table(
        "offboarding_flow_nodes",
        *_base_columns(),
        sa.Column("flow_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("node_code", sa.String(length=64), nullable=False),
        sa.Column("node_name", sa.String(length=128), nullable=False),
        sa.Column("node_type", sa.String(length=32), server_default="approval", nullable=False),
        sa.Column("feishu_node_id", sa.String(length=128), nullable=True),
        sa.Column("feishu_task_id", sa.String(length=128), nullable=True),
        sa.Column("round", sa.Integer(), server_default="1", nullable=False),
        sa.Column("status", sa.String(length=24), server_default="waiting", nullable=False),
        sa.Column("owner_open_id", sa.String(length=128), nullable=True),
        sa.Column("owner_name", sa.String(length=64), nullable=True),
        sa.Column("entered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("elapsed_hours", sa.Numeric(precision=8, scale=2), nullable=True),
        sa.Column("deadline_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("is_overdue", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("sla_paused_reason", sa.String(length=255), nullable=True),
        sa.Column("comment", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(["flow_id"], [f"{_SCHEMA}.offboarding_flows.id"], ondelete="CASCADE"),
        schema=_SCHEMA,
    )
    op.create_index(
        "uq_hr_offboarding_flow_nodes_task_id",
        "offboarding_flow_nodes",
        ["feishu_task_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("feishu_task_id IS NOT NULL AND is_deleted = false"),
    )
    op.create_index(
        "ix_hr_offboarding_flow_nodes_flow_round_seq",
        "offboarding_flow_nodes",
        ["flow_id", "round", "seq"],
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_hr_offboarding_flow_nodes_owner_status",
        "offboarding_flow_nodes",
        ["owner_open_id", "status"],
        schema=_SCHEMA,
    )

    op.create_table(
        "offboarding_clearance_items",
        *_base_columns(),
        sa.Column("flow_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("node_code", sa.String(length=64), nullable=False),
        sa.Column("node_name", sa.String(length=128), nullable=False),
        sa.Column("assignee_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("assignee_open_id", sa.String(length=128), nullable=True),
        sa.Column("assignee_name", sa.String(length=64), nullable=True),
        sa.Column("status", sa.String(length=24), server_default="waiting", nullable=False),
        sa.Column("entered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deadline_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("signed", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("signed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("signer_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("signer_name", sa.String(length=64), nullable=True),
        sa.Column("sign_method", sa.String(length=32), nullable=True),
        sa.Column("attachment_object_key", sa.String(length=512), nullable=True),
        sa.Column("supports_account_disable", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("account_disable_records", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("account_disabled", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("account_disabled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("remark", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(["flow_id"], [f"{_SCHEMA}.offboarding_flows.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["assignee_user_id"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["signer_user_id"], ["identity.users.id"]),
        sa.UniqueConstraint("flow_id", "node_code", name="uq_hr_offboarding_clearance_flow_node"),
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_hr_offboarding_clearance_flow_seq",
        "offboarding_clearance_items",
        ["flow_id", "seq"],
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_hr_offboarding_clearance_assignee_status",
        "offboarding_clearance_items",
        ["assignee_open_id", "status"],
        schema=_SCHEMA,
    )

    op.create_table(
        "offboarding_alerts",
        *_base_columns(),
        sa.Column("flow_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("node_scope", sa.String(length=24), nullable=False),
        sa.Column("node_seq", sa.Integer(), server_default="0", nullable=False),
        sa.Column("round", sa.Integer(), server_default="1", nullable=False),
        sa.Column("alert_type", sa.String(length=32), nullable=False),
        sa.Column("level", sa.Integer(), server_default="1", nullable=False),
        sa.Column("target_open_id", sa.String(length=128), server_default="", nullable=False),
        sa.Column("target_name", sa.String(length=64), nullable=True),
        sa.Column("channel", sa.String(length=32), server_default="feishu_card", nullable=False),
        sa.Column("status", sa.String(length=24), server_default="sent", nullable=False),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.ForeignKeyConstraint(["flow_id"], [f"{_SCHEMA}.offboarding_flows.id"], ondelete="CASCADE"),
        schema=_SCHEMA,
    )
    op.create_index(
        "uq_hr_offboarding_alerts_dedup",
        "offboarding_alerts",
        ["flow_id", "node_scope", "node_seq", "round", "alert_type", "level", "target_open_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("alert_type != 'manual_remind' AND is_deleted = false"),
    )
    op.create_index("ix_hr_offboarding_alerts_flow_sent", "offboarding_alerts", ["flow_id", "sent_at"], schema=_SCHEMA)

    op.create_table(
        "offboarding_certificates",
        *_base_columns(),
        sa.Column("flow_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.Column("certificate_no", sa.String(length=64), nullable=False),
        sa.Column("is_current", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("reason", sa.String(length=255), nullable=True),
        sa.Column("storage_backend", sa.String(length=24), server_default="minio", nullable=False),
        sa.Column("object_key", sa.String(length=512), nullable=False),
        sa.Column("file_name", sa.String(length=255), nullable=False),
        sa.Column("generated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("generated_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("voided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("voided_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("void_reason", sa.String(length=255), nullable=True),
        sa.ForeignKeyConstraint(["flow_id"], [f"{_SCHEMA}.offboarding_flows.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["generated_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["voided_by"], ["identity.users.id"]),
        sa.UniqueConstraint("flow_id", "version", name="uq_hr_offboarding_certificates_flow_version"),
        schema=_SCHEMA,
    )
    op.create_index(
        "uq_hr_offboarding_certificates_current",
        "offboarding_certificates",
        ["flow_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("is_current = true AND is_deleted = false"),
    )

    op.create_table(
        "offboarding_after_actions",
        *_base_columns(),
        sa.Column("flow_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("action_type", sa.String(length=40), nullable=False),
        sa.Column("status", sa.String(length=24), server_default="pending", nullable=False),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("owner_open_id", sa.String(length=128), nullable=True),
        sa.Column("owner_name", sa.String(length=64), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("evidence_object_key", sa.String(length=512), nullable=True),
        sa.Column("remark", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(["flow_id"], [f"{_SCHEMA}.offboarding_flows.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["owner_user_id"], ["identity.users.id"]),
        sa.UniqueConstraint("flow_id", "action_type", name="uq_hr_offboarding_after_actions_flow_type"),
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_hr_offboarding_after_actions_status_due",
        "offboarding_after_actions",
        ["status", "due_date"],
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_hr_offboarding_after_actions_owner_status",
        "offboarding_after_actions",
        ["owner_open_id", "status"],
        schema=_SCHEMA,
    )

    op.create_table(
        "offboarding_reconciliation_items",
        *_base_columns(),
        sa.Column("feishu_instance_code", sa.String(length=128), nullable=False),
        sa.Column("feishu_approval_code", sa.String(length=128), nullable=True),
        sa.Column("anomaly_type", sa.String(length=32), nullable=False),
        sa.Column("applicant_name", sa.String(length=64), nullable=True),
        sa.Column("applicant_open_id", sa.String(length=128), nullable=True),
        sa.Column("department_name", sa.String(length=128), nullable=True),
        sa.Column("leave_category", sa.String(length=32), nullable=True),
        sa.Column("feishu_status", sa.String(length=64), nullable=True),
        sa.Column("feishu_approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("detail_summary", sa.Text(), nullable=True),
        sa.Column("raw_snapshot", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("status", sa.String(length=24), server_default="pending", nullable=False),
        sa.Column("flow_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("departure_record_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("detected_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("resolved_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("resolution_note", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(["flow_id"], [f"{_SCHEMA}.offboarding_flows.id"]),
        sa.ForeignKeyConstraint(["departure_record_id"], [f"{_SCHEMA}.departure_records.id"]),
        sa.ForeignKeyConstraint(["resolved_by"], ["identity.users.id"]),
        schema=_SCHEMA,
    )
    op.create_index(
        "uq_hr_offboarding_reconcile_pending",
        "offboarding_reconciliation_items",
        ["feishu_instance_code", "anomaly_type"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("status = 'pending' AND is_deleted = false"),
    )
    op.create_index(
        "ix_hr_offboarding_reconcile_status_detected",
        "offboarding_reconciliation_items",
        ["status", "detected_at"],
        schema=_SCHEMA,
    )

    # ── 存量表增量列 ──
    op.add_column(
        "departure_records",
        sa.Column(
            "source",
            sa.String(length=24),
            server_default="manual",
            nullable=False,
            comment="来源: manual / offboarding_flow / reconciliation_backfill",
        ),
        schema=_SCHEMA,
    )
    op.add_column(
        "departure_records",
        sa.Column(
            "offboarding_flow_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
            comment="关联离职流程 ID",
        ),
        schema=_SCHEMA,
    )
    op.create_foreign_key(
        "fk_hr_departure_records_offboarding_flow_id",
        "departure_records",
        "offboarding_flows",
        ["offboarding_flow_id"],
        ["id"],
        source_schema=_SCHEMA,
        referent_schema=_SCHEMA,
    )
    op.create_index(
        "uq_hr_departure_records_flow_id",
        "departure_records",
        ["offboarding_flow_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("offboarding_flow_id IS NOT NULL AND is_deleted = false"),
    )
    op.add_column(
        "onboarding_records",
        sa.Column("id_card_no_enc", sa.Text(), nullable=True, comment="身份证号（加密存储）"),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_column("onboarding_records", "id_card_no_enc", schema=_SCHEMA)
    op.drop_index("uq_hr_departure_records_flow_id", table_name="departure_records", schema=_SCHEMA)
    op.drop_constraint(
        "fk_hr_departure_records_offboarding_flow_id",
        "departure_records",
        type_="foreignkey",
        schema=_SCHEMA,
    )
    op.drop_column("departure_records", "offboarding_flow_id", schema=_SCHEMA)
    op.drop_column("departure_records", "source", schema=_SCHEMA)

    op.drop_table("offboarding_reconciliation_items", schema=_SCHEMA)
    op.drop_table("offboarding_after_actions", schema=_SCHEMA)
    op.drop_table("offboarding_certificates", schema=_SCHEMA)
    op.drop_table("offboarding_alerts", schema=_SCHEMA)
    op.drop_table("offboarding_clearance_items", schema=_SCHEMA)
    op.drop_table("offboarding_flow_nodes", schema=_SCHEMA)
    op.drop_table("offboarding_flows", schema=_SCHEMA)
