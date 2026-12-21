"""偏差第 8 环「系统确认关闭」：质量负责人通过后自动确认编号并终结流程。

覆盖口径：

- 质量负责人审核通过后不再停留 ``pending_final_code``，直接 ``closed``；
- 最终编号取系统编号 ``code``，写入 ``final_code``；
- 审核记录依次落「质量负责人通过」与「系统自动确认」，作者名标记为「系统自动」；
- 步骤条保留第 8 环，并带 ``system`` 标记供前端展示「系统自动完成」。
"""

from __future__ import annotations

from typing import Any, cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qms.deviation_flow import (
    APPROVED,
    FlowContext,
    resolve_step_handlers,
    step_payloads,
    transition,
)
from app.modules.quality.qms.deviation_ledger_constants import LedgerStatus
from tests.modules.quality.test_deviation_cross_dept_records import (
    _contact,
    _directory,
    _FlowDB,
    _patch_flow,
    _ref,
    _row_ledger,
)


def _quality_head_context(ledger: Any, quality_head: Any) -> FlowContext:
    department = ledger.department or ""
    contacts = {department: _contact(department, quality_head_id=quality_head.id)}
    directory = _directory(quality_head)
    return FlowContext(
        contacts=contacts,
        directory=directory,
        handlers=resolve_step_handlers(ledger, contacts, directory),
    )


async def test_quality_head_approve_auto_confirms_and_closes(monkeypatch: pytest.MonkeyPatch) -> None:
    quality_head = _ref("赵建汉")
    ledger = _row_ledger(
        status=LedgerStatus.PENDING_QUALITY_HEAD_REVIEW.value,
        needs_cross_dept_review=False,
    )
    _patch_flow(monkeypatch, ledger, _quality_head_context(ledger, quality_head))

    outcome = await transition(
        cast(AsyncSession, _FlowDB()),
        ledger_id=ledger.id,
        step="quality_head_review",
        result=APPROVED,
        content="同意归档",
        actor_id=quality_head.id,
        actor_name="赵建汉",
    )

    assert outcome.next_status == LedgerStatus.CLOSED.value
    assert ledger.status == LedgerStatus.CLOSED.value
    assert ledger.final_code == ledger.code
    assert outcome.next_handlers == []

    opinions = ledger.review_opinions or []
    assert [item["step"] for item in opinions] == ["quality_head_review", "final_code_input"]
    auto_opinion = opinions[-1]
    assert auto_opinion["author_name"] == "系统自动"
    assert auto_opinion["step_label"] == "系统确认关闭"
    assert auto_opinion["result"] == APPROVED
    assert ledger.code in auto_opinion["content"]


def test_final_code_step_is_system_and_not_assigned() -> None:
    quality_head = _ref("赵建汉")
    ledger = _row_ledger(
        status=LedgerStatus.PENDING_QUALITY_HEAD_REVIEW.value,
        needs_cross_dept_review=False,
    )
    context = _quality_head_context(ledger, quality_head)

    payloads = {item["step"]: item for item in step_payloads(context, ledger)}

    final_step = payloads["final_code_input"]
    assert final_step["label"] == "系统确认关闭"
    assert final_step["role_label"] == "系统自动"
    assert final_step["system"] is True
    assert final_step["handlers"] == []
    # 第 8 环保留展示，不标记为「不适用」或「自动跳过」
    assert final_step["applicable"] is True
    assert final_step["auto_skip"] is False
    assert payloads["quality_head_review"]["system"] is False
