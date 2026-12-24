"""偏差管理编辑：模块负责人/代表或超管可修改状态、原因分类、偏差分级与来源。

覆盖口径：

- 准入：仅质量模块负责人/代表或超级管理员，普通用户 403；
- 原因必填（4~200 字），未修改任何字段拒绝；
- 状态仅可在未结束状态之间改，closed / cancelled / returned 不能作为目标；
- 已关闭/已取消不能通过管理编辑改状态，但仍可修正原因分类/分级/来源；
- 写「管理调整」审核意见（result=managed）与审计 deviation.manage_update，清理退回标记与加签；
- 看盘动态把 managed 归并为「管理调整」。
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, cast

import pytest
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, ForbiddenException
from app.modules.quality.qms import deviation_flow, deviation_ledger_service
from app.modules.quality.qms.deviation_flow import (
    MANAGE_AUDIT_ACTION,
    MANAGE_OPINION_RESULT,
    MANAGE_STEP_LABEL,
    FlowContext,
    HandlerDirectory,
    manage_update_ledger,
)
from app.modules.quality.qms.deviation_ledger_constants import (
    LedgerStatus,
    activity_action_for,
)
from app.modules.quality.qms.deviation_ledger_models import DeviationLedger
from app.modules.quality.qms.deviation_ledger_schemas import LedgerManageUpdateRequest
from app.modules.quality.qms.deviation_ledger_service import DeviationLedgerService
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


async def test_module_admin_manage_update_changes_fields_and_status(monkeypatch: pytest.MonkeyPatch) -> None:
    actor = _ref("模块代表")
    old_updated = datetime.now(UTC) - timedelta(days=3)
    ledger = _row_ledger(
        status=LedgerStatus.PENDING_QA_REVIEW.value,
        status_updated_at=old_updated,
        needs_cross_dept_review=False,
        reason_category=None,
        deviation_level=None,
        source=None,
        returned_step="investigation",
        returned_by=uuid.uuid4(),
        countersigns=[
            {
                "id": "round-1",
                "step": "qa_review",
                "state": "active",
                "approvers": [{"user_id": str(actor.id), "state": "pending"}],
            }
        ],
    )
    _patch_flow(monkeypatch, ledger, _empty_context())
    audited = _patch_audit(monkeypatch)

    updated = await manage_update_ledger(
        cast(AsyncSession, _FlowDB()),
        ledger_id=ledger.id,
        changes={
            "status": LedgerStatus.PENDING_QA_HEAD_REVIEW.value,
            "reason_category": "人员",
            "deviation_level": "major",
            "source": "偏差",
        },
        reason="  数据录入有误，重新指定审核环节  ",
        actor_id=actor.id,
        actor_name="模块代表",
        actor_is_module_admin=True,
    )

    assert updated.status == LedgerStatus.PENDING_QA_HEAD_REVIEW.value
    assert updated.reason_category == "人员"
    assert updated.deviation_level == "major"
    assert updated.source == "偏差"
    assert updated.returned_step is None
    assert updated.returned_by is None
    assert (updated.countersigns or [{}])[0]["state"] == "cancelled"
    assert updated.status_updated_at is not None and updated.status_updated_at > old_updated

    opinions = updated.review_opinions or []
    assert len(opinions) == 1
    assert opinions[0]["result"] == MANAGE_OPINION_RESULT
    assert opinions[0]["step_label"] == MANAGE_STEP_LABEL
    assert opinions[0]["author_name"] == "模块代表"
    assert "数据录入有误，重新指定审核环节" in opinions[0]["content"]
    assert "状态：" in opinions[0]["content"]
    assert "偏差分级：- → 严重" in opinions[0]["content"]

    assert len(audited) == 1
    assert audited[0]["action"] == MANAGE_AUDIT_ACTION
    assert audited[0]["old_value"]["status"] == LedgerStatus.PENDING_QA_REVIEW.value
    assert audited[0]["new_value"]["status"] == LedgerStatus.PENDING_QA_HEAD_REVIEW.value
    assert audited[0]["new_value"]["reason"] == "数据录入有误，重新指定审核环节"


async def test_superuser_can_manage_update_without_status(monkeypatch: pytest.MonkeyPatch) -> None:
    actor = _ref("超管")
    ledger = _row_ledger(
        status=LedgerStatus.PENDING_DEPT_HEAD_REVIEW.value,
        needs_cross_dept_review=False,
        deviation_level=None,
    )
    _patch_flow(monkeypatch, ledger, _empty_context())
    _patch_audit(monkeypatch)

    updated = await manage_update_ledger(
        cast(AsyncSession, _FlowDB()),
        ledger_id=ledger.id,
        changes={"deviation_level": "minor"},
        reason="分级修正为微小",
        actor_id=actor.id,
        actor_name="超管",
        actor_is_superuser=True,
    )

    assert updated.deviation_level == "minor"
    assert updated.status == LedgerStatus.PENDING_DEPT_HEAD_REVIEW.value


async def test_non_admin_cannot_manage_update(monkeypatch: pytest.MonkeyPatch) -> None:
    ledger = _row_ledger(status=LedgerStatus.PENDING_QA_REVIEW.value)
    _patch_flow(monkeypatch, ledger, _empty_context())

    with pytest.raises(ForbiddenException) as excinfo:
        await manage_update_ledger(
            cast(AsyncSession, _FlowDB()),
            ledger_id=ledger.id,
            changes={"deviation_level": "minor"},
            reason="普通用户尝试管理编辑",
            actor_id=uuid.uuid4(),
            actor_name="普通用户",
        )
    assert "模块负责人" in str(excinfo.value)
    assert ledger.deviation_level is None


@pytest.mark.parametrize("reason", ["", "  ", "太短"])
async def test_reason_required(monkeypatch: pytest.MonkeyPatch, reason: str) -> None:
    ledger = _row_ledger(status=LedgerStatus.PENDING_QA_REVIEW.value)
    _patch_flow(monkeypatch, ledger, _empty_context())

    with pytest.raises(BadRequestException) as excinfo:
        await manage_update_ledger(
            cast(AsyncSession, _FlowDB()),
            ledger_id=ledger.id,
            changes={"deviation_level": "minor"},
            reason=reason,
            actor_id=uuid.uuid4(),
            actor_name="超管",
            actor_is_superuser=True,
        )
    assert "管理编辑必须填写修改原因" in str(excinfo.value)


@pytest.mark.parametrize(
    "target",
    [
        LedgerStatus.CLOSED.value,
        LedgerStatus.CANCELLED.value,
        LedgerStatus.RETURNED.value,
    ],
)
async def test_terminal_target_status_rejected(monkeypatch: pytest.MonkeyPatch, target: str) -> None:
    ledger = _row_ledger(status=LedgerStatus.PENDING_QA_REVIEW.value)
    _patch_flow(monkeypatch, ledger, _empty_context())

    with pytest.raises(BadRequestException) as excinfo:
        await manage_update_ledger(
            cast(AsyncSession, _FlowDB()),
            ledger_id=ledger.id,
            changes={"status": target},
            reason="尝试改为终态",
            actor_id=uuid.uuid4(),
            actor_name="超管",
            actor_is_superuser=True,
        )
    assert "不能把状态改为" in str(excinfo.value)
    assert ledger.status == LedgerStatus.PENDING_QA_REVIEW.value


async def test_closed_cannot_change_status_but_can_fix_fields(monkeypatch: pytest.MonkeyPatch) -> None:
    ledger = _row_ledger(status=LedgerStatus.CLOSED.value, needs_cross_dept_review=False)
    _patch_flow(monkeypatch, ledger, _empty_context())
    _patch_audit(monkeypatch)

    with pytest.raises(BadRequestException) as excinfo:
        await manage_update_ledger(
            cast(AsyncSession, _FlowDB()),
            ledger_id=ledger.id,
            changes={"status": LedgerStatus.PENDING_QA_REVIEW.value},
            reason="尝试重新打开已关闭记录",
            actor_id=uuid.uuid4(),
            actor_name="超管",
            actor_is_superuser=True,
        )
    assert "不能通过管理编辑修改状态" in str(excinfo.value)

    updated = await manage_update_ledger(
        cast(AsyncSession, _FlowDB()),
        ledger_id=ledger.id,
        changes={"reason_category": "文件"},
        reason="补录原因分类",
        actor_id=uuid.uuid4(),
        actor_name="超管",
        actor_is_superuser=True,
    )
    assert updated.reason_category == "文件"
    assert updated.status == LedgerStatus.CLOSED.value


async def test_no_field_changed_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    ledger = _row_ledger(
        status=LedgerStatus.PENDING_QA_REVIEW.value,
        needs_cross_dept_review=False,
        reason_category="人员",
    )
    _patch_flow(monkeypatch, ledger, _empty_context())

    with pytest.raises(BadRequestException) as excinfo:
        await manage_update_ledger(
            cast(AsyncSession, _FlowDB()),
            ledger_id=ledger.id,
            changes={"reason_category": "人员"},
            reason="未做任何修改",
            actor_id=uuid.uuid4(),
            actor_name="超管",
            actor_is_superuser=True,
        )
    assert "未修改任何字段" in str(excinfo.value)


def test_manage_request_validation() -> None:
    with pytest.raises(ValidationError):
        LedgerManageUpdateRequest(reason="   ")
    with pytest.raises(ValidationError):
        LedgerManageUpdateRequest(status="unknown", reason="非法状态测试")
    with pytest.raises(ValidationError):
        LedgerManageUpdateRequest(deviation_level="extreme", reason="非法分级测试")
    with pytest.raises(ValidationError):
        LedgerManageUpdateRequest(source="不存在的来源", reason="非法来源测试")
    with pytest.raises(ValidationError):
        LedgerManageUpdateRequest(reason_category="   ", reason="空原因分类测试")
    payload = LedgerManageUpdateRequest(status="pending_qa_review", reason="  原因说明  ")
    assert payload.reason == "原因说明"
    assert payload.reason_category is None
    assert "reason_category" not in payload.model_dump(exclude_unset=True)


def test_managed_activity_action() -> None:
    assert activity_action_for(MANAGE_OPINION_RESULT, "qa_review") == "managed"
    assert activity_action_for("unknown", "qa_review") is None


async def test_service_manage_update_passes_module_admin_flag(monkeypatch: pytest.MonkeyPatch) -> None:
    ledger = _row_ledger(status=LedgerStatus.PENDING_QA_HEAD_REVIEW.value)

    async def fake_manage(db: AsyncSession, **kwargs: Any) -> DeviationLedger:
        assert kwargs["actor_is_module_admin"] is True
        assert kwargs["changes"] == {"deviation_level": "minor"}
        return ledger

    async def fake_is_admin(self: DeviationLedgerService, viewer_id: uuid.UUID | None) -> bool:
        return viewer_id is not None

    async def fake_build_detail(self: DeviationLedgerService, row: DeviationLedger, **kwargs: Any) -> Any:
        return {"id": str(row.id)}

    monkeypatch.setattr(deviation_ledger_service, "manage_update_ledger", fake_manage)
    monkeypatch.setattr(DeviationLedgerService, "_viewer_is_module_admin", fake_is_admin)
    monkeypatch.setattr(DeviationLedgerService, "_build_detail", fake_build_detail)

    service = DeviationLedgerService(cast(AsyncSession, object()))
    detail = await service.manage_update(
        ledger.id,
        LedgerManageUpdateRequest(deviation_level="minor", reason="分级修正"),
        actor_id=uuid.uuid4(),
        actor_name="模块代表",
    )
    assert cast(Any, detail) == {"id": str(ledger.id)}
