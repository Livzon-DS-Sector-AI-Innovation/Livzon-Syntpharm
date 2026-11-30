"""hr offboarding workflow tables (需求文档-人事-002 离职流程接入平台)

Revision ID: 0229_hr_offboarding_workflow
Revises: 0228_registration_project_owner_id
Create Date: 2026-11-27

离职流程接入平台所需 6 张 hr 表：

- offboarding_flows：飞书审批实例镜像 + 人员/组织快照
- offboarding_flow_nodes：审批时间线（round 承载驳回重提留痕）
- offboarding_clearance_items：10 节点物资清退（串行、账号停用回写）
- offboarding_alerts：催办/卡点提醒（幂等唯一键）
- offboarding_certificates：离职证明版本（当前版本部分唯一索引）
- offboarding_after_actions：办结后四项待办

只新增表与索引，不改既有表；downgrade 仅删除本次新增的 6 张表。
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0229_hr_offboarding_workflow"
down_revision: str | None = "0228_registration_project_owner_id"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "hr"


def _base_columns() -> list[sa.Column[object]]:
    return [
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        sa.Column("updated_by", sa.Uuid(), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    ]


def _base_constraints(table: str) -> list[sa.schema.SchemaItem]:
    return [
        sa.PrimaryKeyConstraint("id", name=f"pk_{table}"),
        sa.ForeignKeyConstraint(["created_by"], ["identity.users.id"], name=f"fk_{table}_created_by"),
        sa.ForeignKeyConstraint(["updated_by"], ["identity.users.id"], name=f"fk_{table}_updated_by"),
    ]


def upgrade() -> None:
    op.create_table(
        "offboarding_flows",
        *_base_columns(),
        sa.Column("flow_no", sa.String(length=32), nullable=False, comment="流程业务号 OB-YYYY-####"),
        sa.Column("flow_type", sa.String(length=16), server_default="approval", nullable=False, comment="流程类型"),
        sa.Column("source", sa.String(length=24), server_default="feishu_sync", nullable=False, comment="来源"),
        sa.Column("feishu_instance_code", sa.String(length=64), nullable=True, comment="飞书审批实例 code（幂等键）"),
        sa.Column("feishu_approval_code", sa.String(length=64), nullable=True, comment="飞书审批定义 code"),
        sa.Column("departure_record_id", sa.Uuid(), nullable=True, comment="办结写入的离职台账 id"),
        sa.Column("employee_profile_id", sa.Uuid(), nullable=True, comment="员工档案 id"),
        sa.Column("name", sa.String(length=64), nullable=False, comment="姓名（提交时快照）"),
        sa.Column("gender", sa.String(length=8), nullable=False, comment="性别（提交时快照）"),
        sa.Column("position", sa.String(length=64), nullable=False, comment="岗位（提交时快照）"),
        sa.Column("department_level1", sa.String(length=64), nullable=False, comment="一级部门（提交时快照）"),
        sa.Column("department_level2", sa.String(length=64), nullable=False, comment="二级部门（提交时快照）"),
        sa.Column("hire_date", sa.Date(), nullable=False, comment="入职日期（提交时快照）"),
        sa.Column("position_level", sa.String(length=16), nullable=True, comment="岗位层级（HR 补录）"),
        sa.Column("personnel_identity", sa.String(length=16), nullable=True, comment="人员身份（HR 补录）"),
        sa.Column("group_classification", sa.String(length=32), nullable=True, comment="集团月报表人员分类（HR 补录）"),
        sa.Column("education", sa.String(length=16), nullable=True, comment="学历"),
        sa.Column("age", sa.Integer(), nullable=True, comment="年龄"),
        sa.Column("id_card_no_enc", sa.Text(), nullable=True, comment="身份证号（加密）"),
        sa.Column(
            "org_snapshot",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
            comment="提交时组织关系快照",
        ),
        sa.Column("leave_category", sa.String(length=16), nullable=False, comment="离职类别"),
        sa.Column("leave_reason", sa.String(length=255), server_default="", nullable=False, comment="离职原因"),
        sa.Column("resignation_file_token", sa.String(length=128), nullable=True, comment="辞职申请书附件 token"),
        sa.Column("expect_leave_date", sa.Date(), nullable=True, comment="预计离职日期"),
        sa.Column("leave_date", sa.Date(), nullable=True, comment="最后工作日"),
        sa.Column("social_insurance_end_month", sa.String(length=7), nullable=True, comment="社保终止月份 YYYY-MM"),
        sa.Column("housing_fund_end_month", sa.String(length=7), nullable=True, comment="公积金终止月份 YYYY-MM"),
        sa.Column("status", sa.String(length=24), server_default="approving", nullable=False, comment="平台流程状态"),
        sa.Column("raw_status", sa.String(length=24), nullable=True, comment="飞书原始状态"),
        sa.Column("current_node_code", sa.String(length=32), nullable=True, comment="当前节点内部码"),
        sa.Column("current_node_name", sa.String(length=64), nullable=True, comment="当前节点名称"),
        sa.Column("current_node_entered_at", sa.DateTime(timezone=True), nullable=True, comment="当前节点进入时间"),
        sa.Column("current_node_deadline_at", sa.DateTime(timezone=True), nullable=True, comment="当前节点时限"),
        sa.Column("next_owner_names", postgresql.JSONB(astext_type=sa.Text()), nullable=True, comment="下一责任人姓名"),
        sa.Column("next_owner_open_ids", postgresql.JSONB(astext_type=sa.Text()), nullable=True, comment="下一责任人 open_id"),
        sa.Column("missing_fields", postgresql.JSONB(astext_type=sa.Text()), nullable=True, comment="办结缺失字段"),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=True, comment="最后同步时间"),
        sa.Column("sync_error", sa.Text(), nullable=True, comment="最近一次同步失败原因"),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True, comment="办结时间"),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True, comment="归档时间"),
        sa.ForeignKeyConstraint(
            ["departure_record_id"], ["hr.departure_records.id"], name="fk_offboarding_flows_departure_record"
        ),
        sa.ForeignKeyConstraint(
            ["employee_profile_id"], ["hr.employee_profiles.id"], name="fk_offboarding_flows_employee_profile"
        ),
        *_base_constraints("offboarding_flows"),
        schema=_SCHEMA,
    )
    op.create_unique_constraint("uq_hr_offboarding_flows_flow_no", "offboarding_flows", ["flow_no"], schema=_SCHEMA)
    op.create_unique_constraint(
        "uq_hr_offboarding_flows_feishu_instance", "offboarding_flows", ["feishu_instance_code"], schema=_SCHEMA
    )
    op.create_unique_constraint(
        "uq_hr_offboarding_flows_departure_record", "offboarding_flows", ["departure_record_id"], schema=_SCHEMA
    )
    op.create_index(
        "ix_hr_offboarding_flows_status_node",
        "offboarding_flows",
        ["status", "current_node_entered_at"],
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_hr_offboarding_flows_department",
        "offboarding_flows",
        ["department_level1", "department_level2"],
        schema=_SCHEMA,
    )
    op.create_index("ix_hr_offboarding_flows_leave_date", "offboarding_flows", ["leave_date"], schema=_SCHEMA)

    op.create_table(
        "offboarding_flow_nodes",
        *_base_columns(),
        sa.Column("flow_id", sa.Uuid(), nullable=False, comment="流程 id"),
        sa.Column("seq", sa.Integer(), nullable=False, comment="节点顺序"),
        sa.Column("node_code", sa.String(length=32), nullable=False, comment="内部节点码"),
        sa.Column("node_name", sa.String(length=64), nullable=False, comment="节点名称"),
        sa.Column("node_type", sa.String(length=16), server_default="approval", nullable=False, comment="节点类型"),
        sa.Column("feishu_node_id", sa.String(length=64), nullable=True, comment="飞书 node_id"),
        sa.Column("feishu_task_id", sa.String(length=64), nullable=True, comment="飞书 task_id"),
        sa.Column("round", sa.Integer(), server_default="1", nullable=False, comment="审批轮次"),
        sa.Column("status", sa.String(length=16), server_default="pending", nullable=False, comment="节点状态"),
        sa.Column("owner_open_id", sa.String(length=64), nullable=True, comment="处理人 open_id"),
        sa.Column("owner_name", sa.String(length=64), nullable=True, comment="处理人姓名"),
        sa.Column("entered_at", sa.DateTime(timezone=True), nullable=True, comment="进入时间"),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True, comment="完成时间"),
        sa.Column("elapsed_hours", sa.Numeric(precision=8, scale=2), nullable=True, comment="停留时长（小时）"),
        sa.Column("deadline_at", sa.DateTime(timezone=True), nullable=True, comment="时限"),
        sa.Column("is_overdue", sa.Boolean(), server_default=sa.text("false"), nullable=False, comment="是否超时"),
        sa.Column("comment", sa.String(length=512), nullable=True, comment="审批意见"),
        sa.ForeignKeyConstraint(["flow_id"], ["hr.offboarding_flows.id"], name="fk_offboarding_flow_nodes_flow", ondelete="CASCADE"),
        *_base_constraints("offboarding_flow_nodes"),
        schema=_SCHEMA,
    )
    op.create_unique_constraint(
        "uq_hr_offboarding_nodes_flow_node_round",
        "offboarding_flow_nodes",
        ["flow_id", "node_code", "round"],
        schema=_SCHEMA,
    )
    op.create_unique_constraint(
        "uq_hr_offboarding_nodes_feishu_task", "offboarding_flow_nodes", ["feishu_task_id"], schema=_SCHEMA
    )
    op.create_index(
        "ix_hr_offboarding_nodes_flow_seq", "offboarding_flow_nodes", ["flow_id", "seq"], schema=_SCHEMA
    )
    op.create_index(
        "ix_hr_offboarding_nodes_status_deadline", "offboarding_flow_nodes", ["status", "deadline_at"], schema=_SCHEMA
    )

    op.create_table(
        "offboarding_clearance_items",
        *_base_columns(),
        sa.Column("flow_id", sa.Uuid(), nullable=False, comment="流程 id"),
        sa.Column("seq", sa.Integer(), nullable=False, comment="清退顺序 1..10"),
        sa.Column("node_code", sa.String(length=32), nullable=False, comment="清退节点码"),
        sa.Column("node_name", sa.String(length=64), nullable=False, comment="清退节点名称"),
        sa.Column("assignee_name", sa.String(length=64), nullable=True, comment="责任人姓名"),
        sa.Column("assignee_open_id", sa.String(length=64), nullable=True, comment="责任人 open_id"),
        sa.Column("status", sa.String(length=16), server_default="waiting", nullable=False, comment="清退状态"),
        sa.Column("signed", sa.Boolean(), server_default=sa.text("false"), nullable=False, comment="是否已签字"),
        sa.Column("signed_at", sa.DateTime(timezone=True), nullable=True, comment="签字时间"),
        sa.Column("signer_name", sa.String(length=64), nullable=True, comment="签字人"),
        sa.Column("sign_method", sa.String(length=16), nullable=True, comment="签字方式"),
        sa.Column("attachment_file_token", sa.String(length=128), nullable=True, comment="签字凭证附件"),
        sa.Column("account_disabled", sa.Boolean(), server_default=sa.text("false"), nullable=False, comment="账号是否已停用"),
        sa.Column("account_disabled_at", sa.DateTime(timezone=True), nullable=True, comment="账号停用时间"),
        sa.Column("related_systems", postgresql.JSONB(astext_type=sa.Text()), nullable=True, comment="涉及停用的系统清单"),
        sa.Column("remark", sa.String(length=512), nullable=True, comment="备注"),
        sa.ForeignKeyConstraint(
            ["flow_id"], ["hr.offboarding_flows.id"], name="fk_offboarding_clearance_items_flow", ondelete="CASCADE"
        ),
        *_base_constraints("offboarding_clearance_items"),
        schema=_SCHEMA,
    )
    op.create_unique_constraint(
        "uq_hr_offboarding_clearance_flow_node",
        "offboarding_clearance_items",
        ["flow_id", "node_code"],
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_hr_offboarding_clearance_flow_seq", "offboarding_clearance_items", ["flow_id", "seq"], schema=_SCHEMA
    )

    op.create_table(
        "offboarding_alerts",
        *_base_columns(),
        sa.Column("flow_id", sa.Uuid(), nullable=False, comment="流程 id"),
        sa.Column("node_scope", sa.String(length=16), nullable=False, comment="审批/清退"),
        sa.Column("node_seq", sa.Integer(), nullable=False, comment="节点序号"),
        sa.Column("alert_type", sa.String(length=32), nullable=False, comment="提醒类型"),
        sa.Column("level", sa.Integer(), server_default="1", nullable=False, comment="提醒层级"),
        sa.Column("target_open_id", sa.String(length=64), nullable=True, comment="提醒对象 open_id"),
        sa.Column("target_name", sa.String(length=64), nullable=True, comment="提醒对象姓名"),
        sa.Column("channel", sa.String(length=16), server_default="feishu_card", nullable=False, comment="提醒渠道"),
        sa.Column("status", sa.String(length=16), server_default="sent", nullable=False, comment="发送状态"),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True, comment="发送时间"),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=True, comment="提醒内容快照"),
        sa.ForeignKeyConstraint(
            ["flow_id"], ["hr.offboarding_flows.id"], name="fk_offboarding_alerts_flow", ondelete="CASCADE"
        ),
        *_base_constraints("offboarding_alerts"),
        schema=_SCHEMA,
    )
    op.create_unique_constraint(
        "uq_hr_offboarding_alerts_flow_scope_seq_type_level",
        "offboarding_alerts",
        ["flow_id", "node_scope", "node_seq", "alert_type", "level"],
        schema=_SCHEMA,
    )
    op.create_index("ix_hr_offboarding_alerts_status", "offboarding_alerts", ["status"], schema=_SCHEMA)

    op.create_table(
        "offboarding_certificates",
        *_base_columns(),
        sa.Column("flow_id", sa.Uuid(), nullable=False, comment="流程 id"),
        sa.Column("version", sa.Integer(), nullable=False, comment="版本号"),
        sa.Column("is_current", sa.Boolean(), server_default=sa.text("true"), nullable=False, comment="是否当前有效版本"),
        sa.Column("reason", sa.String(length=255), nullable=True, comment="重开原因"),
        sa.Column("file_path", sa.String(length=256), nullable=False, comment="生成文件相对路径"),
        sa.Column("file_name", sa.String(length=128), nullable=False, comment="下载文件名"),
        sa.Column("generated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False, comment="生成时间"),
        sa.Column("generated_by", sa.Uuid(), nullable=True, comment="生成人"),
        sa.Column("voided_at", sa.DateTime(timezone=True), nullable=True, comment="作废时间"),
        sa.Column("voided_by", sa.Uuid(), nullable=True, comment="作废人"),
        sa.Column("void_reason", sa.String(length=255), nullable=True, comment="作废原因"),
        sa.ForeignKeyConstraint(
            ["flow_id"], ["hr.offboarding_flows.id"], name="fk_offboarding_certificates_flow", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["generated_by"], ["identity.users.id"], name="fk_offboarding_certificates_generated_by"
        ),
        sa.ForeignKeyConstraint(["voided_by"], ["identity.users.id"], name="fk_offboarding_certificates_voided_by"),
        *_base_constraints("offboarding_certificates"),
        schema=_SCHEMA,
    )
    op.create_unique_constraint(
        "uq_hr_offboarding_certificates_flow_version",
        "offboarding_certificates",
        ["flow_id", "version"],
        schema=_SCHEMA,
    )
    op.create_index(
        "uq_hr_offboarding_certificates_current",
        "offboarding_certificates",
        ["flow_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("is_current"),
    )

    op.create_table(
        "offboarding_after_actions",
        *_base_columns(),
        sa.Column("flow_id", sa.Uuid(), nullable=False, comment="流程 id"),
        sa.Column("action_type", sa.String(length=32), nullable=False, comment="待办类型"),
        sa.Column("status", sa.String(length=16), server_default="pending", nullable=False, comment="待办状态"),
        sa.Column("due_date", sa.Date(), nullable=True, comment="要求完成日期"),
        sa.Column("owner_name", sa.String(length=64), nullable=True, comment="责任人姓名"),
        sa.Column("owner_open_id", sa.String(length=64), nullable=True, comment="责任人 open_id"),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True, comment="完成时间"),
        sa.Column("evidence_file_token", sa.String(length=128), nullable=True, comment="完成凭证"),
        sa.Column("remark", sa.String(length=512), nullable=True, comment="备注"),
        sa.ForeignKeyConstraint(
            ["flow_id"], ["hr.offboarding_flows.id"], name="fk_offboarding_after_actions_flow", ondelete="CASCADE"
        ),
        *_base_constraints("offboarding_after_actions"),
        schema=_SCHEMA,
    )
    op.create_unique_constraint(
        "uq_hr_offboarding_after_actions_flow_type",
        "offboarding_after_actions",
        ["flow_id", "action_type"],
        schema=_SCHEMA,
    )
    op.create_index(
        "ix_hr_offboarding_after_actions_status", "offboarding_after_actions", ["status", "due_date"], schema=_SCHEMA
    )


def downgrade() -> None:
    op.drop_table("offboarding_after_actions", schema=_SCHEMA)
    op.drop_table("offboarding_certificates", schema=_SCHEMA)
    op.drop_table("offboarding_alerts", schema=_SCHEMA)
    op.drop_table("offboarding_clearance_items", schema=_SCHEMA)
    op.drop_table("offboarding_flow_nodes", schema=_SCHEMA)
    op.drop_table("offboarding_flows", schema=_SCHEMA)