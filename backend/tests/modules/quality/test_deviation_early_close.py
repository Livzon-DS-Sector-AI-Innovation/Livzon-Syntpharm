"""偏差提前关闭：模块负责人/代表或超管可把未结束流程强制置为「已关闭」。

覆盖口径：

- 准入：仅质量模块负责人/代表或超级管理员；普通用户 403；
- 仅未结束（非 closed / cancelled）可提前关闭，已关闭/已取消拒绝；
- 关闭原因必填（4~200 字）；
- 最终编号沿用系统编号 ``code``，审核意见 step 仍为 ``final_code_input``（看盘归并为「关闭偏差」）；
- 清理退回标记与进行中的加签轮次，写审计 ``deviation.early_close``；
- 关闭后批注冻结生效，通知走关闭通知链路。
"""

from __future__ import annotations

import uuid
from typing import Any, cast

import pytest
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, ForbiddenException
from app.modules.quality.qms import deviation_flow, deviation_ledger_service
from app.modules.quality.qms.deviation_flow import (
    APPROVED,
    EARLY_CLOSE_AUDIT_ACTION,
    EARLY_CLOSE_STEP_LABEL,
    FlowContext,
    HandlerDirectory,
    TransitionOutcome,
    early_close_ledger,
)
from app.modules.quality.qms.deviation_ledger_constants import (
    LedgerStatus,
    activity_action_for,
)
from app.modules.quality.qms.deviation_ledger_models import DeviationLedger
from app.modules.quality.qms.deviation_ledger_schemas import EarlyCloseRequest
from app.modules.quality.qms.deviation_ledger_service import (
    DeviationLedgerService,
    _can_early_close_ledger,
)
from tests.modules.quality.test_deviation_cross_dept_records import (
    _FlowDB,
    _patch_flow,
    _ref,
    _row_ledger,
)


def _empty_context() -> FlowContext:
    return FlowContext(contacts={}, directory=HandlerDirectory({}), handlers={})


def _patch_audit(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    captured: list[dict[str, Any]] = []

    async def _fake_record(db: Any, **kwargs: Any) -> None:
        captured.append(kwargs)

    monkeypatch.setattr(deviation_flow, "record_audit_log", _fake_record)
    return captured


async def test_module_admin_early_close_closes_and_cleans(monkeypatch: pytest.MonkeyPatch) -> None:
    actor = _ref("模块代表")
    reporter = _ref("上报人")
    ledger = _row_ledger(
        status=LedgerStatus.PENDING_INVESTIGATION.value,
        needs_cross_dept_review=False,
        reporter_id=reporter.id,
        returned_step="investigation",
        returned_by=uuid.uuid4(),
        returned_by_name="退回人",
        returned_from_step="dept_head_review",
        countersigns=[
            {
                "id": "round-1",
                "step": "investigation",
                "state": "active",
                "approvers": [{"user_id": str(actor.id), "state": "pending"}],
            }
        ],
    )
    _patch_flow(monkeypatch, ledger, _empty_context())
    audited = _patch_audit(monkeypatch)

    outcome = await early_close_ledger(
        cast(AsyncSession, _FlowDB()),
        ledger_id=ledger.id,
        reason="  现场整改已完成，无需继续走流程  ",
        actor_id=actor.id,
        actor_name="模块代表",
        actor_is_module_admin=True,
    )

    assert outcome.next_status == LedgerStatus.CLOSED.value
    assert ledger.status == LedgerStatus.CLOSED.value
    assert ledger.final_code == ledger.code
    assert ledger.returned_step is None
    assert ledger.returned_by is None
    assert (ledger.countersigns or [{}])[0]["state"] == "cancelled"
    assert outcome.next_handlers == []

    opinions = ledger.review_opinions or []
    assert len(opinions) == 1
    assert opinions[0]["step"] == "final_code_input"
    assert opinions[0]["step_label"] == EARLY_CLOSE_STEP_LABEL
    assert opinions[0]["result"] == APPROVED
    assert opinions[0]["author_name"] == "模块代表"
    assert "现场整改已完成，无需继续走流程" in opinions[0]["content"]
    assert activity_action_for(opinions[0]["result"], opinions[0]["step"]) == "closed"

    assert len(audited) == 1
    assert audited[0]["action"] == EARLY_CLOSE_AUDIT_ACTION
    assert audited[0]["old_value"]["status"] == LedgerStatus.PENDING_INVESTIGATION.value
    assert audited[0]["new_value"]["status"] == LedgerStatus.CLOSED.value
    assert audited[0]["new_value"]["reason"] == "现场整改已完成，无需继续走流程"


async def test_superuser_can_early_close(monkeypatch: pytest.MonkeyPatch) -> None:
    actor = _ref("超管")
    ledger = _row_ledger(status=LedgerStatus.PENDING_QA_REVIEW.value, needs_cross_dept_review=False)
    _patch_flow(monkeypatch, ledger, _empty_context())
    _patch_audit(monkeypatch)

    outcome = await early_close_ledger(
        cast(AsyncSession, _FlowDB()),
        ledger_id=ledger.id,
        reason="测试数据，强制结束",
        actor_id=actor.id,
        actor_name="超管",
        actor_is_superuser=True,
    )

    assert outcome.next_status == LedgerStatus.CLOSED.value
    assert ledger.status == LedgerStatus.CLOSED.value


async def test_non_admin_cannot_early_close(monkeypatch: pytest.MonkeyPatch) -> None:
    ledger = _row_ledger(status=LedgerStatus.PENDING_INVESTIGATION.value)
    _patch_flow(monkeypatch, ledger, _empty_context())

    with pytest.raises(ForbiddenException) as excinfo:
        await early_close_ledger(
            cast(AsyncSession, _FlowDB()),
            ledger_id=ledger.id,
            reason="普通用户尝试提前关闭",
            actor_id=uuid.uuid4(),
            actor_name="普通用户",
        )
    assert "模块负责人" in str(excinfo.value)
    assert ledger.status == LedgerStatus.PENDING_INVESTIGATION.value


@pytest.mark.parametrize("status", [LedgerStatus.CLOSED.value, LedgerStatus.CANCELLED.value])
async def test_terminal_status_rejected(monkeypatch: pytest.MonkeyPatch, status: str) -> None:
    ledger = _row_ledger(status=status)
    _patch_flow(monkeypatch, ledger, _empty_context())

    with pytest.raises(BadRequestException) as excinfo:
        await early_close_ledger(
            cast(AsyncSession, _FlowDB()),
            ledger_id=ledger.id,
            reason="已终结记录再次关闭",
            actor_id=uuid.uuid4(),
            actor_name="超管",
            actor_is_superuser=True,
        )
    assert "不能提前关闭" in str(excinfo.value)


@pytest.mark.parametrize("reason", ["", "   ", "太短"])
async def test_reason_required(monkeypatch: pytest.MonkeyPatch, reason: str) -> None:
    ledger = _row_ledger(status=LedgerStatus.PENDING_INVESTIGATION.value)
    _patch_flow(monkeypatch, ledger, _empty_context())

    with pytest.raises(BadRequestException) as excinfo:
        await early_close_ledger(
            cast(AsyncSession, _FlowDB()),
            ledger_id=ledger.id,
            reason=reason,
            actor_id=uuid.uuid4(),
            actor_name="超管",
            actor_is_superuser=True,
        )
    assert "提前关闭必须填写原因" in str(excinfo.value)
    assert ledger.status == LedgerStatus.PENDING_INVESTIGATION.value


def test_can_early_close_flag() -> None:
    open_row = _row_ledger(status=LedgerStatus.PENDING_QA_REVIEW.value)
    closed_row = _row_ledger(status=LedgerStatus.CLOSED.value)
    cancelled_row = _row_ledger(status=LedgerStatus.CANCELLED.value)

    assert _can_early_close_ledger(open_row, viewer_is_superuser=True, viewer_is_module_admin=False) is True
    assert _can_early_close_ledger(open_row, viewer_is_superuser=False, viewer_is_module_admin=True) is True
    assert _can_early_close_ledger(open_row, viewer_is_superuser=False, viewer_is_module_admin=False) is False
    assert _can_early_close_ledger(closed_row, viewer_is_superuser=True, viewer_is_module_admin=True) is False
    assert _can_early_close_ledger(cancelled_row, viewer_is_superuser=True, viewer_is_module_admin=True) is False


async def test_service_early_close_schedules_closed_notice(monkeypatch: pytest.MonkeyPatch) -> None:
    ledger = _row_ledger(status=LedgerStatus.PENDING_DEPT_HEAD_REVIEW.value, needs_cross_dept_review=False)
    outcome = TransitionOutcome(
        ledger=ledger,
        step="final_code_input",
        result=APPROVED,
        previous_status=LedgerStatus.PENDING_DEPT_HEAD_REVIEW.value,
        next_status=LedgerStatus.CLOSED.value,
        skipped_steps=[],
        next_handlers=[],
        actor_name="模块代表",
        directory=HandlerDirectory({}),
        handlers={},
    )
    ledger.status = LedgerStatus.CLOSED.value
    notices: list[TransitionOutcome] = []

    async def fake_flow(db: AsyncSession, **kwargs: Any) -> TransitionOutcome:
        assert kwargs["actor_is_module_admin"] is True
        return outcome

    async def fake_is_admin(self: DeviationLedgerService, viewer_id: uuid.UUID | None) -> bool:
        return viewer_id is not None

    def fake_schedule(self: DeviationLedgerService, item: TransitionOutcome) -> None:
        notices.append(item)

    async def fake_build_detail(self: DeviationLedgerService, row: DeviationLedger, **kwargs: Any) -> Any:
        return {"status": row.status}

    monkeypatch.setattr(deviation_ledger_service, "early_close_ledger", fake_flow)
    monkeypatch.setattr(DeviationLedgerService, "_viewer_is_module_admin", fake_is_admin)
    monkeypatch.setattr(DeviationLedgerService, "_schedule_closed_notice", fake_schedule)
    monkeypatch.setattr(DeviationLedgerService, "_build_detail", fake_build_detail)

    service = DeviationLedgerService(cast(AsyncSession, object()))
    detail = await service.early_close(
        ledger.id,
        EarlyCloseRequest(reason="提前结束流程"),
        actor_id=uuid.uuid4(),
        actor_name="模块代表",
    )

    assert cast(Any, detail) == {"status": LedgerStatus.CLOSED.value}
    assert len(notices) == 1
    assert notices[0].next_status == LedgerStatus.CLOSED.value


def test_early_close_request_rejects_blank_reason() -> None:
    with pytest.raises(ValidationError):
        EarlyCloseRequest(reason="   ")
    with pytest.raises(ValidationError):
        EarlyCloseRequest(reason="ab")
    assert EarlyCloseRequest(reason="  原因说明  ").reason == "原因说明"


def test_early_close_audit_action_constant() -> None:
    assert EARLY_CLOSE_AUDIT_ACTION == "deviation.early_close"
    assert EARLY_CLOSE_STEP_LABEL == "提前关闭"
