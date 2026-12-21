"""偏差管理 5 项优化：审核放行、删除矩阵、AI 分析门禁与版本口径（纯函数 / 无数据库）。"""

from __future__ import annotations

import uuid
from typing import Any

from app.modules.quality.qms.deviation_ledger_models import DeviationLedger
from app.modules.quality.qms.deviation_ledger_service import (
    _allowed_actions,
    _can_delete_ledger,
    _capa_item,
    _has_saved_ai_analysis,
    _normalize_issues,
    _resolve_analysis_document,
)
from tests.modules.quality.test_deviation_permissions import _flow, _row


def _row_with(**overrides: Any) -> DeviationLedger:
    values: dict[str, Any] = {
        "id": uuid.uuid4(),
        "code": "PC20261202001",
        "title": "测试偏差",
        "department": "101车间",
        "status": "pending_dept_head_review",
        "handler_ids": [],
        "cross_dept_reviewers": [],
        "reporter_id": uuid.uuid4(),
        "review_opinions": [],
        "investigation_records": [],
        "attachments": [],
    }
    values.update(overrides)
    return DeviationLedger(**values)


# ── 需求 1：质量负责人跨节点审核 ────────────────────────────────────────


def test_quality_head_sees_approve_and_reject_on_other_nodes() -> None:
    quality_head = uuid.uuid4()
    flow = _flow({"dept_head_review": [uuid.uuid4()], "quality_head_review": [quality_head]})

    actions = _allowed_actions(_row(), "dept_head_review", flow, viewer_id=quality_head, viewer_is_superuser=False)

    assert "approve" in actions
    assert "reject" in actions


def test_stranger_still_not_allowed_on_review_node() -> None:
    flow = _flow({"dept_head_review": [uuid.uuid4()], "quality_head_review": [uuid.uuid4()]})

    assert _allowed_actions(_row(), "dept_head_review", flow, viewer_id=uuid.uuid4(), viewer_is_superuser=False) == []


# ── 需求 5：退回点对点重提入口 ──────────────────────────────────────────


def test_resubmit_action_available_when_returned_by_present() -> None:
    reporter = uuid.uuid4()
    row = _row_with(
        status="pending_investigation",
        returned_step="investigation",
        returned_by=uuid.uuid4(),
        returned_from_step="qa_review",
        reporter_id=reporter,
    )
    flow = _flow({"investigation": [reporter]})

    actions = _allowed_actions(row, "investigation", flow, viewer_id=reporter, viewer_is_superuser=False)

    assert "resubmit" in actions


def test_no_resubmit_when_return_marker_absent() -> None:
    reporter = uuid.uuid4()
    row = _row_with(status="pending_investigation", reporter_id=reporter)
    flow = _flow({"investigation": [reporter]})

    assert "resubmit" not in _allowed_actions(row, "investigation", flow, viewer_id=reporter, viewer_is_superuser=False)


# ── 需求 4：删除矩阵 ────────────────────────────────────────────────────


def test_creator_can_delete_draft_only() -> None:
    creator = uuid.uuid4()
    draft = _row_with(status="draft", reporter_id=creator)
    in_flow = _row_with(status="pending_qa_review", reporter_id=creator)

    assert _can_delete_ledger(draft, creator, False, set()) is True
    assert _can_delete_ledger(in_flow, creator, False, set()) is False


def test_quality_head_can_delete_draft_closed_cancelled() -> None:
    quality_head = uuid.uuid4()
    heads = {quality_head}

    for status in ("draft", "closed", "cancelled"):
        assert _can_delete_ledger(_row_with(status=status), quality_head, False, heads) is True
    assert _can_delete_ledger(_row_with(status="pending_qa_review"), quality_head, False, heads) is False


def test_superuser_can_delete_any_status_but_stranger_cannot() -> None:
    assert _can_delete_ledger(_row_with(status="pending_qa_review"), uuid.uuid4(), True, set()) is True
    assert _can_delete_ledger(_row_with(status="closed"), uuid.uuid4(), False, set()) is False


def test_module_owner_or_delegate_can_delete_any_status() -> None:
    """模块负责人/代表（权限体系 owner/delegate）可删任意状态，与部门质量负责人矩阵无关。"""
    module_admin = uuid.uuid4()
    statuses = ("draft", "pending_qa_review", "pending_investigation", "pending_qa_head_review", "closed", "cancelled")
    for status in statuses:
        assert (
            _can_delete_ledger(
                _row_with(status=status),
                module_admin,
                False,
                set(),
                viewer_is_module_admin=True,
            )
            is True
        )
    # 未持有模块负责人/代表角色时仍按原矩阵拒绝流程中的记录
    assert _can_delete_ledger(_row_with(status="pending_qa_review"), module_admin, False, set()) is False


# ── 需求 2-1：AI 前置校验 ───────────────────────────────────────────────


def test_saved_analysis_requires_any_content() -> None:
    assert _has_saved_ai_analysis(_row_with(ai_analysis=None)) is False
    assert _has_saved_ai_analysis(_row_with(ai_analysis={})) is False
    assert _has_saved_ai_analysis(_row_with(ai_analysis={"description": "已分析"})) is True
    assert _has_saved_ai_analysis(_row_with(ai_analysis={"issues": [{"quote": "缺日期"}]})) is True


# ── 需求 2-2：分析记录版本口径 ──────────────────────────────────────────


def test_analysis_document_version_follows_report_upload_order() -> None:
    first = uuid.uuid4()
    second = uuid.uuid4()
    row = _row_with(
        attachments=[
            {
                "file_id": str(first),
                "file_name": "报告v1.docx",
                "size": 10,
                "uploaded_at": "2026-12-01T01:00:00+00:00",
                "kind": "report",
            },
            {
                "file_id": str(second),
                "file_name": "佐证.pdf",
                "size": 20,
                "uploaded_at": "2026-12-01T02:00:00+00:00",
                "kind": "evidence",
            },
            {
                "file_id": str(uuid.uuid4()),
                "file_name": "报告v2.docx",
                "size": 30,
                "uploaded_at": "2026-12-01T03:00:00+00:00",
                "kind": "report",
            },
        ]
    )

    latest = _resolve_analysis_document(row)
    picked = _resolve_analysis_document(row, first)

    assert latest is not None and latest.name == "报告v2.docx" and latest.version == 2
    assert picked is not None and picked.version == 1
    assert picked.hash != latest.hash


def test_normalize_issues_keeps_structured_items_and_drops_empty() -> None:
    issues = _normalize_issues(
        [
            {"issue_type": "typo", "severity": "low", "quote": "错别字", "suggestion": "改为正确写法"},
            {"quote": "  "},
            "纯文本问题",
            {"type": "logic", "text": "缺少时间"},
        ]
    )

    assert [item.quote for item in issues] == ["错别字", "纯文本问题", "缺少时间"]
    assert issues[0].issue_type == "typo"
    assert issues[2].issue_type == "logic"


def test_capa_item_resolves_executor_name_from_account_id() -> None:
    executor_id = uuid.uuid4()
    item = _capa_item(
        {"summary": "整改", "executor_id": str(executor_id), "executor": "旧姓名快照"},
        {str(executor_id): "张三"},
    )

    assert item.executor_id == executor_id
    assert item.executor == "张三"


def test_capa_item_keeps_legacy_executor_name_without_account_id() -> None:
    item = _capa_item({"summary": "整改", "executor": "李四"}, {})

    assert item.executor_id is None
    assert item.executor == "李四"
