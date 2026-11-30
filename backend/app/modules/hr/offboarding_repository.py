"""SQLAlchemy queries for 离职流程（hr.offboarding_*）。"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.hr.models import (
    DepartureRecord,
    EmployeeProfile,
    HrDepartment,
    OffboardingAfterAction,
    OffboardingAlert,
    OffboardingCertificate,
    OffboardingClearanceItem,
    OffboardingFlow,
    OffboardingFlowNode,
)


class OffboardingRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ── 流程 ────────────────────────────────────────────────────────

    async def get_flow(self, flow_id: UUID, *, for_update: bool = False) -> OffboardingFlow | None:
        stmt = select(OffboardingFlow).where(
            OffboardingFlow.id == flow_id,
            OffboardingFlow.is_deleted.is_(False),
        )
        if for_update:
            stmt = stmt.with_for_update()
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def get_flow_by_instance(self, instance_code: str) -> OffboardingFlow | None:
        result = await self.session.execute(
            select(OffboardingFlow).where(
                OffboardingFlow.feishu_instance_code == instance_code,
                OffboardingFlow.is_deleted.is_(False),
            )
        )
        return result.scalar_one_or_none()

    async def list_flows(
        self,
        *,
        keyword: str | None = None,
        department: str | None = None,
        status: str | None = None,
        active_only: bool = False,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[OffboardingFlow], int]:
        stmt = select(OffboardingFlow).where(OffboardingFlow.is_deleted.is_(False))
        if keyword:
            pattern = f"%{keyword.strip()}%"
            stmt = stmt.where(
                or_(
                    OffboardingFlow.name.ilike(pattern),
                    OffboardingFlow.flow_no.ilike(pattern),
                    OffboardingFlow.department_level1.ilike(pattern),
                    OffboardingFlow.department_level2.ilike(pattern),
                    OffboardingFlow.position.ilike(pattern),
                )
            )
        if department:
            pattern = f"%{department.strip()}%"
            stmt = stmt.where(
                or_(
                    OffboardingFlow.department_level1.ilike(pattern),
                    OffboardingFlow.department_level2.ilike(pattern),
                )
            )
        if status:
            stmt = stmt.where(OffboardingFlow.status == status)
        if active_only:
            stmt = stmt.where(OffboardingFlow.status.notin_(["withdrawn", "archived"]))

        total_result = await self.session.execute(select(func.count()).select_from(stmt.subquery()))
        total = total_result.scalar() or 0

        data_stmt = (
            stmt.order_by(OffboardingFlow.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
        )
        rows = await self.session.execute(data_stmt)
        return list(rows.scalars().all()), total

    async def list_active_flows(self) -> list[OffboardingFlow]:
        rows = await self.session.execute(
            select(OffboardingFlow).where(
                OffboardingFlow.is_deleted.is_(False),
                OffboardingFlow.status.in_(
                    ["approving", "rejected", "handover_pending", "clearance_in_progress", "closing"]
                ),
            )
        )
        return list(rows.scalars().all())

    async def existing_instance_codes(self) -> set[str]:
        rows = await self.session.execute(
            select(OffboardingFlow.feishu_instance_code).where(OffboardingFlow.feishu_instance_code.is_not(None))
        )
        return {code for code in rows.scalars().all() if code}

    async def next_flow_no(self, year: int) -> str:
        prefix = f"OB-{year}-"
        rows = await self.session.execute(
            select(OffboardingFlow.flow_no).where(OffboardingFlow.flow_no.like(f"{prefix}%"))
        )
        seqs = [int(no.rsplit("-", 1)[-1]) for no in rows.scalars().all() if no.rsplit("-", 1)[-1].isdigit()]
        return f"{prefix}{(max(seqs) + 1) if seqs else 1:04d}"

    async def create_flow(self, flow: OffboardingFlow) -> OffboardingFlow:
        self.session.add(flow)
        await self.session.flush()
        await self.session.refresh(flow)
        return flow

    async def save(self, obj: Any) -> None:
        self.session.add(obj)
        await self.session.flush()

    async def commit(self) -> None:
        await self.session.commit()

    # ── 审批节点 ────────────────────────────────────────────────────

    async def list_nodes(self, flow_id: UUID) -> list[OffboardingFlowNode]:
        rows = await self.session.execute(
            select(OffboardingFlowNode)
            .where(OffboardingFlowNode.flow_id == flow_id, OffboardingFlowNode.is_deleted.is_(False))
            .order_by(OffboardingFlowNode.round.asc(), OffboardingFlowNode.seq.asc())
        )
        return list(rows.scalars().all())

    async def get_node(self, flow_id: UUID, node_code: str, round_no: int) -> OffboardingFlowNode | None:
        rows = await self.session.execute(
            select(OffboardingFlowNode).where(
                OffboardingFlowNode.flow_id == flow_id,
                OffboardingFlowNode.node_code == node_code,
                OffboardingFlowNode.round == round_no,
                OffboardingFlowNode.is_deleted.is_(False),
            )
        )
        return rows.scalar_one_or_none()

    async def get_node_by_task(self, task_id: str) -> OffboardingFlowNode | None:
        rows = await self.session.execute(
            select(OffboardingFlowNode).where(
                OffboardingFlowNode.feishu_task_id == task_id,
                OffboardingFlowNode.is_deleted.is_(False),
            )
        )
        return rows.scalar_one_or_none()

    async def delete_nodes(self, flow_id: UUID, *, round_no: int) -> None:
        rows = await self.session.execute(
            select(OffboardingFlowNode).where(
                OffboardingFlowNode.flow_id == flow_id,
                OffboardingFlowNode.round == round_no,
            )
        )
        for node in rows.scalars().all():
            await self.session.delete(node)
        await self.session.flush()

    # ── 清退 ────────────────────────────────────────────────────────

    async def list_clearance(self, flow_id: UUID) -> list[OffboardingClearanceItem]:
        rows = await self.session.execute(
            select(OffboardingClearanceItem)
            .where(OffboardingClearanceItem.flow_id == flow_id, OffboardingClearanceItem.is_deleted.is_(False))
            .order_by(OffboardingClearanceItem.seq.asc())
        )
        return list(rows.scalars().all())

    async def get_clearance(self, item_id: UUID) -> OffboardingClearanceItem | None:
        rows = await self.session.execute(
            select(OffboardingClearanceItem).where(
                OffboardingClearanceItem.id == item_id,
                OffboardingClearanceItem.is_deleted.is_(False),
            )
        )
        return rows.scalar_one_or_none()

    async def get_clearance_by_seq(self, flow_id: UUID, seq: int) -> OffboardingClearanceItem | None:
        rows = await self.session.execute(
            select(OffboardingClearanceItem).where(
                OffboardingClearanceItem.flow_id == flow_id,
                OffboardingClearanceItem.seq == seq,
                OffboardingClearanceItem.is_deleted.is_(False),
            )
        )
        return rows.scalar_one_or_none()

    # ── 告警 ────────────────────────────────────────────────────────

    async def alert_exists(
        self,
        *,
        flow_id: UUID,
        node_scope: str,
        node_seq: int,
        alert_type: str,
        level: int,
    ) -> bool:
        rows = await self.session.execute(
            select(OffboardingAlert.id).where(
                OffboardingAlert.flow_id == flow_id,
                OffboardingAlert.node_scope == node_scope,
                OffboardingAlert.node_seq == node_seq,
                OffboardingAlert.alert_type == alert_type,
                OffboardingAlert.level == level,
            )
        )
        return rows.first() is not None

    # ── 证明 ────────────────────────────────────────────────────────

    async def list_certificates(self, flow_id: UUID) -> list[OffboardingCertificate]:
        rows = await self.session.execute(
            select(OffboardingCertificate)
            .where(OffboardingCertificate.flow_id == flow_id, OffboardingCertificate.is_deleted.is_(False))
            .order_by(OffboardingCertificate.version.desc())
        )
        return list(rows.scalars().all())

    async def get_certificate(self, cert_id: UUID) -> OffboardingCertificate | None:
        rows = await self.session.execute(
            select(OffboardingCertificate).where(
                OffboardingCertificate.id == cert_id,
                OffboardingCertificate.is_deleted.is_(False),
            )
        )
        return rows.scalar_one_or_none()

    async def current_certificate(self, flow_id: UUID) -> OffboardingCertificate | None:
        rows = await self.session.execute(
            select(OffboardingCertificate).where(
                OffboardingCertificate.flow_id == flow_id,
                OffboardingCertificate.is_current.is_(True),
                OffboardingCertificate.is_deleted.is_(False),
            )
        )
        return rows.scalar_one_or_none()

    async def max_certificate_version(self, flow_id: UUID) -> int:
        rows = await self.session.execute(
            select(func.max(OffboardingCertificate.version)).where(OffboardingCertificate.flow_id == flow_id)
        )
        return rows.scalar() or 0

    # ── 离职后待办 ───────────────────────────────────────────────────

    async def list_after_actions(self, flow_id: UUID) -> list[OffboardingAfterAction]:
        rows = await self.session.execute(
            select(OffboardingAfterAction)
            .where(OffboardingAfterAction.flow_id == flow_id, OffboardingAfterAction.is_deleted.is_(False))
            .order_by(OffboardingAfterAction.created_at.asc())
        )
        return list(rows.scalars().all())

    async def get_after_action(self, action_id: UUID) -> OffboardingAfterAction | None:
        rows = await self.session.execute(
            select(OffboardingAfterAction).where(
                OffboardingAfterAction.id == action_id,
                OffboardingAfterAction.is_deleted.is_(False),
            )
        )
        return rows.scalar_one_or_none()

    async def pending_after_actions_for_owner(self, open_id: str) -> list[OffboardingAfterAction]:
        rows = await self.session.execute(
            select(OffboardingAfterAction).where(
                OffboardingAfterAction.owner_open_id == open_id,
                OffboardingAfterAction.status.in_(["pending", "processing"]),
                OffboardingAfterAction.is_deleted.is_(False),
            )
        )
        return list(rows.scalars().all())

    # ── 人员与台账 ───────────────────────────────────────────────────

    async def find_profile_by_open_id(self, open_id: str) -> EmployeeProfile | None:
        rows = await self.session.execute(
            select(EmployeeProfile).where(
                EmployeeProfile.open_id == open_id,
                EmployeeProfile.is_current.is_(True),
                EmployeeProfile.is_deleted.is_(False),
            )
        )
        return rows.scalars().first()

    async def profiles_by_open_ids(self, open_ids: Sequence[str]) -> dict[str, EmployeeProfile]:
        if not open_ids:
            return {}
        rows = await self.session.execute(
            select(EmployeeProfile).where(
                EmployeeProfile.open_id.in_(list(open_ids)),
                EmployeeProfile.is_current.is_(True),
                EmployeeProfile.is_deleted.is_(False),
            )
        )
        return {p.open_id: p for p in rows.scalars().all() if p.open_id}

    async def department_leaders(self, department_name: str) -> list[str]:
        rows = await self.session.execute(
            select(HrDepartment).where(
                HrDepartment.name == department_name,
                HrDepartment.is_deleted.is_(False),
            )
        )
        for dept in rows.scalars().all():
            if dept.leader_ids:
                return list(dept.leader_ids)
        return []

    async def departure_record_exists(self, record_id: UUID) -> bool:
        rows = await self.session.execute(
            select(DepartureRecord.id).where(
                DepartureRecord.id == record_id,
                DepartureRecord.is_deleted.is_(False),
            )
        )
        return rows.first() is not None

    async def count_flows_by_status(self) -> dict[str, int]:
        rows = await self.session.execute(
            select(OffboardingFlow.status, func.count())
            .where(OffboardingFlow.is_deleted.is_(False))
            .group_by(OffboardingFlow.status)
        )
        return {status: count for status, count in rows.all()}

    async def last_synced_at(self) -> datetime | None:
        rows = await self.session.execute(select(func.max(OffboardingFlow.last_synced_at)))
        return rows.scalar()

    async def flows_started_since(self, since: date) -> list[OffboardingFlow]:
        rows = await self.session.execute(
            select(OffboardingFlow).where(
                OffboardingFlow.is_deleted.is_(False),
                OffboardingFlow.created_at >= datetime.combine(since, datetime.min.time()),
            )
        )
        return list(rows.scalars().all())
