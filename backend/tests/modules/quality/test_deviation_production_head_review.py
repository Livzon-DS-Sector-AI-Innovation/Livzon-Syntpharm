"""偏差「生产负责人审核」环节：仅指定发生部门触发，位于 QA 负责人审核与质量负责人审核之间。

覆盖口径：

- 仅名单部门（201/202/301/302/303车间、溶剂回收车间、头孢合成制造部、头孢无菌制造部）触发；
- 名单外部门步骤条标注不适用，流程自动跳过；
- 名单内部门未配置生产负责人时自动跳过；
- 处理人取部门联系人配置中的生产负责人；
- 环节顺序在 QA 负责人审核之后、质量负责人审核之前。
"""

from __future__ import annotations

from typing import Any, cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qms.deviation_flow import (
    APPROVED,
    PRODUCTION_HEAD_INAPPLICABLE_REASON,
    PRODUCTION_HEAD_REVIEW_DEPARTMENTS,
    PRODUCTION_HEAD_STEP,
    STATUS_TO_STEP,
    STEP_DEFS,
    STEP_ORDER,
    FlowContext,
    HandlerRef,
    needs_production_head_review,
    resolve_step_handlers,
    returnable_steps,
    step_note,
    step_payloads,
    transition,
)
from app.modules.quality.qms.deviation_ledger_constants import LedgerStatus
from app.modules.quality.qms.deviation_ledger_models import DeviationLedger
from tests.modules.quality.test_deviation_cross_dept_records import (
    _contact,
    _directory,
    _FlowDB,
    _patch_flow,
    _ref,
    _row_ledger,
)


def _ref_id(name: str) -> HandlerRef:
    return _ref(name)


def _context(
    ledger: DeviationLedger,
    *,
    production_head: HandlerRef | None,
    qa_head: HandlerRef,
    quality_head: HandlerRef,
) -> FlowContext:
    department = ledger.department or ""
    contacts = {
        department: _contact(
            department,
            production_head_id=production_head.id if production_head is not None else None,
            qa_head_id=qa_head.id,
            quality_head_id=quality_head.id,
        )
    }
    refs = [qa_head, quality_head]
    if production_head is not None:
        refs.append(production_head)
    directory = _directory(*refs)
    handlers = resolve_step_handlers(ledger, contacts, directory)
    return FlowContext(contacts=contacts, directory=directory, handlers=handlers)


def test_trigger_departments() -> None:
    for department in (
        "201车间",
        "202车间",
        "301车间",
        "302车间",
        "303车间",
        "溶剂回收车间",
        "头孢合成制造部",
        "头孢无菌制造部",
    ):
        ledger = _row_ledger(department=department, status=LedgerStatus.PENDING_QA_HEAD_REVIEW.value)
        assert needs_production_head_review(ledger) is True, department

    for department in ("101车间", "质量保证部", "设备工程部", "头孢合成制造部公共岗", ""):
        ledger = _row_ledger(department=department, status=LedgerStatus.PENDING_QA_HEAD_REVIEW.value)
        assert needs_production_head_review(ledger) is False, department
    assert len(PRODUCTION_HEAD_REVIEW_DEPARTMENTS) == 8


def test_step_order_between_qa_head_and_quality_head() -> None:
    qa_head_index = STEP_ORDER.index("qa_head_review")
    production_index = STEP_ORDER.index(PRODUCTION_HEAD_STEP)
    quality_head_index = STEP_ORDER.index("quality_head_review")
    assert qa_head_index < production_index < quality_head_index

    definition = STEP_DEFS[PRODUCTION_HEAD_STEP]
    assert definition.label == "生产负责人审核"
    assert definition.role_label == "生产负责人"
    assert definition.status == LedgerStatus.PENDING_PRODUCTION_HEAD_REVIEW.value
    assert definition.permission == "quality:deviation:approve"


def test_handlers_only_for_listed_department_with_config() -> None:
    qa_head = _ref_id("QA负责人")
    quality_head = _ref_id("质量负责人")
    production_head = _ref_id("生产负责人")

    listed = _row_ledger(department="301车间", status=LedgerStatus.PENDING_QA_HEAD_REVIEW.value)
    handlers = resolve_step_handlers(
        listed,
        {
            "301车间": _contact(
                "301车间",
                production_head_id=production_head.id,
                qa_head_id=qa_head.id,
                quality_head_id=quality_head.id,
            )
        },
        _directory(qa_head, quality_head, production_head),
    )
    assert handlers[PRODUCTION_HEAD_STEP] == [production_head.id]

    unlisted = _row_ledger(department="101车间", status=LedgerStatus.PENDING_QA_HEAD_REVIEW.value)
    handlers_unlisted = resolve_step_handlers(
        unlisted,
        {
            "101车间": _contact(
                "101车间",
                production_head_id=production_head.id,
                qa_head_id=qa_head.id,
                quality_head_id=quality_head.id,
            )
        },
        _directory(qa_head, quality_head, production_head),
    )
    assert handlers_unlisted[PRODUCTION_HEAD_STEP] == []

    missing_config = _row_ledger(department="301车间", status=LedgerStatus.PENDING_QA_HEAD_REVIEW.value)
    handlers_missing = resolve_step_handlers(
        missing_config,
        {"301车间": _contact("301车间", production_head_id=None, qa_head_id=qa_head.id)},
        _directory(qa_head, quality_head),
    )
    assert handlers_missing[PRODUCTION_HEAD_STEP] == []


async def test_listed_department_enters_production_head_review(monkeypatch: pytest.MonkeyPatch) -> None:
    qa_head = _ref_id("QA负责人")
    quality_head = _ref_id("质量负责人")
    production_head = _ref_id("生产负责人")
    ledger = _row_ledger(
        department="301车间",
        status=LedgerStatus.PENDING_QA_HEAD_REVIEW.value,
        deviation_level="minor",
        needs_cross_dept_review=False,
    )
    context = _context(
        ledger,
        production_head=production_head,
        qa_head=qa_head,
        quality_head=quality_head,
    )
    _patch_flow(monkeypatch, ledger, context)

    outcome = await transition(
        cast(AsyncSession, _FlowDB()),
        ledger_id=ledger.id,
        step="qa_head_review",
        result=APPROVED,
        content="同意",
        actor_id=qa_head.id,
        actor_name="QA负责人",
    )

    assert outcome.next_status == LedgerStatus.PENDING_PRODUCTION_HEAD_REVIEW.value
    assert ledger.status == LedgerStatus.PENDING_PRODUCTION_HEAD_REVIEW.value
    assert outcome.next_handlers == [production_head]

    # 生产负责人通过后进入质量负责人审核
    outcome2 = await transition(
        cast(AsyncSession, _FlowDB()),
        ledger_id=ledger.id,
        step=PRODUCTION_HEAD_STEP,
        result=APPROVED,
        content="生产负责人同意",
        actor_id=production_head.id,
        actor_name="生产负责人",
    )
    assert outcome2.next_status == LedgerStatus.PENDING_QUALITY_HEAD_REVIEW.value
    assert ledger.status == LedgerStatus.PENDING_QUALITY_HEAD_REVIEW.value


async def test_unlisted_department_skips_production_head_review(monkeypatch: pytest.MonkeyPatch) -> None:
    qa_head = _ref_id("QA负责人")
    quality_head = _ref_id("质量负责人")
    production_head = _ref_id("生产负责人")
    ledger = _row_ledger(
        department="101车间",
        status=LedgerStatus.PENDING_QA_HEAD_REVIEW.value,
        deviation_level="minor",
        needs_cross_dept_review=False,
    )
    context = _context(
        ledger,
        production_head=production_head,
        qa_head=qa_head,
        quality_head=quality_head,
    )
    _patch_flow(monkeypatch, ledger, context)

    outcome = await transition(
        cast(AsyncSession, _FlowDB()),
        ledger_id=ledger.id,
        step="qa_head_review",
        result=APPROVED,
        content="同意",
        actor_id=qa_head.id,
        actor_name="QA负责人",
    )

    assert outcome.next_status == LedgerStatus.PENDING_QUALITY_HEAD_REVIEW.value
    assert ledger.status == LedgerStatus.PENDING_QUALITY_HEAD_REVIEW.value


async def test_listed_department_without_handler_auto_skips(monkeypatch: pytest.MonkeyPatch) -> None:
    qa_head = _ref_id("QA负责人")
    quality_head = _ref_id("质量负责人")
    ledger = _row_ledger(
        department="301车间",
        status=LedgerStatus.PENDING_QA_HEAD_REVIEW.value,
        deviation_level="minor",
        needs_cross_dept_review=False,
    )
    context = _context(ledger, production_head=None, qa_head=qa_head, quality_head=quality_head)
    _patch_flow(monkeypatch, ledger, context)

    outcome = await transition(
        cast(AsyncSession, _FlowDB()),
        ledger_id=ledger.id,
        step="qa_head_review",
        result=APPROVED,
        content="同意",
        actor_id=qa_head.id,
        actor_name="QA负责人",
    )

    assert outcome.next_status == LedgerStatus.PENDING_QUALITY_HEAD_REVIEW.value
    assert PRODUCTION_HEAD_STEP in outcome.skipped_steps


def test_step_note_marks_inapplicable_for_unlisted_department() -> None:
    listed = _row_ledger(department="301车间", status=LedgerStatus.PENDING_QA_HEAD_REVIEW.value)
    unlisted = _row_ledger(department="101车间", status=LedgerStatus.PENDING_QA_HEAD_REVIEW.value)
    common = _row_ledger(department="301车间", status=LedgerStatus.PENDING_QA_HEAD_REVIEW.value)

    assert step_note(listed, PRODUCTION_HEAD_STEP) == (True, None, True)
    assert step_note(unlisted, PRODUCTION_HEAD_STEP) == (False, PRODUCTION_HEAD_INAPPLICABLE_REASON, False)
    assert step_note(common, "dept_head_review") == (True, None, False)


def test_step_payloads_include_production_step_between_qa_and_quality_head() -> None:
    qa_head = _ref_id("QA负责人")
    quality_head = _ref_id("质量负责人")
    production_head = _ref_id("生产负责人")
    ledger = _row_ledger(
        department="301车间",
        status=LedgerStatus.PENDING_PRODUCTION_HEAD_REVIEW.value,
        needs_cross_dept_review=False,
    )
    context = _context(ledger, production_head=production_head, qa_head=qa_head, quality_head=quality_head)
    payloads = [item["step"] for item in step_payloads(context, ledger)]
    assert (
        payloads.index("qa_head_review") < payloads.index(PRODUCTION_HEAD_STEP) < payloads.index("quality_head_review")
    )

    data: dict[str, Any] = {item["step"]: item for item in step_payloads(context, ledger)}
    production_payload = data[PRODUCTION_HEAD_STEP]
    assert production_payload["label"] == "生产负责人审核"
    assert production_payload["role_label"] == "生产负责人"
    assert production_payload["applicable"] is True
    assert production_payload["handlers"] == [{"id": str(production_head.id), "name": "生产负责人"}]


def test_returnable_steps_include_production_head_only_for_listed_department() -> None:
    qa_head = _ref_id("QA负责人")
    quality_head = _ref_id("质量负责人")
    production_head = _ref_id("生产负责人")

    listed = _row_ledger(department="301车间", status=LedgerStatus.PENDING_QUALITY_HEAD_REVIEW.value)
    listed_context = _context(listed, production_head=production_head, qa_head=qa_head, quality_head=quality_head)
    assert PRODUCTION_HEAD_STEP in returnable_steps(listed, "quality_head_review", listed_context.handlers)

    unlisted = _row_ledger(department="101车间", status=LedgerStatus.PENDING_QUALITY_HEAD_REVIEW.value)
    unlisted_context = _context(unlisted, production_head=production_head, qa_head=qa_head, quality_head=quality_head)
    assert PRODUCTION_HEAD_STEP not in returnable_steps(unlisted, "quality_head_review", unlisted_context.handlers)


def test_status_and_step_definitions_registered() -> None:
    assert LedgerStatus.PENDING_PRODUCTION_HEAD_REVIEW.value == "pending_production_head_review"
    assert "pending_production_head_review" in {item.value for item in LedgerStatus}
    assert STATUS_TO_STEP[LedgerStatus.PENDING_PRODUCTION_HEAD_REVIEW.value] == PRODUCTION_HEAD_STEP
