"""离职流程业务服务：状态镜像、清退串行、办结回写、证明版本、看板与待办。"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException, NotFoundException
from app.core.secrets import decrypt_secret, encrypt_secret, mask_secret
from app.modules.hr.departure_domain import compute_tenure_years
from app.modules.hr.feishu.approval import ApprovalInstance
from app.modules.hr.feishu.approval_mapper import approval_node_sort_key, resolve_approval_node_code
from app.modules.hr.models import (
    DepartureRecord,
    EmployeeProfile,
    OffboardingAfterAction,
    OffboardingAlert,
    OffboardingCertificate,
    OffboardingClearanceItem,
    OffboardingFlow,
    OffboardingFlowNode,
)
from app.modules.hr.offboarding_certificate_generator import generate_offboarding_certificate
from app.modules.hr.offboarding_domain import (
    ACTIVE_LEAVE_CATEGORIES,
    AFTER_ACTION_LABELS,
    AFTER_ACTIONS,
    CLEARANCE_NODES,
    DEFAULT_ACCOUNT_SYSTEMS,
    DEFAULT_NODE_SLA_HOURS,
    DEFAULT_STUCK_WORKDAYS,
    FEISHU_STATUS_TO_FLOW_STATUS,
    FLOW_STATUS_LABELS,
    GM_APPLICABLE_POSITION_LEVELS,
    TERMINAL_FLOW_STATUSES,
    can_transition,
    count_business_days,
    deadline_at,
    elapsed_hours,
)
from app.modules.hr.offboarding_repository import OffboardingRepository
from app.modules.hr.offboarding_schemas import (
    OffboardingAfterActionResponse,
    OffboardingBoard,
    OffboardingBoardDepartment,
    OffboardingCertificateResponse,
    OffboardingClearanceResponse,
    OffboardingFlowDetail,
    OffboardingFlowSummary,
    OffboardingNodeResponse,
    OffboardingPersonInfoUpdate,
    OffboardingTodoGroup,
)
from app.modules.hr.people_domain import department_levels_from, gender_label

logger = logging.getLogger(__name__)

MODULE = "hr"
_SETTING_PREFIX = "offboarding"

#: HR 与档案都没有来源、必须由 HR 补录的台账必填项
_MANUAL_FIELDS: tuple[tuple[str, str], ...] = (
    ("position_level", "岗位层级"),
    ("personnel_identity", "人员身份"),
    ("group_classification", "集团月报表人员分类"),
)


@dataclass(frozen=True)
class OffboardingConfig:
    enabled: bool = True
    approval_code: str = ""
    node_mapping: dict[str, str] | None = None
    sla_hours: int = DEFAULT_NODE_SLA_HOURS
    stuck_workdays: int = DEFAULT_STUCK_WORKDAYS
    holidays: frozenset[date] = frozenset()
    fallback_open_id: str = ""
    certificate_template: str = "offboarding_certificate.docx"


async def _setting(key: str, default: str) -> str:
    from app.shared.config_reader import get_module_setting

    return await get_module_setting(MODULE, f"{_SETTING_PREFIX}.{key}", default)


async def load_offboarding_config() -> OffboardingConfig:
    enabled = (await _setting("enabled", "true")).lower() in ("true", "1", "yes")
    approval_code = await _setting("approval_code", "")
    mapping_raw = await _setting("node_mapping", "")
    mapping: dict[str, str] = {}
    if mapping_raw:
        try:
            parsed = json.loads(mapping_raw)
            if isinstance(parsed, dict):
                mapping = {str(k): str(v) for k, v in parsed.items()}
        except json.JSONDecodeError:
            logger.warning("hr.offboarding.node_mapping 不是合法 JSON，已忽略", extra={"biz_module": "hr"})
    try:
        sla_hours = int(await _setting("node_sla_hours", str(DEFAULT_NODE_SLA_HOURS)))
    except ValueError:
        sla_hours = DEFAULT_NODE_SLA_HOURS
    try:
        stuck_workdays = int(await _setting("stuck_threshold_workdays", str(DEFAULT_STUCK_WORKDAYS)))
    except ValueError:
        stuck_workdays = DEFAULT_STUCK_WORKDAYS
    holidays_raw = await _setting("workday_holidays", "")
    holidays: set[date] = set()
    if holidays_raw:
        try:
            parsed_holidays = json.loads(holidays_raw)
            if isinstance(parsed_holidays, list):
                for item in parsed_holidays:
                    value = date.fromisoformat(str(item))
                    holidays.add(value)
        except (json.JSONDecodeError, ValueError):
            logger.warning("hr.offboarding.workday_holidays 格式非法，已忽略", extra={"biz_module": "hr"})
    return OffboardingConfig(
        enabled=enabled,
        approval_code=approval_code,
        node_mapping=mapping,
        sla_hours=max(1, sla_hours),
        stuck_workdays=max(1, stuck_workdays),
        holidays=frozenset(holidays),
        fallback_open_id=await _setting("alert_target_fallback_open_id", ""),
        certificate_template=await _setting("certificate_template", "offboarding_certificate.docx"),
    )


def _now() -> datetime:
    return datetime.now(UTC)


def _status_label(status: str) -> str:
    return FLOW_STATUS_LABELS.get(status, status)


def _as_float(value: Decimal | None) -> float | None:
    return float(value) if value is not None else None


def _display(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value.strip()
    return str(value)


def _to_date(value: Any) -> date | None:
    """飞书日期控件是 RFC3339 字符串。"""
    text = _display(value)
    if not text:
        return None
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00")).date()
    except ValueError:
        try:
            return date.fromisoformat(text[:10])
        except ValueError:
            return None


def _profile_snapshot(profile: EmployeeProfile) -> dict[str, Any]:
    level1, level2 = department_levels_from(profile.department_path, profile.department_names)
    position = profile.job_title_name.strip()
    if not position:
        for item in profile.positions or []:
            name = item.get("name") if isinstance(item, dict) else None
            if isinstance(name, str) and name.strip():
                position = name.strip()
                break
    return {
        "name": profile.name,
        "gender": gender_label(profile.gender),
        "position": position,
        "department_level1": level1,
        "department_level2": level2,
        "hire_date": profile.hire_date,
        "education": profile.education or None,
        "age": profile.age,
        "profile_id": profile.id,
    }


class OffboardingService:
    def __init__(self, session: AsyncSession, config: OffboardingConfig | None = None) -> None:
        self.repo = OffboardingRepository(session)
        self.session = session
        self._config = config

    @property
    def config(self) -> OffboardingConfig:
        return self._config or OffboardingConfig()

    async def load_config(self) -> OffboardingConfig:
        if self._config is None:
            self._config = await load_offboarding_config()
        return self._config

    # ── 同步 ────────────────────────────────────────────────────────

    async def sync_instance(self, instance: ApprovalInstance, *, source: str = "feishu_sync") -> OffboardingFlow:
        """把一个飞书实例镜像进平台（幂等）。"""
        config = await self.load_config()
        flow = await self.repo.get_flow_by_instance(instance.instance_code)
        profile = await self.repo.find_profile_by_open_id(instance.open_id) if instance.open_id else None
        snapshot = _profile_snapshot(profile) if profile else {}

        if flow is None:
            flow = OffboardingFlow(
                flow_no=await self.repo.next_flow_no(instance.start_time.year if instance.start_time else _now().year),
                flow_type="approval",
                source=source,
                feishu_instance_code=instance.instance_code,
                feishu_approval_code=instance.approval_code or config.approval_code or None,
                employee_profile_id=snapshot.get("profile_id"),
                name=_display(snapshot.get("name")) or _display(instance.form_value("姓名", "离职人")) or "未匹配",
                gender=_display(snapshot.get("gender")) or "男",
                position=_display(snapshot.get("position")) or "未匹配",
                department_level1=_display(snapshot.get("department_level1")) or "未匹配",
                department_level2=_display(snapshot.get("department_level2")),
                hire_date=snapshot.get("hire_date") or _to_date(instance.form_value("入职日期")) or date.today(),
                education=snapshot.get("education"),
                age=snapshot.get("age"),
                leave_category=_display(instance.form_value("离职类别", "离职类型")) or "主动离职",
                leave_reason=_display(instance.form_value("离职原因", "原因"))[:255],
                expect_leave_date=_to_date(instance.form_value("预计离职日期", "离职日期")),
                status="approving",
                raw_status=instance.status,
            )
            await self.repo.create_flow(flow)
            logger.info(
                "离职流程已创建",
                extra={"biz_module": "hr", "flow_no": flow.flow_no, "instance_code": instance.instance_code},
            )

        # 人员/组织快照：仅在提交时冻结一次（TC-11）
        await self._apply_org_snapshot(flow, profile)

        target_status = FEISHU_STATUS_TO_FLOW_STATUS.get(instance.status, "approving")
        await self._apply_status(flow, target_status)
        await self._sync_nodes(flow, instance)
        if target_status in ("handover_pending", "clearance_in_progress", "closing", "closed"):
            await self._ensure_clearance(flow)

        flow.raw_status = instance.status
        flow.last_synced_at = _now()
        flow.sync_error = None
        await self.repo.save(flow)
        return flow

    async def _apply_org_snapshot(self, flow: OffboardingFlow, profile: EmployeeProfile | None) -> None:
        if flow.org_snapshot:
            return
        leaders: list[str] = []
        if flow.department_level1:
            leaders = await self.repo.department_leaders(flow.department_level1)
        flow.org_snapshot = {
            "department_path": profile.department_path if profile else "",
            "department_names": profile.department_names if profile else {},
            "leader_open_ids": leaders,
            "captured_at": _now().isoformat(),
        }

    async def _apply_status(self, flow: OffboardingFlow, target: str) -> None:
        if flow.status in TERMINAL_FLOW_STATUSES:
            return
        if flow.status == target:
            return
        if not can_transition(flow.status, target):
            flow.sync_error = f"状态回退异常：{flow.status} → {target}（请人工核对）"
            logger.warning(
                "离职流程状态回退异常",
                extra={"biz_module": "hr", "flow_no": flow.flow_no, "from": flow.status, "to": target},
            )
            return
        # 清退进行中/待办结不被飞书 APPROVED 覆盖回待交接
        if target == "handover_pending" and flow.status in ("clearance_in_progress", "closing"):
            return
        flow.status = target

    async def _sync_nodes(self, flow: OffboardingFlow, instance: ApprovalInstance) -> None:
        config = await self.load_config()
        nodes = await self.repo.list_nodes(flow.id)
        max_round = max((node.round for node in nodes), default=1)
        round_no = max_round
        rejected = [item for item in instance.timeline if item.action_type == "REJECT"]
        if rejected and instance.status in ("PENDING", "APPROVED") and nodes:
            last_round_nodes = [node for node in nodes if node.round == max_round]
            if last_round_nodes and all(
                node.status in ("rejected", "approved", "skipped") for node in last_round_nodes
            ):
                round_no = max_round + 1

        grouped: dict[str, list[Any]] = {}
        for task in instance.tasks:
            key = task.node_name or task.custom_node_id or task.node_id
            grouped.setdefault(key, []).append(task)

        for node_name, tasks in grouped.items():
            code = resolve_approval_node_code(node_name, tasks[0].custom_node_id, config.node_mapping)
            node = await self.repo.get_node(flow.id, code, round_no)
            if node is None:
                node = OffboardingFlowNode(
                    flow_id=flow.id,
                    seq=approval_node_sort_key(code),
                    node_code=code,
                    node_name=node_name or code,
                    node_type="start" if code == "apply" else "approval",
                    round=round_no,
                )
            pending = [task for task in tasks if task.status == "PENDING"]
            done = [task for task in tasks if task.status in ("APPROVED", "DONE")]
            rejected_tasks = [task for task in tasks if task.status == "REJECTED"]
            if pending:
                node.status = "active"
            elif rejected_tasks:
                node.status = "rejected"
            elif done:
                node.status = "approved"
            else:
                node.status = "pending"

            representative = (pending or rejected_tasks or done or tasks)[0]
            node.feishu_node_id = representative.node_id or None
            node.feishu_task_id = representative.task_id or None
            node.owner_open_id = representative.open_id or None
            starts = [task.start_time for task in tasks if task.start_time]
            ends = [task.end_time for task in tasks if task.end_time]
            node.entered_at = min(starts) if starts else None
            node.finished_at = max(ends) if ends and not pending else None
            if node.entered_at:
                node.deadline_at = deadline_at(node.entered_at, config.sla_hours)
                end = node.finished_at or _now()
                node.elapsed_hours = elapsed_hours(node.entered_at, end)
                node.is_overdue = node.finished_at is None and end > node.deadline_at
            await self.repo.save(node)

        # 总经理节点：主管级以下自动跳过（TC 中"其他层级自动跳过"）
        if flow.position_level and flow.position_level not in GM_APPLICABLE_POSITION_LEVELS:
            gm_node = await self.repo.get_node(flow.id, "gm", round_no)
            if gm_node is not None and gm_node.status == "pending":
                gm_node.status = "skipped"
                await self.repo.save(gm_node)

        await self._refresh_current_node(flow, round_no)

    async def _refresh_current_node(self, flow: OffboardingFlow, round_no: int) -> None:
        nodes = [node for node in await self.repo.list_nodes(flow.id) if node.round == round_no]
        active = sorted([node for node in nodes if node.status == "active"], key=lambda item: item.seq)
        if active:
            head = active[0]
            flow.current_node_code = head.node_code
            flow.current_node_name = head.node_name
            flow.current_node_entered_at = head.entered_at
            flow.current_node_deadline_at = head.deadline_at
            flow.next_owner_open_ids = [node.owner_open_id for node in active if node.owner_open_id]
            names = [node.owner_name for node in active if node.owner_name]
            if not names and flow.next_owner_open_ids:
                profiles = await self.repo.profiles_by_open_ids(flow.next_owner_open_ids)
                names = [profiles[oid].name for oid in flow.next_owner_open_ids if oid in profiles]
            flow.next_owner_names = names
            return
        if flow.status in ("handover_pending", "clearance_in_progress", "closing", "closed", "archived"):
            flow.current_node_code = None
            flow.current_node_name = _status_label(flow.status)
            flow.current_node_entered_at = None
            flow.current_node_deadline_at = None
            flow.next_owner_names = []
            flow.next_owner_open_ids = []

    # ── 清退 ────────────────────────────────────────────────────────

    async def _ensure_clearance(self, flow: OffboardingFlow) -> list[OffboardingClearanceItem]:
        items = await self.repo.list_clearance(flow.id)
        if items:
            return items
        created: list[OffboardingClearanceItem] = []
        for index, (code, label) in enumerate(CLEARANCE_NODES, start=1):
            item = OffboardingClearanceItem(
                flow_id=flow.id,
                seq=index,
                node_code=code,
                node_name=label,
                status="active" if index == 1 else "waiting",
                related_systems=list(DEFAULT_ACCOUNT_SYSTEMS),
            )
            await self.repo.save(item)
            created.append(item)
        logger.info(
            "离职清退节点已生成",
            extra={"biz_module": "hr", "flow_no": flow.flow_no, "count": len(created)},
        )
        return created

    async def update_clearance(
        self,
        item_id: UUID,
        *,
        action: str,
        signer_name: str | None,
        sign_method: str | None,
        account_disabled_at: datetime | None,
        related_systems: list[str] | None,
        remark: str | None,
        user_id: UUID | None,
    ) -> tuple[OffboardingClearanceItem, OffboardingFlow]:
        item = await self.repo.get_clearance(item_id)
        if item is None:
            raise NotFoundException("清退节点", str(item_id))
        flow = await self.repo.get_flow(item.flow_id)
        if flow is None:
            raise NotFoundException("离职流程", str(item.flow_id))
        if flow.status in ("withdrawn", "archived"):
            raise AppException(status_code=409, message="流程已结束，不能办理清退")

        if action in ("sign", "return"):
            previous = await self.repo.get_clearance_by_seq(flow.id, item.seq - 1) if item.seq > 1 else None
            if previous is not None and not previous.signed:
                raise AppException(
                    status_code=409,
                    message=f"请先完成第 {previous.seq} 节点「{previous.node_name}」",
                    detail={"blocking_seq": previous.seq, "blocking_node": previous.node_name},
                )
            if action == "sign":
                if item.signed:
                    return item, flow
                item.signed = True
                item.status = "done"
                item.signed_at = _now()
                item.signer_name = signer_name or item.assignee_name
                item.sign_method = sign_method or "online"
                nxt = await self.repo.get_clearance_by_seq(flow.id, item.seq + 1)
                if nxt is not None and nxt.status == "waiting":
                    nxt.status = "active"
                    await self.repo.save(nxt)
                if flow.status in ("handover_pending", "clearance_in_progress"):
                    flow.status = "clearance_in_progress"
            else:
                if item.signed:
                    raise AppException(status_code=409, message="节点已签字，不能退回")
                item.status = "returned"
                item.remark = remark or item.remark
        elif action in ("disable_account", "enable_account"):
            item.account_disabled = action == "disable_account"
            item.account_disabled_at = (account_disabled_at or _now()) if item.account_disabled else None
            if related_systems is not None:
                item.related_systems = related_systems
        else:
            raise AppException(status_code=422, message=f"不支持的操作：{action}")

        if remark is not None:
            item.remark = remark
        if user_id is not None:
            item.updated_by = user_id
        await self.repo.save(item)

        items = await self.repo.list_clearance(flow.id)
        if (
            items
            and all(entry.signed for entry in items)
            and flow.status in ("handover_pending", "clearance_in_progress")
        ):
            flow.status = "closing"
            flow.current_node_name = _status_label("closing")
            flow.current_node_entered_at = _now()
        await self.repo.save(flow)
        return item, flow

    # ── 人员信息补录与办结 ───────────────────────────────────────────

    async def update_person_info(
        self,
        flow_id: UUID,
        payload: OffboardingPersonInfoUpdate,
        *,
        user_id: UUID | None,
    ) -> OffboardingFlow:
        flow = await self._get_flow(flow_id)
        if flow.status in ("closed", "archived"):
            raise AppException(status_code=409, message="流程已办结，不能再修改人员信息")
        data = payload.model_dump(exclude_unset=True, exclude_none=True)
        id_card = data.pop("id_card_no", None)
        for field_name, value in data.items():
            setattr(flow, field_name, value)
        if id_card:
            flow.id_card_no_enc = encrypt_secret(str(id_card))
        flow.missing_fields = self._missing_fields(flow, await self.repo.list_clearance(flow.id))
        if user_id is not None:
            flow.updated_by = user_id
        await self.repo.save(flow)
        return flow

    def _missing_fields(self, flow: OffboardingFlow, clearance: list[OffboardingClearanceItem]) -> list[str]:
        missing: list[str] = []
        if not flow.leave_date:
            missing.append("leave_date")
        if not flow.id_card_no_enc:
            missing.append("id_card_no")
        if not flow.education:
            missing.append("education")
        if flow.age is None:
            missing.append("age")
        for field_name, label in _MANUAL_FIELDS:
            if not getattr(flow, field_name):
                missing.append(field_name)
        if flow.leave_category not in ACTIVE_LEAVE_CATEGORIES:
            missing.append("leave_category")
        if not clearance or not all(item.signed for item in clearance):
            missing.append("clearance")
        return missing

    async def close_flow(self, flow_id: UUID, *, user_id: UUID | None) -> OffboardingFlow:
        """办结：单事务写台账 + 4 项待办，幂等。"""
        flow = await self._get_flow(flow_id, for_update=True)
        if flow.status == "closed" and flow.departure_record_id:
            return flow
        if flow.status == "archived":
            raise AppException(status_code=409, message="流程已归档")
        clearance = await self.repo.list_clearance(flow.id)
        missing = self._missing_fields(flow, clearance)
        if missing:
            flow.missing_fields = missing
            await self.repo.save(flow)
            raise AppException(
                status_code=409,
                message="办结前请先补齐缺失信息",
                detail={"missing_fields": missing},
            )
        if flow.status not in ("closing", "clearance_in_progress"):
            raise AppException(status_code=409, message="清退尚未完成，不能办结")

        assert flow.leave_date is not None  # 已由缺失字段守卫保证
        record = DepartureRecord(
            person_id=flow.employee_profile_id,
            department_level1=flow.department_level1,
            department_level2=flow.department_level2,
            name=flow.name,
            gender=flow.gender,
            position=flow.position,
            hire_date=flow.hire_date,
            education=flow.education or "",
            age=flow.age or 0,
            position_level=flow.position_level or "",
            personnel_identity=flow.personnel_identity or "",
            leave_date=flow.leave_date,
            leave_category=flow.leave_category,
            leave_reason=flow.leave_reason or "主动离职",
            tenure_years=compute_tenure_years(flow.hire_date, flow.leave_date),
            group_classification=flow.group_classification or "",
        )
        self.session.add(record)
        await self.session.flush()

        flow.departure_record_id = record.id
        flow.status = "closed"
        flow.closed_at = _now()
        flow.current_node_name = _status_label("closed")
        flow.missing_fields = []
        if user_id is not None:
            flow.updated_by = user_id
        await self.repo.save(flow)

        existing = await self.repo.list_after_actions(flow.id)
        created_types = {item.action_type for item in existing}
        for action_type, label in AFTER_ACTIONS:
            if action_type in created_types:
                continue
            due = (flow.leave_date + timedelta(days=30)) if flow.leave_date else None
            item = OffboardingAfterAction(
                flow_id=flow.id,
                action_type=action_type,
                status="pending",
                due_date=due,
                remark=label,
            )
            await self.repo.save(item)
        logger.info(
            "离职流程办结，已回写台账",
            extra={"biz_module": "hr", "flow_no": flow.flow_no, "record_id": str(record.id)},
        )
        return flow

    async def archive_flow(self, flow_id: UUID, *, user_id: UUID | None) -> OffboardingFlow:
        flow = await self._get_flow(flow_id)
        if flow.status != "closed":
            raise AppException(status_code=409, message="仅已办结的流程可以归档")
        flow.status = "archived"
        flow.archived_at = _now()
        if user_id is not None:
            flow.updated_by = user_id
        await self.repo.save(flow)
        return flow

    # ── 证明 ────────────────────────────────────────────────────────

    async def create_certificate(
        self,
        flow_id: UUID,
        *,
        reason: str | None,
        user_id: UUID | None,
    ) -> OffboardingCertificate:
        flow = await self._get_flow(flow_id)
        if flow.status not in ("closing", "closed", "archived"):
            raise AppException(status_code=409, message="清退未完成，不能生成离职证明")
        if not flow.leave_date:
            raise AppException(status_code=409, message="缺少最后工作日，不能生成离职证明")
        current = await self.repo.current_certificate(flow.id)
        if current is not None and not reason:
            raise AppException(status_code=409, message="离职证明已存在；如需重开请填写原因")
        version = await self.repo.max_certificate_version(flow.id) + 1
        if current is not None:
            current.is_current = False
            current.voided_at = _now()
            current.voided_by = user_id
            current.void_reason = reason or "重开新版本"
            await self.repo.save(current)
        id_card = decrypt_secret(flow.id_card_no_enc) if flow.id_card_no_enc else ""
        config = await self.load_config()
        path, file_name = generate_offboarding_certificate(
            template_name=config.certificate_template,
            flow_no=flow.flow_no,
            version=version,
            name=flow.name,
            gender=flow.gender,
            id_card_no=id_card,
            hire_date=flow.hire_date,
            leave_date=flow.leave_date,
        )
        cert = OffboardingCertificate(
            flow_id=flow.id,
            version=version,
            is_current=True,
            reason=reason,
            file_path=path,
            file_name=file_name,
            generated_by=user_id,
        )
        await self.repo.save(cert)
        return cert

    async def void_certificate(self, cert_id: UUID, *, reason: str, user_id: UUID | None) -> OffboardingCertificate:
        cert = await self.repo.get_certificate(cert_id)
        if cert is None:
            raise NotFoundException("离职证明", str(cert_id))
        if not cert.is_current:
            raise AppException(status_code=409, message="该版本已作废")
        cert.is_current = False
        cert.voided_at = _now()
        cert.voided_by = user_id
        cert.void_reason = reason
        await self.repo.save(cert)
        return cert

    # ── 办结后待办 ───────────────────────────────────────────────────

    async def update_after_action(
        self,
        action_id: UUID,
        *,
        status: str | None,
        owner_name: str | None,
        owner_open_id: str | None,
        evidence_file_token: str | None,
        remark: str | None,
        user_id: UUID | None,
    ) -> OffboardingAfterAction:
        action = await self.repo.get_after_action(action_id)
        if action is None:
            raise NotFoundException("离职后待办", str(action_id))
        if status is not None:
            action.status = status
            action.completed_at = _now() if status == "done" else None
        if owner_name is not None:
            action.owner_name = owner_name
        if owner_open_id is not None:
            action.owner_open_id = owner_open_id
        if evidence_file_token is not None:
            action.evidence_file_token = evidence_file_token
        if remark is not None:
            action.remark = remark
        if user_id is not None:
            action.updated_by = user_id
        await self.repo.save(action)
        return action

    # ── 查询与视图 ───────────────────────────────────────────────────

    async def _get_flow(self, flow_id: UUID, *, for_update: bool = False) -> OffboardingFlow:
        flow = await self.repo.get_flow(flow_id, for_update=for_update)
        if flow is None:
            raise NotFoundException("离职流程", str(flow_id))
        return flow

    async def list_flows(
        self,
        *,
        keyword: str | None,
        department: str | None,
        status: str | None,
        page: int,
        page_size: int,
    ) -> tuple[list[OffboardingFlowSummary], int]:
        config = await self.load_config()
        flows, total = await self.repo.list_flows(
            keyword=keyword,
            department=department,
            status=status,
            page=page,
            page_size=page_size,
        )
        return [self._summary(flow, config) for flow in flows], total

    def _summary(self, flow: OffboardingFlow, config: OffboardingConfig) -> OffboardingFlowSummary:
        elapsed = elapsed_hours(flow.current_node_entered_at) if flow.current_node_entered_at else None
        stuck = bool(
            flow.current_node_entered_at
            and flow.status not in ("closed", "archived", "withdrawn")
            and count_business_days(flow.current_node_entered_at, _now(), config.holidays) > config.stuck_workdays
        )
        overdue = bool(
            flow.current_node_deadline_at
            and flow.status not in ("closed", "archived", "withdrawn")
            and _now() > flow.current_node_deadline_at
        )
        return OffboardingFlowSummary(
            id=flow.id,
            flow_no=flow.flow_no,
            name=flow.name,
            department_level1=flow.department_level1,
            department_level2=flow.department_level2,
            position=flow.position,
            leave_category=flow.leave_category,
            status=flow.status,
            status_label=_status_label(flow.status),
            current_node_name=flow.current_node_name,
            current_node_entered_at=flow.current_node_entered_at,
            current_node_deadline_at=flow.current_node_deadline_at,
            elapsed_hours=_as_float(Decimal(str(elapsed))) if elapsed is not None else None,
            next_owner_names=flow.next_owner_names,
            leave_date=flow.leave_date,
            missing_fields=flow.missing_fields,
            is_stuck=stuck,
            is_overdue=overdue,
            sync_error=flow.sync_error,
            last_synced_at=flow.last_synced_at,
            closed_at=flow.closed_at,
            created_at=flow.created_at,
        )

    async def get_detail(self, flow_id: UUID) -> OffboardingFlowDetail:
        flow = await self._get_flow(flow_id)
        nodes = await self.repo.list_nodes(flow.id)
        clearance = await self.repo.list_clearance(flow.id)
        certificates = await self.repo.list_certificates(flow.id)
        after_actions = await self.repo.list_after_actions(flow.id)
        elapsed = elapsed_hours(flow.current_node_entered_at) if flow.current_node_entered_at else None

        first_unsigned = next((item.seq for item in clearance if not item.signed), None)
        return OffboardingFlowDetail(
            id=flow.id,
            flow_no=flow.flow_no,
            flow_type=flow.flow_type,
            source=flow.source,
            feishu_instance_code=flow.feishu_instance_code,
            employee_profile_id=flow.employee_profile_id,
            departure_record_id=flow.departure_record_id,
            name=flow.name,
            gender=flow.gender,
            position=flow.position,
            department_level1=flow.department_level1,
            department_level2=flow.department_level2,
            hire_date=flow.hire_date,
            position_level=flow.position_level,
            personnel_identity=flow.personnel_identity,
            group_classification=flow.group_classification,
            education=flow.education,
            age=flow.age,
            id_card_no_masked=mask_secret(decrypt_secret(flow.id_card_no_enc)) if flow.id_card_no_enc else None,
            leave_category=flow.leave_category,
            leave_reason=flow.leave_reason,
            expect_leave_date=flow.expect_leave_date,
            leave_date=flow.leave_date,
            social_insurance_end_month=flow.social_insurance_end_month,
            housing_fund_end_month=flow.housing_fund_end_month,
            status=flow.status,
            status_label=_status_label(flow.status),
            raw_status=flow.raw_status,
            current_node_name=flow.current_node_name,
            current_node_entered_at=flow.current_node_entered_at,
            current_node_deadline_at=flow.current_node_deadline_at,
            elapsed_hours=_as_float(Decimal(str(elapsed))) if elapsed is not None else None,
            next_owner_names=flow.next_owner_names,
            next_owner_open_ids=flow.next_owner_open_ids,
            org_snapshot=flow.org_snapshot,
            missing_fields=flow.missing_fields,
            sync_error=flow.sync_error,
            last_synced_at=flow.last_synced_at,
            closed_at=flow.closed_at,
            archived_at=flow.archived_at,
            nodes=[
                OffboardingNodeResponse(
                    seq=node.seq,
                    node_code=node.node_code,
                    node_name=node.node_name,
                    node_type=node.node_type,
                    round=node.round,
                    status=node.status,
                    owner_name=node.owner_name,
                    entered_at=node.entered_at,
                    finished_at=node.finished_at,
                    elapsed_hours=_as_float(node.elapsed_hours),
                    deadline_at=node.deadline_at,
                    is_overdue=node.is_overdue,
                    comment=node.comment,
                )
                for node in nodes
            ],
            clearance_items=[
                OffboardingClearanceResponse(
                    id=item.id,
                    seq=item.seq,
                    node_code=item.node_code,
                    node_name=item.node_name,
                    assignee_name=item.assignee_name,
                    status=item.status,
                    signed=item.signed,
                    signed_at=item.signed_at,
                    signer_name=item.signer_name,
                    sign_method=item.sign_method,
                    account_disabled=item.account_disabled,
                    account_disabled_at=item.account_disabled_at,
                    related_systems=item.related_systems,
                    remark=item.remark,
                    can_operate=(first_unsigned == item.seq)
                    and flow.status in ("handover_pending", "clearance_in_progress"),
                )
                for item in clearance
            ],
            certificates=[
                OffboardingCertificateResponse(
                    id=cert.id,
                    version=cert.version,
                    is_current=cert.is_current,
                    reason=cert.reason,
                    file_name=cert.file_name,
                    generated_at=cert.generated_at,
                    voided_at=cert.voided_at,
                    void_reason=cert.void_reason,
                )
                for cert in certificates
            ],
            after_actions=[
                OffboardingActionResponseBuilder.build(action) for action in after_actions
            ],
        )

    async def board(self, *, department: str | None) -> OffboardingBoard:
        config = await self.load_config()
        flows = await self.repo.list_active_flows()
        summaries = [self._summary(flow, config) for flow in flows]
        if department:
            summaries = [
                item
                for item in summaries
                if department in item.department_level1 or department in item.department_level2
            ]
        stuck = [item for item in summaries if item.is_stuck]
        grouped: dict[str, OffboardingBoardDepartment] = {}
        for item in summaries:
            key = item.department_level1 or "未分部门"
            entry = grouped.setdefault(key, OffboardingBoardDepartment(department_level1=key, total=0, stuck=0))
            grouped[key] = OffboardingBoardDepartment(
                department_level1=key,
                total=entry.total + 1,
                stuck=entry.stuck + (1 if item.is_stuck else 0),
            )
        stuck.sort(key=lambda item: item.elapsed_hours or 0, reverse=True)
        return OffboardingBoard(
            stuck_total=len(stuck),
            departments=sorted(grouped.values(), key=lambda item: item.stuck, reverse=True),
            items=stuck,
        )

    async def todos(self, open_id: str) -> list[OffboardingTodoGroup]:
        config = await self.load_config()
        flows = await self.repo.list_active_flows()
        by_id = {flow.id: flow for flow in flows}
        approval_flow_ids: set[UUID] = set()
        clearance_flow_ids: set[UUID] = set()
        for flow in flows:
            for node in await self.repo.list_nodes(flow.id):
                if node.status == "active" and node.owner_open_id == open_id:
                    approval_flow_ids.add(flow.id)
            for item in await self.repo.list_clearance(flow.id):
                if not item.signed and item.assignee_open_id == open_id:
                    clearance_flow_ids.add(flow.id)
        action_rows = await self.repo.pending_after_actions_for_owner(open_id)
        action_flow_ids = {row.flow_id for row in action_rows}
        missing = action_flow_ids - set(by_id)
        for flow_id in missing:
            extra_flow = await self.repo.get_flow(flow_id)
            if extra_flow is not None:
                by_id[extra_flow.id] = extra_flow

        def group(key: str, label: str, ids: set[UUID]) -> OffboardingTodoGroup:
            items = [self._summary(by_id[flow_id], config) for flow_id in ids if flow_id in by_id]
            return OffboardingTodoGroup(key=key, label=label, total=len(items), items=items)

        return [
            group("approval", "待我审批", approval_flow_ids),
            group("clearance", "待我办理清退", clearance_flow_ids),
            group("after_action", "离职后待办", action_flow_ids),
        ]

    # ── 催办 ────────────────────────────────────────────────────────

    async def record_alert(
        self,
        *,
        flow: OffboardingFlow,
        node_scope: str,
        node_seq: int,
        alert_type: str,
        level: int,
        target_open_id: str | None,
        target_name: str | None,
        status: str = "sent",
        payload: dict[str, Any] | None = None,
    ) -> OffboardingAlert | None:
        if await self.repo.alert_exists(
            flow_id=flow.id,
            node_scope=node_scope,
            node_seq=node_seq,
            alert_type=alert_type,
            level=level,
        ):
            return None
        alert = OffboardingAlert(
            flow_id=flow.id,
            node_scope=node_scope,
            node_seq=node_seq,
            alert_type=alert_type,
            level=level,
            target_open_id=target_open_id,
            target_name=target_name,
            status=status,
            sent_at=_now(),
            payload=payload,
        )
        await self.repo.save(alert)
        return alert


class OffboardingActionResponseBuilder:
    """把待办行转成响应模型（标签从领域常量取，避免前端重复维护）。"""

    @staticmethod
    def build(action: OffboardingAfterAction) -> OffboardingAfterActionResponse:
        return OffboardingAfterActionResponse(
            id=action.id,
            action_type=action.action_type,
            action_label=AFTER_ACTION_LABELS.get(action.action_type, action.action_type),
            status=action.status,
            due_date=action.due_date,
            owner_name=action.owner_name,
            completed_at=action.completed_at,
            remark=action.remark,
        )
