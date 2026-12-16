"""drop production process spec / records / material balance tables

Revision ID: 0248_drop_production_process_records_balance
Revises: 0247_production_plan_sales_linkage
Create Date: 2026-12-16

业务决定彻底下线生产管理下的「工艺规程」「生产记录」「物料平衡」三个板块，代码与入口已一并删除。

本迁移删除以下 independent/关联表（均属 production schema），并移除批次表上的工艺规程外键列：

- process_parameters（先删，引用 process_steps）
- process_steps（引用 process_specs）
- process_specs
- production_records（引用 batches）
- material_balances（引用 batches）
- production_records / material_balances / process_* 全部删除后，再 DROP production.batches.process_spec_id

同时把 registry 中已移除的 13 个权限码及其接口绑定在 DB 镜像表中置为 deprecated（按 registry 约定
权限码不物理删除，保留档案行以便历史授权与操作日志追溯）。

Orphan Table 处置留痕（backend/AGENTS.md「Orphan Table 处理规则」）：

1. 代码引用：本 PR 已删除 api/models/schemas/repository/service 与前端页面/组件/actions/types，
   迁移之外零残留。
2. 业务确认：业务方明确不再需要这三个板块，选择彻底删除（2026-12-16）。
3. 数据保护：迁移先统计待删表行数；若存在非空表且未提供 `-x allow_drop_nonempty=1`，直接失败
   并提示先在目标库备份，避免误删生产数据。备份示例：

       pg_dump -t 'production.process_specs' -t 'production.process_steps' \\
               -t 'production.process_parameters' -t 'production.production_records' \\
               -t 'production.material_balances' <db> > before_0248.sql

downgrade() 仅重建空表结构与权限码状态，历史数据不可恢复。
"""

import logging
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

logger = logging.getLogger(__name__)

revision: str = "0248_drop_production_process_records_balance"
down_revision: str | None = "0247_production_plan_sales_linkage"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "production"

_DROP_ORDER: tuple[str, ...] = (
    "process_parameters",
    "process_steps",
    "process_specs",
    "production_records",
    "material_balances",
)

_REMOVED_PERMISSION_CODES: tuple[str, ...] = (
    "production:parameters:create",
    "production:parameters:delete",
    "production:process-specs:create",
    "production:process-specs:delete",
    "production:process-specs:read",
    "production:process-specs:update",
    "production:records:create",
    "production:records:delete",
    "production:records:update",
    "production:steps:create",
    "production:steps:delete",
    "production:steps:read",
    "production:steps:update",
)

_UPDATE_PERMISSIONS = sa.text("UPDATE permission.permissions SET status = :status WHERE code IN :codes").bindparams(
    sa.bindparam("codes", value=[], expanding=True)
)
_UPDATE_API_BINDINGS = sa.text(
    "UPDATE permission.api_bindings SET status = :status WHERE permission_code IN :codes"
).bindparams(sa.bindparam("codes", value=[], expanding=True))


def _set_status(statement: sa.TextClause, status: str) -> None:
    """按权限码批量更新状态（参数化，禁止字符串拼接）。"""
    op.execute(statement.bindparams(status=status, codes=list(_REMOVED_PERMISSION_CODES)))


def _base_columns() -> list[sa.Column]:
    """BaseModel 公共列（与 baseline 保持一致）。"""
    return [
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        sa.Column("updated_by", sa.Uuid(), nullable=True),
        sa.Column("is_deleted", sa.Boolean(), server_default="false", nullable=False),
    ]


def _existing_row_counts(bind: sa.engine.Connection) -> dict[str, int]:
    inspector = sa.inspect(bind)
    present = set(inspector.get_table_names(schema=_SCHEMA))
    counts: dict[str, int] = {}
    for table in _DROP_ORDER:
        if table not in present:
            continue
        counts[table] = int(bind.execute(sa.text(f'SELECT count(*) FROM "{_SCHEMA}"."{table}"')).scalar_one())
    columns = {c["name"] for c in inspector.get_columns("batches", schema=_SCHEMA)}
    if "process_spec_id" in columns:
        counts["batches.process_spec_id"] = int(
            bind.execute(
                sa.text(f'SELECT count(*) FROM "{_SCHEMA}"."batches" WHERE process_spec_id IS NOT NULL')
            ).scalar_one()
        )
    return counts


def upgrade() -> None:
    bind = op.get_bind()
    counts = _existing_row_counts(bind)
    nonempty = {name: n for name, n in counts.items() if n > 0}
    logger.info("0248 drop production tables row counts: %s", counts)

    # alembic 1.20 的 MigrationContext 没有 get_x_argument()，-x 参数挂在 config.cmd_opts.x 上
    x_opts = getattr(op.get_context().config.cmd_opts, "x", None) or []
    x_args = dict(item.split("=", 1) for item in x_opts if "=" in item)
    if nonempty and x_args.get("allow_drop_nonempty") != "1":
        raise RuntimeError(
            "待删除表/列仍有数据，已中止："
            f"{nonempty}。请先备份（见本文件 docstring 的 pg_dump 命令），"
            "确认无需保留后，用 `alembic -x allow_drop_nonempty=1 upgrade head` 重跑。"
        )

    # 先移除 batches.process_spec_id（外键指向 process_specs），再删表
    op.drop_column("batches", "process_spec_id", schema=_SCHEMA)
    for table in _DROP_ORDER:
        op.drop_table(table, schema=_SCHEMA)

    _set_status(_UPDATE_PERMISSIONS, "deprecated")
    _set_status(_UPDATE_API_BINDINGS, "deprecated")


def downgrade() -> None:
    _set_status(_UPDATE_PERMISSIONS, "active")
    _set_status(_UPDATE_API_BINDINGS, "active")

    op.create_table(
        "process_specs",
        sa.Column("spec_code", sa.String(length=64), nullable=False, comment="规程编号"),
        sa.Column("spec_name", sa.String(length=255), nullable=True, comment="规程名称"),
        sa.Column("product_code", sa.String(length=64), nullable=False, comment="产品编码"),
        sa.Column("product_name", sa.String(length=255), nullable=True, comment="产品名称"),
        sa.Column("version", sa.String(length=20), server_default="1.0", nullable=False, comment="版本号"),
        sa.Column("status", sa.String(length=32), server_default="draft", nullable=False, comment="状态"),
        sa.Column("effective_date", sa.DateTime(timezone=True), nullable=True, comment="生效日期"),
        sa.Column("approved_by", sa.Uuid(), nullable=True, comment="批准人"),
        sa.Column("approved_by_name", sa.String(length=100), nullable=True, comment="批准人姓名"),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True, comment="批准时间"),
        sa.Column("supersedes_version", sa.String(length=20), nullable=True, comment="替代版本"),
        sa.Column("notes", sa.Text(), nullable=True, comment="备注"),
        *_base_columns(),
        sa.ForeignKeyConstraint(["approved_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["created_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["updated_by"], ["identity.users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("spec_code", "version", name="uq_process_specs_code_version"),
        schema=_SCHEMA,
    )

    op.add_column(
        "batches",
        sa.Column("process_spec_id", sa.Uuid(), nullable=True, comment="工艺规程ID"),
        schema=_SCHEMA,
    )
    op.create_foreign_key(
        "batches_process_spec_id_fkey",
        "batches",
        "process_specs",
        ["process_spec_id"],
        ["id"],
        source_schema=_SCHEMA,
        referent_schema=_SCHEMA,
    )

    op.create_table(
        "process_steps",
        sa.Column("spec_id", sa.Uuid(), nullable=False, comment="规程ID"),
        sa.Column("step_no", sa.Integer(), nullable=False, comment="步骤序号"),
        sa.Column("step_name", sa.String(length=255), nullable=False, comment="步骤名称"),
        sa.Column("description", sa.Text(), nullable=True, comment="步骤描述"),
        sa.Column("equipment_type", sa.String(length=100), nullable=True, comment="设备类型"),
        sa.Column("equipment_spec", sa.String(length=255), nullable=True, comment="设备规格"),
        sa.Column("duration_minutes", sa.Integer(), nullable=True, comment="持续时间(分钟)"),
        sa.Column("sequence_order", sa.Integer(), nullable=True, comment="排序顺序"),
        sa.Column("notes", sa.Text(), nullable=True, comment="备注"),
        *_base_columns(),
        sa.ForeignKeyConstraint(["created_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["spec_id"], ["production.process_specs.id"]),
        sa.ForeignKeyConstraint(["updated_by"], ["identity.users.id"]),
        sa.PrimaryKeyConstraint("id"),
        schema=_SCHEMA,
    )

    op.create_table(
        "process_parameters",
        sa.Column("step_id", sa.Uuid(), nullable=False, comment="步骤ID"),
        sa.Column("param_name", sa.String(length=255), nullable=False, comment="参数名称"),
        sa.Column("param_code", sa.String(length=64), nullable=True, comment="参数编码"),
        sa.Column("unit", sa.String(length=20), nullable=True, comment="单位"),
        sa.Column("min_value", sa.Float(), nullable=True, comment="最小值"),
        sa.Column("max_value", sa.Float(), nullable=True, comment="最大值"),
        sa.Column("target_value", sa.Float(), nullable=True, comment="目标值"),
        sa.Column("is_critical", sa.Boolean(), nullable=False, comment="是否关键参数"),
        sa.Column("data_type", sa.String(length=20), nullable=True, comment="数据类型:numeric/text/boolean"),
        sa.Column("notes", sa.Text(), nullable=True, comment="备注"),
        *_base_columns(),
        sa.ForeignKeyConstraint(["created_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["step_id"], ["production.process_steps.id"]),
        sa.ForeignKeyConstraint(["updated_by"], ["identity.users.id"]),
        sa.PrimaryKeyConstraint("id"),
        schema=_SCHEMA,
    )

    op.create_table(
        "production_records",
        sa.Column("batch_id", sa.Uuid(), nullable=False, comment="批次ID"),
        sa.Column("record_no", sa.String(length=64), nullable=False, comment="记录编号"),
        sa.Column("step_no", sa.Integer(), nullable=True, comment="步骤序号"),
        sa.Column("step_name", sa.String(length=255), nullable=True, comment="步骤名称"),
        sa.Column("operator", sa.Uuid(), nullable=True, comment="操作人"),
        sa.Column("operator_name", sa.String(length=100), nullable=True, comment="操作人姓名"),
        sa.Column(
            "operation_time",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
            comment="操作时间",
        ),
        sa.Column("operation_type", sa.String(length=32), nullable=False, comment="操作类型"),
        sa.Column("parameters", sa.Text(), nullable=True, comment="参数JSON"),
        sa.Column("result", sa.Text(), nullable=True, comment="操作结果"),
        sa.Column("remarks", sa.Text(), nullable=True, comment="备注"),
        *_base_columns(),
        sa.ForeignKeyConstraint(["batch_id"], ["production.batches.id"]),
        sa.ForeignKeyConstraint(["created_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["operator"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["updated_by"], ["identity.users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("batch_id", "record_no", name="uq_production_records_batch_record"),
        schema=_SCHEMA,
    )

    op.create_table(
        "material_balances",
        sa.Column("batch_id", sa.Uuid(), nullable=False, comment="批次ID"),
        sa.Column("input_qty", sa.Float(), nullable=True, comment="投入总量"),
        sa.Column("output_qty", sa.Float(), nullable=True, comment="产出总量"),
        sa.Column("loss_qty", sa.Float(), nullable=True, comment="损耗总量"),
        sa.Column("balance_rate", sa.Float(), nullable=True, comment="平衡率(%)"),
        sa.Column("min_balance_rate", sa.Float(), nullable=False, comment="最低平衡率(%)"),
        sa.Column("is_balanced", sa.Boolean(), nullable=False, comment="是否平衡"),
        sa.Column("deviation_rate", sa.Float(), nullable=True, comment="偏差率(%)"),
        sa.Column("calculated_at", sa.DateTime(timezone=True), nullable=True, comment="计算时间"),
        sa.Column("notes", sa.Text(), nullable=True, comment="备注"),
        *_base_columns(),
        sa.ForeignKeyConstraint(["batch_id"], ["production.batches.id"]),
        sa.ForeignKeyConstraint(["created_by"], ["identity.users.id"]),
        sa.ForeignKeyConstraint(["updated_by"], ["identity.users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("batch_id"),
        schema=_SCHEMA,
    )
