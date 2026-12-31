"""偏差看盘：当日审核次数与实时动态事件流。"""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace
from typing import Any, cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qms import deviation_ledger_service as service_module
from app.modules.quality.qms.deviation_ledger_constants import (
    LedgerStatus,
    activity_action_for,
    activity_action_label,
)
from app.modules.quality.qms.deviation_ledger_models import DeviationLedger
from app.modules.quality.qms.deviation_ledger_repository import (
    DeviationLedgerRepository,
    LedgerActivityRow,
    LedgerStatisticsRow,
)
from app.modules.quality.qms.deviation_ledger_service import DeviationLedgerService
from app.platform.identity import public_api as identity_public_api
from app.platform.identity.models import User


def test_activity_action_mapping() -> None:
    """审核意见 result/step 归并为看盘动态动作；最终编号确认归为关闭偏差。"""
    assert activity_action_for("approved", "qa_review") == "approved"
    assert activity_action_for("approved", "final_code_input") == "closed"
    assert activity_action_for("rejected", "quality_head_review") == "rejected"
    assert activity_action_for("resubmitted", "investigation") == "resubmitted"
    assert activity_action_for("unknown", "qa_review") is None
    assert activity_action_for(None, "qa_review") is None
    assert activity_action_label("closed") == "关闭偏差"
    assert activity_action_label("unmapped") == "unmapped"


async def test_statistics_builds_recent_activities(monkeypatch: pytest.MonkeyPatch) -> None:
    """service 层组装动态：动作文案取常量，缺少姓名快照的提交动态按 reporter_id 补姓名。"""
    ledger_id = uuid.uuid4()
    reporter_id = uuid.uuid4()
    now = datetime.now(UTC)
    row = LedgerStatisticsRow(
        total=2,
        pending=1,
        returned=0,
        closed=1,
        overdue=0,
        today_review_count=3,
        department_distribution=[("生产部", 2)],
        status_distribution=[("pending_qa_review", 1), ("closed", 1)],
        activities=[
            LedgerActivityRow(
                ledger_id=ledger_id,
                code="PC20261222001",
                final_code="DEV-001",
                title="批号偏差",
                department="生产部",
                action="approved",
                step="qa_review",
                step_label="所属QA审核",
                actor_id=None,
                actor_name="张三",
                content="同意通过",
                occurred_at=now,
            ),
            LedgerActivityRow(
                ledger_id=ledger_id,
                code="PC20261222002",
                final_code=None,
                title="温度偏差",
                department="生产部",
                action="submitted",
                step=None,
                step_label=None,
                actor_id=reporter_id,
                actor_name=None,
                content=None,
                occurred_at=now - timedelta(minutes=5),
            ),
        ],
    )

    class _Repo:
        async def statistics(self) -> LedgerStatisticsRow:
            return row

    async def _resolve(db: Any, ids: Any) -> dict[uuid.UUID, SimpleNamespace]:
        assert set(ids) == {reporter_id}
        return {reporter_id: SimpleNamespace(name="李四", avatar_url=None)}

    monkeypatch.setattr(service_module, "DeviationLedgerRepository", lambda db: _Repo())
    monkeypatch.setattr(identity_public_api, "resolve_user_briefs", _resolve)

    service = DeviationLedgerService(cast(Any, object()))
    data = await service.statistics()

    assert data.today_review_count == 3
    assert len(data.recent_activities) == 2
    approved, submitted = data.recent_activities
    assert approved.action_label == "审核通过"
    assert approved.actor_name == "张三"
    assert submitted.action_label == "提交偏差"
    assert submitted.actor_name == "李四"
    assert submitted.key == f"{ledger_id}:submitted:{(now - timedelta(minutes=5)).isoformat()}"


async def test_repository_statistics_counts_today_reviews_and_orders_activities(
    db_session: AsyncSession,
) -> None:
    """仓储层：当日审核次数只算今天的通过/退回，事件流倒序并包含提交动态。"""
    reporter = User(name="偏差上报人", employee_no=f"DEV-{uuid.uuid4().hex[:8]}")
    db_session.add(reporter)
    await db_session.flush()

    repo = DeviationLedgerRepository(db_session)
    before = await repo.statistics()

    now = datetime.now(UTC)
    old = now - timedelta(days=3)
    ledger = DeviationLedger(
        code=f"PC20261222{uuid.uuid4().hex[:3].upper()}",
        title="测试偏差动态",
        department="测试部门",
        discovery_date=date.today(),
        discovery_location="车间",
        discoverer_id=reporter.id,
        affected_items="批号 A",
        batch_number="B001",
        description="描述",
        status=LedgerStatus.PENDING_QA_REVIEW.value,
        status_updated_at=now,
        reporter_id=reporter.id,
        created_by=reporter.id,
        updated_by=reporter.id,
        review_opinions=[
            {
                "step": "quality_head_review",
                "step_label": "质量负责人审核",
                "result": "rejected",
                "author_name": "旧审核人",
                "content": "历史退回",
                "create_time": old.isoformat(),
            },
            {
                "step": "investigation",
                "step_label": "调查",
                "result": "resubmitted",
                "author_name": "调查人",
                "content": "重新提交",
                "create_time": now.isoformat(),
            },
            {
                "step": "qa_review",
                "step_label": "所属QA审核",
                "result": "approved",
                "author_name": "QA甲",
                "content": "通过",
                "create_time": now.isoformat(),
            },
            {
                "step": "final_code_input",
                "step_label": "输入最终编号",
                "result": "approved",
                "author_name": "QA甲",
                "content": "最终编号：DEV-1",
                "create_time": now.isoformat(),
            },
        ],
    )
    db_session.add(ledger)
    await db_session.flush()

    after = await repo.statistics()
    # 今日新增：通过 + 关闭（2 条）；退回是 3 天前、重新提交不算审核次数
    assert after.today_review_count - before.today_review_count == 2

    mine = [item for item in after.activities if item.ledger_id == ledger.id]
    assert mine, "最近动态应包含新建偏差的提交与审核记录"
    assert {item.action for item in mine} >= {"submitted", "approved", "closed"}
    occurred = [item.occurred_at for item in after.activities]
    assert occurred == sorted(occurred, reverse=True)
    submitted = next(item for item in mine if item.action == "submitted")
    assert submitted.actor_id == reporter.id
