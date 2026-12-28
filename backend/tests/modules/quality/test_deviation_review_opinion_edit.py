"""偏差审核意见可编辑：作者/超管权限、留存原文、代审前缀保护与并发校验（无数据库）。"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from pydantic import ValidationError

from app.core.exceptions import BadRequestException, ForbiddenException, NotFoundException
from app.modules.quality.qms import deviation_ledger_service as service_module
from app.modules.quality.qms.deviation_ledger_schemas import ReviewOpinionUpdateRequest
from tests.modules.quality.test_deviation_cross_dept_records import _row_ledger, _service

_CREATED_AT = "2026-12-23T08:00:00+00:00"


def _opinion(author_id: uuid.UUID, content: str = "同意归档", **overrides: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "step": "qa_review",
        "step_label": "所属QA审核",
        "result": "approved",
        "author_id": str(author_id),
        "author_name": "王五",
        "content": content,
        "is_override": False,
        "override_kind": None,
        "override_reason": None,
        "create_time": _CREATED_AT,
    }
    base.update(overrides)
    return base


def _row_with(opinion: dict[str, Any], **overrides: Any) -> Any:
    return _row_ledger(review_opinions=[opinion], **overrides)


async def test_author_can_edit_own_opinion(monkeypatch: pytest.MonkeyPatch) -> None:
    """作者编辑自己的意见：正文更新、原文留痕、审计日志落库、其它字段不变。"""
    author = uuid.uuid4()
    row = _row_with(_opinion(author))
    service, db = _service(row)
    audits: list[dict[str, Any]] = []

    async def fake_audit(*args: Any, **kwargs: Any) -> None:
        audits.append(kwargs)

    monkeypatch.setattr(service_module, "record_audit_log", fake_audit)

    await service.update_review_opinion(
        row.id,
        0,
        ReviewOpinionUpdateRequest(
            content="  同意归档，已核对批记录  ", create_time=datetime(2026, 12, 23, 8, 0, tzinfo=UTC)
        ),
        actor_id=author,
        actor_name="王五",
    )

    saved = row.review_opinions[0]
    assert saved["content"] == "同意归档，已核对批记录"
    assert saved["original_content"] == "同意归档"
    assert saved["edit_count"] == 1
    assert saved["edited_by_id"] == str(author)
    assert saved["edited_by_name"] == "王五"
    assert saved["edited_at"]
    assert saved["step"] == "qa_review"
    assert saved["result"] == "approved"
    assert saved["author_id"] == str(author)
    assert saved["create_time"] == _CREATED_AT
    assert db.commits == 1
    assert audits[0]["action"] == "deviation.opinion.update"
    assert audits[0]["old_value"]["content"] == "同意归档"
    assert audits[0]["new_value"]["content"] == "同意归档，已核对批记录"


async def test_non_author_cannot_edit_opinion(monkeypatch: pytest.MonkeyPatch) -> None:
    """非作者且非超管编辑被拒绝。"""
    author = uuid.uuid4()
    row = _row_with(_opinion(author))
    service, db = _service(row)

    with pytest.raises(ForbiddenException, match="只能修改自己提交的审核意见"):
        await service.update_review_opinion(
            row.id,
            0,
            ReviewOpinionUpdateRequest(content="想改别人意见"),
            actor_id=uuid.uuid4(),
            actor_name="路人",
        )

    assert row.review_opinions[0]["content"] == "同意归档"
    assert db.commits == 0


async def test_superuser_can_edit_others_opinion(monkeypatch: pytest.MonkeyPatch) -> None:
    """超管可代改他人意见，并留下编辑人痕迹。"""
    author = uuid.uuid4()
    admin = uuid.uuid4()
    row = _row_with(_opinion(author))
    service, _db = _service(row)

    async def fake_audit(*args: Any, **kwargs: Any) -> None:
        return None

    monkeypatch.setattr(service_module, "record_audit_log", fake_audit)

    await service.update_review_opinion(
        row.id,
        0,
        ReviewOpinionUpdateRequest(content="超管修订后的意见"),
        actor_id=admin,
        actor_name="管理员",
        actor_is_superuser=True,
    )

    saved = row.review_opinions[0]
    assert saved["content"] == "超管修订后的意见"
    assert saved["edited_by_id"] == str(admin)
    assert saved["edited_by_name"] == "管理员"
    assert saved["original_content"] == "同意归档"


def test_blank_content_rejected_by_schema() -> None:
    """空白意见不允许提交。"""
    with pytest.raises(ValidationError):
        ReviewOpinionUpdateRequest(content="   ")


async def test_unknown_index_is_not_found(monkeypatch: pytest.MonkeyPatch) -> None:
    """下标越界按「审核意见不存在」处理。"""
    author = uuid.uuid4()
    row = _row_with(_opinion(author))
    service, _db = _service(row)

    with pytest.raises(NotFoundException, match="审核意见不存在"):
        await service.update_review_opinion(
            row.id,
            5,
            ReviewOpinionUpdateRequest(content="任意内容"),
            actor_id=author,
            actor_name="王五",
        )


async def test_stale_create_time_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    """并发冲突：提交的创建时间与当前意见不一致时提示刷新重试。"""
    author = uuid.uuid4()
    row = _row_with(_opinion(author))
    service, _db = _service(row)

    with pytest.raises(BadRequestException, match="审核意见已变化"):
        await service.update_review_opinion(
            row.id,
            0,
            ReviewOpinionUpdateRequest(content="新内容", create_time=datetime(2026, 12, 23, 9, 0, tzinfo=UTC)),
            actor_id=author,
            actor_name="王五",
        )

    assert row.review_opinions[0]["content"] == "同意归档"


async def test_override_prefix_must_be_kept(monkeypatch: pytest.MonkeyPatch) -> None:
    """代审意见的合规前缀不可删掉。"""
    author = uuid.uuid4()
    original = "【管理员代审】管理员代审，请核对｜同意归档"
    row = _row_with(
        _opinion(
            author,
            content=original,
            is_override=True,
            override_kind="superuser",
            override_reason="管理员代审，请核对",
        )
    )
    service, _db = _service(row)

    with pytest.raises(BadRequestException, match="前缀"):
        await service.update_review_opinion(
            row.id,
            0,
            ReviewOpinionUpdateRequest(content="同意归档（把前缀删了）"),
            actor_id=author,
            actor_name="王五",
            actor_is_superuser=True,
        )

    async def fake_audit(*args: Any, **kwargs: Any) -> None:
        return None

    monkeypatch.setattr(service_module, "record_audit_log", fake_audit)

    await service.update_review_opinion(
        row.id,
        0,
        ReviewOpinionUpdateRequest(content="【管理员代审】管理员代审，请核对｜同意归档（已补充说明）"),
        actor_id=author,
        actor_name="王五",
        actor_is_superuser=True,
    )

    assert row.review_opinions[0]["content"].endswith("同意归档（已补充说明）")
    assert row.review_opinions[0]["original_content"] == original


async def test_same_content_is_noop(monkeypatch: pytest.MonkeyPatch) -> None:
    """未改动内容不递增编辑次数、不写审计。"""
    author = uuid.uuid4()
    row = _row_with(_opinion(author))
    service, db = _service(row)

    await service.update_review_opinion(
        row.id,
        0,
        ReviewOpinionUpdateRequest(content="同意归档"),
        actor_id=author,
        actor_name="王五",
    )

    assert row.review_opinions[0].get("edit_count") is None
    assert "original_content" not in row.review_opinions[0]
    assert db.commits == 0
