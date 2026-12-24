"""Core business service for HR offboarding workflow (TC-01 ~ TC-12)."""

from __future__ import annotations

import logging
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException, ForbiddenException, NotFoundException
from app.core.secrets import decrypt_secret, encrypt_secret
from app.modules.hr.departure_domain import compute_tenure_years
from app.modules.hr.feishu.approval import FeishuApprovalClient, FeishuApprovalInstance
from app.modules.hr.feishu.approval_mapper import extract_form_fields, map_approval_node
from app.modules.hr.models import (
    DepartureRecord,
    OffboardingAfterAction,
    OffboardingAlert,
    OffboardingCertificate,
    OffboardingClearanceItem,
    OffboardingFlow,
    OffboardingFlowNode,
    OffboardingReconciliationItem,
)
from app.modules.hr.offboarding_certificate_generator import (
    generate_offboarding_certificate_docx,
    load_certificate_bytes,
    save_certificate_bytes,
)
from app.modules.hr.offboarding_domain import (
    ACTIVE_IN_PROGRESS_STATUSES,
    ACTIVE_LEAVE_CATEGORIES,
    AFTER_ACTION_LABELS,
    AFTER_ACTION_TYPES,
    APPROVAL_NODE_SEQ_BY_CODE,
    CLEARANCE_NODES,
    CLOSE_REQUIRED_FIELDS,
    OffboardingRuntimeConfig,
    compute_deadline,
    compute_elapsed_hours,
    is_node_stuck,
    is_transition_allowed,
    load_offboarding_config,
    mask_id_card,
    notice_days_hint,
    should_skip_gm,
    to_shanghai_date,
    utc_now,
)
from app.modules.hr.offboarding_repository import OffboardingRepository
from app.modules.hr.offboarding_schemas import (
    OffboardingAfterActionUpdate,
    OffboardingBoardData,
    OffboardingBoardStats,
    OffboardingCertificateGenerateRequest,
    OffboardingCertificateVoidRequest,
    OffboardingClearancePatch,
    OffboardingCloseRequest,
    OffboardingDepartmentStuckItem,
    OffboardingDraftCreate,
    OffboardingFeishuHealthData,
    OffboardingFlowDetailResponse,
    OffboardingFlowNodeResponse,
    OffboardingFlowSummaryResponse,
    OffboardingPersonInfoUpdate,
    OffboardingReconciliationBackfillRequest,
    OffboardingReconciliationIgnoreRequest,
    OffboardingRemindRequest,
    OffboardingTodoGroupData,
    OffboardingTodoItem,
    OrgSnapshot,
    PreviousRejectedRoundResponse,
)
from app.modules.hr.people_domain import department_levels_from, gender_label
from app.modules.registration.public_api import get_holiday_calendar
from app.platform.identity.public_api import disable_user_by_open_id, resolve_user_handles
from app.platform.integrations.feishu.im import build_simple_card_content, send_feishu_message

logger = logging.getLogger(__name__)


def _decrypt_id_card(enc_value: str | None) -> str | None:
    if not enc_value:
        return None
    try:
        return decrypt_secret(enc_value)
    except RuntimeError:
        return None


def _mask_enc(enc_value: str | None) -> str | None:
    if not enc_value:
        return None
    plain = _decrypt_id_card(enc_value)
    if plain is None:
        return "****"
    return mask_id_card(plain)


def _compute_missing_fields(flow: OffboardingFlow) -> list[str]:
    missing: list[str] = []
    for attr, label in CLOSE_REQUIRED_FIELDS:
        val = getattr(flow, attr, None)
        if val is None or (isinstance(val, str) and not val.strip()):
            missing.append(label)
    if flow.leave_category and flow.leave_category not in ACTIVE_LEAVE_CATEGORIES:
        missing.append("离职类别须为主动离职或实习生离职")
    if flow.hire_date and flow.leave_date and flow.leave_date < flow.hire_date:
        missing.append("离职日期不得早于入职日期")
    return missing


def _map_feishu_status(raw_status: str) -> str:
    st = (raw_status or "").strip().upper()
    if st in {"PENDING", "UNDER_REVIEW", "IN_PROGRESS"}:
        return "approving"
    if st == "REJECTED":
        return "rejected"
    if st in {"CANCELED", "CANCELLED", "DELETED", "RECALLED"}:
        return "withdrawn"
    if st == "APPROVED":
        return "handover_pending"
    return "approving"


def _map_task_status(raw_status: str) -> str:
    st = (raw_status or "").strip().upper()
    if st == "PENDING":
        return "active"
    if st == "APPROVED":
        return "approved"
    if st == "REJECTED":
        return "rejected"
    if st in {"DONE", "FINISHED"}:
        return "approved"
    if st in {"CANCELED", "CANCELLED", "DELETED"}:
        return "skipped"
    return "waiting"


def _coerce_owner_entry(mapping: dict[str, dict[str, str]], key: str) -> tuple[str | None, str | None]:
    entry = mapping.get(key)
    if not entry:
        return None, None
    return entry.get("open_id") or None, entry.get("name") or None


class OffboardingService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = OffboardingRepository(session)

    async def get_config(self) -> OffboardingRuntimeConfig:
        return await load_offboarding_config(self.session)

    async def ensure_enabled(self) -> OffboardingRuntimeConfig:
        cfg = await self.get_config()
        if not cfg.enabled:
            raise AppException(status_code=503, message="离职流程功能暂未开启，请在模块配置中启用")
        return cfg

    async def _calendar_for_now(self, now: datetime) -> tuple[frozenset[date], frozenset[date]]:
        yr = to_shanghai_date(now).year
        return await get_holiday_calendar(self.session, {yr - 1, yr, yr + 1})

    def _to_summary(
        self,
        flow: OffboardingFlow,
        *,
        cfg: OffboardingRuntimeConfig,
        now: datetime,
        holidays: frozenset[date],
        makeups: frozenset[date],
    ) -> OffboardingFlowSummaryResponse:
        stuck = False
        workdays = 0
        if flow.status in ACTIVE_IN_PROGRESS_STATUSES:
            stuck, workdays = is_node_stuck(
                flow.current_node_entered_at,
                now=now,
                threshold_workdays=cfg.stuck_threshold_workdays,
                holidays=holidays,
                makeups=makeups,
                sla_paused_reason=flow.sla_paused_reason,
            )
        return OffboardingFlowSummaryResponse(
            id=flow.id,
            flow_no=flow.flow_no,
            flow_type=flow.flow_type,
            source=flow.source,
            feishu_instance_code=flow.feishu_instance_code,
            feishu_serial_number=flow.feishu_serial_number,
            parent_flow_id=flow.parent_flow_id,
            departure_record_id=flow.departure_record_id,
            applicant_open_id=flow.applicant_open_id,
            name=flow.name,
            gender=flow.gender,
            position=flow.position,
            department_level1=flow.department_level1,
            department_level2=flow.department_level2,
            hire_date=flow.hire_date,
            leave_category=flow.leave_category,
            expect_leave_date=flow.expect_leave_date,
            leave_date=flow.leave_date,
            status=flow.status,
            raw_status=flow.raw_status,
            current_round=flow.current_round,
            current_node_scope=flow.current_node_scope,
            current_node_code=flow.current_node_code,
            current_node_name=flow.current_node_name,
            current_node_entered_at=flow.current_node_entered_at,
            current_node_deadline_at=flow.current_node_deadline_at,
            sla_paused_reason=flow.sla_paused_reason,
            next_owner_open_ids=list(flow.next_owner_open_ids or []),
            next_owner_names=list(flow.next_owner_names or []),
            missing_fields=list(flow.missing_fields or []),
            is_stuck=stuck,
            stuck_workdays=workdays,
            submitted_at=flow.submitted_at,
            last_synced_at=flow.last_synced_at,
            sync_error=flow.sync_error,
            closed_at=flow.closed_at,
            archived_at=flow.archived_at,
            created_at=flow.created_at,
        )

    async def build_detail(self, flow: OffboardingFlow) -> OffboardingFlowDetailResponse:
        cfg = await self.get_config()
        now = utc_now()
        holidays, makeups = await self._calendar_for_now(now)
        summary = self._to_summary(flow, cfg=cfg, now=now, holidays=holidays, makeups=makeups)

        nodes = await self.repo.list_nodes(flow.id)
        clearance = await self.repo.list_clearance_items(flow.id)
        certs = await self.repo.list_certificates(flow.id)
        actions = await self.repo.list_after_actions(flow.id)
        alerts = await self.repo.list_alerts(flow.id)

        # Check live department drift against snapshot (TC-11)
        dept_changed = False
        if flow.org_snapshot and (flow.applicant_open_id or flow.name):
            profile = await self.repo.find_employee_profile(
                open_id=flow.applicant_open_id or None,
                name=flow.name or None,
            )
            if profile is not None:
                cur_l1, cur_l2 = department_levels_from(profile.department_path, profile.department_names)
                snap_l1 = str(flow.org_snapshot.get("department_level1") or "")
                snap_l2 = str(flow.org_snapshot.get("department_level2") or "")
                if (cur_l1 and cur_l1 != snap_l1) or (cur_l2 != snap_l2 and (cur_l2 or snap_l2)):
                    dept_changed = True

        # Walk parent chain for previous rejected rounds (TC-08)
        prev_rounds: list[PreviousRejectedRoundResponse] = []
        parent_id = flow.parent_flow_id
        visited: set[UUID] = {flow.id}
        while parent_id and parent_id not in visited and len(prev_rounds) < 5:
            visited.add(parent_id)
            parent = await self.repo.get_flow(parent_id)
            if parent is None:
                break
            p_nodes = await self.repo.list_nodes(parent.id)
            prev_rounds.append(
                PreviousRejectedRoundResponse(
                    flow_id=parent.id,
                    flow_no=parent.flow_no,
                    status=parent.status,
                    submitted_at=parent.submitted_at,
                    nodes=[OffboardingFlowNodeResponse.model_validate(n) for n in p_nodes],
                )
            )
            parent_id = parent.parent_flow_id

        org_snap = OrgSnapshot(**flow.org_snapshot) if isinstance(flow.org_snapshot, dict) else None

        action_items = []
        for act in actions:
            action_items.append(
                {
                    "id": act.id,
                    "flow_id": act.flow_id,
                    "action_type": act.action_type,
                    "action_label": AFTER_ACTION_LABELS.get(act.action_type, act.action_type),
                    "status": act.status,
                    "due_date": act.due_date,
                    "owner_user_id": act.owner_user_id,
                    "owner_open_id": act.owner_open_id,
                    "owner_name": act.owner_name,
                    "completed_at": act.completed_at,
                    "evidence_object_key": act.evidence_object_key,
                    "remark": act.remark,
                }
            )

        return OffboardingFlowDetailResponse(
            **summary.model_dump(),
            feishu_approval_code=flow.feishu_approval_code,
            employee_profile_id=flow.employee_profile_id,
            onboarding_record_id=flow.onboarding_record_id,
            position_level=flow.position_level,
            personnel_identity=flow.personnel_identity,
            group_classification=flow.group_classification,
            education=flow.education,
            age=flow.age,
            has_id_card=bool(flow.id_card_no_enc),
            id_card_masked=_mask_enc(flow.id_card_no_enc),
            org_snapshot=org_snap,
            department_changed_since_submit=dept_changed,
            leave_reason=flow.leave_reason,
            resignation_file_key=flow.resignation_file_key,
            social_insurance_end_month=flow.social_insurance_end_month,
            housing_fund_end_month=flow.housing_fund_end_month,
            notice_days_hint=notice_days_hint(flow.personnel_identity),
            feishu_apply_url=cfg.feishu_apply_url,
            nodes=[OffboardingFlowNodeResponse.model_validate(n) for n in nodes],
            clearance_items=[
                {
                    "id": c.id,
                    "flow_id": c.flow_id,
                    "seq": c.seq,
                    "node_code": c.node_code,
                    "node_name": c.node_name,
                    "assignee_user_id": c.assignee_user_id,
                    "assignee_open_id": c.assignee_open_id,
                    "assignee_name": c.assignee_name,
                    "status": c.status,
                    "entered_at": c.entered_at,
                    "deadline_at": c.deadline_at,
                    "signed": c.signed,
                    "signed_at": c.signed_at,
                    "signer_user_id": c.signer_user_id,
                    "signer_name": c.signer_name,
                    "sign_method": c.sign_method,
                    "attachment_object_key": c.attachment_object_key,
                    "supports_account_disable": c.supports_account_disable,
                    "account_disable_records": list(c.account_disable_records or []),
                    "account_disabled": c.account_disabled,
                    "account_disabled_at": c.account_disabled_at,
                    "remark": c.remark,
                }
                for c in clearance
            ],
            certificates=certs,
            after_actions=action_items,
            alerts=alerts,
            previous_rejected_rounds=prev_rounds,
        )

    async def _prefill_person_fields(
        self,
        flow: OffboardingFlow,
        *,
        open_id: str | None,
        name_hint: str | None,
        form_fields: dict[str, Any] | None = None,
        freeze_org_snapshot: bool = False,
    ) -> None:
        """4-tier prefill: EmployeeProfile -> OnboardingRecord -> Employee -> Feishu form."""
        form = form_fields or {}
        profile = await self.repo.find_employee_profile(open_id=open_id, name=name_hint)
        resolved_name = name_hint or (profile.name if profile else None) or form.get("name")
        onboarding = await self.repo.find_latest_onboarding(resolved_name)
        legacy = await self.repo.find_legacy_employee(open_id=open_id, name=resolved_name)

        if profile is not None and not flow.employee_profile_id:
            flow.employee_profile_id = profile.id
        if onboarding is not None and not flow.onboarding_record_id:
            flow.onboarding_record_id = onboarding.id

        # Name
        if not flow.name:
            flow.name = (
                (profile.name if profile and profile.name else None)
                or (onboarding.name if onboarding else None)
                or (legacy.name if legacy else None)
                or str(form.get("name") or "")
            )

        # Gender
        if not flow.gender:
            prof_gender = gender_label(profile.gender) if profile else ""
            flow.gender = (
                (prof_gender if prof_gender in ("男", "女") else None)
                or (onboarding.gender if onboarding else None)
                or (legacy.gender if legacy and legacy.gender in ("男", "女") else None)
                or form.get("gender")
            )

        # Position
        if not flow.position:
            prof_pos = ""
            if profile:
                prof_pos = profile.job_title_name.strip()
                if not prof_pos and profile.positions:
                    first = profile.positions[0]
                    if isinstance(first, dict):
                        prof_pos = str(first.get("name") or "").strip()
            flow.position = (
                prof_pos
                or (onboarding.position if onboarding else None)
                or (legacy.position if legacy else None)
                or form.get("position")
            )

        # Departments
        prof_l1 = ""
        prof_l2 = ""
        if profile:
            prof_l1, prof_l2 = department_levels_from(profile.department_path, profile.department_names)
        if not flow.department_level1:
            flow.department_level1 = (
                prof_l1
                or (onboarding.department_level1 if onboarding else None)
                or (legacy.department if legacy else None)
                or form.get("department_level1")
            )
        if not flow.department_level2:
            flow.department_level2 = (
                prof_l2
                or (onboarding.department_level2 if onboarding else None)
                or (legacy.team if legacy else None)
                or form.get("department_level2")
                or ""
            )

        # Dates & attributes
        if not flow.hire_date:
            flow.hire_date = (
                (profile.hire_date if profile else None)
                or (onboarding.hire_date if onboarding else None)
                or (legacy.hire_date if legacy else None)
                or form.get("hire_date")
            )
        if not flow.education:
            flow.education = (
                (profile.education.strip() if profile and profile.education else None)
                or (onboarding.education if onboarding else None)
                or (legacy.education if legacy else None)
                or form.get("education")
            )
        if flow.age is None:
            flow.age = (
                (profile.age if profile else None)
                or (onboarding.age if onboarding else None)
                or (legacy.age if legacy else None)
                or form.get("age")
            )
        if not flow.position_level:
            flow.position_level = (
                (onboarding.position_level if onboarding else None)
                or (legacy.position_level if legacy else None)
                or form.get("position_level")
            )
        if not flow.personnel_identity:
            flow.personnel_identity = (onboarding.personnel_identity if onboarding else None) or form.get(
                "personnel_identity"
            )
        if not flow.group_classification:
            flow.group_classification = (onboarding.group_classification if onboarding else None) or form.get(
                "group_classification"
            )

        # ID card (encrypted)
        if not flow.id_card_no_enc:
            if onboarding and onboarding.id_card_no_enc:
                flow.id_card_no_enc = onboarding.id_card_no_enc
            elif legacy and legacy.id_card and legacy.id_card.strip():
                flow.id_card_no_enc = encrypt_secret(legacy.id_card.strip())
            elif form.get("id_card_no"):
                flow.id_card_no_enc = encrypt_secret(str(form["id_card_no"]).strip())

        # Freeze org snapshot only once on creation (TC-11)
        if freeze_org_snapshot and not flow.org_snapshot:
            leader_ids, leader_names = await self.repo.find_department_leaders(
                department_ids=list(profile.department_ids or []) if profile else None,
                department_level1=flow.department_level1,
                department_level2=flow.department_level2,
            )
            flow.org_snapshot = {
                "department_level1": flow.department_level1 or "",
                "department_level2": flow.department_level2 or "",
                "department_path": list(profile.department_path or []) if profile else [],
                "leader_open_ids": leader_ids,
                "leader_names": leader_names,
                "captured_at": utc_now().isoformat(),
            }

    async def _init_clearance_items(
        self,
        flow: OffboardingFlow,
        cfg: OffboardingRuntimeConfig,
        now: datetime,
    ) -> None:
        existing = await self.repo.list_clearance_items(flow.id)
        if existing:
            return

        snap_leaders = (flow.org_snapshot or {}).get("leader_open_ids") or []
        snap_leader_names = (flow.org_snapshot or {}).get("leader_names") or []
        first_item: OffboardingClearanceItem | None = None

        for seq, node_code, node_name, supports_acct in CLEARANCE_NODES:
            assignee_open_id: str | None = None
            assignee_name: str | None = None
            if node_code == "dept_leader" and snap_leaders:
                assignee_open_id = str(snap_leaders[0])
                assignee_name = str(snap_leader_names[0]) if snap_leader_names else assignee_open_id
            elif node_code == "employee_self":
                assignee_open_id = flow.applicant_open_id or None
                assignee_name = flow.name or None
            else:
                assignee_open_id, assignee_name = _coerce_owner_entry(cfg.clearance_default_owners, node_code)

            entered = now if seq == 1 else None
            deadline = compute_deadline(now, cfg.node_sla_hours) if seq == 1 else None
            acct_records: list[dict[str, Any]] | None = None
            if supports_acct:
                acct_records = [
                    {
                        "system": sys_name,
                        "disabled": False,
                        "disabled_at": None,
                        "operator_name": None,
                        "auto_disabled": False,
                        "remark": None,
                    }
                    for sys_name in cfg.account_systems
                ]

            item = OffboardingClearanceItem(
                flow_id=flow.id,
                seq=seq,
                node_code=node_code,
                node_name=node_name,
                assignee_open_id=assignee_open_id,
                assignee_name=assignee_name,
                status="active" if seq == 1 else "waiting",
                entered_at=entered,
                deadline_at=deadline,
                signed=False,
                supports_account_disable=supports_acct,
                account_disable_records=acct_records,
                account_disabled=False,
            )
            self.session.add(item)
            if seq == 1:
                first_item = item

        await self.session.flush()
        if first_item is not None:
            self._sync_main_from_clearance(flow, first_item)

    def _sync_main_from_clearance(self, flow: OffboardingFlow, item: OffboardingClearanceItem) -> None:
        flow.current_node_scope = "clearance"
        flow.current_node_code = item.node_code
        flow.current_node_name = f"清退：{item.node_name}"
        flow.current_node_entered_at = item.entered_at
        flow.current_node_deadline_at = item.deadline_at
        flow.next_owner_open_ids = [item.assignee_open_id] if item.assignee_open_id else []
        flow.next_owner_names = [item.assignee_name] if item.assignee_name else []

    async def _create_after_actions(
        self,
        flow: OffboardingFlow,
        cfg: OffboardingRuntimeConfig,
    ) -> None:
        existing = await self.repo.list_after_actions(flow.id)
        existing_types = {a.action_type for a in existing}
        due = (flow.leave_date + timedelta(days=15)) if flow.leave_date else None
        for action_type, _label in AFTER_ACTION_TYPES:
            if action_type in existing_types:
                continue
            owner_open_id, owner_name = _coerce_owner_entry(cfg.after_action_owners, action_type)
            self.session.add(
                OffboardingAfterAction(
                    flow_id=flow.id,
                    action_type=action_type,
                    status="pending",
                    due_date=due,
                    owner_open_id=owner_open_id,
                    owner_name=owner_name,
                )
            )
        await self.session.flush()

    # ── List / Detail / Draft ──

    async def list_flows(
        self,
        *,
        status: str | None = None,
        keyword: str | None = None,
        department_level1: str | None = None,
        leave_category: str | None = None,
        only_stuck: bool = False,
        include_archived: bool = True,
        applicant_open_id: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[OffboardingFlowSummaryResponse], int]:
        await self.ensure_enabled()
        cfg = await self.get_config()
        now = utc_now()
        holidays, makeups = await self._calendar_for_now(now)

        if only_stuck:
            in_prog = await self.repo.list_in_progress_flows(department_level1=department_level1)
            filtered: list[OffboardingFlowSummaryResponse] = []
            for flow in in_prog:
                if status and flow.status != status:
                    continue
                if leave_category and flow.leave_category != leave_category:
                    continue
                if applicant_open_id is not None and flow.applicant_open_id != applicant_open_id:
                    continue
                if keyword and keyword.strip():
                    kw = keyword.strip().lower()
                    haystack = " ".join(
                        [
                            flow.name or "",
                            flow.flow_no or "",
                            flow.department_level1 or "",
                            flow.department_level2 or "",
                            flow.position or "",
                        ]
                    ).lower()
                    if kw not in haystack:
                        continue
                summary = self._to_summary(flow, cfg=cfg, now=now, holidays=holidays, makeups=makeups)
                if summary.is_stuck:
                    filtered.append(summary)
            total = len(filtered)
            start = (page - 1) * page_size
            return filtered[start : start + page_size], total

        rows, total = await self.repo.list_flows(
            status=status,
            keyword=keyword,
            department_level1=department_level1,
            leave_category=leave_category,
            applicant_open_id=applicant_open_id,
            include_archived=include_archived,
            page=page,
            page_size=page_size,
        )
        return [self._to_summary(f, cfg=cfg, now=now, holidays=holidays, makeups=makeups) for f in rows], total

    async def get_flow_detail(self, flow_id: UUID) -> OffboardingFlowDetailResponse:
        await self.ensure_enabled()
        flow = await self.repo.get_flow(flow_id)
        if flow is None:
            raise NotFoundException("离职流程", str(flow_id))
        return await self.build_detail(flow)

    async def get_my_flow_detail(self, flow_id: UUID, current_open_id: str | None) -> OffboardingFlowDetailResponse:
        await self.ensure_enabled()
        if not current_open_id:
            raise ForbiddenException("当前账号未绑定飞书身份，无法访问个人离职流程")
        flow = await self.repo.get_flow(flow_id)
        if flow is None:
            raise NotFoundException("离职流程", str(flow_id))
        if flow.applicant_open_id != current_open_id:
            raise ForbiddenException("无权查看他人的离职流程")
        return await self.build_detail(flow)

    async def create_draft(
        self,
        payload: OffboardingDraftCreate,
        *,
        current_user_id: UUID,
        current_open_id: str | None,
        current_user_name: str,
    ) -> OffboardingFlowDetailResponse:
        await self.ensure_enabled()
        now = utc_now()
        flow = OffboardingFlow(
            flow_no=await self.repo.generate_flow_no(now),
            source="self_draft",
            applicant_open_id=(current_open_id or "").strip(),
            name=current_user_name,
            leave_category=payload.leave_category,
            leave_reason=payload.leave_reason,
            expect_leave_date=payload.expect_leave_date,
            status="draft",
            current_round=1,
            created_by=current_user_id,
        )
        await self._prefill_person_fields(
            flow,
            open_id=flow.applicant_open_id or None,
            name_hint=current_user_name,
            freeze_org_snapshot=True,
        )
        flow.missing_fields = _compute_missing_fields(flow)
        self.session.add(flow)
        await self.session.flush()
        await self.session.commit()
        return await self.build_detail(flow)

    # ── Feishu sync ──

    async def sync_instance_payload(
        self,
        instance: FeishuApprovalInstance,
        *,
        cfg: OffboardingRuntimeConfig,
    ) -> OffboardingFlow:
        """Idempotently ingest one Feishu approval instance into DB."""
        now = utc_now()
        flow = await self.repo.get_by_instance_code(instance.instance_code)
        form = extract_form_fields(instance.form_raw)
        is_new = flow is None

        if flow is None:
            flow = OffboardingFlow(
                flow_no=await self.repo.generate_flow_no(now),
                source="feishu_approval",
                feishu_instance_code=instance.instance_code,
                feishu_approval_code=instance.approval_code or cfg.approval_code,
                feishu_serial_number=instance.serial_number or None,
                applicant_open_id=instance.user_open_id,
                submitted_at=instance.start_time or now,
                status="approving",
                current_round=1,
            )
            parent = await self.repo.find_recent_rejected_parent(instance.user_open_id, within_days=30)
            if parent is not None:
                flow.parent_flow_id = parent.id
            self.session.add(flow)
            await self.session.flush()

        # Fill person info; freeze org_snapshot strictly once
        await self._prefill_person_fields(
            flow,
            open_id=instance.user_open_id or flow.applicant_open_id or None,
            name_hint=form.get("name") or flow.name or None,
            form_fields=form,
            freeze_org_snapshot=is_new or not flow.org_snapshot,
        )

        # Update form fields if provided
        if form.get("leave_category"):
            flow.leave_category = form["leave_category"]
        if form.get("leave_reason"):
            flow.leave_reason = form["leave_reason"]
        if form.get("expect_leave_date"):
            flow.expect_leave_date = form["expect_leave_date"]
        if form.get("leave_date"):
            flow.leave_date = form["leave_date"]
        if form.get("social_insurance_end_month"):
            flow.social_insurance_end_month = form["social_insurance_end_month"]
        if form.get("housing_fund_end_month"):
            flow.housing_fund_end_month = form["housing_fund_end_month"]

        flow.raw_status = instance.status
        flow.last_synced_at = now

        # Check state transition guard (TC-07 / duplicate APPROVED guard)
        target_status = _map_feishu_status(instance.status)
        if not is_new and not is_transition_allowed(flow.status, target_status):
            msg = f"非法状态转移被拦截: {flow.status} -> {target_status} (raw={instance.status})"
            flow.sync_error = msg
            if flow.status not in {"clearance_in_progress", "closing", "closed", "archived"}:
                await self.repo.upsert_pending_reconciliation(
                    feishu_instance_code=instance.instance_code,
                    anomaly_type="status_conflict",
                    feishu_approval_code=instance.approval_code,
                    applicant_name=flow.name,
                    applicant_open_id=flow.applicant_open_id,
                    department_name=flow.department_level1,
                    leave_category=flow.leave_category,
                    feishu_status=instance.status,
                    detail_summary=msg,
                    flow_id=flow.id,
                )
        else:
            flow.sync_error = None
            if target_status == "withdrawn":
                flow.status = "withdrawn"
                flow.next_owner_open_ids = []
                flow.next_owner_names = []
            elif flow.status in {"draft", "approving", "rejected"}:
                flow.status = target_status

        # Detect same-instance rejection + resubmit round increment (TC-08)
        reject_times = [ev.create_time for ev in instance.timeline if ev.event_type == "REJECT" and ev.create_time]
        latest_reject = max(reject_times) if reject_times else None
        existing_nodes = await self.repo.list_nodes(flow.id)
        max_round = max((n.round for n in existing_nodes), default=1)
        flow.current_round = max(flow.current_round, max_round)

        if latest_reject is not None:
            has_newer_pending = any(
                t.status == "PENDING" and (t.start_time is None or t.start_time >= latest_reject)
                for t in instance.tasks
            )
            if has_newer_pending and flow.status in {"approving", "rejected"}:
                known_task_ids = {n.feishu_task_id for n in existing_nodes if n.feishu_task_id}
                has_brand_new = any(t.task_id and t.task_id not in known_task_ids for t in instance.tasks)
                if has_brand_new:
                    # Mark previous round active/waiting tasks as historical read-only
                    for old_node in existing_nodes:
                        if old_node.round == flow.current_round and old_node.status in {"active", "waiting"}:
                            old_node.status = "rejected" if old_node.status == "active" else "skipped"
                    flow.current_round += 1
                    if flow.status == "rejected":
                        flow.status = "approving"

        # Upsert task rows (preserve multi-signer tasks by feishu_task_id)
        skip_gm = should_skip_gm(flow.position_level)
        active_tasks: list[OffboardingFlowNode] = []

        for task in instance.tasks:
            if not task.task_id:
                continue
            code, norm_name, is_unknown = map_approval_node(task.node_name, cfg.node_mapping)
            seq = APPROVAL_NODE_SEQ_BY_CODE.get(code, 99)
            if seq == 1 and flow.current_round > 1:
                seq = 2  # resubmits start from dept_leader

            node_status = _map_task_status(task.status)
            if code == "gm" and skip_gm and node_status in {"waiting", "active"}:
                node_status = "skipped"

            if is_unknown:
                await self.repo.upsert_pending_reconciliation(
                    feishu_instance_code=instance.instance_code,
                    anomaly_type="unmapped_node",
                    feishu_approval_code=instance.approval_code,
                    applicant_name=flow.name,
                    applicant_open_id=flow.applicant_open_id,
                    department_name=flow.department_level1,
                    leave_category=flow.leave_category,
                    feishu_status=instance.status,
                    detail_summary=f"未映射审批节点: {task.node_name} -> {code}",
                    flow_id=flow.id,
                )

            existing_node = await self.repo.get_node_by_task_id(task.task_id)
            if existing_node is None:
                entered = task.start_time or now
                deadline = compute_deadline(entered, cfg.node_sla_hours) if node_status == "active" else None
                elapsed = compute_elapsed_hours(entered, task.end_time, now=now)
                existing_node = OffboardingFlowNode(
                    flow_id=flow.id,
                    seq=seq,
                    node_code=code,
                    node_name=norm_name,
                    node_type="approval",
                    feishu_node_id=task.node_id or None,
                    feishu_task_id=task.task_id,
                    round=flow.current_round,
                    status=node_status,
                    owner_open_id=task.user_open_id or None,
                    owner_name=task.user_name or None,
                    entered_at=entered,
                    finished_at=task.end_time,
                    elapsed_hours=elapsed,
                    deadline_at=deadline,
                    is_overdue=bool(deadline and now > deadline and node_status == "active"),
                    comment=task.comment,
                )
                self.session.add(existing_node)
            else:
                existing_node.status = node_status
                existing_node.finished_at = task.end_time
                existing_node.elapsed_hours = compute_elapsed_hours(existing_node.entered_at, task.end_time, now=now)
                existing_node.comment = task.comment or existing_node.comment
                if task.user_name:
                    existing_node.owner_name = task.user_name
                if existing_node.deadline_at and node_status == "active":
                    existing_node.is_overdue = now > existing_node.deadline_at
                else:
                    existing_node.is_overdue = False

            if existing_node.status == "active" and existing_node.round == flow.current_round:
                active_tasks.append(existing_node)

        await self.session.flush()

        # Sync main-table active node pointer when in approval phase
        if flow.status == "approving" and active_tasks:
            first_active = sorted(active_tasks, key=lambda n: (n.seq, n.entered_at or now))[0]
            flow.current_node_scope = "approval"
            flow.current_node_code = first_active.node_code
            flow.current_node_name = first_active.node_name
            flow.current_node_entered_at = first_active.entered_at
            flow.current_node_deadline_at = first_active.deadline_at
            # Aggregate all multi-signer owners
            seen_ids: list[str] = []
            seen_names: list[str] = []
            for at in active_tasks:
                if at.owner_open_id and at.owner_open_id not in seen_ids:
                    seen_ids.append(at.owner_open_id)
                if at.owner_name and at.owner_name not in seen_names:
                    seen_names.append(at.owner_name)
            flow.next_owner_open_ids = seen_ids
            flow.next_owner_names = seen_names
        elif flow.status == "handover_pending":
            await self._init_clearance_items(flow, cfg, now)

        flow.missing_fields = _compute_missing_fields(flow)
        await self.session.flush()
        return flow

    async def sync_single_flow(self, flow_id: UUID) -> OffboardingFlowDetailResponse:
        cfg = await self.ensure_enabled()
        flow = await self.repo.get_flow(flow_id)
        if flow is None:
            raise NotFoundException("离职流程", str(flow_id))
        if not flow.feishu_instance_code:
            raise AppException(status_code=400, message="该流程尚未关联飞书审批实例")
        client = await FeishuApprovalClient.from_session(self.session)
        instance = await client.get_instance(flow.feishu_instance_code)
        updated = await self.sync_instance_payload(instance, cfg=cfg)
        await self.session.commit()
        return await self.build_detail(updated)

    async def run_incremental_sync(self, *, lookback_days: int = 3) -> dict[str, Any]:
        cfg = await self.get_config()
        if not cfg.enabled or not cfg.approval_code:
            return {"skipped": True, "reason": "disabled_or_missing_approval_code", "synced": 0}
        client = await FeishuApprovalClient.from_session(self.session)
        now = utc_now()
        codes = await client.list_instance_codes(cfg.approval_code, now - timedelta(days=lookback_days), now)
        synced = 0
        failed = 0
        for code in codes:
            try:
                inst = await client.get_instance(code)
                await self.sync_instance_payload(inst, cfg=cfg)
                synced += 1
            except Exception:
                failed += 1
                logger.exception(
                    "failed to sync offboarding instance", extra={"instance_code": code, "biz_module": "hr"}
                )
        await self.session.commit()
        return {"skipped": False, "total": len(codes), "synced": synced, "failed": failed}

    # ── Person info update (TC-10) ──

    async def update_person_info(
        self,
        flow_id: UUID,
        payload: OffboardingPersonInfoUpdate,
        *,
        operator_id: UUID,
    ) -> OffboardingFlowDetailResponse:
        await self.ensure_enabled()
        flow = await self.repo.get_flow_for_update(flow_id)
        if flow is None:
            raise NotFoundException("离职流程", str(flow_id))

        changes = payload.model_dump(exclude_unset=True)
        raw_id_card = changes.pop("id_card_no", None)
        sync_to_onboarding = bool(changes.pop("sync_to_onboarding", False))

        for field_name, val in changes.items():
            setattr(flow, field_name, val)

        if raw_id_card is not None:
            cleaned = raw_id_card.strip()
            flow.id_card_no_enc = encrypt_secret(cleaned) if cleaned else None
            if sync_to_onboarding and flow.onboarding_record_id and cleaned:
                onb = await self.repo.get_onboarding_by_id(flow.onboarding_record_id)
                if onb is not None:
                    onb.id_card_no_enc = flow.id_card_no_enc
                    onb.updated_by = operator_id

        flow.updated_by = operator_id
        flow.missing_fields = _compute_missing_fields(flow)
        await self.session.commit()
        return await self.build_detail(flow)

    # ── Clearance 10-step chain & account disablement (TC-03 / TC-12) ──

    async def patch_clearance(
        self,
        item_id: UUID,
        payload: OffboardingClearancePatch,
        *,
        operator_id: UUID,
        operator_name: str,
    ) -> OffboardingFlowDetailResponse:
        cfg = await self.ensure_enabled()
        item = await self.repo.get_clearance_item_for_update(item_id)
        if item is None:
            raise NotFoundException("清退节点", str(item_id))
        flow = await self.repo.get_flow_for_update(item.flow_id)
        if flow is None:
            raise NotFoundException("离职流程", str(item.flow_id))
        if flow.status in {"closed", "archived", "withdrawn"}:
            raise AppException(status_code=409, message="流程已结束，不可修改清退记录")

        now = utc_now()

        if payload.action == "assign":
            assignee_open_id = payload.assignee_open_id
            assignee_name = payload.assignee_name
            assignee_user_id = payload.assignee_user_id
            if assignee_user_id is not None and (not assignee_open_id or not assignee_name):
                handles = await resolve_user_handles(self.session, user_ids=[assignee_user_id])
                if handles:
                    assignee_open_id = assignee_open_id or handles[0].feishu_open_id
                    assignee_name = assignee_name or handles[0].name
            item.assignee_user_id = assignee_user_id
            item.assignee_open_id = assignee_open_id
            item.assignee_name = assignee_name
            if payload.remark is not None:
                item.remark = payload.remark
            if item.status == "active":
                self._sync_main_from_clearance(flow, item)

        elif payload.action == "update_accounts":
            if not item.supports_account_disable:
                raise AppException(status_code=400, message="该清退节点不支持账号停用记录")
            records = [r.model_dump(mode="json") for r in (payload.account_disable_records or [])]
            item.account_disable_records = records
            if records:
                all_done = all(bool(r.get("disabled")) for r in records)
                item.account_disabled = all_done
                disabled_times = [r.get("disabled_at") for r in records if r.get("disabled") and r.get("disabled_at")]
                if disabled_times:
                    latest = max(datetime.fromisoformat(str(ts).replace("Z", "+00:00")) for ts in disabled_times)
                    item.account_disabled_at = latest
            if payload.remark is not None:
                item.remark = payload.remark

        elif payload.action == "reject_back":
            item.signed = False
            item.signed_at = None
            item.signer_user_id = None
            item.signer_name = None
            item.status = "active"
            item.entered_at = now
            item.deadline_at = compute_deadline(now, cfg.node_sla_hours)
            item.remark = payload.remark or item.remark
            # Reset subsequent items back to waiting
            all_items = await self.repo.list_clearance_items(flow.id)
            for other in all_items:
                if other.seq > item.seq:
                    other.status = "waiting"
                    other.signed = False
                    other.signed_at = None
            flow.status = "clearance_in_progress"
            self._sync_main_from_clearance(flow, item)

        elif payload.action == "sign":
            if item.seq > 1:
                prev = await self.repo.get_clearance_by_seq(flow.id, item.seq - 1)
                if prev is None or not prev.signed:
                    prev_name = prev.node_name if prev else f"第 {item.seq - 1} 节点"
                    raise AppException(
                        status_code=409,
                        message=f"请先完成第 {item.seq - 1} 节点「{prev_name}」签字",
                    )

            if item.supports_account_disable and cfg.require_all_accounts_disabled_before_sign:
                recs = list(item.account_disable_records or [])
                unfinished = [
                    str(r.get("system") or "")
                    for r in recs
                    if not r.get("disabled") and not str(r.get("remark") or "").strip()
                ]
                if unfinished:
                    raise AppException(
                        status_code=409,
                        message="以下系统尚未完成停用且未填写豁免备注：" + "、".join(unfinished),
                    )

            item.signed = True
            item.signed_at = now
            item.signer_user_id = operator_id
            item.signer_name = operator_name
            item.sign_method = payload.sign_method or "platform_confirm"
            item.attachment_object_key = payload.attachment_object_key or item.attachment_object_key
            item.remark = payload.remark if payload.remark is not None else item.remark
            item.status = "signed"

            next_item = await self.repo.get_clearance_by_seq(flow.id, item.seq + 1)
            if next_item is not None:
                next_item.status = "active"
                next_item.entered_at = now
                next_item.deadline_at = compute_deadline(now, cfg.node_sla_hours)
                flow.status = "clearance_in_progress"
                self._sync_main_from_clearance(flow, next_item)
            else:
                flow.status = "closing"
                flow.current_node_scope = "closing"
                flow.current_node_code = "closing"
                flow.current_node_name = "待人事行政部确认办结"
                flow.current_node_entered_at = now
                flow.current_node_deadline_at = compute_deadline(now, cfg.node_sla_hours)

        flow.updated_by = operator_id
        await self.session.commit()
        return await self.build_detail(flow)

    async def disable_erp_account(
        self,
        item_id: UUID,
        *,
        operator_id: UUID,
        operator_name: str,
    ) -> OffboardingFlowDetailResponse:
        await self.ensure_enabled()
        item = await self.repo.get_clearance_item_for_update(item_id)
        if item is None:
            raise NotFoundException("清退节点", str(item_id))
        if not item.supports_account_disable:
            raise AppException(status_code=400, message="仅网络管理员清退节点支持停用 ERP 账号")
        flow = await self.repo.get_flow_for_update(item.flow_id)
        if flow is None:
            raise NotFoundException("离职流程", str(item.flow_id))

        res = await disable_user_by_open_id(
            self.session,
            flow.applicant_open_id,
            operator_id=operator_id,
            reason=f"离职清退 {flow.flow_no}",
        )
        now = utc_now()
        records = [dict(r) for r in (item.account_disable_records or [])]
        erp_entry = next((r for r in records if str(r.get("system")) == "ERP"), None)
        note = (
            f"已停用并吊销 {res.revoked_sessions} 个会话"
            if res.found and not res.already_disabled
            else ("账号此前已停用" if res.already_disabled else "未找到绑定 ERP 账号")
        )
        if erp_entry is None:
            erp_entry = {"system": "ERP"}
            records.append(erp_entry)
        erp_entry["disabled"] = True
        erp_entry["disabled_at"] = now.isoformat()
        erp_entry["operator_name"] = operator_name
        erp_entry["auto_disabled"] = res.found
        erp_entry["remark"] = note

        item.account_disable_records = records
        item.account_disabled = all(bool(r.get("disabled")) for r in records)
        item.account_disabled_at = now
        await self.session.commit()
        return await self.build_detail(flow)

    # ── Close & Archive (TC-04 / TC-05 / TC-10) ──

    async def close_flow(
        self,
        flow_id: UUID,
        payload: OffboardingCloseRequest,
        *,
        operator_id: UUID,
    ) -> OffboardingFlowDetailResponse:
        cfg = await self.ensure_enabled()
        flow = await self.repo.get_flow_for_update(flow_id)
        if flow is None:
            raise NotFoundException("离职流程", str(flow_id))

        # Idempotent return if already closed with ledger record
        if flow.status in {"closed", "archived"} and flow.departure_record_id is not None:
            return await self.build_detail(flow)

        if payload.leave_date is not None:
            flow.leave_date = payload.leave_date

        # Validate all 10 clearance items signed
        clearance = await self.repo.list_clearance_items(flow.id)
        if len(clearance) < len(CLEARANCE_NODES) or not all(c.signed for c in clearance):
            unsigned = [c.node_name for c in clearance if not c.signed]
            msg = "尚有未签字清退节点：" + ("、".join(unsigned) if unsigned else "清退清单尚未初始化")
            raise AppException(status_code=409, message=msg)

        missing = _compute_missing_fields(flow)
        if missing:
            flow.missing_fields = missing
            await self.session.commit()
            raise AppException(
                status_code=409,
                message="以下办结必填信息缺失，请补录后再办结：" + "、".join(missing),
                detail={"missing_fields": missing},
            )

        now = utc_now()
        existing_dep = await self.repo.get_departure_by_flow_id(flow.id)
        if existing_dep is None:
            assert flow.hire_date is not None and flow.leave_date is not None
            dep = DepartureRecord(
                person_id=flow.employee_profile_id,
                source="offboarding_flow",
                offboarding_flow_id=flow.id,
                department_level1=flow.department_level1 or "",
                department_level2=flow.department_level2 or "",
                name=flow.name,
                gender=flow.gender or "",
                position=flow.position or "",
                hire_date=flow.hire_date,
                education=flow.education or "",
                age=int(flow.age or 0),
                position_level=flow.position_level or "",
                personnel_identity=flow.personnel_identity or "",
                leave_date=flow.leave_date,
                leave_category=flow.leave_category or "主动离职",
                leave_reason=flow.leave_reason or "个人原因",
                tenure_years=compute_tenure_years(flow.hire_date, flow.leave_date),
                group_classification=flow.group_classification or "",
                created_by=operator_id,
            )
            self.session.add(dep)
            await self.session.flush()
            flow.departure_record_id = dep.id
        else:
            flow.departure_record_id = existing_dep.id

        flow.status = "closed"
        flow.closed_at = now
        flow.missing_fields = []
        flow.next_owner_open_ids = []
        flow.next_owner_names = []
        flow.current_node_name = "已办结"
        flow.updated_by = operator_id

        await self._create_after_actions(flow, cfg)
        await self.session.commit()
        return await self.build_detail(flow)

    async def archive_flow(self, flow_id: UUID, *, operator_id: UUID) -> OffboardingFlowDetailResponse:
        await self.ensure_enabled()
        flow = await self.repo.get_flow_for_update(flow_id)
        if flow is None:
            raise NotFoundException("离职流程", str(flow_id))
        if flow.status != "closed":
            raise AppException(status_code=409, message="仅已办结流程允许归档")
        flow.status = "archived"
        flow.archived_at = utc_now()
        flow.updated_by = operator_id
        await self.session.commit()
        return await self.build_detail(flow)

    # ── Certificates (TC-06) ──

    async def generate_certificate(
        self,
        flow_id: UUID,
        payload: OffboardingCertificateGenerateRequest,
        *,
        operator_id: UUID,
    ) -> list[OffboardingCertificate]:
        cfg = await self.ensure_enabled()
        flow = await self.repo.get_flow_for_update(flow_id)
        if flow is None:
            raise NotFoundException("离职流程", str(flow_id))
        if flow.status not in {"closed", "archived"}:
            raise AppException(status_code=409, message="仅已办结或已归档流程允许生成离职证明")
        plain_id = _decrypt_id_card(flow.id_card_no_enc)
        if not plain_id:
            raise AppException(status_code=409, message="缺少身份证号，无法生成离职证明")
        if not flow.hire_date or not flow.leave_date:
            raise AppException(status_code=409, message="缺少入职日期或离职日期，无法生成离职证明")

        current = await self.repo.get_current_certificate(flow.id)
        reason = (payload.reason or "").strip()
        if current is not None and not reason:
            raise AppException(status_code=400, message="重开离职证明必须填写原因")

        now = utc_now()
        all_certs = await self.repo.list_certificates(flow.id)
        next_version = max((c.version for c in all_certs), default=0) + 1

        if current is not None:
            current.is_current = False
            current.voided_at = now
            current.voided_by = operator_id
            current.void_reason = reason
            await self.session.flush()

        cert_no = f"LZ-{flow.leave_date.year}-{flow.flow_no[-4:]}-V{next_version}"
        object_key = f"offboarding/certificates/{flow.flow_no}-v{next_version}.docx"
        file_name = f"离职证明-{flow.name}-v{next_version}.docx"

        docx_bytes = generate_offboarding_certificate_docx(
            certificate_no=cert_no,
            name=flow.name,
            gender=flow.gender or "",
            id_card_no=plain_id,
            hire_date=flow.hire_date,
            leave_date=flow.leave_date,
            template_name=cfg.certificate_template,
        )
        backend = save_certificate_bytes(object_key, docx_bytes)

        cert = OffboardingCertificate(
            flow_id=flow.id,
            version=next_version,
            certificate_no=cert_no,
            is_current=True,
            reason=reason or "首次生成",
            storage_backend=backend,
            object_key=object_key,
            file_name=file_name,
            generated_at=now,
            generated_by=operator_id,
        )
        self.session.add(cert)
        await self.session.commit()
        return await self.repo.list_certificates(flow.id)

    async def void_certificate(
        self,
        cert_id: UUID,
        payload: OffboardingCertificateVoidRequest,
        *,
        operator_id: UUID,
    ) -> OffboardingCertificate:
        await self.ensure_enabled()
        cert = await self.repo.get_certificate(cert_id)
        if cert is None:
            raise NotFoundException("离职证明", str(cert_id))
        cert.is_current = False
        cert.voided_at = utc_now()
        cert.voided_by = operator_id
        cert.void_reason = payload.reason.strip()
        await self.session.commit()
        return cert

    async def download_certificate(self, cert_id: UUID) -> tuple[str, bytes]:
        await self.ensure_enabled()
        cert = await self.repo.get_certificate(cert_id)
        if cert is None:
            raise NotFoundException("离职证明", str(cert_id))
        data = load_certificate_bytes(cert.object_key, cert.storage_backend)
        if data is None:
            raise NotFoundException("离职证明文件", cert.object_key)
        return cert.file_name, data

    # ── After actions (TC-05) ──

    async def update_after_action(
        self,
        action_id: UUID,
        payload: OffboardingAfterActionUpdate,
        *,
        operator_id: UUID,
    ) -> dict[str, Any]:
        await self.ensure_enabled()
        act = await self.repo.get_after_action(action_id)
        if act is None:
            raise NotFoundException("离职后待办", str(action_id))
        changes = payload.model_dump(exclude_unset=True)
        for k, v in changes.items():
            setattr(act, k, v)
        if payload.status == "done":
            act.completed_at = utc_now()
        act.updated_by = operator_id
        await self.session.commit()
        return {
            "id": act.id,
            "flow_id": act.flow_id,
            "action_type": act.action_type,
            "action_label": AFTER_ACTION_LABELS.get(act.action_type, act.action_type),
            "status": act.status,
            "due_date": act.due_date,
            "owner_user_id": act.owner_user_id,
            "owner_open_id": act.owner_open_id,
            "owner_name": act.owner_name,
            "completed_at": act.completed_at,
            "evidence_object_key": act.evidence_object_key,
            "remark": act.remark,
        }

    # ── Board (TC-02) ──

    async def get_board(self, *, department_level1: str | None = None) -> OffboardingBoardData:
        cfg = await self.ensure_enabled()
        now = utc_now()
        holidays, makeups = await self._calendar_for_now(now)
        all_in_progress = await self.repo.list_in_progress_flows()

        dept_totals: dict[str, int] = defaultdict(int)
        dept_stuck: dict[str, int] = defaultdict(int)
        approving = 0
        clearance = 0
        closing = 0
        stuck_all: list[OffboardingFlowSummaryResponse] = []

        for flow in all_in_progress:
            dept_name = flow.department_level1 or "未分配部门"
            dept_totals[dept_name] += 1
            summary = self._to_summary(flow, cfg=cfg, now=now, holidays=holidays, makeups=makeups)
            if summary.is_stuck:
                dept_stuck[dept_name] += 1
            if department_level1 and flow.department_level1 != department_level1:
                continue
            if flow.status == "approving":
                approving += 1
            elif flow.status in {"handover_pending", "clearance_in_progress"}:
                clearance += 1
            elif flow.status == "closing":
                closing += 1
            if summary.is_stuck:
                stuck_all.append(summary)

        by_dept = [
            OffboardingDepartmentStuckItem(
                department_level1=dept,
                in_progress_count=cnt,
                stuck_count=dept_stuck.get(dept, 0),
            )
            for dept, cnt in sorted(dept_totals.items(), key=lambda x: (-dept_stuck.get(x[0], 0), -x[1]))
        ]
        in_progress_filtered = approving + clearance + closing
        return OffboardingBoardData(
            stats=OffboardingBoardStats(
                in_progress_count=in_progress_filtered,
                stuck_count=len(stuck_all),
                approving_count=approving,
                clearance_count=clearance,
                closing_count=closing,
                threshold_workdays=cfg.stuck_threshold_workdays,
            ),
            by_department=by_dept,
            stuck_flows=sorted(stuck_all, key=lambda x: -x.stuck_workdays),
        )

    # ── Reminders (TC-02) ──

    async def _dispatch_card(
        self,
        *,
        flow: OffboardingFlow,
        node_scope: str,
        node_seq: int,
        round_no: int,
        alert_type: str,
        level: int,
        target_open_id: str,
        target_name: str | None,
        title: str,
        markdown: str,
        client: FeishuApprovalClient | None,
    ) -> OffboardingAlert:
        now = utc_now()
        status = "sent"
        err_msg: str | None = None
        if client is None:
            status = "failed"
            err_msg = "飞书客户端未配置"
        else:
            try:
                token = await client.get_token()
                content = build_simple_card_content(
                    title=title,
                    markdown=markdown,
                    header_template="red" if level >= 2 else "orange",
                )
                res = await send_feishu_message(
                    tenant_access_token=token,
                    receive_id=target_open_id,
                    msg_type="interactive",
                    content=content,
                )
                if not res.ok:
                    status = "failed"
                    err_msg = res.error_message or "飞书 IM 发送失败"
            except Exception as exc:
                status = "failed"
                err_msg = str(exc)

        alert = OffboardingAlert(
            flow_id=flow.id,
            node_scope=node_scope,
            node_seq=node_seq,
            round=round_no,
            alert_type=alert_type,
            level=level,
            target_open_id=target_open_id,
            target_name=target_name,
            channel="feishu_card",
            status=status,
            error_message=err_msg,
            sent_at=now,
            payload={"title": title, "markdown": markdown},
        )
        self.session.add(alert)
        await self.session.flush()
        return alert

    async def run_overdue_reminders(self) -> dict[str, int]:
        cfg = await self.get_config()
        if not cfg.enabled:
            return {"sent": 0, "failed": 0, "skipped": 0}
        now = utc_now()
        holidays, makeups = await self._calendar_for_now(now)
        flows = await self.repo.list_in_progress_flows()

        client: FeishuApprovalClient | None = None
        try:
            client = await FeishuApprovalClient.from_session(self.session)
        except Exception:
            logger.warning("Feishu client unavailable for reminders", extra={"biz_module": "hr"})

        sent = 0
        failed = 0
        skipped = 0
        for flow in flows:
            if (flow.sla_paused_reason or "").strip():
                skipped += 1
                continue
            stuck, workdays = is_node_stuck(
                flow.current_node_entered_at,
                now=now,
                threshold_workdays=cfg.stuck_threshold_workdays,
                holidays=holidays,
                makeups=makeups,
                sla_paused_reason=flow.sla_paused_reason,
            )
            overdue = bool(flow.current_node_deadline_at and now > flow.current_node_deadline_at)
            if not overdue and not stuck:
                continue

            level = 2 if stuck else 1
            alert_type = "stuck_escalate" if stuck else "sla_overdue"
            owners = list(flow.next_owner_open_ids or [])
            owner_names = list(flow.next_owner_names or [])
            targets: list[tuple[str, str | None]] = []
            for idx, oid in enumerate(owners):
                if oid:
                    nm = owner_names[idx] if idx < len(owner_names) else None
                    targets.append((oid, nm))
            if not targets and cfg.alert_target_fallback_open_id:
                targets.append((cfg.alert_target_fallback_open_id, "HR兜底"))

            if level == 2:
                snap = flow.org_snapshot or {}
                for idx, lid in enumerate(snap.get("leader_open_ids") or []):
                    if lid and all(t[0] != lid for t in targets):
                        lnames = snap.get("leader_names") or []
                        targets.append((str(lid), str(lnames[idx]) if idx < len(lnames) else None))
                if cfg.alert_target_fallback_open_id and all(
                    t[0] != cfg.alert_target_fallback_open_id for t in targets
                ):
                    targets.append((cfg.alert_target_fallback_open_id, "HR兜底"))

            node_scope = flow.current_node_scope or "approval"
            title = f"离职流程{'卡点升级' if level == 2 else '超时'}提醒：{flow.name}"
            md = (
                f"**流程编号**：{flow.flow_no}\n"
                f"**当前节点**：{flow.current_node_name or '-'}\n"
                f"**停留工作日**：{workdays} 天"
            )
            for oid, nm in targets:
                exists = await self.repo.has_alert(
                    flow_id=flow.id,
                    node_scope=node_scope,
                    node_seq=0,
                    round_no=flow.current_round,
                    alert_type=alert_type,
                    level=level,
                    target_open_id=oid,
                )
                if exists:
                    skipped += 1
                    continue
                alert = await self._dispatch_card(
                    flow=flow,
                    node_scope=node_scope,
                    node_seq=0,
                    round_no=flow.current_round,
                    alert_type=alert_type,
                    level=level,
                    target_open_id=oid,
                    target_name=nm,
                    title=title,
                    markdown=md,
                    client=client,
                )
                if alert.status == "sent":
                    sent += 1
                else:
                    failed += 1
        await self.session.commit()
        return {"sent": sent, "failed": failed, "skipped": skipped}

    async def manual_remind(self, payload: OffboardingRemindRequest) -> tuple[int, int, list[OffboardingAlert]]:
        cfg = await self.ensure_enabled()
        flow = await self.repo.get_flow(payload.flow_id)
        if flow is None:
            raise NotFoundException("离职流程", str(payload.flow_id))

        client: FeishuApprovalClient | None = None
        try:
            client = await FeishuApprovalClient.from_session(self.session)
        except Exception:
            logger.warning("Feishu client unavailable for manual remind", extra={"biz_module": "hr"})

        targets: list[tuple[str, str | None]] = []
        owners = list(flow.next_owner_open_ids or [])
        names = list(flow.next_owner_names or [])
        for idx, oid in enumerate(owners):
            if oid:
                targets.append((oid, names[idx] if idx < len(names) else None))
        if payload.include_leader:
            snap = flow.org_snapshot or {}
            for idx, lid in enumerate(snap.get("leader_open_ids") or []):
                if lid and all(t[0] != lid for t in targets):
                    lnames = snap.get("leader_names") or []
                    targets.append((str(lid), str(lnames[idx]) if idx < len(lnames) else None))
        if not targets and cfg.alert_target_fallback_open_id:
            targets.append((cfg.alert_target_fallback_open_id, "HR兜底"))

        alerts: list[OffboardingAlert] = []
        sent = 0
        failed = 0
        md = payload.message or f"请尽快处理 {flow.name} 的离职流程节点：{flow.current_node_name or '-'}"
        for oid, nm in targets:
            alert = await self._dispatch_card(
                flow=flow,
                node_scope=flow.current_node_scope or "approval",
                node_seq=0,
                round_no=flow.current_round,
                alert_type="manual_remind",
                level=2 if payload.include_leader else 1,
                target_open_id=oid,
                target_name=nm,
                title=f"离职流程催办：{flow.name}",
                markdown=md,
                client=client,
            )
            alerts.append(alert)
            if alert.status == "sent":
                sent += 1
            else:
                failed += 1
        await self.session.commit()
        return sent, failed, alerts

    # ── Reconciliation (TC-09) ──

    async def run_reconciliation(self, *, days: int = 30) -> dict[str, Any]:
        cfg = await self.get_config()
        if not cfg.enabled or not cfg.approval_code:
            return {"skipped": True, "reason": "disabled_or_missing_approval_code", "anomalies": 0}
        client = await FeishuApprovalClient.from_session(self.session)
        now = utc_now()
        codes = await client.list_instance_codes(cfg.approval_code, now - timedelta(days=days), now)
        anomalies = 0
        for code in codes:
            existing = await self.repo.get_by_instance_code(code)
            if existing is not None:
                continue
            inst = await client.get_instance(code)
            form = extract_form_fields(inst.form_raw)
            await self.repo.upsert_pending_reconciliation(
                feishu_instance_code=code,
                anomaly_type="missing_in_platform",
                feishu_approval_code=inst.approval_code or cfg.approval_code,
                applicant_name=str(form.get("name") or "") or None,
                applicant_open_id=inst.user_open_id or None,
                department_name=str(form.get("department_level1") or "") or None,
                leave_category=str(form.get("leave_category") or "") or None,
                feishu_status=inst.status,
                feishu_approved_at=inst.end_time,
                detail_summary=f"飞书审批实例 {code} 状态为 {inst.status}，平台无对应流程记录",
            )
            anomalies += 1
        await self.session.commit()
        return {"skipped": False, "checked": len(codes), "anomalies": anomalies}

    async def list_reconciliation(
        self,
        *,
        status: str | None = None,
        anomaly_type: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[OffboardingReconciliationItem], int]:
        await self.ensure_enabled()
        return await self.repo.list_reconciliation_items(
            status=status,
            anomaly_type=anomaly_type,
            page=page,
            page_size=page_size,
        )

    async def backfill_reconciliation_item(
        self,
        item_id: UUID,
        payload: OffboardingReconciliationBackfillRequest,
        *,
        operator_id: UUID,
    ) -> OffboardingReconciliationItem:
        cfg = await self.ensure_enabled()
        item = await self.repo.get_reconciliation_item(item_id)
        if item is None:
            raise NotFoundException("对账异常项", str(item_id))
        if item.status == "resolved":
            return item

        now = utc_now()
        flow = await self.repo.get_by_instance_code(item.feishu_instance_code)
        if flow is None:
            flow = OffboardingFlow(
                flow_no=await self.repo.generate_flow_no(now),
                source="reconciliation_backfill",
                feishu_instance_code=item.feishu_instance_code,
                feishu_approval_code=item.feishu_approval_code,
                applicant_open_id=item.applicant_open_id or "",
                name=payload.name or item.applicant_name or "",
                gender=payload.gender,
                department_level1=payload.department_level1 or item.department_name,
                department_level2=payload.department_level2 or "",
                position=payload.position,
                position_level=payload.position_level,
                personnel_identity=payload.personnel_identity,
                group_classification=payload.group_classification,
                education=payload.education,
                age=payload.age,
                hire_date=payload.hire_date,
                leave_date=payload.leave_date,
                leave_category=payload.leave_category or item.leave_category or "主动离职",
                leave_reason=payload.leave_reason or "对账补建",
                id_card_no_enc=encrypt_secret(payload.id_card_no.strip()) if payload.id_card_no else None,
                status="closed",
                raw_status=item.feishu_status,
                closed_at=now,
                current_node_name="已补建办结",
                created_by=operator_id,
            )
            await self._prefill_person_fields(
                flow,
                open_id=item.applicant_open_id,
                name_hint=flow.name or None,
                freeze_org_snapshot=True,
            )
            self.session.add(flow)
            await self.session.flush()

        dep = await self.repo.get_departure_by_flow_id(flow.id)
        if dep is None:
            hire_d = flow.hire_date or date.today()
            leave_d = flow.leave_date or date.today()
            if leave_d < hire_d:
                raise AppException(status_code=422, message="离职日期不能早于入职日期")
            dep = DepartureRecord(
                person_id=flow.employee_profile_id,
                source="reconciliation_backfill",
                offboarding_flow_id=flow.id,
                department_level1=flow.department_level1 or "未知部门",
                department_level2=flow.department_level2 or "",
                name=flow.name or "未知姓名",
                gender=flow.gender or "男",
                position=flow.position or "待补",
                hire_date=hire_d,
                education=flow.education or "本科",
                age=int(flow.age or 30),
                position_level=flow.position_level or "员工级",
                personnel_identity=flow.personnel_identity or "正式工",
                leave_date=leave_d,
                leave_category=flow.leave_category or "主动离职",
                leave_reason=flow.leave_reason or "对账补建",
                tenure_years=compute_tenure_years(hire_d, leave_d),
                group_classification=flow.group_classification or "职能管理",
                created_by=operator_id,
            )
            self.session.add(dep)
            await self.session.flush()

        flow.departure_record_id = dep.id
        await self._create_after_actions(flow, cfg)

        item.status = "resolved"
        item.flow_id = flow.id
        item.departure_record_id = dep.id
        item.resolved_at = now
        item.resolved_by = operator_id
        item.resolution_note = payload.resolution_note or "已一键补建离职流程与台账"
        await self.session.commit()
        return item

    async def ignore_reconciliation_item(
        self,
        item_id: UUID,
        payload: OffboardingReconciliationIgnoreRequest,
        *,
        operator_id: UUID,
    ) -> OffboardingReconciliationItem:
        await self.ensure_enabled()
        item = await self.repo.get_reconciliation_item(item_id)
        if item is None:
            raise NotFoundException("对账异常项", str(item_id))
        item.status = "ignored"
        item.resolved_at = utc_now()
        item.resolved_by = operator_id
        item.resolution_note = payload.resolution_note.strip()
        await self.session.commit()
        return item

    # ── Todos (L7) ──

    async def list_my_todos(self, current_open_id: str | None) -> OffboardingTodoGroupData:
        await self.ensure_enabled()
        if not current_open_id:
            return OffboardingTodoGroupData()
        now = utc_now()
        today = to_shanghai_date(now)
        approvals, clearances, afters = await self.repo.list_todos_for_open_id(current_open_id)

        approval_items = [
            OffboardingTodoItem(
                kind="approval",
                flow_id=f.id,
                flow_no=f.flow_no,
                employee_name=f.name,
                department_level1=f.department_level1,
                node_code=n.node_code,
                node_name=n.node_name,
                due_at=n.deadline_at.isoformat() if n.deadline_at else None,
                is_overdue=bool(n.deadline_at and now > n.deadline_at),
                target_id=n.id,
            )
            for f, n in approvals
        ]
        clearance_items = [
            OffboardingTodoItem(
                kind="clearance",
                flow_id=f.id,
                flow_no=f.flow_no,
                employee_name=f.name,
                department_level1=f.department_level1,
                node_code=c.node_code,
                node_name=c.node_name,
                due_at=c.deadline_at.isoformat() if c.deadline_at else None,
                is_overdue=bool(c.deadline_at and now > c.deadline_at),
                target_id=c.id,
            )
            for f, c in clearances
        ]
        after_items = [
            OffboardingTodoItem(
                kind="after_action",
                flow_id=f.id,
                flow_no=f.flow_no,
                employee_name=f.name,
                department_level1=f.department_level1,
                node_code=a.action_type,
                node_name=AFTER_ACTION_LABELS.get(a.action_type, a.action_type),
                due_at=a.due_date.isoformat() if a.due_date else None,
                is_overdue=bool(a.due_date and today > a.due_date),
                target_id=a.id,
            )
            for f, a in afters
        ]
        total = len(approval_items) + len(clearance_items) + len(after_items)
        return OffboardingTodoGroupData(
            approval=approval_items,
            clearance=clearance_items,
            after_action=after_items,
            total=total,
        )

    # ── Health check ──

    async def feishu_health(self) -> OffboardingFeishuHealthData:
        cfg = await self.get_config()
        if not cfg.enabled:
            return OffboardingFeishuHealthData(
                enabled=False,
                ok=False,
                approval_code=cfg.approval_code,
                feishu_apply_url=cfg.feishu_apply_url,
                error="离职流程功能未开启",
            )
        try:
            client = await FeishuApprovalClient.from_session(self.session)
            health = await client.health_check(cfg.approval_code)
            return OffboardingFeishuHealthData(
                enabled=True,
                ok=health.ok,
                credential_source=health.credential_source,
                approval_code=health.approval_code,
                approval_name=health.approval_name,
                feishu_apply_url=cfg.feishu_apply_url,
                error=health.error,
            )
        except Exception as exc:
            return OffboardingFeishuHealthData(
                enabled=True,
                ok=False,
                approval_code=cfg.approval_code,
                feishu_apply_url=cfg.feishu_apply_url,
                error=str(exc),
            )
