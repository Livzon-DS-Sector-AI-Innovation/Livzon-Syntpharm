"""auto close deviation ledgers pending final code

偏差流程最后一个环节由「人工录入最终编号」改为「系统确认关闭」：质量负责人审核通过后，
系统用台账 ``code``（PC+日期+3 位序号）写入 ``final_code`` 并直接把状态置为 ``closed``，
流程终结；第 8 环仍保留在步骤条与审核记录中，仅作为系统自动确认的留痕。

升级前停留在 ``pending_final_code`` 的历史单据不再有人工入口，本迁移统一按系统编号关闭，
并补一条「系统自动」的审核意见，保证审核记录完整可追溯。

Revision ID: 0236_auto_close_pending_final_code_ledgers
Revises: 0235_drop_deviation_actor_fks
Create Date: 2026-12-04
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0236_auto_close_pending_final_code_ledgers"
down_revision: str | None = "0235_drop_deviation_actor_fks"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SCHEMA = "quality"
_LEDGER = "deviation_ledger"

_AUTO_STEP = "final_code_input"
_AUTO_STEP_LABEL = "系统确认关闭"
_AUTO_AUTHOR = "系统自动"
_AUTO_CONTENT_PREFIX = "系统自动确认"

_SELECT_PENDING = sa.text(
    f"""
    SELECT id, code, final_code, review_opinions, reporter_id, created_by, updated_by
    FROM {_SCHEMA}.{_LEDGER}
    WHERE status = 'pending_final_code' AND is_deleted = false
    """
)

_SELECT_CLOSED = sa.text(
    f"""
    SELECT id, review_opinions
    FROM {_SCHEMA}.{_LEDGER}
    WHERE status = 'closed' AND is_deleted = false
    """
)

_UPDATE_STATUS = sa.text(
    f"""
    UPDATE {_SCHEMA}.{_LEDGER}
    SET final_code = :final_code,
        status = :status,
        status_updated_at = now(),
        review_opinions = CAST(:opinions AS jsonb),
        updated_by = COALESCE(updated_by, created_by, reporter_id)
    WHERE id = :ledger_id
    """
)


def _as_opinions(raw: Any) -> list[dict[str, Any]]:
    """JSONB 列在不同驱动下可能返回 list 或 JSON 字符串。"""
    if isinstance(raw, list):
        return [item for item in raw if isinstance(item, dict)]
    if isinstance(raw, str) and raw:
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            return []
        if isinstance(parsed, list):
            return [item for item in parsed if isinstance(item, dict)]
    return []


def _auto_content(final_code: str) -> str:
    if final_code:
        return f"{_AUTO_CONTENT_PREFIX}最终编号：{final_code}，流程终结"
    return f"{_AUTO_CONTENT_PREFIX}关闭，流程终结"


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(_SELECT_PENDING).mappings().all()
    if not rows:
        return
    create_time = datetime.now(UTC).isoformat()
    for row in rows:
        final_code = str(row["final_code"] or row["code"] or "").strip()
        opinions = _as_opinions(row["review_opinions"])
        actor = row["updated_by"] or row["created_by"] or row["reporter_id"]
        opinions.append(
            {
                "step": _AUTO_STEP,
                "step_label": _AUTO_STEP_LABEL,
                "result": "approved",
                "author_id": str(actor) if actor else None,
                "author_name": _AUTO_AUTHOR,
                "content": _auto_content(final_code),
                "is_override": False,
                "override_kind": None,
                "override_reason": None,
                "create_time": create_time,
            }
        )
        bind.execute(
            _UPDATE_STATUS,
            {
                "final_code": final_code,
                "status": "closed",
                "opinions": json.dumps(opinions, ensure_ascii=False),
                "ledger_id": row["id"],
            },
        )


def _is_auto_confirmed(opinions: list[dict[str, Any]]) -> bool:
    """最后一条审核意见是否为本迁移写入的系统自动确认。"""
    for item in reversed(opinions):
        if item.get("step") != _AUTO_STEP:
            continue
        return item.get("author_name") == _AUTO_AUTHOR and str(item.get("content") or "").startswith(
            _AUTO_CONTENT_PREFIX
        )
    return False


def downgrade() -> None:
    """恢复被本迁移自动关闭的单据；仅移除对应的系统自动确认意见。"""
    bind = op.get_bind()
    rows = bind.execute(_SELECT_CLOSED).mappings().all()
    for row in rows:
        opinions = _as_opinions(row["review_opinions"])
        if not opinions or not _is_auto_confirmed(opinions):
            continue
        opinions.pop()
        bind.execute(
            _UPDATE_STATUS,
            {
                "final_code": None,
                "status": "pending_final_code",
                "opinions": json.dumps(opinions, ensure_ascii=False),
                "ledger_id": row["id"],
            },
        )
