"""Tests for TC-03, TC-04, TC-05, TC-10, TC-12: clearance chain, ERP disable, close & after actions."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.modules.hr.models import (
    DepartureRecord,
    OffboardingAfterAction,
    OffboardingFlow,
    OnboardingRecord,
)
from app.modules.hr.offboarding_domain import OffboardingRuntimeConfig
from app.modules.hr.offboarding_schemas import (
    AccountDisableRecordItem,
    OffboardingClearancePatch,
    OffboardingCloseRequest,
    OffboardingPersonInfoUpdate,
)
from app.modules.hr.offboarding_service import OffboardingService
from app.platform.identity.models import User
from app.platform.identity.public_api import DisableUserResult


class TestOffboardingClearanceAndClose:
    async def test_tc03_tc04_tc05_tc10_tc12_end_to_end(self, db_session: AsyncSession) -> None:
        operator = User(name="清退管理员", employee_no=f"OP-{uuid.uuid4().hex[:6]}")
        db_session.add(operator)
        await db_session.flush()
        operator_id = operator.id
        open_id = f"ou-{uuid.uuid4().hex[:8]}"

        onb = OnboardingRecord(
            serial_no=f"RZ-{uuid.uuid4().hex[:6]}",
            department_level1="生产部",
            department_level2="201车间",
            name="孙清退",
            position="操作工",
            position_level="员工级",
            personnel_identity="正式工",
            hire_date=date(2024, 1, 10),
            join_category="社招",
            education="本科",
            gender="男",
            age=26,
            mobile="13800001234",
            group_classification="生产一线",
        )
        db_session.add(onb)
        await db_session.flush()

        flow = OffboardingFlow(
            flow_no=f"LZ-CL-{uuid.uuid4().hex[:6]}",
            applicant_open_id=open_id,
            onboarding_record_id=onb.id,
            name="孙清退",
            gender="男",
            department_level1="生产部",
            department_level2="201车间",
            position="操作工",
            position_level="员工级",
            personnel_identity="正式工",
            group_classification="生产一线",
            education="本科",
            age=26,
            hire_date=date(2024, 1, 10),
            leave_date=date(2026, 12, 20),
            leave_category="主动离职",
            leave_reason="个人规划",
            id_card_no_enc=None,  # Intentionally missing for TC-10
            status="handover_pending",
        )
        db_session.add(flow)
        await db_session.flush()

        svc = OffboardingService(db_session)
        cfg = OffboardingRuntimeConfig(
            after_action_owners={"social_insurance_reduction": {"open_id": "ou_hr_sb", "name": "社保专员"}}
        )
        await svc._init_clearance_items(flow, cfg, datetime.now(UTC))
        items = await svc.repo.list_clearance_items(flow.id)
        assert len(items) == 10
        assert flow.current_node_scope == "clearance"
        assert flow.current_node_code == "dept_leader"

        # TC-03: Signing step 2 before step 1 raises 409
        with pytest.raises(AppException) as exc_seq:
            await svc.patch_clearance(
                items[1].id,
                OffboardingClearancePatch(action="sign"),
                operator_id=operator_id,
                operator_name="考勤员",
            )
        assert exc_seq.value.status_code == 409

        # Sign step 1 and step 2
        for idx in (0, 1):
            await svc.patch_clearance(
                items[idx].id,
                OffboardingClearancePatch(action="sign"),
                operator_id=operator_id,
                operator_name=f"签字人{idx + 1}",
            )
        assert flow.status == "clearance_in_progress"
        assert flow.current_node_code == "network_admin"

        # TC-12: Signing network_admin before disabling accounts raises 409
        with pytest.raises(AppException) as exc_acct:
            await svc.patch_clearance(
                items[2].id,
                OffboardingClearancePatch(action="sign"),
                operator_id=operator_id,
                operator_name="网管",
            )
        assert exc_acct.value.status_code == 409

        # One-click disable ERP account calls identity.public_api.disable_user_by_open_id
        disable_mock = AsyncMock(
            return_value=DisableUserResult(found=True, user_id=uuid.uuid4(), already_disabled=False, revoked_sessions=2)
        )
        with patch("app.modules.hr.offboarding_service.disable_user_by_open_id", disable_mock):
            await svc.disable_erp_account(items[2].id, operator_id=operator_id, operator_name="网管")
        disable_mock.assert_awaited_once()

        # Mark remaining systems disabled and sign steps 3..10
        await svc.patch_clearance(
            items[2].id,
            OffboardingClearancePatch(
                action="update_accounts",
                account_disable_records=[
                    AccountDisableRecordItem(system=s, disabled=True, disabled_at=datetime.now(UTC))
                    for s in ("门禁", "飞书", "企业微信", "ERP")
                ],
            ),
            operator_id=operator_id,
            operator_name="网管",
        )
        for idx in range(2, 10):
            await svc.patch_clearance(
                items[idx].id,
                OffboardingClearancePatch(action="sign"),
                operator_id=operator_id,
                operator_name=f"签字人{idx + 1}",
            )
        assert flow.status == "closing"

        # TC-10: Closing without ID card fails with 409 and preserves signed clearance
        with pytest.raises(AppException) as exc_close:
            await svc.close_flow(flow.id, OffboardingCloseRequest(), operator_id=operator_id)
        assert exc_close.value.status_code == 409
        assert "身份证号" in (exc_close.value.message or "")
        reloaded_items = await svc.repo.list_clearance_items(flow.id)
        assert all(i.signed for i in reloaded_items)

        # Backfill ID card and sync back to onboarding_records
        detail_after_fix = await svc.update_person_info(
            flow.id,
            OffboardingPersonInfoUpdate(id_card_no="440402199801011234", sync_to_onboarding=True),
            operator_id=operator_id,
        )
        assert detail_after_fix.has_id_card is True
        assert detail_after_fix.id_card_masked == "440402********1234"
        await db_session.refresh(onb)
        assert onb.id_card_no_enc is not None

        # TC-04 & TC-05: Close writes DepartureRecord + 4 after actions idempotently
        closed = await svc.close_flow(flow.id, OffboardingCloseRequest(), operator_id=operator_id)
        assert closed.status == "closed"
        assert closed.departure_record_id is not None

        closed_again = await svc.close_flow(flow.id, OffboardingCloseRequest(), operator_id=operator_id)
        assert closed_again.departure_record_id == closed.departure_record_id

        dep = (
            await db_session.execute(select(DepartureRecord).where(DepartureRecord.id == closed.departure_record_id))
        ).scalar_one()
        assert dep.source == "offboarding_flow"
        assert dep.offboarding_flow_id == flow.id

        actions = (
            (await db_session.execute(select(OffboardingAfterAction).where(OffboardingAfterAction.flow_id == flow.id)))
            .scalars()
            .all()
        )
        assert len(actions) == 4
