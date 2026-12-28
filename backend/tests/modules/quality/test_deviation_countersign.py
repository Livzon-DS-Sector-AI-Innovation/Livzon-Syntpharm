"""偏差节点加签（会签）：原审核人与加签人全部通过后节点才流转。"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any, cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, ForbiddenException
from app.modules.quality.qms.deviation_flow import (
    COUNTERSIGN_KIND_ADDED,
    COUNTERSIGN_KIND_ORIGINAL,
    COUNTERSIGN_STATE_ACTIVE,
    COUNTERSIGN_STATE_APPROVED,
    COUNTERSIGN_STATE_CANCELLED,
    COUNTERSIGN_STATE_REJECTED,
    CROSS_DEPT_STEP,
    FlowContext,
    HandlerDirectory,
    HandlerRef,
    add_countersign,
    approve_cross_dept_row,
    countersign_can_withdraw,
    cross_dept_review_rows,
    find_active_countersign,
    find_countersign_approver,
    resolve_step_handlers,
    transition,
    withdraw_countersign,
)
from app.modules.quality.qms.deviation_ledger_constants import LedgerStatus
from app.modules.quality.qms.deviation_ledger_models import DeviationLedger
from app.modules.quality.qms.deviation_ledger_service import _allowed_actions
from tests.modules.quality.test_deviation_cross_dept_records import (
    _contact,
    _directory,
    _FlowDB,
    _patch_flow,
    _ref,
    _row,
    _row_ledger,
)


def _round(ledger: DeviationLedger) -> dict[str, Any]:
    rounds = ledger.countersigns or []
    assert len(rounds) == 1
    return rounds[0]


def _approver_state(ledger: DeviationLedger, ref: HandlerRef) -> str | None:
    approver = find_countersign_approver(_round(ledger), ref.id)
    assert approver is not None
    return cast(str | None, approver.get("state"))


async def _add_sign(
    ledger: DeviationLedger,
    *,
    actor: HandlerRef,
    added: list[HandlerRef],
    step: str,
    department: str | None = None,
) -> None:
    await add_countersign(
        cast(AsyncSession, _FlowDB()),
        ledger_id=ledger.id,
        step=step,
        department=department,
        added_users=[(ref.id, ref.name) for ref in added],
        actor_id=actor.id,
        actor_name=actor.name,
    )


def test_countersign_helpers() -> None:
    original = uuid.uuid4()
    added = uuid.uuid4()
    round_data: dict[str, Any] = {
        "id": str(uuid.uuid4()),
        "step": "qa_review",
        "department": None,
        "state": COUNTERSIGN_STATE_ACTIVE,
        "created_by": str(original),
        "approvers": [
            {"user_id": str(original), "kind": COUNTERSIGN_KIND_ORIGINAL, "state": "pending"},
            {"user_id": str(added), "kind": COUNTERSIGN_KIND_ADDED, "state": "pending"},
        ],
    }
    assert countersign_can_withdraw(round_data, original) is True
    assert countersign_can_withdraw(round_data, added) is False
    round_data["approvers"][0]["state"] = "approved"
    assert countersign_can_withdraw(round_data, original) is False

    ledger = _row_ledger(countersigns=[dict(round_data)])
    active = find_active_countersign(ledger, "qa_review")
    assert active is not None
    assert find_countersign_approver(active, added) is not None


async def test_countersign_requires_original_and_added_approve(monkeypatch: pytest.MonkeyPatch) -> None:
    qa = _ref("QA甲")
    added = _ref("加签人")
    qa_head = _ref("QA负责人")
    ledger = _row_ledger(
        status=LedgerStatus.PENDING_QA_REVIEW.value,
        needs_cross_dept_review=False,
        cross_dept_reviewers=[],
        reason_category="人员",
    )
    context = FlowContext(
        contacts={},
        directory=_directory(qa, added, qa_head),
        handlers={"qa_review": [qa.id], "qa_head_review": [qa_head.id]},
    )
    _patch_flow(monkeypatch, ledger, context)
    db = cast(AsyncSession, _FlowDB())

    await _add_sign(ledger, actor=qa, added=[added], step="qa_review")
    assert _round(ledger)["state"] == COUNTERSIGN_STATE_ACTIVE

    # 原审核人先通过：节点未推进，等待加签人
    first = await transition(
        db,
        ledger_id=ledger.id,
        step="qa_review",
        result="approved",
        content="同意",
        actor_id=qa.id,
        actor_name=qa.name,
        source="偏差",
    )
    assert first.countersign_pending is True
    assert ledger.status == LedgerStatus.PENDING_QA_REVIEW.value
    assert _approver_state(ledger, qa) == "approved"
    assert _round(ledger)["state"] == COUNTERSIGN_STATE_ACTIVE

    # 加签人通过后，双方均已通过，节点才推进到下一环节
    second = await transition(
        db,
        ledger_id=ledger.id,
        step="qa_review",
        result="approved",
        content="同意",
        actor_id=added.id,
        actor_name=added.name,
    )
    assert second.countersign_pending is False
    assert ledger.status == LedgerStatus.PENDING_QA_HEAD_REVIEW.value
    assert _round(ledger)["state"] == COUNTERSIGN_STATE_APPROVED
    assert [item["result"] for item in ledger.review_opinions] == ["approved", "approved"]
    assert "（加签）" in ledger.review_opinions[-1]["step_label"]


async def test_countersign_added_reject_returns_node(monkeypatch: pytest.MonkeyPatch) -> None:
    qa = _ref("QA甲")
    added = _ref("加签人")
    dept_head = _ref("部门负责人")
    investigator = _ref("调查人")
    ledger = _row_ledger(
        status=LedgerStatus.PENDING_QA_REVIEW.value,
        needs_cross_dept_review=False,
        cross_dept_reviewers=[],
        reason_category="人员",
    )
    context = FlowContext(
        contacts={},
        directory=_directory(qa, added, dept_head, investigator),
        handlers={
            "investigation": [investigator.id],
            "dept_head_review": [dept_head.id],
            "qa_review": [qa.id],
        },
    )
    _patch_flow(monkeypatch, ledger, context)
    db = cast(AsyncSession, _FlowDB())
    await _add_sign(ledger, actor=qa, added=[added], step="qa_review")

    outcome = await transition(
        db,
        ledger_id=ledger.id,
        step="qa_review",
        result="rejected",
        content="退回补充",
        actor_id=added.id,
        actor_name=added.name,
    )

    assert outcome.countersign_pending is False
    assert ledger.status == LedgerStatus.PENDING_DEPT_HEAD_REVIEW.value
    assert ledger.returned_step == "dept_head_review"
    assert _round(ledger)["state"] == COUNTERSIGN_STATE_REJECTED
    assert ledger.review_opinions[-1]["result"] == "rejected"


async def test_countersign_blocks_non_participant(monkeypatch: pytest.MonkeyPatch) -> None:
    qa = _ref("QA甲")
    added = _ref("加签人")
    stranger = _ref("无关人员")
    ledger = _row_ledger(
        status=LedgerStatus.PENDING_QA_REVIEW.value,
        needs_cross_dept_review=False,
        cross_dept_reviewers=[],
        reason_category="人员",
    )
    context = FlowContext(
        contacts={},
        directory=_directory(qa, added, stranger),
        handlers={"qa_review": [qa.id]},
    )
    _patch_flow(monkeypatch, ledger, context)
    await _add_sign(ledger, actor=qa, added=[added], step="qa_review")

    with pytest.raises(BadRequestException, match="仅指定审核人"):
        await transition(
            cast(AsyncSession, _FlowDB()),
            ledger_id=ledger.id,
            step="qa_review",
            result="approved",
            content="同意",
            actor_id=stranger.id,
            actor_name=stranger.name,
        )


async def test_countersign_withdraw_before_any_action(monkeypatch: pytest.MonkeyPatch) -> None:
    qa = _ref("QA甲")
    added = _ref("加签人")
    ledger = _row_ledger(
        status=LedgerStatus.PENDING_QA_REVIEW.value,
        needs_cross_dept_review=False,
        cross_dept_reviewers=[],
        reason_category="人员",
    )
    context = FlowContext(
        contacts={},
        directory=_directory(qa, added),
        handlers={"qa_review": [qa.id]},
    )
    _patch_flow(monkeypatch, ledger, context)
    await _add_sign(ledger, actor=qa, added=[added], step="qa_review")
    round_id = uuid.UUID(str(_round(ledger)["id"]))

    with pytest.raises(ForbiddenException):
        await withdraw_countersign(
            cast(AsyncSession, _FlowDB()), ledger_id=ledger.id, round_id=round_id, actor_id=added.id
        )

    await withdraw_countersign(cast(AsyncSession, _FlowDB()), ledger_id=ledger.id, round_id=round_id, actor_id=qa.id)
    assert _round(ledger)["state"] == COUNTERSIGN_STATE_CANCELLED
    assert find_active_countersign(ledger, "qa_review") is None

    # 撤回后恢复单审核人流程：原审核人通过即可推进
    outcome = await transition(
        cast(AsyncSession, _FlowDB()),
        ledger_id=ledger.id,
        step="qa_review",
        result="approved",
        content="同意",
        actor_id=qa.id,
        actor_name=qa.name,
        source="偏差",
    )
    assert outcome.countersign_pending is False
    assert ledger.status == LedgerStatus.PENDING_QUALITY_HEAD_REVIEW.value


async def test_countersign_on_investigation_node(monkeypatch: pytest.MonkeyPatch) -> None:
    investigator = _ref("调查人")
    added = _ref("加签调查人")
    dept_head = _ref("部门负责人")
    ledger = _row_ledger(
        status=LedgerStatus.PENDING_AI_ANALYSIS.value,
        handler_ids=[investigator.id],
        needs_cross_dept_review=False,
        cross_dept_reviewers=[],
    )
    context = FlowContext(
        contacts={},
        directory=_directory(investigator, added, dept_head),
        handlers={
            "investigation": [investigator.id],
            "dept_head_review": [dept_head.id],
        },
    )
    _patch_flow(monkeypatch, ledger, context)
    db = cast(AsyncSession, _FlowDB())
    await _add_sign(ledger, actor=investigator, added=[added], step="investigation")

    # 加签人可在调查人提交前先通过，流程不推进
    early = await transition(
        db,
        ledger_id=ledger.id,
        step="investigation",
        result="approved",
        content="阅",
        actor_id=added.id,
        actor_name=added.name,
    )
    assert early.countersign_pending is True
    assert ledger.status == LedgerStatus.PENDING_AI_ANALYSIS.value
    assert _approver_state(ledger, added) == "approved"

    # 调查人确认 AI 分析并提交调查（两个 transition 与 service.submit_investigation 结构一致）
    await transition(
        db,
        ledger_id=ledger.id,
        step="ai_analysis",
        result="approved",
        content="AI 分析已完成",
        actor_id=investigator.id,
        actor_name=investigator.name,
    )
    final = await transition(
        db,
        ledger_id=ledger.id,
        step="investigation",
        result="approved",
        content="调查完成",
        actor_id=investigator.id,
        actor_name=investigator.name,
    )
    assert final.countersign_pending is False
    assert ledger.status == LedgerStatus.PENDING_DEPT_HEAD_REVIEW.value
    assert _round(ledger)["state"] == COUNTERSIGN_STATE_APPROVED


async def test_countersign_on_cross_dept_row(monkeypatch: pytest.MonkeyPatch) -> None:
    reviewer = _ref("设备负责人")
    added = _ref("加签人")
    qa = _ref("QA甲")
    ledger = _row_ledger(
        status=LedgerStatus.PENDING_CROSS_DEPT_HEAD_REVIEW.value,
        needs_cross_dept_review=True,
        cross_dept_reviewers=[_row("设备部", [], dept_head_id=str(reviewer.id))],
    )
    contacts = {ledger.department: _contact(ledger.department, qa_reviewer_id=qa.id)}
    directory = _directory(reviewer, added, qa)
    handlers = resolve_step_handlers(ledger, contacts, directory)
    handlers["qa_review"] = [qa.id]
    context = FlowContext(contacts=contacts, directory=directory, handlers=handlers)
    _patch_flow(monkeypatch, ledger, context)
    db = cast(AsyncSession, _FlowDB())

    await _add_sign(ledger, actor=reviewer, added=[added], step=CROSS_DEPT_STEP, department="设备部")

    first = await approve_cross_dept_row(
        db,
        ledger_id=ledger.id,
        department="设备部",
        content="同意",
        actor_id=reviewer.id,
        actor_name=reviewer.name,
    )
    assert first.countersign_pending is True
    assert ledger.status == LedgerStatus.PENDING_CROSS_DEPT_HEAD_REVIEW.value
    assert cross_dept_review_rows(ledger)[0].get("review_state", "pending") == "pending"

    second = await approve_cross_dept_row(
        db,
        ledger_id=ledger.id,
        department="设备部",
        content="同意",
        actor_id=added.id,
        actor_name=added.name,
    )
    assert second.countersign_pending is False
    assert ledger.status == LedgerStatus.PENDING_QA_REVIEW.value
    assert cross_dept_review_rows(ledger)[0]["review_state"] == "approved"
    assert _round(ledger)["state"] == COUNTERSIGN_STATE_APPROVED


def test_allowed_actions_respect_active_countersign() -> None:
    qa = uuid.uuid4()
    added = uuid.uuid4()
    row = _row_ledger(status=LedgerStatus.PENDING_QA_REVIEW.value, needs_cross_dept_review=False)
    row.countersigns = [
        {
            "id": str(uuid.uuid4()),
            "step": "qa_review",
            "department": None,
            "state": COUNTERSIGN_STATE_ACTIVE,
            "created_by": str(qa),
            "created_by_name": "QA甲",
            "created_at": datetime.now(UTC).isoformat(),
            "approvers": [
                {"user_id": str(qa), "kind": COUNTERSIGN_KIND_ORIGINAL, "state": "pending"},
                {"user_id": str(added), "kind": COUNTERSIGN_KIND_ADDED, "state": "pending"},
            ],
        }
    ]
    flow = FlowContext(contacts={}, directory=HandlerDirectory({}), handlers={"qa_review": [qa]})

    qa_actions = _allowed_actions(row, "qa_review", flow, viewer_id=qa, viewer_is_superuser=False)
    assert "approve" in qa_actions and "reject" in qa_actions and "add_sign" in qa_actions
    added_actions = _allowed_actions(row, "qa_review", flow, viewer_id=added, viewer_is_superuser=False)
    assert "approve" in added_actions and "reject" in added_actions
    assert "add_sign" not in added_actions
    # 非轮次审核人被加签阻塞
    assert _allowed_actions(row, "qa_review", flow, viewer_id=uuid.uuid4(), viewer_is_superuser=False) == []
