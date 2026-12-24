"""Tests for TC-02 board drilldown and level-1/level-2 reminder dedup."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, patch

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.hr.models import OffboardingAlert, OffboardingFlow
from app.modules.hr.offboarding_service import OffboardingService
from app.platform.integrations.feishu.im import FeishuMessageSendResult


class TestOffboardingBoardAndRemind:
    async def test_tc02_board_and_escalated_reminder_dedup(self, db_session: AsyncSession) -> None:
        now = datetime.now(UTC)
        stuck_flow = OffboardingFlow(
            flow_no=f"LZ-STUCK-{uuid.uuid4().hex[:6]}",
            applicant_open_id=f"ou-{uuid.uuid4().hex[:6]}",
            name="卡点测试员",
            department_level1="生产部",
            department_level2="201车间",
            status="approving",
            current_round=1,
            current_node_scope="approval",
            current_node_code="dept_leader",
            current_node_name="部门负责人",
            current_node_entered_at=now - timedelta(days=7),
            current_node_deadline_at=now - timedelta(days=6),
            next_owner_open_ids=["ou_owner_01"],
            next_owner_names=["张主任"],
            org_snapshot={
                "department_level1": "生产部",
                "leader_open_ids": ["ou_boss_01"],
                "leader_names": ["李总监"],
            },
        )
        paused_flow = OffboardingFlow(
            flow_no=f"LZ-PAUSE-{uuid.uuid4().hex[:6]}",
            applicant_open_id=f"ou-{uuid.uuid4().hex[:6]}",
            name="体检暂停员",
            department_level1="质量部",
            status="approving",
            current_node_scope="approval",
            current_node_code="ehss",
            current_node_name="安全环保部",
            current_node_entered_at=now - timedelta(days=7),
            current_node_deadline_at=now - timedelta(days=6),
            sla_paused_reason="安环部职业健康体检排队",
            next_owner_open_ids=["ou_ehss_01"],
            next_owner_names=["王安环"],
        )
        db_session.add_all([stuck_flow, paused_flow])
        await db_session.flush()

        svc = OffboardingService(db_session)
        board = await svc.get_board()
        assert board.stats.stuck_count >= 1
        assert any(f.id == stuck_flow.id for f in board.stuck_flows)
        assert not any(f.id == paused_flow.id for f in board.stuck_flows)

        drill = await svc.get_board(department_level1="生产部")
        assert all(f.department_level1 == "生产部" for f in drill.stuck_flows)

        fake_client = AsyncMock()
        fake_client.get_token = AsyncMock(return_value="fake-token")
        fake_send = AsyncMock(return_value=FeishuMessageSendResult(ok=True, message_id="msg-1"))

        with (
            patch(
                "app.modules.hr.offboarding_service.FeishuApprovalClient.from_session",
                AsyncMock(return_value=fake_client),
            ),
            patch("app.modules.hr.offboarding_service.send_feishu_message", fake_send),
        ):
            first = await svc.run_overdue_reminders()
            second = await svc.run_overdue_reminders()

        assert first["sent"] >= 2  # owner + leader
        assert second["sent"] == 0  # deduped

        alerts = (
            (await db_session.execute(select(OffboardingAlert).where(OffboardingAlert.flow_id == stuck_flow.id)))
            .scalars()
            .all()
        )
        target_ids = {a.target_open_id for a in alerts}
        assert {"ou_owner_01", "ou_boss_01"}.issubset(target_ids)
