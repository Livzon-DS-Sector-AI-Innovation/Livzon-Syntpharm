"""drop cross-module foreign keys on deviation actor columns

0234 为 ``quality.deviation_ledger.returned_by`` 与 ``quality.deviation_ai_analysis_record.actor_id``
声明了指向 ``identity.users`` 的跨模块外键。这两列都是「操作人快照」，同表已保存姓名快照
（``returned_by_name`` / ``actor_name``），不依赖数据库级引用完整性；按 AGENTS.md 模块所有权
（跨模块外键须架构负责人批准）改为纯 UUID 列，避免 quality 与 identity 之间的隐式耦合。

0234 已合入 uat，故不修改历史迁移，用本迁移把两个外键摘除。只变更约束，不动列与数据，可回滚。

Revision ID: 0235_drop_deviation_actor_fks
Revises: 0234_deviation_ai_history_and_return_flow
Create Date: 2026-12-02
"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0235_drop_deviation_actor_fks"
down_revision: str | None = "0234_deviation_ai_history_and_return_flow"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"
_LEDGER = "deviation_ledger"
_AI_RECORD = "deviation_ai_analysis_record"

# PostgreSQL 对 inline 外键的默认命名：<table>_<column>_fkey
_LEDGER_RETURNED_BY_FK = "deviation_ledger_returned_by_fkey"
_AI_RECORD_ACTOR_ID_FK = "deviation_ai_analysis_record_actor_id_fkey"


def upgrade() -> None:
    op.drop_constraint(_LEDGER_RETURNED_BY_FK, _LEDGER, type_="foreignkey", schema=_SCHEMA)
    op.drop_constraint(_AI_RECORD_ACTOR_ID_FK, _AI_RECORD, type_="foreignkey", schema=_SCHEMA)


def downgrade() -> None:
    op.create_foreign_key(
        _AI_RECORD_ACTOR_ID_FK,
        _AI_RECORD,
        "users",
        ["actor_id"],
        ["id"],
        source_schema=_SCHEMA,
        referent_schema="identity",
    )
    op.create_foreign_key(
        _LEDGER_RETURNED_BY_FK,
        _LEDGER,
        "users",
        ["returned_by"],
        ["id"],
        source_schema=_SCHEMA,
        referent_schema="identity",
    )
