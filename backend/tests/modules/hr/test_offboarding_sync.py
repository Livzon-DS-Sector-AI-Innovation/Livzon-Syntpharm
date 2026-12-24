"""Tests for offboarding Feishu sync: TC-01, TC-07, TC-08, TC-11, unknown node fallback."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.hr.feishu.approval import (
    FeishuApprovalInstance,
    FeishuApprovalTask,
    FeishuApprovalTimelineEvent,
)
from app.modules.hr.models import (
    DepartureRecord,
    EmployeeProfile,
    HrDepartment,
    OffboardingReconciliationItem,
)
from app.modules.hr.offboarding_domain import OffboardingRuntimeConfig
from app.modules.hr.offboarding_service import OffboardingService


async def _seed_employee_and_dept(db: AsyncSession, open_id: str, name: str) -> tuple[EmployeeProfile, HrDepartment]:
    dept = HrDepartment(
        name="头孢合成制造部",
        feishu_department_id=f"od-{uuid.uuid4().hex[:8]}",
        level=1,
        leader_ids=["ou_leader_01"],
    )
    leader = EmployeeProfile(
        open_id="ou_leader_01",
        name="王总监",
        is_current=True,
    )
    profile = EmployeeProfile(
        open_id=open_id,
        name=name,
        gender=1,
        education="本科",
        age=28,
        job_title_name="工艺工程师",
        hire_date=date(2023, 5, 1),
        department_ids=[dept.feishu_department_id],
        department_names=[dept.name],
        department_path=[
            {"id": "od-root", "name": "丽珠合成制药"},
            {"id": dept.feishu_department_id, "name": dept.name},
        ],
        is_current=True,
    )
    db.add_all([dept, leader, profile])
    await db.flush()
    return profile, dept


class TestOffboardingSync:
    async def test_tc01_sync_preserves_multisigner_and_tc11_freezes_org_snapshot(
        self, db_session: AsyncSession
    ) -> None:
        open_id = f"ou-{uuid.uuid4().hex[:8]}"
        profile, _dept = await _seed_employee_and_dept(db_session, open_id, "陈同步")
        svc = OffboardingService(db_session)
        cfg = OffboardingRuntimeConfig()
        now = datetime.now(UTC)

        inst = FeishuApprovalInstance(
            instance_code=f"INST-{uuid.uuid4().hex[:8]}",
            approval_code="APPR_OFF",
            serial_number="SN-1001",
            status="PENDING",
            user_open_id=open_id,
            department_id="od-1",
            start_time=now,
            form_raw=[
                {"name": "离职类别", "value": "主动离职"},
                {"name": "岗位层级", "value": "主管级"},
                {"name": "离职原因", "value": "个人发展"},
            ],
            tasks=[
                FeishuApprovalTask(
                    task_id=f"task-a-{uuid.uuid4().hex[:6]}",
                    node_id="n2",
                    node_name="部门负责人审批",
                    user_open_id="ou_leader_01",
                    user_name="王总监",
                    status="PENDING",
                    start_time=now,
                ),
                FeishuApprovalTask(
                    task_id=f"task-b-{uuid.uuid4().hex[:6]}",
                    node_id="n2",
                    node_name="部门负责人审批",
                    user_open_id="ou_leader_02",
                    user_name="李副总",
                    status="PENDING",
                    start_time=now,
                ),
            ],
        )

        flow = await svc.sync_instance_payload(inst, cfg=cfg)
        assert flow.status == "approving"
        assert set(flow.next_owner_open_ids or []) == {"ou_leader_01", "ou_leader_02"}
        assert flow.org_snapshot is not None
        assert flow.org_snapshot["department_level1"] == "头孢合成制造部"

        # Simulate employee transfer after submit (TC-11)
        profile.department_names = ["研发中心"]
        profile.department_path = [{"id": "od-root", "name": "丽珠合成制药"}, {"id": "od-rd", "name": "研发中心"}]
        await db_session.flush()

        await svc.sync_instance_payload(inst, cfg=cfg)
        detail = await svc.build_detail(flow)
        assert detail.org_snapshot is not None
        assert detail.org_snapshot.department_level1 == "头孢合成制造部"
        assert detail.department_changed_since_submit is True

    async def test_tc07_withdrawn_does_not_create_departure_record(self, db_session: AsyncSession) -> None:
        open_id = f"ou-{uuid.uuid4().hex[:8]}"
        await _seed_employee_and_dept(db_session, open_id, "周撤回")
        svc = OffboardingService(db_session)
        cfg = OffboardingRuntimeConfig()
        inst_code = f"INST-WD-{uuid.uuid4().hex[:8]}"

        inst_pending = FeishuApprovalInstance(
            instance_code=inst_code,
            approval_code="APPR_OFF",
            serial_number="SN-WD",
            status="PENDING",
            user_open_id=open_id,
            department_id="od-1",
            form_raw=[{"name": "离职类别", "value": "主动离职"}],
        )
        flow = await svc.sync_instance_payload(inst_pending, cfg=cfg)

        inst_cancel = FeishuApprovalInstance(
            instance_code=inst_code,
            approval_code="APPR_OFF",
            serial_number="SN-WD",
            status="CANCELED",
            user_open_id=open_id,
            department_id="od-1",
            form_raw=[{"name": "离职类别", "value": "主动离职"}],
        )
        flow = await svc.sync_instance_payload(inst_cancel, cfg=cfg)
        assert flow.status == "withdrawn"
        dep = (
            await db_session.execute(select(DepartureRecord).where(DepartureRecord.offboarding_flow_id == flow.id))
        ).scalar_one_or_none()
        assert dep is None

    async def test_tc08_same_instance_and_cross_instance_resubmit_and_unknown_node(
        self, db_session: AsyncSession
    ) -> None:
        open_id = f"ou-{uuid.uuid4().hex[:8]}"
        await _seed_employee_and_dept(db_session, open_id, "赵重提")
        svc = OffboardingService(db_session)
        cfg = OffboardingRuntimeConfig()
        t0 = datetime.now(UTC) - timedelta(hours=3)
        t1 = t0 + timedelta(hours=1)
        t2 = t1 + timedelta(hours=1)

        # First rejected instance
        inst1 = FeishuApprovalInstance(
            instance_code=f"INST-R1-{uuid.uuid4().hex[:6]}",
            approval_code="APPR_OFF",
            serial_number="SN-R1",
            status="REJECTED",
            user_open_id=open_id,
            department_id="od-1",
            start_time=t0,
            tasks=[
                FeishuApprovalTask(
                    task_id=f"tr1-{uuid.uuid4().hex[:6]}",
                    node_id="n2",
                    node_name="部门负责人",
                    user_open_id="ou_leader_01",
                    user_name="王总监",
                    status="REJECTED",
                    start_time=t0,
                    end_time=t1,
                    comment="日期需调整",
                )
            ],
            timeline=[
                FeishuApprovalTimelineEvent(
                    event_type="REJECT",
                    node_key="n2",
                    node_name="部门负责人",
                    user_open_id="ou_leader_01",
                    create_time=t1,
                )
            ],
        )
        flow1 = await svc.sync_instance_payload(inst1, cfg=cfg)
        assert flow1.status == "rejected"

        # Same instance resubmit increments round
        inst1_resubmit = FeishuApprovalInstance(
            instance_code=inst1.instance_code,
            approval_code="APPR_OFF",
            serial_number="SN-R1",
            status="PENDING",
            user_open_id=open_id,
            department_id="od-1",
            start_time=t0,
            tasks=[
                *inst1.tasks,
                FeishuApprovalTask(
                    task_id=f"tr2-{uuid.uuid4().hex[:6]}",
                    node_id="n2",
                    node_name="神秘未映射节点",
                    user_open_id="ou_leader_01",
                    user_name="王总监",
                    status="PENDING",
                    start_time=t2,
                ),
            ],
            timeline=inst1.timeline,
        )
        flow1 = await svc.sync_instance_payload(inst1_resubmit, cfg=cfg)
        assert flow1.current_round == 2
        assert flow1.status == "approving"

        # Unknown node registered in reconciliation
        anomalies = (
            (
                await db_session.execute(
                    select(OffboardingReconciliationItem).where(
                        OffboardingReconciliationItem.feishu_instance_code == inst1.instance_code,
                        OffboardingReconciliationItem.anomaly_type == "unmapped_node",
                    )
                )
            )
            .scalars()
            .all()
        )
        assert len(anomalies) == 1

        # Cross-instance resubmit links parent_flow_id
        flow1.status = "rejected"
        await db_session.flush()
        inst2 = FeishuApprovalInstance(
            instance_code=f"INST-R2-{uuid.uuid4().hex[:6]}",
            approval_code="APPR_OFF",
            serial_number="SN-R2",
            status="PENDING",
            user_open_id=open_id,
            department_id="od-1",
            start_time=datetime.now(UTC),
        )
        flow2 = await svc.sync_instance_payload(inst2, cfg=cfg)
        assert flow2.parent_flow_id == flow1.id
        detail2 = await svc.build_detail(flow2)
        assert len(detail2.previous_rejected_rounds) == 1
