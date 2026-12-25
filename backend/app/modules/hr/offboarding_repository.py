"""Repository for HR offboarding workflow tables and cross-table prefill queries."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.hr.models import (
    DepartureRecord,
    Employee,
    EmployeeProfile,
    HrDepartment,
    OffboardingAfterAction,
    OffboardingAlert,
    OffboardingCertificate,
    OffboardingClearanceItem,
    OffboardingFlow,
    OffboardingFlowNode,
    OffboardingReconciliationItem,
    OnboardingRecord,
)
from app.modules.hr.offboarding_domain import ACTIVE_IN_PROGRESS_STATUSES, utc_now
from app.shared.sql_utils import LIKE_ESCAPE, contains_pattern


class OffboardingRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def generate_flow_no(self, now: datetime | None = None) -> str:
        stamp = (now or utc_now()).strftime("%Y%m%d")
        prefix = f"LZ-{stamp}-"
        stmt = select(func.count()).select_from(OffboardingFlow).where(OffboardingFlow.flow_no.like(f"{prefix}%"))
        count = int((await self.session.execute(stmt)).scalar() or 0)
        seq = count + 1
        while True:
            candidate = f"{prefix}{seq:04d}"
            exists = await self.session.scalar(select(OffboardingFlow.id).where(OffboardingFlow.flow_no == candidate))
            if exists is None:
                return candidate
            seq += 1

    async def get_flow(self, flow_id: UUID) -> OffboardingFlow | None:
        stmt = select(OffboardingFlow).where(
            OffboardingFlow.id == flow_id,
            OffboardingFlow.is_deleted.is_(False),
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_flow_for_update(self, flow_id: UUID) -> OffboardingFlow | None:
        stmt = (
            select(OffboardingFlow)
            .where(OffboardingFlow.id == flow_id, OffboardingFlow.is_deleted.is_(False))
            .with_for_update()
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_by_instance_code(self, instance_code: str) -> OffboardingFlow | None:
        stmt = select(OffboardingFlow).where(
            OffboardingFlow.feishu_instance_code == instance_code,
            OffboardingFlow.is_deleted.is_(False),
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_flows(
        self,
        *,
        status: str | None = None,
        keyword: str | None = None,
        department_level1: str | None = None,
        leave_category: str | None = None,
        applicant_open_id: str | None = None,
        include_archived: bool = True,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[OffboardingFlow], int]:
        stmt = select(OffboardingFlow).where(OffboardingFlow.is_deleted.is_(False))
        if status:
            stmt = stmt.where(OffboardingFlow.status == status)
        elif not include_archived:
            stmt = stmt.where(OffboardingFlow.status != "archived")
        if department_level1:
            stmt = stmt.where(OffboardingFlow.department_level1 == department_level1)
        if leave_category:
            stmt = stmt.where(OffboardingFlow.leave_category == leave_category)
        if applicant_open_id is not None:
            stmt = stmt.where(OffboardingFlow.applicant_open_id == applicant_open_id)
        if keyword and keyword.strip():
            pat = contains_pattern(keyword.strip())
            stmt = stmt.where(
                or_(
                    OffboardingFlow.name.ilike(pat, escape=LIKE_ESCAPE),
                    OffboardingFlow.flow_no.ilike(pat, escape=LIKE_ESCAPE),
                    OffboardingFlow.department_level1.ilike(pat, escape=LIKE_ESCAPE),
                    OffboardingFlow.department_level2.ilike(pat, escape=LIKE_ESCAPE),
                    OffboardingFlow.position.ilike(pat, escape=LIKE_ESCAPE),
                )
            )
        count_stmt = select(func.count()).select_from(stmt.subquery())
        total = int((await self.session.execute(count_stmt)).scalar() or 0)
        offset = max(0, (page - 1) * page_size)
        rows = (
            (
                await self.session.execute(
                    stmt.order_by(OffboardingFlow.created_at.desc()).offset(offset).limit(page_size)
                )
            )
            .scalars()
            .all()
        )
        return list(rows), total

    async def list_in_progress_flows(self, *, department_level1: str | None = None) -> list[OffboardingFlow]:
        stmt = select(OffboardingFlow).where(
            OffboardingFlow.is_deleted.is_(False),
            OffboardingFlow.status.in_(ACTIVE_IN_PROGRESS_STATUSES),
        )
        if department_level1:
            stmt = stmt.where(OffboardingFlow.department_level1 == department_level1)
        rows = (
            (await self.session.execute(stmt.order_by(OffboardingFlow.current_node_entered_at.asc().nulls_last())))
            .scalars()
            .all()
        )
        return list(rows)

    async def find_recent_rejected_parent(
        self,
        applicant_open_id: str,
        *,
        within_days: int = 30,
        exclude_flow_id: UUID | None = None,
    ) -> OffboardingFlow | None:
        if not applicant_open_id:
            return None
        cutoff = utc_now() - timedelta(days=within_days)
        stmt = select(OffboardingFlow).where(
            OffboardingFlow.is_deleted.is_(False),
            OffboardingFlow.applicant_open_id == applicant_open_id,
            OffboardingFlow.status == "rejected",
            OffboardingFlow.created_at >= cutoff,
        )
        if exclude_flow_id is not None:
            stmt = stmt.where(OffboardingFlow.id != exclude_flow_id)
        stmt = stmt.order_by(OffboardingFlow.created_at.desc()).limit(1)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def find_employee_profile(
        self,
        *,
        open_id: str | None = None,
        name: str | None = None,
    ) -> EmployeeProfile | None:
        if open_id:
            prof = (
                await self.session.execute(
                    select(EmployeeProfile)
                    .where(
                        EmployeeProfile.is_deleted.is_(False),
                        EmployeeProfile.open_id == open_id,
                    )
                    .order_by(EmployeeProfile.is_current.desc(), EmployeeProfile.updated_at.desc())
                    .limit(1)
                )
            ).scalar_one_or_none()
            if prof is not None:
                return prof
        if name:
            return (
                await self.session.execute(
                    select(EmployeeProfile)
                    .where(
                        EmployeeProfile.is_deleted.is_(False),
                        EmployeeProfile.name == name.strip(),
                    )
                    .order_by(EmployeeProfile.is_current.desc(), EmployeeProfile.updated_at.desc())
                    .limit(1)
                )
            ).scalar_one_or_none()
        return None

    async def find_latest_onboarding(self, name: str | None) -> OnboardingRecord | None:
        if not name or not name.strip():
            return None
        return (
            await self.session.execute(
                select(OnboardingRecord)
                .where(
                    OnboardingRecord.is_deleted.is_(False),
                    OnboardingRecord.name == name.strip(),
                )
                .order_by(OnboardingRecord.hire_date.desc(), OnboardingRecord.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()

    async def find_legacy_employee(
        self,
        *,
        open_id: str | None = None,
        name: str | None = None,
    ) -> Employee | None:
        if open_id:
            emp = (
                await self.session.execute(
                    select(Employee).where(Employee.is_deleted.is_(False), Employee.feishu_open_id == open_id).limit(1)
                )
            ).scalar_one_or_none()
            if emp is not None:
                return emp
        if name and name.strip():
            return (
                await self.session.execute(
                    select(Employee)
                    .where(Employee.is_deleted.is_(False), Employee.name == name.strip())
                    .order_by(Employee.hire_date.desc())
                    .limit(1)
                )
            ).scalar_one_or_none()
        return None

    async def find_department_leaders(
        self,
        *,
        department_ids: list[str] | None = None,
        department_level1: str | None = None,
        department_level2: str | None = None,
    ) -> tuple[list[str], list[str]]:
        """Resolve leader open_ids and names from ``hr.departments``."""
        dept: HrDepartment | None = None
        if department_ids:
            dept = (
                await self.session.execute(
                    select(HrDepartment)
                    .where(
                        HrDepartment.is_deleted.is_(False),
                        HrDepartment.feishu_department_id.in_(department_ids),
                    )
                    .order_by(HrDepartment.level.desc().nulls_last())
                    .limit(1)
                )
            ).scalar_one_or_none()
        if dept is None and department_level2:
            dept = (
                await self.session.execute(
                    select(HrDepartment)
                    .where(HrDepartment.is_deleted.is_(False), HrDepartment.name == department_level2)
                    .limit(1)
                )
            ).scalar_one_or_none()
        if dept is None and department_level1:
            dept = (
                await self.session.execute(
                    select(HrDepartment)
                    .where(HrDepartment.is_deleted.is_(False), HrDepartment.name == department_level1)
                    .limit(1)
                )
            ).scalar_one_or_none()
        if dept is None or not dept.leader_ids:
            return [], []

        leader_ids = [str(lid).strip() for lid in dept.leader_ids if str(lid).strip()]
        if not leader_ids:
            return [], []
        rows = (
            await self.session.execute(
                select(EmployeeProfile.open_id, EmployeeProfile.name).where(
                    EmployeeProfile.is_deleted.is_(False),
                    EmployeeProfile.open_id.in_(leader_ids),
                )
            )
        ).all()
        name_map = {str(oid): str(nm) for oid, nm in rows}
        leader_names = [name_map.get(oid, oid) for oid in leader_ids]
        return leader_ids, leader_names

    async def list_nodes(self, flow_id: UUID) -> list[OffboardingFlowNode]:
        stmt = (
            select(OffboardingFlowNode)
            .where(OffboardingFlowNode.flow_id == flow_id, OffboardingFlowNode.is_deleted.is_(False))
            .order_by(
                OffboardingFlowNode.round.asc(), OffboardingFlowNode.seq.asc(), OffboardingFlowNode.created_at.asc()
            )
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def get_node_by_task_id(self, task_id: str) -> OffboardingFlowNode | None:
        return (
            await self.session.execute(
                select(OffboardingFlowNode).where(
                    OffboardingFlowNode.feishu_task_id == task_id,
                    OffboardingFlowNode.is_deleted.is_(False),
                )
            )
        ).scalar_one_or_none()

    async def list_clearance_items(self, flow_id: UUID) -> list[OffboardingClearanceItem]:
        stmt = (
            select(OffboardingClearanceItem)
            .where(
                OffboardingClearanceItem.flow_id == flow_id,
                OffboardingClearanceItem.is_deleted.is_(False),
            )
            .order_by(OffboardingClearanceItem.seq.asc())
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def get_clearance_item_for_update(self, item_id: UUID) -> OffboardingClearanceItem | None:
        stmt = (
            select(OffboardingClearanceItem)
            .where(
                OffboardingClearanceItem.id == item_id,
                OffboardingClearanceItem.is_deleted.is_(False),
            )
            .with_for_update()
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_clearance_by_seq(self, flow_id: UUID, seq: int) -> OffboardingClearanceItem | None:
        stmt = select(OffboardingClearanceItem).where(
            OffboardingClearanceItem.flow_id == flow_id,
            OffboardingClearanceItem.seq == seq,
            OffboardingClearanceItem.is_deleted.is_(False),
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_certificates(self, flow_id: UUID) -> list[OffboardingCertificate]:
        stmt = (
            select(OffboardingCertificate)
            .where(
                OffboardingCertificate.flow_id == flow_id,
                OffboardingCertificate.is_deleted.is_(False),
            )
            .order_by(OffboardingCertificate.version.desc())
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def get_certificate(self, cert_id: UUID) -> OffboardingCertificate | None:
        stmt = select(OffboardingCertificate).where(
            OffboardingCertificate.id == cert_id,
            OffboardingCertificate.is_deleted.is_(False),
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_current_certificate(self, flow_id: UUID) -> OffboardingCertificate | None:
        stmt = select(OffboardingCertificate).where(
            OffboardingCertificate.flow_id == flow_id,
            OffboardingCertificate.is_current.is_(True),
            OffboardingCertificate.is_deleted.is_(False),
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_after_actions(self, flow_id: UUID) -> list[OffboardingAfterAction]:
        stmt = (
            select(OffboardingAfterAction)
            .where(
                OffboardingAfterAction.flow_id == flow_id,
                OffboardingAfterAction.is_deleted.is_(False),
            )
            .order_by(OffboardingAfterAction.due_date.asc().nulls_last(), OffboardingAfterAction.action_type.asc())
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def get_after_action(self, action_id: UUID) -> OffboardingAfterAction | None:
        stmt = select(OffboardingAfterAction).where(
            OffboardingAfterAction.id == action_id,
            OffboardingAfterAction.is_deleted.is_(False),
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_alerts(self, flow_id: UUID) -> list[OffboardingAlert]:
        stmt = (
            select(OffboardingAlert)
            .where(OffboardingAlert.flow_id == flow_id, OffboardingAlert.is_deleted.is_(False))
            .order_by(OffboardingAlert.sent_at.desc())
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def has_alert(
        self,
        *,
        flow_id: UUID,
        node_scope: str,
        node_seq: int,
        round_no: int,
        alert_type: str,
        level: int,
        target_open_id: str,
    ) -> bool:
        if alert_type == "manual_remind":
            return False
        stmt = select(OffboardingAlert.id).where(
            OffboardingAlert.flow_id == flow_id,
            OffboardingAlert.node_scope == node_scope,
            OffboardingAlert.node_seq == node_seq,
            OffboardingAlert.round == round_no,
            OffboardingAlert.alert_type == alert_type,
            OffboardingAlert.level == level,
            OffboardingAlert.target_open_id == target_open_id,
            OffboardingAlert.is_deleted.is_(False),
        )
        return (await self.session.execute(stmt)).scalar_one_or_none() is not None

    async def list_reconciliation_items(
        self,
        *,
        status: str | None = None,
        anomaly_type: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[OffboardingReconciliationItem], int]:
        stmt = select(OffboardingReconciliationItem).where(OffboardingReconciliationItem.is_deleted.is_(False))
        if status:
            stmt = stmt.where(OffboardingReconciliationItem.status == status)
        if anomaly_type:
            stmt = stmt.where(OffboardingReconciliationItem.anomaly_type == anomaly_type)
        count_stmt = select(func.count()).select_from(stmt.subquery())
        total = int((await self.session.execute(count_stmt)).scalar() or 0)
        offset = max(0, (page - 1) * page_size)
        rows = (
            (
                await self.session.execute(
                    stmt.order_by(OffboardingReconciliationItem.detected_at.desc()).offset(offset).limit(page_size)
                )
            )
            .scalars()
            .all()
        )
        return list(rows), total

    async def get_reconciliation_item(self, item_id: UUID) -> OffboardingReconciliationItem | None:
        return (
            await self.session.execute(
                select(OffboardingReconciliationItem).where(
                    OffboardingReconciliationItem.id == item_id,
                    OffboardingReconciliationItem.is_deleted.is_(False),
                )
            )
        ).scalar_one_or_none()

    async def upsert_pending_reconciliation(
        self,
        *,
        feishu_instance_code: str,
        anomaly_type: str,
        feishu_approval_code: str | None = None,
        applicant_name: str | None = None,
        applicant_open_id: str | None = None,
        department_name: str | None = None,
        leave_category: str | None = None,
        feishu_status: str | None = None,
        feishu_approved_at: datetime | None = None,
        detail_summary: str | None = None,
        raw_snapshot: dict[str, Any] | None = None,
        flow_id: UUID | None = None,
    ) -> OffboardingReconciliationItem:
        existing = (
            await self.session.execute(
                select(OffboardingReconciliationItem).where(
                    OffboardingReconciliationItem.feishu_instance_code == feishu_instance_code,
                    OffboardingReconciliationItem.anomaly_type == anomaly_type,
                    OffboardingReconciliationItem.status == "pending",
                    OffboardingReconciliationItem.is_deleted.is_(False),
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            if detail_summary:
                existing.detail_summary = detail_summary
            if feishu_status:
                existing.feishu_status = feishu_status
            if flow_id is not None:
                existing.flow_id = flow_id
            await self.session.flush()
            return existing

        item = OffboardingReconciliationItem(
            feishu_instance_code=feishu_instance_code,
            feishu_approval_code=feishu_approval_code,
            anomaly_type=anomaly_type,
            applicant_name=applicant_name,
            applicant_open_id=applicant_open_id,
            department_name=department_name,
            leave_category=leave_category,
            feishu_status=feishu_status,
            feishu_approved_at=feishu_approved_at,
            detail_summary=detail_summary,
            raw_snapshot=raw_snapshot,
            status="pending",
            flow_id=flow_id,
            detected_at=utc_now(),
        )
        self.session.add(item)
        await self.session.flush()
        return item

    async def get_departure_by_flow_id(self, flow_id: UUID) -> DepartureRecord | None:
        return (
            await self.session.execute(
                select(DepartureRecord).where(
                    DepartureRecord.offboarding_flow_id == flow_id,
                    DepartureRecord.is_deleted.is_(False),
                )
            )
        ).scalar_one_or_none()

    async def list_todos_for_open_id(
        self,
        open_id: str,
    ) -> tuple[
        list[tuple[OffboardingFlow, OffboardingFlowNode]],
        list[tuple[OffboardingFlow, OffboardingClearanceItem]],
        list[tuple[OffboardingFlow, OffboardingAfterAction]],
    ]:
        if not open_id:
            return [], [], []

        approval_rows = (
            await self.session.execute(
                select(OffboardingFlow, OffboardingFlowNode)
                .join(OffboardingFlowNode, OffboardingFlowNode.flow_id == OffboardingFlow.id)
                .where(
                    OffboardingFlow.is_deleted.is_(False),
                    OffboardingFlowNode.is_deleted.is_(False),
                    OffboardingFlow.status == "approving",
                    OffboardingFlowNode.status == "active",
                    OffboardingFlowNode.owner_open_id == open_id,
                )
                .order_by(OffboardingFlowNode.deadline_at.asc().nulls_last())
            )
        ).all()

        clearance_rows = (
            await self.session.execute(
                select(OffboardingFlow, OffboardingClearanceItem)
                .join(OffboardingClearanceItem, OffboardingClearanceItem.flow_id == OffboardingFlow.id)
                .where(
                    OffboardingFlow.is_deleted.is_(False),
                    OffboardingClearanceItem.is_deleted.is_(False),
                    OffboardingFlow.status.in_(("handover_pending", "clearance_in_progress", "closing")),
                    OffboardingClearanceItem.status == "active",
                    OffboardingClearanceItem.signed.is_(False),
                    OffboardingClearanceItem.assignee_open_id == open_id,
                )
                .order_by(OffboardingClearanceItem.deadline_at.asc().nulls_last())
            )
        ).all()

        after_rows = (
            await self.session.execute(
                select(OffboardingFlow, OffboardingAfterAction)
                .join(OffboardingAfterAction, OffboardingAfterAction.flow_id == OffboardingFlow.id)
                .where(
                    OffboardingFlow.is_deleted.is_(False),
                    OffboardingAfterAction.is_deleted.is_(False),
                    OffboardingAfterAction.status != "done",
                    OffboardingAfterAction.owner_open_id == open_id,
                )
                .order_by(OffboardingAfterAction.due_date.asc().nulls_last())
            )
        ).all()

        return (
            [(f, n) for f, n in approval_rows],
            [(f, c) for f, c in clearance_rows],
            [(f, a) for f, a in after_rows],
        )

    async def get_onboarding_by_id(self, record_id: UUID) -> OnboardingRecord | None:
        return (
            await self.session.execute(
                select(OnboardingRecord).where(
                    OnboardingRecord.id == record_id,
                    OnboardingRecord.is_deleted.is_(False),
                )
            )
        ).scalar_one_or_none()

    async def list_flows_by_ids_as_str(self, flow_ids: list[UUID]) -> dict[UUID, OffboardingFlow]:
        if not flow_ids:
            return {}
        rows = (
            (
                await self.session.execute(
                    select(OffboardingFlow).where(
                        OffboardingFlow.id.in_(flow_ids),
                        OffboardingFlow.is_deleted.is_(False),
                    )
                )
            )
            .scalars()
            .all()
        )
        return {r.id: r for r in rows}

    async def find_user_open_id_by_name_like(self, name: str) -> str | None:
        row = (
            await self.session.execute(
                select(EmployeeProfile.open_id)
                .where(
                    EmployeeProfile.is_deleted.is_(False),
                    cast(EmployeeProfile.name, String) == name,
                )
                .order_by(EmployeeProfile.is_current.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        return str(row) if row else None
