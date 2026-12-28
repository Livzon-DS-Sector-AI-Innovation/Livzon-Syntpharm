"""production sales plan: sync model column comments

Revision ID: 0275_production_sales_plan_column_comments
Revises: 0274_production_sales_plan_gaps
Create Date: 2026-12-23

补齐销售计划模型字段注释与迁移后的数据库注释漂移（alembic check 报
modify_comment）：M2 建表后 M3 调整了 5 个字段的注释，但未同步到库。

仅动 ``production`` schema（单模块原则）。
"""

import sqlalchemy as sa

from alembic import op

revision: str = "0275_production_sales_plan_column_comments"
down_revision: str | None = "0274_production_sales_plan_gaps"
branch_labels: str | None = None
depends_on: str | None = None

_SCHEMA = "production"

_UPGRADE_COMMENTS: list[tuple[str, str, str]] = [
    ("sales_delivery_changes", "new_date", "新交期（取消排期时为空）"),
    ("sales_plan_lines", "import_batch_id", "导入批次号（明细导入时必填，用于撤销）"),
    ("sales_plan_summaries", "closing_stock_kg", "上月末结账库存 KG（M2 手工，M3 接库存快照）"),
    ("sales_plan_summaries", "capacity_qty_kg", "本月产能 KG（M2 手工，M3 接生产下达量）"),
    ("sales_plan_summaries", "last_month_inbound_kg", "上月实际入库产能 KG（手动）"),
]

_DOWNGRADE_COMMENTS: list[tuple[str, str, str]] = [
    ("sales_delivery_changes", "new_date", "新交期"),
    ("sales_plan_lines", "import_batch_id", "导入批次号（明细导入时必填）"),
    ("sales_plan_summaries", "closing_stock_kg", "上月末结账库存 KG"),
    ("sales_plan_summaries", "capacity_qty_kg", "本月产能 KG"),
    ("sales_plan_summaries", "last_month_inbound_kg", "上月实际入库产能 KG"),
]


def _apply(comments: list[tuple[str, str, str]]) -> None:
    for table, column, comment in comments:
        # COMMENT ON 不支持绑定参数（pg8000 下会报 syntax error），只能内联字面量
        escaped = comment.replace("'", "''")
        op.execute(
            sa.text(f'COMMENT ON COLUMN {_SCHEMA}."{table}"."{column}" IS \'{escaped}\'')
        )


def upgrade() -> None:
    _apply(_UPGRADE_COMMENTS)


def downgrade() -> None:
    _apply(_DOWNGRADE_COMMENTS)
