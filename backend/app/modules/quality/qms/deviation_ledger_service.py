"""偏差台账业务层：视图组装、流转编排、附件、统计与候选数据。

流转规则全部下沉到 ``deviation_flow``；本层负责：

- 组装详情（步骤条、处理人、审核时间线、报告、附件）；
- 在事务内解析处理人、调用 ``transition()``，提交后再异步发飞书通知；
- 报告版本、附件（MinIO）、批量状态、软删除。
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import threading
import uuid
from collections.abc import Iterable, Mapping, Sequence
from datetime import UTC, date, datetime
from typing import Any, NamedTuple, cast

from fastapi import UploadFile
from sqlalchemy import CursorResult, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import storage
from app.core.exceptions import BadRequestException, ForbiddenException, NotFoundException
from app.core.llm import llm_client
from app.modules.hr import public_api as hr_public_api
from app.platform.audit.public_api import record_audit_log
from app.platform.identity import public_api as identity_public_api
from app.platform.permission.public_api import user_is_module_owner_or_delegate
from app.shared.file_conversion import get_file_conversion

from . import deviation_ledger_constants as constants
from . import deviation_notify as notify
from .deviation_ai_models import DeviationAiAnalysisRecord
from .deviation_flow import (
    COUNTERSIGN_APPROVER_PENDING,
    COUNTERSIGN_KIND_ADDED,
    COUNTERSIGN_KIND_ORIGINAL,
    COUNTERSIGN_STATE_ACTIVE,
    COUNTERSIGN_STEPS,
    CROSS_DEPT_ROW_APPROVED,
    CROSS_DEPT_ROW_PENDING,
    CROSS_DEPT_STEP,
    OPINION_OVERRIDE_PREFIXES,
    REJECTED,
    RESUBMITTED,
    REVIEW_STEPS,
    STATUS_TO_STEP,
    STEP_DEFS,
    FlowContext,
    HandlerDirectory,
    HandlerRef,
    TransitionOutcome,
    add_countersign,
    approve_cross_dept_row,
    build_flow_context,
    countersign_can_withdraw,
    cross_dept_review_rows,
    cross_dept_row_investigator_ids,
    cross_dept_row_payloads,
    cross_dept_row_requires_investigation,
    cross_dept_row_reviewer_ids,
    early_close_ledger,
    find_active_countersign,
    find_countersign_approver,
    is_cross_dept_row_approved,
    is_cross_dept_row_investigated,
    load_contacts,
    manage_update_ledger,
    record_override_audit,
    reject_cross_dept_row,
    resolve_override_reason,
    resolve_step_handlers,
    returnable_steps,
    step_note,
    submit_final_code,
    transition,
    withdraw_countersign,
)
from .deviation_ledger_constants import (
    CROSS_DEPT_INVESTIGATION_PENDING,
    CROSS_DEPT_INVESTIGATION_SUBMITTED,
    LedgerStatus,
)
from .deviation_ledger_models import DeviationAttachmentComment, DeviationLedger
from .deviation_ledger_repository import (
    DeviationAiAnalysisRepository,
    DeviationAttachmentCommentRepository,
    DeviationLedgerRepository,
)
from .deviation_ledger_schemas import (
    AiAnalysisCompareData,
    AiAnalysisData,
    AiAnalysisRecordItem,
    AiAnalysisRecordListData,
    AiFieldDiffItem,
    AiIssueItem,
    AttachmentAnchor,
    AttachmentCommentCreateRequest,
    AttachmentCommentItem,
    AttachmentCommentListData,
    AttachmentCommentSummaryData,
    AttachmentCommentSummaryItem,
    AttachmentCommentUpdateRequest,
    AttachmentItem,
    BatchStatusRequest,
    CapaProposalItem,
    CompleteAiAnalysisRequest,
    CountersignApproverItem,
    CountersignCreateRequest,
    CountersignRoundItem,
    CrossDeptApproveRequest,
    CrossDeptInvestigationRequest,
    CrossDeptRejectRequest,
    CrossDeptReviewerItem,
    CrossDeptStepSubItem,
    DeleteResultData,
    DistributionItem,
    DraftCapaItem,
    EarlyCloseRequest,
    FinalCodeRequest,
    InvestigationDraftItem,
    InvestigationDraftRequest,
    InvestigationRecordItem,
    InvestigationRequest,
    InvestigationSubmitRequest,
    LedgerActivityItem,
    LedgerCreateRequest,
    LedgerDetail,
    LedgerItem,
    LedgerManageUpdateRequest,
    LedgerStatisticsData,
    LedgerStep,
    LedgerUpdateRequest,
    OptionItem,
    ReportSaveRequest,
    ReportVersionItem,
    ResubmitRequest,
    ReturnTargetItem,
    ReviewOpinionItem,
    ReviewOpinionUpdateRequest,
    ReviewRequest,
    StatusDistributionItem,
    StepBreakdownItem,
    StepHandlerPerson,
)

logger = logging.getLogger(__name__)

#: 编号唯一冲突的最大重试次数（并发创建时的兜底）
_MAX_CODE_RETRY = 3

#: 附件上限 20MB
_MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024

#: 允许上传的附件类型
_ALLOWED_ATTACHMENT_TYPES: tuple[str, ...] = (
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/bmp",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "text/plain",
    "application/zip",
)

_STORAGE_MODULE = "quality"

#: 终态偏差（已关闭 / 已取消）的批注只读，仅可查阅
_COMMENT_FROZEN_STATUSES: tuple[str, ...] = (LedgerStatus.CLOSED.value, LedgerStatus.CANCELLED.value)

#: AI 分析冻结状态：除这两个终态外，任意节点都保留 AI 分析（生成 / 编辑 / 保存）
_AI_ANALYSIS_FROZEN_STATUSES: tuple[str, ...] = (LedgerStatus.CLOSED.value, LedgerStatus.CANCELLED.value)

#: 批注「待处理」状态值
_COMMENT_STATUS_OPEN = "open"
_COMMENT_STATUS_RESOLVED = "resolved"

#: 附件类别：调查报告受 AI 分析前置校验约束，佐证材料不受限，偏差描述图片随基础信息维护
_ATTACHMENT_KIND_REPORT = "report"
_ATTACHMENT_KIND_EVIDENCE = "evidence"
_ATTACHMENT_KIND_DESCRIPTION_IMAGE = "description_image"
_ATTACHMENT_KINDS: tuple[str, ...] = (
    _ATTACHMENT_KIND_REPORT,
    _ATTACHMENT_KIND_EVIDENCE,
    _ATTACHMENT_KIND_DESCRIPTION_IMAGE,
)

#: 偏差描述图片限制：仅图片类型、最多 9 张、单张不超过 10MB
_DESCRIPTION_IMAGE_CONTENT_TYPES: tuple[str, ...] = (
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/bmp",
)
_DESCRIPTION_IMAGE_MAX_COUNT = 9
_DESCRIPTION_IMAGE_MAX_BYTES = 10 * 1024 * 1024

#: 可直接在线预览的图片类型
_PREVIEW_IMAGE_TYPES: tuple[str, ...] = ("image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp")
_PREVIEW_IMAGE_SUFFIXES: tuple[str, ...] = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp")
_PDF_CONTENT_TYPE = "application/pdf"
_DOCX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
_DOC_CONTENT_TYPE = "application/msword"

#: .doc→docx 预览转换的单飞锁（key = ledger_id:file_id），避免并发重复转换
_PREVIEW_LOCKS: dict[str, asyncio.Lock] = {}
_PREVIEW_LOCKS_GUARD = threading.Lock()
_PREVIEW_LOCKS_LIMIT = 256


def _preview_lock(key: str) -> asyncio.Lock:
    with _PREVIEW_LOCKS_GUARD:
        lock = _PREVIEW_LOCKS.get(key)
        if lock is None:
            if len(_PREVIEW_LOCKS) >= _PREVIEW_LOCKS_LIMIT:
                for stale_key in [k for k, v in _PREVIEW_LOCKS.items() if not v.locked()]:
                    _PREVIEW_LOCKS.pop(stale_key, None)
            lock = asyncio.Lock()
            _PREVIEW_LOCKS[key] = lock
        return lock


#: 可编辑基础信息的状态
_EDITABLE_STATUSES = (LedgerStatus.PENDING_AI_ANALYSIS.value, LedgerStatus.RETURNED.value)

_REVIEW_STEPS = REVIEW_STEPS

#: 允许调查人补录调查记录 / 维护调查文档的环节（调查中 + 全部审核环节）
_INVESTIGATION_EDIT_STEPS: tuple[str, ...] = ("investigation", *_REVIEW_STEPS)

#: 允许调查人维护调查文档（附件上传 / 删除）的环节，额外包含待 AI 分析（调查报告在此阶段填写）
_INVESTIGATION_DOC_STEPS: tuple[str, ...] = ("ai_analysis", *_INVESTIGATION_EDIT_STEPS)

#: 提交调查报告时隐式确认 AI 分析环节的审核意见正文
_AI_ANALYSIS_IMPLICIT_CONTENT = "AI 分析已完成，随调查报告提交"

#: 附件路线（未填写文本）提交调查时的审核意见正文
_ATTACHMENT_ONLY_CONTENT = "以调查报告附件形式提交"

#: 卡片快捷提交（不新建记录）时未填写提交说明的默认文案
_INVESTIGATION_SUBMIT_CONTENT = "调查记录已填写，提交审核"


def _normalized_cross_dept_rows(rows: Sequence[CrossDeptReviewerItem]) -> list[dict[str, Any]]:
    """跨部门行落库形态：部门 + 调查人 + 行内部门负责人，进度由服务端逐行维护。"""
    return [
        {
            "department": row.department,
            "investigator_ids": [str(uid) for uid in row.investigator_ids],
            "dept_head_id": str(row.dept_head_id) if row.dept_head_id is not None else None,
        }
        for row in rows
    ]


def _merge_cross_dept_states(
    old_rows: Sequence[dict[str, Any]],
    new_rows: Sequence[dict[str, Any]],
) -> list[dict[str, Any]]:
    """名单更新后保留行内进度：身份键一致的行保留部门调查进度，已通过行连同审核状态一起保留。

    部门、调查人集合、部门负责人完全一致才视为同一行；改动任一项即视为新行，进度重置。
    """
    previous_index: dict[tuple[str, frozenset[str], str | None], dict[str, Any]] = {}
    for entry in old_rows:
        if isinstance(entry, dict):
            previous_index[_cross_dept_row_identity(entry)] = entry
    merged: list[dict[str, Any]] = []
    for entry in new_rows:
        previous = previous_index.get(_cross_dept_row_identity(entry))
        if previous is None:
            merged.append(dict(entry))
            continue
        # 调查进度与审核进度同属行内状态：未通过的行也要保留，否则基础信息一改就要重新调查
        restored = {
            "investigate_state": previous.get("investigate_state") or CROSS_DEPT_INVESTIGATION_PENDING,
            "investigate_submitted_by": previous.get("investigate_submitted_by"),
            "investigate_submitted_name": previous.get("investigate_submitted_name"),
            "investigate_submitted_at": previous.get("investigate_submitted_at"),
        }
        if not is_cross_dept_row_approved(previous):
            merged.append({**entry, **restored})
            continue
        merged.append(
            {
                **entry,
                **restored,
                "review_state": CROSS_DEPT_ROW_APPROVED,
                "approved_by": previous.get("approved_by"),
                "approved_name": previous.get("approved_name"),
                "approved_at": previous.get("approved_at"),
                "opinion": previous.get("opinion"),
            }
        )
    return merged


def _cross_dept_row_identity(entry: Mapping[str, Any]) -> tuple[str, frozenset[str], str | None]:
    """跨部门行身份键：部门 + 调查人集合 + 部门负责人（任一变化即视为新行，进度重置）。"""
    head = entry.get("dept_head_id")
    return (
        str(entry.get("department") or "").strip(),
        frozenset(str(token) for token in (entry.get("investigator_ids") or [])),
        str(head) if head else None,
    )


class DeviationLedgerService:
    """偏差台账服务。"""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.repo = DeviationLedgerRepository(db)
        self.comment_repo = DeviationAttachmentCommentRepository(db)
        self.ai_repo = DeviationAiAnalysisRepository(db)
        #: 模块负责人/代表判定结果按查看人缓存，列表内只查一次
        self._module_admin_cache: dict[uuid.UUID, bool] = {}

    # ── 列表 / 详情 ───────────────────────────────────────────────────

    async def list_items(
        self,
        *,
        status: str | None = None,
        department: str | None = None,
        title: str | None = None,
        reason_category: str | None = None,
        source: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
        page: int = 1,
        page_size: int = 20,
        viewer_id: uuid.UUID | None = None,
        viewer_is_superuser: bool = False,
    ) -> tuple[list[LedgerItem], int]:
        keyword = (title or "").strip() or None
        rows, total = await self.repo.list_items(
            status=status,
            department=department,
            title=keyword,
            reason_category=reason_category,
            source=source,
            start_date=start_date,
            end_date=end_date,
            page=page,
            page_size=page_size,
        )
        viewer_is_module_admin = await self._viewer_is_module_admin(viewer_id)
        contacts = await load_contacts(self.db)
        user_ids: set[uuid.UUID] = set()
        for row in rows:
            user_ids.add(row.discoverer_id)
            user_ids.add(row.reporter_id)
            user_ids.update(row.handler_ids or [])
        directory = await HandlerDirectory.load_for_ids(self.db, contacts, user_ids)
        profiles = {
            str(ref.id): _UserProfile(id=ref.id, name=ref.name, avatar_url=ref.avatar_url)
            for ref in directory.all_refs()
        }
        names = {key: profile.name for key, profile in profiles.items()}
        now = datetime.now(UTC)
        items = [
            self._to_item(
                row,
                names,
                profiles,
                contacts,
                directory,
                now,
                viewer_id=viewer_id,
                viewer_is_superuser=viewer_is_superuser,
                viewer_is_module_admin=viewer_is_module_admin,
            )
            for row in rows
        ]
        return items, total

    async def _viewer_is_module_admin(self, viewer_id: uuid.UUID | None) -> bool:
        """查看人是否为质量模块负责人/代表（内置角色，任意状态可删除台账）。"""
        if viewer_id is None:
            return False
        if viewer_id not in self._module_admin_cache:
            self._module_admin_cache[viewer_id] = await user_is_module_owner_or_delegate(self.db, viewer_id, "quality")
        return self._module_admin_cache[viewer_id]

    async def get_detail(
        self,
        ledger_id: uuid.UUID,
        *,
        viewer_id: uuid.UUID | None = None,
        viewer_is_superuser: bool = False,
    ) -> LedgerDetail:
        row = await self.repo.get_by_id(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        return await self._build_detail(row, viewer_id=viewer_id, viewer_is_superuser=viewer_is_superuser)

    # ── 新建 ──────────────────────────────────────────────────────────

    async def create(self, payload: LedgerCreateRequest, *, user_id: uuid.UUID) -> LedgerDetail:
        """创建偏差：系统编号 + 发现人默认登录人（可指定实际发现人）+ 上报人取登录人。"""
        discoverer_id = payload.discoverer_id or user_id
        if discoverer_id != user_id:
            if not await identity_public_api.user_exists(self.db, discoverer_id):
                raise BadRequestException("发现人不存在")
        last_error: IntegrityError | None = None
        for attempt in range(1, _MAX_CODE_RETRY + 1):
            today = date.today()
            code = await self.repo.next_daily_code(today)
            try:
                row = await self.repo.create(
                    code=code,
                    title=payload.title,
                    department=payload.department,
                    discovery_date=payload.discovery_date,
                    discovery_time=payload.discovery_time,
                    discovery_location=payload.discovery_location,
                    discoverer_id=discoverer_id,
                    affected_items=payload.affected_items,
                    batch_number=payload.batch_number,
                    description=payload.description,
                    status=constants.INITIAL_STATUS,
                    status_updated_at=datetime.now(UTC),
                    reporter_id=user_id,
                    handler_ids=payload.handler_ids,
                    needs_cross_dept_review=payload.needs_cross_dept_review,
                    cross_dept_reviewers=(
                        _normalized_cross_dept_rows(payload.cross_dept_reviewers)
                        if payload.needs_cross_dept_review
                        else None
                    ),
                    created_by=user_id,
                    updated_by=user_id,
                )
            except IntegrityError as exc:
                await self.db.rollback()
                last_error = exc
                logger.exception(
                    "deviation ledger code conflict, retrying",
                    extra={"app_module": "quality", "code": code, "attempt": attempt},
                )
                continue

            await self.db.commit()
            await self.db.refresh(row)
            logger.info(
                "deviation ledger created",
                extra={"app_module": "quality", "ledger_id": str(row.id), "code": row.code},
            )
            return await self._build_detail(row, viewer_id=user_id)

        logger.error(
            "deviation ledger code exhausted",
            extra={"app_module": "quality", "attempts": _MAX_CODE_RETRY},
        )
        raise BadRequestException("偏差编号生成冲突，请稍后重试") from last_error

    # ── 基础信息修改 ──────────────────────────────────────────────────

    async def update(
        self,
        ledger_id: uuid.UUID,
        payload: LedgerUpdateRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """待 AI 分析 / 已退回可改基础信息；待调查时调查人+上报人可单独调整跨部门配置。"""
        row = await self.repo.get_by_id_for_update(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        cross_dept_only = row.status == LedgerStatus.PENDING_INVESTIGATION.value and not row.returned_step
        #: 新语义下退回不再落 returned 态，改用 returned_step 标记「退回未被消费」
        is_returned = row.status == LedgerStatus.RETURNED.value or bool(row.returned_step)
        if row.status not in _EDITABLE_STATUSES and not cross_dept_only and not is_returned:
            raise BadRequestException("当前状态不允许修改基础信息")
        if is_returned and not actor_is_superuser:
            actors = set(row.handler_ids or []) | {row.reporter_id}
            if actor_id not in actors:
                raise ForbiddenException("只有上报人或调查人可以修改已退回偏差的基础信息")

        fields = payload.model_dump(exclude_unset=True)
        if cross_dept_only:
            allowed = {"needs_cross_dept_review", "cross_dept_reviewers"}
            if set(fields) - allowed:
                raise BadRequestException("调查阶段只能修改跨部门审核配置")
            if not actor_is_superuser:
                actors = set(row.handler_ids or []) | {row.reporter_id}
                if actor_id not in actors:
                    raise ForbiddenException("只有上报人或调查人可以调整跨部门审核配置")
        if "cross_dept_reviewers" in fields and fields["cross_dept_reviewers"] is not None:
            fields["cross_dept_reviewers"] = _merge_cross_dept_states(
                row.cross_dept_reviewers or [],
                _normalized_cross_dept_rows([CrossDeptReviewerItem(**item) for item in fields["cross_dept_reviewers"]]),
            )
        if fields.get("needs_cross_dept_review") is False:
            fields["cross_dept_reviewers"] = None
        for field_name, value in fields.items():
            if value is not None:
                setattr(row, field_name, value)
        if fields.get("needs_cross_dept_review") is False:
            #: 开关关闭时清空旧行，避免重新开启时复活过期名单
            row.cross_dept_reviewers = None
        row.status_updated_at = datetime.now(UTC)
        row.updated_by = actor_id
        await self.db.commit()
        await self.db.refresh(row)
        logger.info(
            "deviation ledger updated",
            extra={"app_module": "quality", "ledger_id": str(row.id), "actor": actor_name},
        )
        return await self._build_detail(row, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    # ── 流转 ──────────────────────────────────────────────────────────

    async def save_ai_analysis(
        self,
        ledger_id: uuid.UUID,
        payload: CompleteAiAnalysisRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """保存 AI 分析结果：只写库、不推进流程（流程由提交调查报告驱动）。"""
        row = await self.repo.get_by_id_for_update(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        #: 除已关闭 / 已取消外任意节点都可保存（历史追加、最新快照覆盖）
        if row.status in _AI_ANALYSIS_FROZEN_STATUSES:
            raise BadRequestException("已关闭或已取消的偏差不再提供 AI 分析")
        if not await self._can_edit_analysis(row, actor_id, actor_is_superuser):
            raise ForbiddenException("当前环节无 AI 分析权限")
        analysis_type = payload.analysis_type or constants.default_analysis_type(_current_step(row))
        if analysis_type not in constants.AI_ANALYSIS_TYPES:
            raise BadRequestException("分析类型不合法")
        now = datetime.now(UTC)
        data = payload.ai_analysis.model_dump(mode="json")
        data["analysis_type"] = analysis_type
        data["model"] = data.get("model") or payload.model or "default"
        data["generated_at"] = data.get("generated_at") or now.isoformat()
        document = _resolve_analysis_document(row, payload.document_file_id)
        row.ai_analysis = data
        row.updated_by = actor_id
        record = await self.ai_repo.create(
            ledger_id=ledger_id,
            analysis_type=analysis_type,
            result=data,
            model=data.get("model"),
            prompt_version=constants.AI_ANALYSIS_PROMPT_VERSION,
            document_file_id=document.file_id if document else None,
            document_name=document.name if document else None,
            document_version=document.version if document else None,
            document_hash=document.hash if document else None,
            actor_id=actor_id,
            actor_name=actor_name,
            created_by=actor_id,
            updated_by=actor_id,
        )
        await self.db.commit()
        await self.db.refresh(row)
        logger.info(
            "deviation ai analysis saved",
            extra={
                "app_module": "quality",
                "ledger_id": str(ledger_id),
                "actor": actor_name,
                "analysis_type": analysis_type,
                "analysis_record_id": str(record.id),
            },
        )
        detail = await self._build_detail(row, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)
        detail.last_analysis_record_id = record.id
        return detail

    async def submit_investigation(
        self,
        ledger_id: uuid.UUID,
        payload: InvestigationRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """提交调查报告：待 AI 分析时先补齐「AI 分析」环节，再进入调查并提交部门负责人审核。"""
        row = await self.repo.get_by_id_for_update(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        #: 先构造记录以完成附件/字段校验，再有写库动作，避免校验失败后留下已流转状态
        record = self._build_investigation_record(row, payload, actor_id=actor_id, actor_name=actor_name)
        if not _has_saved_ai_analysis(row):
            raise BadRequestException("请先完成 AI 分析并保存，再提交调查报告")
        if row.status == LedgerStatus.PENDING_AI_ANALYSIS.value:
            #: AI 分析不再单独流转，随调查报告一并确认，形成完整的审计痕迹
            await transition(
                self.db,
                ledger_id=ledger_id,
                step="ai_analysis",
                result="approved",
                content=_AI_ANALYSIS_IMPLICIT_CONTENT,
                actor_id=actor_id,
                actor_name=actor_name,
                actor_is_superuser=actor_is_superuser,
                override_reason=payload.override_reason,
            )
        row.investigation_records = [*(row.investigation_records or []), record]
        #: 提交成功后清掉本人主调查草稿（与记录写入同一次 commit）
        row.investigation_drafts = _drop_investigation_draft(row.investigation_drafts, actor_id, None)
        #: 调查环节提交后按正常流程进入部门负责人审核，退回重提同样逐级向上
        outcome = await transition(
            self.db,
            ledger_id=ledger_id,
            step="investigation",
            result="approved",
            content=payload.submit_content or record["nonconformity_description"] or _ATTACHMENT_ONLY_CONTENT,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_is_superuser=actor_is_superuser,
            override_reason=payload.override_reason,
        )
        self._schedule_transition_notice(outcome)
        return await self._build_detail(outcome.ledger, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    async def submit_investigation_for_review(
        self,
        ledger_id: uuid.UUID,
        payload: InvestigationSubmitRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """调查记录已填写后直接提交审核：不新建记录，只做二选一材料校验 + 流转。

        用于卡片底部「提交审核」入口：调查人补完材料（或退回后已改好）时不必再补一条记录。
        """
        row = await self.repo.get_by_id_for_update(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        if row.status not in (
            LedgerStatus.PENDING_AI_ANALYSIS.value,
            LedgerStatus.PENDING_INVESTIGATION.value,
        ):
            raise BadRequestException("当前状态不在调查环节，不能提交审核")
        if not _has_investigation_material(row):
            raise BadRequestException("请先填写调查记录或上传调查报告附件后再提交审核")
        if not _has_saved_ai_analysis(row):
            raise BadRequestException("请先完成 AI 分析并保存，再提交审核")
        if row.status == LedgerStatus.PENDING_AI_ANALYSIS.value:
            await transition(
                self.db,
                ledger_id=ledger_id,
                step="ai_analysis",
                result="approved",
                content=_AI_ANALYSIS_IMPLICIT_CONTENT,
                actor_id=actor_id,
                actor_name=actor_name,
                actor_is_superuser=actor_is_superuser,
                override_reason=payload.override_reason,
            )
        outcome = await transition(
            self.db,
            ledger_id=ledger_id,
            step="investigation",
            result="approved",
            content=payload.content or _INVESTIGATION_SUBMIT_CONTENT,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_is_superuser=actor_is_superuser,
            override_reason=payload.override_reason,
        )
        self._schedule_transition_notice(outcome)
        return await self._build_detail(outcome.ledger, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    async def append_investigation_record(
        self,
        ledger_id: uuid.UUID,
        payload: InvestigationRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """审核阶段追加调查记录：只追加记录，不推进流程状态。"""
        row = await self.repo.get_by_id_for_update(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        step = row.returned_step if row.status == LedgerStatus.RETURNED.value else STATUS_TO_STEP.get(row.status)
        if step not in _INVESTIGATION_EDIT_STEPS and not actor_is_superuser:
            raise BadRequestException("当前状态不允许继续新增调查记录")
        actors = set(row.handler_ids or []) | {row.reporter_id}
        if not actor_is_superuser and actor_id not in actors:
            raise ForbiddenException("只有调查人可以新增调查记录")
        record = self._build_investigation_record(row, payload, actor_id=actor_id, actor_name=actor_name)
        row.investigation_records = [*(row.investigation_records or []), record]
        #: 追加成功后本人主调查草稿即失效，避免下次打开表单回填已提交的内容
        row.investigation_drafts = _drop_investigation_draft(row.investigation_drafts, actor_id, None)
        row.updated_by = actor_id
        await self.db.commit()
        await self.db.refresh(row)
        logger.info(
            "deviation investigation record appended",
            extra={"app_module": "quality", "ledger_id": str(ledger_id), "actor": actor_name},
        )
        return await self._build_detail(row, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    async def save_investigation_draft(
        self,
        ledger_id: uuid.UUID,
        payload: InvestigationDraftRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """暂存调查记录草稿：按（本人, 部门）唯一覆盖，不推进任何流程。"""
        row = await self.repo.get_by_id_for_update(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        self._assert_can_edit_investigation(row, actor_id, actor_is_superuser=actor_is_superuser)
        department = payload.department
        if department is not None:
            entry = next(
                (
                    item
                    for item in cross_dept_review_rows(row)
                    if str(item.get("department") or "").strip() == department
                ),
                None,
            )
            if entry is None:
                raise NotFoundException("该跨部门行不存在")
            if not actor_is_superuser and str(actor_id) not in {
                str(token) for token in (entry.get("investigator_ids") or [])
            }:
                raise ForbiddenException("只有该部门的调查人可以暂存该行调查草稿")
            if is_cross_dept_row_approved(entry):
                raise BadRequestException("该部门已审核通过，不能再暂存调查草稿")

        drafts = _drop_investigation_draft(row.investigation_drafts, actor_id, department)
        drafts.append(
            {
                "author_id": str(actor_id),
                "author_name": actor_name,
                "department": department,
                "nonconformity_description": payload.nonconformity_description,
                "root_cause_analysis": payload.root_cause_analysis,
                "risk_assessment": payload.risk_assessment,
                "capa_proposals": [
                    {
                        "sequence": index,
                        "summary": capa.summary,
                        "executor_id": str(capa.executor_id) if capa.executor_id else None,
                        "executor": capa.executor,
                        "expected_completion_date": capa.expected_completion_date.isoformat()
                        if capa.expected_completion_date
                        else None,
                    }
                    for index, capa in enumerate(payload.capa_proposals, start=1)
                ],
                "has_urgent": payload.has_urgent,
                "urgent_measures": payload.urgent_measures,
                "attachment_file_ids": [str(file_id) for file_id in payload.attachment_file_ids],
                "updated_at": datetime.now(UTC).isoformat(),
            }
        )
        #: JSONB 原地修改不会被 SQLAlchemy 感知，必须整体重新赋值
        row.investigation_drafts = drafts
        row.updated_by = actor_id
        await self.db.commit()
        await self.db.refresh(row)
        logger.info(
            "deviation investigation draft saved",
            extra={
                "app_module": "quality",
                "ledger_id": str(ledger_id),
                "department": department or "",
                "actor": actor_name,
            },
        )
        return await self._build_detail(row, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    async def delete_investigation_draft(
        self,
        ledger_id: uuid.UUID,
        *,
        department: str | None = None,
        actor_id: uuid.UUID,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """清除本人某范围的调查草稿（department 为空即主流程调查草稿）。"""
        row = await self.repo.get_by_id_for_update(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        target_department = department.strip() if department else None
        row.investigation_drafts = _drop_investigation_draft(row.investigation_drafts, actor_id, target_department)
        row.updated_by = actor_id
        await self.db.commit()
        await self.db.refresh(row)
        logger.info(
            "deviation investigation draft cleared",
            extra={
                "app_module": "quality",
                "ledger_id": str(ledger_id),
                "department": target_department or "",
                "actor": str(actor_id),
            },
        )
        return await self._build_detail(row, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    def _build_investigation_record(
        self,
        row: DeviationLedger,
        payload: InvestigationRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        department: str | None = None,
    ) -> dict[str, Any]:
        """构造结构化调查记录：CAPA 序号回填、附件 file_id 引用校验快照。

        ``department`` 为跨部门调查记录的部门标记；主流程调查记录为 ``None``。
        """
        return {
            "department": department,
            "nonconformity_description": payload.nonconformity_description.strip(),
            "root_cause_analysis": payload.root_cause_analysis.strip(),
            "risk_assessment": payload.risk_assessment.strip(),
            "capa_proposals": [
                {
                    "sequence": index,
                    "summary": capa.summary.strip(),
                    "executor_id": str(capa.executor_id) if capa.executor_id else None,
                    "executor": capa.executor,
                    "expected_completion_date": capa.expected_completion_date.isoformat()
                    if capa.expected_completion_date
                    else None,
                }
                for index, capa in enumerate(payload.capa_proposals, start=1)
            ],
            "urgent_measures": payload.urgent_measures,
            "attachments": self._resolve_attachment_snapshots(row, payload.attachment_file_ids),
            "author_id": str(actor_id),
            "author_name": actor_name,
            "create_time": datetime.now(UTC).isoformat(),
        }

    @staticmethod
    def _resolve_attachment_snapshots(row: DeviationLedger, file_ids: Sequence[uuid.UUID]) -> list[dict[str, Any]]:
        """把记录引用的 file_id 解析为台账附件的展示快照（悬挂引用直接拒绝）。"""
        known = {str(entry.get("file_id")): entry for entry in _live_attachments(row)}
        snapshots: list[dict[str, Any]] = []
        for file_id in file_ids:
            entry = known.get(str(file_id))
            if entry is None:
                raise BadRequestException("调查记录附件不存在，请重新上传后再提交")
            snapshots.append(
                {
                    "file_id": str(entry.get("file_id")),
                    "file_name": str(entry.get("file_name") or "attachment"),
                    "size": int(entry.get("size") or 0),
                    "content_type": entry.get("content_type"),
                    "uploaded_by": entry.get("uploaded_by"),
                    "uploaded_by_name": entry.get("uploaded_by_name"),
                    "uploaded_at": entry.get("uploaded_at"),
                    "kind": str(entry.get("kind") or "report"),
                }
            )
        return snapshots

    async def approve_cross_dept(
        self,
        ledger_id: uuid.UUID,
        payload: CrossDeptApproveRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """跨部门逐行审批：全部行通过后环节才前进到所属 QA 审核。"""
        outcome = await approve_cross_dept_row(
            self.db,
            ledger_id=ledger_id,
            department=payload.department,
            content=payload.opinion,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_is_superuser=actor_is_superuser,
            override_reason=payload.override_reason,
        )
        if outcome.next_status != outcome.previous_status:
            self._schedule_transition_notice(outcome)
        logger.info(
            "deviation cross-dept row approved",
            extra={
                "app_module": "quality",
                "ledger_id": str(ledger_id),
                "department": payload.department,
                "actor": actor_name,
            },
        )
        return await self._build_detail(
            outcome.ledger,
            viewer_id=actor_id,
            viewer_is_superuser=actor_is_superuser,
        )

    async def reject_cross_dept(
        self,
        ledger_id: uuid.UUID,
        payload: CrossDeptRejectRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """跨部门单行退回：只重置该部门的调查与审核，流程仍停留在跨部门审核环节。"""
        outcome = await reject_cross_dept_row(
            self.db,
            ledger_id=ledger_id,
            department=payload.department,
            content=payload.opinion,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_is_superuser=actor_is_superuser,
            override_reason=payload.override_reason,
        )
        self._schedule_cross_dept_row_reject_notice(outcome, department=payload.department)
        logger.info(
            "deviation cross-dept row rejected",
            extra={
                "app_module": "quality",
                "ledger_id": str(ledger_id),
                "department": payload.department,
                "actor": actor_name,
            },
        )
        return await self._build_detail(
            outcome.ledger,
            viewer_id=actor_id,
            viewer_is_superuser=actor_is_superuser,
        )

    async def submit_cross_dept_investigation(
        self,
        ledger_id: uuid.UUID,
        payload: CrossDeptInvestigationRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """跨部门调查节点：行内调查人向本部门行提交调查记录并标记该行「调查已提交」。

        不推进台账状态（仍停留待跨部门审核），仅完成行级「调查 → 审核」的第一节点；
        行内其他调查人在该行审核通过前仍可继续补充记录。
        """
        row = await self.repo.get_by_id_for_update(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        if row.status != LedgerStatus.PENDING_CROSS_DEPT_HEAD_REVIEW.value:
            raise BadRequestException("当前状态不在跨部门审核环节，不能提交部门调查")
        target_department = payload.department.strip()
        rows = cross_dept_review_rows(row)
        entry = next((item for item in rows if str(item.get("department") or "").strip() == target_department), None)
        if entry is None:
            raise NotFoundException("该跨部门行不存在")
        if is_cross_dept_row_approved(entry):
            raise BadRequestException("该部门已审核通过，不能再提交调查记录")
        investigator_ids = [str(token) for token in (entry.get("investigator_ids") or [])]
        if not investigator_ids:
            raise BadRequestException("该跨部门行未配置调查人，无需提交调查，请直接由部门负责人审核")
        allowed_investigators: set[uuid.UUID] = set()
        for token in investigator_ids:
            try:
                allowed_investigators.add(uuid.UUID(token))
            except ValueError:
                continue
        override = resolve_override_reason(
            actor_id,
            allowed_investigators,
            actor_is_superuser=actor_is_superuser,
            override_reason=payload.override_reason,
        )
        if not actor_is_superuser and str(actor_id) not in investigator_ids:
            raise ForbiddenException("只有该部门的调查人可以提交调查记录")

        record = self._build_investigation_record(
            row,
            payload,
            actor_id=actor_id,
            actor_name=actor_name,
            department=target_department,
        )
        row.investigation_records = [*(row.investigation_records or []), record]
        if not is_cross_dept_row_investigated(entry):
            updated_rows: list[dict[str, Any]] = []
            for item in rows:
                if item is entry:
                    updated_rows.append(
                        {
                            **item,
                            "investigate_state": CROSS_DEPT_INVESTIGATION_SUBMITTED,
                            "investigate_submitted_by": str(actor_id),
                            "investigate_submitted_name": actor_name,
                            "investigate_submitted_at": datetime.now(UTC).isoformat(),
                        }
                    )
                else:
                    updated_rows.append(dict(item))
            #: JSONB 原地修改不会被 SQLAlchemy 感知，必须整体重新赋值
            row.cross_dept_reviewers = updated_rows
        row.investigation_drafts = _drop_investigation_draft(row.investigation_drafts, actor_id, target_department)
        row.updated_by = actor_id
        if override:
            await record_override_audit(
                self.db,
                ledger=row,
                step=CROSS_DEPT_STEP,
                result=CROSS_DEPT_INVESTIGATION_SUBMITTED,
                actor_id=actor_id,
                reason=override,
                department=target_department,
            )
        await self.db.commit()
        await self.db.refresh(row)
        logger.info(
            "deviation cross-dept investigation submitted",
            extra={
                "app_module": "quality",
                "ledger_id": str(ledger_id),
                "department": target_department,
                "actor": actor_name,
            },
        )
        return await self._build_detail(row, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    async def review(
        self,
        ledger_id: uuid.UUID,
        payload: ReviewRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """审核通过 / 退回。退回必须填写意见，可指定退回到哪个前置环节。"""
        step = payload.step or await self._current_review_step(ledger_id)
        if step not in _REVIEW_STEPS and step != "investigation":
            raise BadRequestException("该环节不支持审核操作")
        if step == "ai_analysis":
            #: 待 AI 分析阶段的调查加签：加签人可在调查人提交前先通过（流程不推进）
            row = await self.repo.get_by_id(ledger_id)
            if row is not None and find_active_countersign(row, "investigation") is not None:
                step = "investigation"
        if step == "investigation" and payload.result == REJECTED:
            raise BadRequestException("该环节不支持退回")
        if payload.result == REJECTED and not payload.content:
            raise BadRequestException("退回时必须填写审核意见")
        outcome = await transition(
            self.db,
            ledger_id=ledger_id,
            step=step,
            result=payload.result,
            content=payload.content,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_is_superuser=actor_is_superuser,
            target_step=payload.target_step,
            reason_category=payload.reason_category,
            source=payload.source,
            deviation_level=payload.deviation_level,
            override_reason=payload.override_reason,
        )
        self._schedule_transition_notice(outcome)
        return await self._build_detail(
            outcome.ledger,
            viewer_id=actor_id,
            viewer_is_superuser=actor_is_superuser,
        )

    async def add_countersign_reviewers(
        self,
        ledger_id: uuid.UUID,
        payload: CountersignCreateRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """为当前节点（跨部门按部门行）发起加签，新增的加签人需与原审核人一并通过。"""
        row = await self.repo.get_by_id(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        step = (payload.step or "").strip()
        if not step:
            current = _current_step(row) or ""
            if current == "ai_analysis":
                current = "investigation"
            step = current
        if step not in COUNTERSIGN_STEPS:
            raise BadRequestException("该环节不支持加签")
        briefs = await identity_public_api.resolve_user_briefs(self.db, payload.user_ids)
        missing = [str(user_id) for user_id in payload.user_ids if user_id not in briefs]
        if missing:
            raise BadRequestException("存在无效的加签人，请重新选择")
        added_users = [(user_id, briefs[user_id].name or "-") for user_id in payload.user_ids]
        ledger = await add_countersign(
            self.db,
            ledger_id=ledger_id,
            step=step,
            department=payload.department,
            added_users=added_users,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_is_superuser=actor_is_superuser,
            override_reason=payload.override_reason,
        )
        await self._schedule_countersign_notice(
            ledger,
            step=step,
            department=payload.department,
            added_ids=[user_id for user_id, _ in added_users],
            actor_name=actor_name,
        )
        return await self._build_detail(ledger, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    async def withdraw_countersign_reviewers(
        self,
        ledger_id: uuid.UUID,
        round_id: uuid.UUID,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """发起人撤回尚未处理的加签。"""
        ledger = await withdraw_countersign(
            self.db,
            ledger_id=ledger_id,
            round_id=round_id,
            actor_id=actor_id,
        )
        logger.info(
            "deviation countersign withdrawn",
            extra={
                "app_module": "quality",
                "ledger_id": str(ledger_id),
                "round_id": str(round_id),
                "actor": actor_name,
            },
        )
        return await self._build_detail(ledger, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    async def resubmit(
        self,
        ledger_id: uuid.UUID,
        payload: ResubmitRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """退回后重新提交，回到被退回的环节。"""
        row = await self.repo.get_by_id(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        if not row.returned_step or (row.status != LedgerStatus.RETURNED.value and row.returned_by is None):
            raise BadRequestException("当前状态不允许重新提交")
        outcome = await transition(
            self.db,
            ledger_id=ledger_id,
            step=row.returned_step,
            result=RESUBMITTED,
            content=payload.content.strip() or "已按要求修改，重新提交",
            actor_id=actor_id,
            actor_name=actor_name,
            actor_is_superuser=actor_is_superuser,
            override_reason=payload.override_reason,
        )
        self._schedule_transition_notice(outcome)
        return await self._build_detail(
            outcome.ledger,
            viewer_id=actor_id,
            viewer_is_superuser=actor_is_superuser,
        )

    async def update_review_opinion(
        self,
        ledger_id: uuid.UUID,
        opinion_index: int,
        payload: ReviewOpinionUpdateRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """编辑审核意见正文：仅作者本人或超管。

        只改 ``content``，环节 / 结论 / 作者 / 创建时间保持不变（看盘统计与退回记录依赖它们）；
        首次编辑保留原文与编辑痕迹；代审意见必须保留「【管理员代审】/【质量负责人跨节点审核】」前缀。
        已关闭 / 已取消单据同样允许补齐措辞，仅已删除单据拒绝。
        """
        row = await self.repo.get_by_id_for_update(ledger_id)
        if row is None or row.is_deleted:
            raise NotFoundException("偏差记录不存在")
        opinions = list(row.review_opinions or [])
        if opinion_index < 0 or opinion_index >= len(opinions):
            raise NotFoundException("审核意见不存在")
        raw = opinions[opinion_index]
        if not isinstance(raw, dict):
            raise NotFoundException("审核意见不存在")
        statement = dict(raw)
        author_id = str(statement.get("author_id") or "")
        if not actor_is_superuser and author_id != str(actor_id):
            raise ForbiddenException("只能修改自己提交的审核意见")
        if payload.create_time is not None:
            stored_time = _as_datetime(statement.get("create_time"))
            expected_time = payload.create_time
            if expected_time.tzinfo is None:
                expected_time = expected_time.replace(tzinfo=UTC)
            if stored_time is not None:
                if stored_time.tzinfo is None:
                    stored_time = stored_time.replace(tzinfo=UTC)
                if stored_time != expected_time:
                    raise BadRequestException("审核意见已变化，请刷新页面后重试")
        if payload.author_id is not None and author_id and author_id != str(payload.author_id):
            raise BadRequestException("审核意见已变化，请刷新页面后重试")

        old_content = str(statement.get("content") or "")
        new_content = payload.content.strip()
        prefix = next((item for item in OPINION_OVERRIDE_PREFIXES if old_content.startswith(item)), None)
        if prefix and not new_content.startswith(prefix):
            raise BadRequestException(f"代审意见需保留「{prefix}」前缀")
        if new_content == old_content:
            return await self._build_detail(row, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

        if statement.get("original_content") is None:
            statement["original_content"] = old_content
        statement["content"] = new_content
        statement["edit_count"] = int(statement.get("edit_count") or 0) + 1
        statement["edited_at"] = datetime.now(UTC).isoformat()
        statement["edited_by_id"] = str(actor_id)
        statement["edited_by_name"] = actor_name
        opinions[opinion_index] = statement
        row.review_opinions = opinions
        row.updated_by = actor_id
        await record_audit_log(
            self.db,
            action="deviation.opinion.update",
            user_id=actor_id,
            resource_type="quality.deviation_ledger",
            resource_id=row.id,
            old_value={"index": opinion_index, "content": old_content},
            new_value={"index": opinion_index, "content": new_content},
            extra={"app_module": "quality"},
        )
        await self.db.commit()
        await self.db.refresh(row)
        logger.info(
            "deviation review opinion updated",
            extra={
                "app_module": "quality",
                "ledger_id": str(row.id),
                "opinion_index": opinion_index,
                "actor": actor_name,
            },
        )
        return await self._build_detail(row, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    async def submit_final_code(
        self,
        ledger_id: uuid.UUID,
        payload: FinalCodeRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """录入最终编号并关闭偏差（仅历史待确认单据；新流程由质量负责人通过后系统自动关闭）。"""
        outcome = await submit_final_code(
            self.db,
            ledger_id=ledger_id,
            final_code=payload.final_code,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_is_superuser=actor_is_superuser,
            override_reason=payload.override_reason,
        )
        self._schedule_closed_notice(outcome)
        return await self._build_detail(outcome.ledger, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    async def early_close(
        self,
        ledger_id: uuid.UUID,
        payload: EarlyCloseRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """提前关闭未结束的偏差：仅质量模块负责人/代表或超级管理员。"""
        actor_is_module_admin = await self._viewer_is_module_admin(actor_id)
        outcome = await early_close_ledger(
            self.db,
            ledger_id=ledger_id,
            reason=payload.reason,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_is_superuser=actor_is_superuser,
            actor_is_module_admin=actor_is_module_admin,
        )
        self._schedule_closed_notice(outcome)
        return await self._build_detail(outcome.ledger, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    async def manage_update(
        self,
        ledger_id: uuid.UUID,
        payload: LedgerManageUpdateRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """管理编辑：模块负责人/代表或超管修改状态、原因分类、偏差分级与来源。"""
        actor_is_module_admin = await self._viewer_is_module_admin(actor_id)
        changes = payload.model_dump(exclude_unset=True, exclude={"reason"})
        ledger = await manage_update_ledger(
            self.db,
            ledger_id=ledger_id,
            changes=changes,
            reason=payload.reason,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_is_superuser=actor_is_superuser,
            actor_is_module_admin=actor_is_module_admin,
        )
        return await self._build_detail(ledger, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    # ── AI 分析 ──────────────────────────────────────────────────────

    async def generate_ai_analysis(
        self,
        ledger_id: uuid.UUID,
        *,
        actor_id: uuid.UUID | None = None,
        actor_is_superuser: bool = False,
        analysis_type: str | None = None,
    ) -> AiAnalysisData:
        """调用大模型生成结构化分析（只返回不落库，由确认动作保存）。

        除已关闭 / 已取消外任意节点可用；人员范围与保存一致（上报人 / 调查人 / 当前环节处理人 /
        质量负责人 / 超管）。分析类型缺省按当前环节默认值。
        """
        row = await self.repo.get_by_id(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        if row.status in _AI_ANALYSIS_FROZEN_STATUSES:
            raise BadRequestException("已关闭或已取消的偏差不再提供 AI 分析")
        if not actor_is_superuser and (actor_id is None or not await self._can_edit_analysis(row, actor_id, False)):
            raise ForbiddenException("当前环节无 AI 分析权限")
        kind = analysis_type or constants.default_analysis_type(_current_step(row))
        if kind not in constants.AI_ANALYSIS_TYPES:
            raise BadRequestException("分析类型不合法")

        from app.shared.module_settings import resolve_feature_llm

        choice = await resolve_feature_llm(
            "quality",
            "DEVIATION_LEDGER_AI_CONFIG",
            feature_label="偏差台账 AI 分析",
            expected_type="text",
            db=self.db,
        )
        messages = _build_ai_messages(row, kind)
        result = await llm_client.chat_json(
            messages,
            config_id=choice.config_id,
            model_name=choice.model_name,
            expected_keys=["description", "reason", "risk_assessment", "capa_suggestion"],
            feature_name=choice.feature_name,
        )
        return AiAnalysisData(
            description=_text(result.get("description")),
            reason=_text(result.get("reason")),
            risk_assessment=_text(result.get("risk_assessment")),
            capa_suggestion=_text(result.get("capa_suggestion")),
            issues=_normalize_issues(result.get("issues")),
            analysis_type=kind,
            model=choice.model_name,
            generated_at=datetime.now(UTC),
        )

    # ── 调查报告 ──────────────────────────────────────────────────────

    async def save_report(
        self,
        ledger_id: uuid.UUID,
        payload: ReportSaveRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """保存调查报告正文；默认追加一个版本记录。"""
        row = await self.repo.get_by_id_for_update(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        allowed_steps = ("investigation",)
        step = row.returned_step if row.status == LedgerStatus.RETURNED.value else STATUS_TO_STEP.get(row.status)
        if step not in allowed_steps and not actor_is_superuser:
            raise BadRequestException("当前状态不允许编辑调查报告")
        actors = set(row.handler_ids or []) | {row.reporter_id}
        if not actor_is_superuser and actors and actor_id not in actors:
            raise ForbiddenException("只有调查人可以编辑调查报告")

        row.report_content = payload.content
        if payload.append_version:
            row.report_versions = [
                *(row.report_versions or []),
                {
                    "content": payload.content,
                    "editor_id": str(actor_id),
                    "editor_name": actor_name,
                    "edit_time": datetime.now(UTC).isoformat(),
                    "change_summary": payload.change_summary,
                },
            ]
        row.updated_by = actor_id
        await self.db.commit()
        await self.db.refresh(row)
        return await self._build_detail(row, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    # ── 附件 ──────────────────────────────────────────────────────────

    async def add_attachment(
        self,
        ledger_id: uuid.UUID,
        upload: UploadFile,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
        kind: str = "report",
    ) -> LedgerDetail:
        """上传附件：二进制进 MinIO，DB 只存元数据。

        ``kind=report``（调查报告）必须已有保存成功的 AI 分析；``kind=evidence``（佐证材料）不受限；
        ``kind=description_image``（偏差描述图片）随基础信息维护，仅图片、最多 9 张、单张 ≤10MB。
        """
        if kind not in _ATTACHMENT_KINDS:
            raise BadRequestException("附件类别不合法")
        row = await self.repo.get_by_id_for_update(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        is_description_image = kind == _ATTACHMENT_KIND_DESCRIPTION_IMAGE
        if is_description_image:
            self._assert_can_edit_description_images(row, actor_id, actor_is_superuser=actor_is_superuser)
            existing_images = [
                item
                for item in _live_attachments(row)
                if str(item.get("kind") or "") == _ATTACHMENT_KIND_DESCRIPTION_IMAGE
            ]
            if len(existing_images) >= _DESCRIPTION_IMAGE_MAX_COUNT:
                raise BadRequestException(f"偏差描述图片最多上传 {_DESCRIPTION_IMAGE_MAX_COUNT} 张")
        else:
            self._assert_can_edit_investigation(row, actor_id, actor_is_superuser=actor_is_superuser)
        if kind == _ATTACHMENT_KIND_REPORT and not _has_saved_ai_analysis(row):
            raise BadRequestException("请先完成 AI 分析并保存，再上传调查报告")

        filename = os.path.basename((upload.filename or "attachment").strip()) or "attachment"
        content = await upload.read()
        if not content:
            raise BadRequestException("附件内容为空")
        max_bytes = _DESCRIPTION_IMAGE_MAX_BYTES if is_description_image else _MAX_ATTACHMENT_BYTES
        if len(content) > max_bytes:
            if is_description_image:
                raise BadRequestException("单张偏差描述图片不能超过 10MB")
            raise BadRequestException("单个附件不能超过 20MB")
        content_type = upload.content_type or "application/octet-stream"
        if is_description_image:
            if content_type not in _DESCRIPTION_IMAGE_CONTENT_TYPES:
                raise BadRequestException("偏差描述图片仅支持 png / jpg / jpeg / gif / webp / bmp 格式")
        elif content_type not in _ALLOWED_ATTACHMENT_TYPES:
            raise BadRequestException("不支持该附件类型")

        file_id = uuid.uuid4()
        object_key = f"deviation-ledger/{ledger_id}/{file_id}-{filename}"
        if not storage.is_enabled():
            raise BadRequestException("文件存储未配置，无法上传附件")
        await asyncio.to_thread(
            storage.upload_object,
            _STORAGE_MODULE,
            object_key,
            content,
            len(content),
            content_type,
        )
        row.attachments = [
            *(row.attachments or []),
            {
                "file_id": str(file_id),
                "file_name": filename,
                "object_key": object_key,
                "size": len(content),
                "content_type": content_type,
                "uploaded_by": str(actor_id),
                "uploaded_by_name": actor_name,
                "uploaded_at": datetime.now(UTC).isoformat(),
                "kind": kind,
            },
        ]
        row.updated_by = actor_id
        await self.db.commit()
        await self.db.refresh(row)
        return await self._build_detail(row, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    async def remove_attachment(
        self,
        ledger_id: uuid.UUID,
        file_id: uuid.UUID,
        *,
        actor_id: uuid.UUID,
        actor_is_superuser: bool = False,
    ) -> LedgerDetail:
        """软删除附件（调查附件仅调查节点、本人提交前开放；偏差描述图片随基础信息可编辑时开放）。

        只把 JSONB 元数据标记为 ``is_deleted`` 并留痕，对象存储里的原文件保留，
        供审计追溯与误删恢复；转换缓存沿用同一 ``file_id``，无需清理。
        """
        row = await self.repo.get_by_id_for_update(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")

        items = list(row.attachments or [])
        target = next(
            (
                item
                for item in items
                if isinstance(item, dict) and not item.get("is_deleted") and str(item.get("file_id")) == str(file_id)
            ),
            None,
        )
        if target is None:
            self._assert_can_delete_attachment(row, actor_id, actor_is_superuser=actor_is_superuser)
            raise NotFoundException("附件不存在")
        if str(target.get("kind") or "") == _ATTACHMENT_KIND_DESCRIPTION_IMAGE:
            self._assert_can_edit_description_images(row, actor_id, actor_is_superuser=actor_is_superuser)
        else:
            self._assert_can_delete_attachment(row, actor_id, actor_is_superuser=actor_is_superuser)
        referenced = any(
            isinstance(record, dict)
            and any(
                isinstance(att, dict) and str(att.get("file_id")) == str(file_id)
                for att in (record.get("attachments") or [])
            )
            for record in (row.investigation_records or [])
        )
        if referenced:
            raise BadRequestException("该附件已被调查记录引用，无法删除")
        deleted_at = datetime.now(UTC)
        row.attachments = [
            {
                **item,
                "is_deleted": True,
                "deleted_at": deleted_at.isoformat(),
                "deleted_by": str(actor_id),
            }
            if isinstance(item, dict) and str(item.get("file_id")) == str(file_id)
            else item
            for item in items
        ]
        row.updated_by = actor_id
        #: 附件删除后批注随之软删，避免孤儿批注继续出现在汇总里
        await self.comment_repo.soft_delete_by_file(ledger_id, file_id, actor_id=actor_id)
        await record_audit_log(
            self.db,
            action="deviation.attachment.delete",
            user_id=actor_id,
            resource_type="quality.deviation_ledger",
            resource_id=row.id,
            old_value={
                "file_id": str(file_id),
                "file_name": target.get("file_name"),
                "size": target.get("size"),
                "kind": target.get("kind"),
            },
        )
        await self.db.commit()
        await self.db.refresh(row)
        return await self._build_detail(row, viewer_id=actor_id, viewer_is_superuser=actor_is_superuser)

    async def get_attachment_file(
        self,
        ledger_id: uuid.UUID,
        file_id: uuid.UUID,
    ) -> tuple[str, bytes, str]:
        """读取附件内容（校验归属，返回文件名 / 内容 / 类型）。"""
        row = await self.repo.get_by_id(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        target = next(
            (item for item in _live_attachments(row) if str(item.get("file_id")) == str(file_id)),
            None,
        )
        if target is None:
            raise NotFoundException("附件不存在")
        if not storage.is_enabled():
            raise BadRequestException("文件存储未配置")
        found = await asyncio.to_thread(storage.get_object, _STORAGE_MODULE, str(target.get("object_key")))
        if found is None:
            raise NotFoundException("附件文件已丢失")
        content, content_type = found
        return str(target.get("file_name") or "attachment"), content, content_type

    async def get_attachment_preview(
        self,
        ledger_id: uuid.UUID,
        file_id: uuid.UUID,
    ) -> tuple[str, bytes, str]:
        """预览用字节流：pdf / docx / 图片直出，``.doc`` 转 docx 后返回（转换结果缓存到对象存储）。"""
        row = await self.repo.get_by_id(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        target = self._find_attachment(row, file_id)
        if target is None:
            raise NotFoundException("附件不存在")
        if not storage.is_enabled():
            raise BadRequestException("文件存储未配置")

        file_name = str(target.get("file_name") or "attachment")
        content_type = str(target.get("content_type") or "")
        suffix = os.path.splitext(file_name)[1].lower()

        if content_type in _PREVIEW_IMAGE_TYPES or suffix in _PREVIEW_IMAGE_SUFFIXES:
            return file_name, await asyncio.to_thread(self._read_object, target), content_type or "image/png"
        if content_type == _PDF_CONTENT_TYPE or suffix == ".pdf":
            return file_name, await asyncio.to_thread(self._read_object, target), _PDF_CONTENT_TYPE
        if content_type == _DOCX_CONTENT_TYPE or suffix == ".docx":
            return file_name, await asyncio.to_thread(self._read_object, target), _DOCX_CONTENT_TYPE
        if content_type == _DOC_CONTENT_TYPE or suffix == ".doc":
            return await self._preview_legacy_doc(ledger_id, file_id, target, file_name)
        raise BadRequestException("该文件类型不支持在线预览")

    async def _preview_legacy_doc(
        self,
        ledger_id: uuid.UUID,
        file_id: uuid.UUID,
        target: dict[str, Any],
        file_name: str,
    ) -> tuple[str, bytes, str]:
        """``.doc`` 预览：先查对象存储缓存，未命中则单飞转换并回写缓存。"""
        cache_key = _preview_cache_key(ledger_id, file_id)
        cached = await asyncio.to_thread(storage.get_object, _STORAGE_MODULE, cache_key)
        if cached is not None and cached[0]:
            return _docx_file_name(file_name), cached[0], _DOCX_CONTENT_TYPE

        async with _preview_lock(f"{ledger_id}:{file_id}"):
            cached = await asyncio.to_thread(storage.get_object, _STORAGE_MODULE, cache_key)
            if cached is not None and cached[0]:
                return _docx_file_name(file_name), cached[0], _DOCX_CONTENT_TYPE

            source = await asyncio.to_thread(self._read_object, target)
            converted = await asyncio.to_thread(get_file_conversion().convert_bytes_to_docx, source, file_name)
            if not converted:
                raise BadRequestException("该文档暂无法在线预览，请下载后查看")
            try:
                await asyncio.to_thread(
                    storage.upload_object,
                    _STORAGE_MODULE,
                    cache_key,
                    converted,
                    len(converted),
                    _DOCX_CONTENT_TYPE,
                )
            except Exception:  # noqa: BLE001 - 缓存失败不影响本次预览
                logger.warning(
                    "deviation preview cache write failed",
                    exc_info=True,
                    extra={"app_module": "quality", "ledger_id": str(ledger_id)},
                )
            return _docx_file_name(file_name), converted, _DOCX_CONTENT_TYPE

    @staticmethod
    def _read_object(target: dict[str, Any]) -> bytes:
        found = storage.get_object(_STORAGE_MODULE, str(target.get("object_key")))
        if found is None:
            raise NotFoundException("附件文件已丢失")
        return found[0]

    # ── 附件批注 ──────────────────────────────────────────────────────

    async def list_attachment_comments(
        self,
        ledger_id: uuid.UUID,
        file_id: uuid.UUID,
    ) -> AttachmentCommentListData:
        """某附件的批注列表（时间正序，含未处理条数）。"""
        row = await self.repo.get_by_id(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        if self._find_attachment(row, file_id) is None:
            raise NotFoundException("附件不存在")
        comments = await self.comment_repo.list_by_file(ledger_id, file_id)
        profiles = await self._load_comment_profiles(comments)
        items = [self._to_comment_item(comment, profiles) for comment in comments]
        return AttachmentCommentListData(
            items=items,
            total=len(items),
            open_count=sum(1 for item in items if item.status == _COMMENT_STATUS_OPEN),
        )

    async def add_attachment_comment(
        self,
        ledger_id: uuid.UUID,
        file_id: uuid.UUID,
        payload: AttachmentCommentCreateRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
    ) -> AttachmentCommentItem:
        """新增批注：能查看该偏差即可留批注，终态偏差只读。"""
        row = await self.repo.get_by_id(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        self._assert_comments_writable(row)
        target = self._find_attachment(row, file_id)
        if target is None:
            raise NotFoundException("附件不存在")
        comment = await self.comment_repo.create(
            ledger_id=ledger_id,
            file_id=file_id,
            file_name=str(target.get("file_name") or "attachment")[:255],
            page_no=payload.page_no,
            anchor_text=payload.anchor_text or (payload.anchor.text if payload.anchor else None),
            anchor=payload.anchor.model_dump(mode="json") if payload.anchor else None,
            content=payload.content,
            status=_COMMENT_STATUS_OPEN,
            author_name=actor_name,
            created_by=actor_id,
            updated_by=actor_id,
        )
        await self.db.commit()
        await self.db.refresh(comment)
        profiles = await self._load_comment_profiles([comment])
        return self._to_comment_item(comment, profiles)

    async def update_attachment_comment(
        self,
        ledger_id: uuid.UUID,
        file_id: uuid.UUID,
        comment_id: uuid.UUID,
        payload: AttachmentCommentUpdateRequest,
        *,
        actor_id: uuid.UUID,
        actor_name: str,
        actor_is_superuser: bool = False,
    ) -> AttachmentCommentItem:
        """改内容仅限作者 / 超管；改处理状态（解决、重开）对所有读者开放。"""
        row = await self.repo.get_by_id(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        self._assert_comments_writable(row)
        comment = await self.comment_repo.get(ledger_id, file_id, comment_id)
        if comment is None:
            raise NotFoundException("批注不存在")
        if payload.content is None and payload.status is None:
            raise BadRequestException("没有需要更新的内容")
        if payload.content is not None:
            if not actor_is_superuser and comment.created_by != actor_id:
                raise ForbiddenException("只能修改自己提交的批注")
            comment.content = payload.content
        if payload.status is not None:
            comment.status = payload.status
            if payload.status == _COMMENT_STATUS_RESOLVED:
                comment.resolved_by = actor_id
                comment.resolved_by_name = actor_name
                comment.resolved_at = datetime.now(UTC)
            else:
                comment.resolved_by = None
                comment.resolved_by_name = None
                comment.resolved_at = None
        comment.updated_by = actor_id
        await self.db.commit()
        await self.db.refresh(comment)
        profiles = await self._load_comment_profiles([comment])
        return self._to_comment_item(comment, profiles)

    async def delete_attachment_comment(
        self,
        ledger_id: uuid.UUID,
        file_id: uuid.UUID,
        comment_id: uuid.UUID,
        *,
        actor_id: uuid.UUID,
        actor_is_superuser: bool = False,
    ) -> DeleteResultData:
        """软删除批注，仅作者本人或超管。"""
        row = await self.repo.get_by_id(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        self._assert_comments_writable(row)
        comment = await self.comment_repo.get(ledger_id, file_id, comment_id)
        if comment is None:
            raise NotFoundException("批注不存在")
        if not actor_is_superuser and comment.created_by != actor_id:
            raise ForbiddenException("只能删除自己提交的批注")
        comment.is_deleted = True
        comment.updated_by = actor_id
        await self.db.commit()
        return DeleteResultData(id=comment_id, deleted=True)

    async def attachment_comment_summary(self, ledger_id: uuid.UUID) -> AttachmentCommentSummaryData:
        """详情页附件角标：按附件聚合未处理 / 全部批注数。"""
        row = await self.repo.get_by_id(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        rows = await self.comment_repo.summary_by_ledger(ledger_id)
        return AttachmentCommentSummaryData(
            items=[
                AttachmentCommentSummaryItem(file_id=file_id, open_count=open_count, total_count=total_count)
                for file_id, open_count, total_count in rows
            ]
        )

    @staticmethod
    def _find_attachment(row: DeviationLedger, file_id: uuid.UUID) -> dict[str, Any] | None:
        """在主附件与调查记录附件快照中定位附件元数据。"""
        for item in _live_attachments(row):
            if isinstance(item, dict) and str(item.get("file_id")) == str(file_id):
                return item
        for record in row.investigation_records or []:
            if not isinstance(record, dict):
                continue
            for att in record.get("attachments") or []:
                if isinstance(att, dict) and str(att.get("file_id")) == str(file_id):
                    return att
        return None

    @staticmethod
    def _assert_comments_writable(row: DeviationLedger) -> None:
        if row.status in _COMMENT_FROZEN_STATUSES:
            raise BadRequestException("偏差已关闭，批注不可修改")

    async def _load_comment_profiles(self, comments: Sequence[DeviationAttachmentComment]) -> dict[str, _UserProfile]:
        ids: set[uuid.UUID] = set()
        for comment in comments:
            if comment.created_by is not None:
                ids.add(comment.created_by)
            if comment.resolved_by is not None:
                ids.add(comment.resolved_by)
        if not ids:
            return {}
        briefs = await identity_public_api.resolve_user_briefs(self.db, ids)
        return {
            str(user_id): _UserProfile(id=user_id, name=brief.name or "-", avatar_url=brief.avatar_url)
            for user_id, brief in briefs.items()
        }

    @staticmethod
    def _to_comment_item(
        comment: DeviationAttachmentComment,
        profiles: dict[str, _UserProfile],
    ) -> AttachmentCommentItem:
        author = profiles.get(str(comment.created_by)) if comment.created_by else None
        return AttachmentCommentItem(
            id=comment.id,
            ledger_id=comment.ledger_id,
            file_id=comment.file_id,
            file_name=comment.file_name,
            page_no=comment.page_no,
            anchor_text=comment.anchor_text,
            anchor=AttachmentAnchor(**comment.anchor) if comment.anchor else None,
            content=comment.content,
            status=comment.status,
            author_id=comment.created_by,
            author_name=comment.author_name or (author.name if author else None),
            author_avatar=author.avatar_url if author else None,
            resolved_by=comment.resolved_by,
            resolved_by_name=comment.resolved_by_name,
            resolved_at=comment.resolved_at,
            created_at=comment.created_at,
            updated_at=comment.updated_at,
        )

    # ── 批量 / 删除 ───────────────────────────────────────────────────

    async def batch_update_status(
        self,
        payload: BatchStatusRequest,
        *,
        actor_id: uuid.UUID,
    ) -> int:
        """批量更新状态（管理动作，不在流程内核内）。"""
        result = await self.db.execute(
            update(DeviationLedger)
            .where(
                DeviationLedger.id.in_(payload.ids),
                DeviationLedger.is_deleted.is_(False),  # noqa: E712
            )
            .values(
                status=payload.status,
                status_updated_at=datetime.now(UTC),
                updated_by=actor_id,
            )
        )
        await self.db.commit()
        return int(cast(CursorResult[Any], result).rowcount or 0)

    async def delete(
        self,
        ledger_id: uuid.UUID,
        *,
        actor_id: uuid.UUID,
        reason: str,
        actor_is_superuser: bool = False,
    ) -> None:
        """软删除：按「状态 + 人员」矩阵判定，必须填写原因并落审计。"""
        cleaned = (reason or "").strip()
        if len(cleaned) < 4:
            raise BadRequestException("删除必须填写原因（不少于 4 个字）")
        if len(cleaned) > 200:
            raise BadRequestException("删除原因不能超过 200 个字")
        row = await self.repo.get_by_id_for_update(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        flow = await build_flow_context(self.db, row)
        actor_is_module_admin = await self._viewer_is_module_admin(actor_id)
        if not _can_delete_ledger(
            row,
            actor_id,
            actor_is_superuser,
            set(flow.handlers.get("quality_head_review", [])),
            viewer_is_module_admin=actor_is_module_admin,
        ):
            raise ForbiddenException(
                "当前状态下你无权删除该偏差（创建人仅草稿可删，部门质量负责人可删草稿/已关闭/已取消，"
                "模块负责人与模块代表可删任意状态）"
            )
        row.is_deleted = True
        row.updated_by = actor_id
        await record_audit_log(
            self.db,
            action="deviation.delete",
            user_id=actor_id,
            resource_type="quality.deviation_ledger",
            resource_id=row.id,
            old_value={"status": row.status, "code": row.code, "title": row.title},
            new_value={"is_deleted": True, "reason": cleaned},
            extra={"app_module": "quality"},
        )
        await self.db.commit()
        logger.info(
            "deviation ledger soft deleted",
            extra={
                "app_module": "quality",
                "ledger_id": str(ledger_id),
                "status": row.status,
                "reason": cleaned,
            },
        )

    # ── 看盘统计 ──────────────────────────────────────────────────────

    async def statistics(self) -> LedgerStatisticsData:
        row = await self.repo.statistics()
        status_counts = dict(row.status_distribution)
        #: 审核意见里已有操作人姓名快照；「提交偏差」动态只有 reporter_id，统一补一次用户姓名
        actor_ids = {item.actor_id for item in row.activities if item.actor_id and not item.actor_name}
        briefs = await identity_public_api.resolve_user_briefs(self.db, actor_ids) if actor_ids else {}
        return LedgerStatisticsData(
            total=row.total,
            pending=row.pending,
            returned=row.returned,
            closed=row.closed,
            overdue=row.overdue,
            today_review_count=row.today_review_count,
            department_distribution=[
                DistributionItem(name=name, count=count) for name, count in row.department_distribution
            ],
            status_distribution=[
                StatusDistributionItem(status=status, label=constants.status_label(status), count=count)
                for status, count in row.status_distribution
            ],
            step_breakdown=[
                StepBreakdownItem(
                    step=definition.step,
                    label=definition.label,
                    role_label=definition.role_label,
                    status=definition.status,
                    count=status_counts.get(definition.status, 0),
                )
                for definition in STEP_DEFS.values()
            ],
            recent_activities=[
                LedgerActivityItem(
                    key=f"{item.ledger_id}:{item.action}:{item.occurred_at.isoformat()}",
                    ledger_id=item.ledger_id,
                    code=item.code,
                    final_code=item.final_code,
                    title=item.title,
                    department=item.department,
                    action=item.action,
                    action_label=constants.activity_action_label(item.action),
                    step=item.step,
                    step_label=item.step_label,
                    actor_name=item.actor_name
                    or (briefs[item.actor_id].name if item.actor_id is not None and item.actor_id in briefs else None),
                    content=item.content,
                    occurred_at=item.occurred_at,
                )
                for item in row.activities
            ],
        )

    # ── 候选数据 ──────────────────────────────────────────────────────

    async def contact_department_options(self) -> list[OptionItem]:
        """新建 / 编辑可用部门：只取部门联系人配置中的部门。

        环节负责人按部门名从 ``quality.department_contacts`` 解析，候选同源可保证
        新单一定能关联到节点处理人（与妙搭「新建偏差部门取自部门联系人」一致）。
        """
        contacts = await load_contacts(self.db)
        return [OptionItem(value=name, label=name) for name in sorted(contacts)]

    async def department_options(self) -> list[OptionItem]:
        """筛选栏部门候选：优先 hr.departments，空则回落用户档案里的部门去重。"""
        departments = await hr_public_api.list_all_departments(self.db)
        names = [dept.name for dept in departments if dept.name and not dept.is_deleted]
        if not names:
            names = await identity_public_api.list_user_departments(self.db)
        return [OptionItem(value=name, label=name) for name in sorted(set(names))]

    async def investigator_options(self, keyword: str | None = None, limit: int = 50) -> list[OptionItem]:
        """调查人候选：平台用户档案（姓名 + 部门）。"""
        entries = await identity_public_api.search_user_directory(self.db, keyword, limit)
        return [OptionItem(value=str(entry.id), label=entry.name, description=entry.department) for entry in entries]

    # ── 内部：详情组装 ────────────────────────────────────────────────

    async def _build_detail(
        self,
        row: DeviationLedger,
        *,
        viewer_id: uuid.UUID | None = None,
        viewer_is_superuser: bool = False,
    ) -> LedgerDetail:
        flow: FlowContext = await build_flow_context(self.db, row)
        viewer_is_module_admin = await self._viewer_is_module_admin(viewer_id)
        opinion_ids, investigation_ids, uploader_ids, version_ids = _collect_detail_user_ids(row)
        extra_ids = set(opinion_ids) | set(investigation_ids) | set(uploader_ids) | set(version_ids)
        profiles = await self._load_user_profiles(row, extra_ids)
        names = {key: profile.name for key, profile in profiles.items()}
        now = datetime.now(UTC)
        item = self._to_item(row, names, profiles, flow.contacts, flow.directory, now)

        current_step = (
            row.returned_step if row.status == LedgerStatus.RETURNED.value else STATUS_TO_STEP.get(row.status)
        )
        actions = _allowed_actions(
            row,
            current_step,
            flow,
            viewer_id=viewer_id,
            viewer_is_superuser=viewer_is_superuser,
        )
        return_targets = self._return_targets(row, current_step, flow, actions)
        step_models = []
        for definition in STEP_DEFS.values():
            applicable, skip_reason, auto_skip = step_note(row, definition.step)
            step_models.append(
                LedgerStep(
                    step=definition.step,
                    label=definition.label,
                    status=definition.status,
                    role_label=definition.role_label,
                    handlers=[
                        StepHandlerPerson(id=ref.id, name=ref.name, avatar_url=ref.avatar_url)
                        for ref in flow.refs(definition.step)
                    ],
                    applicable=applicable,
                    skip_reason=skip_reason,
                    auto_skip=auto_skip,
                    system=definition.system,
                    sub_items=[
                        CrossDeptStepSubItem(**payload)
                        for payload in cross_dept_row_payloads(row, flow.contacts, flow.directory)
                    ]
                    if definition.step == CROSS_DEPT_STEP and applicable
                    else [],
                )
            )

        is_investigator = viewer_id is not None and (
            viewer_is_superuser
            or viewer_id == row.reporter_id
            or viewer_id in set(row.handler_ids or [])
            or _is_cross_dept_investigator(row, viewer_id)
        )
        investigation_step = (
            row.returned_step if row.status == LedgerStatus.RETURNED.value else STATUS_TO_STEP.get(row.status)
        )
        can_edit_investigation = is_investigator and (
            viewer_is_superuser or investigation_step in _INVESTIGATION_DOC_STEPS
        )
        editable = row.status == LedgerStatus.PENDING_AI_ANALYSIS.value or (
            (row.status == LedgerStatus.RETURNED.value or bool(row.returned_step)) and is_investigator
        )
        can_edit_cross_dept = editable or (
            row.status == LedgerStatus.PENDING_INVESTIGATION.value
            and is_investigator
            and not any(is_cross_dept_row_approved(entry) for entry in cross_dept_review_rows(row))
        )

        item_fields = item.model_dump()
        item_fields.pop("can_delete", None)
        item_fields.pop("can_manage_edit", None)
        item_fields.pop("reason_category", None)
        item_fields.pop("source", None)
        return LedgerDetail(
            **item_fields,
            discovery_time=row.discovery_time,
            discovery_location=row.discovery_location,
            discoverer_name=names.get(str(row.discoverer_id)),
            discoverer=_person(profiles, row.discoverer_id),
            affected_items=row.affected_items,
            batch_number=row.batch_number,
            description=row.description,
            needs_cross_dept_review=row.needs_cross_dept_review,
            reason_category=row.reason_category,
            source=row.source,
            handler_ids=list(row.handler_ids or []),
            cross_dept_reviewers=[
                self._build_cross_dept_item(entry, flow, names, row, viewer_id, viewer_is_superuser)
                for entry in cross_dept_review_rows(row)
            ],
            attachments=[
                AttachmentItem(
                    file_id=uuid.UUID(str(entry.get("file_id"))),
                    file_name=str(entry.get("file_name") or "attachment"),
                    size=int(entry.get("size") or 0),
                    content_type=entry.get("content_type"),
                    uploaded_by=_as_uuid(entry.get("uploaded_by")),
                    uploaded_by_name=entry.get("uploaded_by_name") or names.get(str(entry.get("uploaded_by"))),
                    uploaded_by_avatar=_avatar_of(profiles, entry.get("uploaded_by")),
                    uploaded_at=_as_datetime(entry.get("uploaded_at")),
                    kind=str(entry.get("kind") or "report"),
                )
                for entry in _live_attachments(row)
                if _is_uuid(entry.get("file_id"))
            ],
            ai_analysis=AiAnalysisData(**row.ai_analysis) if row.ai_analysis else None,
            investigation_records=[
                InvestigationRecordItem(
                    content=str(entry.get("content") or ""),
                    department=entry.get("department"),
                    nonconformity_description=str(entry.get("nonconformity_description") or ""),
                    root_cause_analysis=str(entry.get("root_cause_analysis") or ""),
                    risk_assessment=str(entry.get("risk_assessment") or ""),
                    capa_proposals=[
                        _capa_item(capa, names)
                        for capa in (entry.get("capa_proposals") or [])
                        if isinstance(capa, dict)
                    ],
                    urgent_measures=str(entry.get("urgent_measures") or "") or None,
                    attachments=[
                        AttachmentItem(
                            file_id=uuid.UUID(str(att.get("file_id"))),
                            file_name=str(att.get("file_name") or "attachment"),
                            size=int(att.get("size") or 0),
                            content_type=att.get("content_type"),
                            uploaded_by=_as_uuid(att.get("uploaded_by")),
                            uploaded_by_name=att.get("uploaded_by_name"),
                            uploaded_at=_as_datetime(att.get("uploaded_at")),
                            kind=str(att.get("kind") or "report"),
                        )
                        for att in (entry.get("attachments") or [])
                        if isinstance(att, dict) and _is_uuid(att.get("file_id"))
                    ],
                    author_id=_as_uuid(entry.get("author_id")),
                    author_name=entry.get("author_name") or names.get(str(entry.get("author_id"))),
                    author_avatar=_avatar_of(profiles, entry.get("author_id")),
                    create_time=_as_datetime(entry.get("create_time")),
                )
                for entry in (row.investigation_records or [])
                if isinstance(entry, dict)
            ],
            review_opinions=[
                ReviewOpinionItem(
                    step=str(entry.get("step") or ""),
                    step_label=entry.get("step_label") or _step_label(entry.get("step")),
                    result=str(entry.get("result") or ""),
                    author_id=_as_uuid(entry.get("author_id")),
                    author_name=entry.get("author_name"),
                    author_avatar=_avatar_of(profiles, entry.get("author_id")),
                    content=str(entry.get("content") or ""),
                    is_override=bool(entry.get("is_override")),
                    override_kind=entry.get("override_kind"),
                    override_reason=entry.get("override_reason"),
                    create_time=_as_datetime(entry.get("create_time")),
                    edited_at=_as_datetime(entry.get("edited_at")),
                    edited_by_id=_as_uuid(entry.get("edited_by_id")),
                    edited_by_name=entry.get("edited_by_name"),
                    edit_count=int(entry.get("edit_count") or 0),
                    original_content=entry.get("original_content"),
                )
                for entry in (row.review_opinions or [])
            ],
            report_content=row.report_content,
            report_versions=[
                ReportVersionItem(
                    content=str(entry.get("content") or ""),
                    editor_id=_as_uuid(entry.get("editor_id")),
                    editor_name=entry.get("editor_name") or names.get(str(entry.get("editor_id"))),
                    editor_avatar=_avatar_of(profiles, entry.get("editor_id")),
                    edit_time=_as_datetime(entry.get("edit_time")),
                    change_summary=entry.get("change_summary"),
                )
                for entry in (row.report_versions or [])
            ],
            steps=step_models,
            current_step=current_step,
            current_step_label=_step_label(current_step),
            status_updated_at=row.status_updated_at,
            can_operate=bool(actions),
            allowed_actions=actions,
            viewer_is_quality_head=viewer_id is not None
            and viewer_id in set(flow.handlers.get("quality_head_review", [])),
            viewer_is_superuser=viewer_is_superuser,
            editable=editable,
            can_edit_investigation=can_edit_investigation,
            can_edit_cross_dept=can_edit_cross_dept,
            can_delete_attachment=_can_delete_attachment(row, viewer_id, viewer_is_superuser),
            can_delete=_can_delete_ledger(
                row,
                viewer_id,
                viewer_is_superuser,
                set(flow.handlers.get("quality_head_review", [])),
                viewer_is_module_admin=viewer_is_module_admin,
            ),
            can_early_close=_can_early_close_ledger(
                row,
                viewer_is_superuser=viewer_is_superuser,
                viewer_is_module_admin=viewer_is_module_admin,
            ),
            can_manage_edit=viewer_is_superuser or viewer_is_module_admin,
            ai_analysis_saved=_has_saved_ai_analysis(row),
            can_upload_report=can_edit_investigation and _has_saved_ai_analysis(row),
            default_analysis_type=constants.default_analysis_type(current_step),
            investigation_drafts=[
                InvestigationDraftItem(
                    author_id=_as_uuid(entry.get("author_id")),
                    author_name=entry.get("author_name") or names.get(str(entry.get("author_id"))),
                    author_avatar=_avatar_of(profiles, entry.get("author_id")),
                    department=entry.get("department"),
                    nonconformity_description=str(entry.get("nonconformity_description") or ""),
                    root_cause_analysis=str(entry.get("root_cause_analysis") or ""),
                    risk_assessment=str(entry.get("risk_assessment") or ""),
                    capa_proposals=[
                        DraftCapaItem(**capa) for capa in (entry.get("capa_proposals") or []) if isinstance(capa, dict)
                    ],
                    has_urgent=bool(entry.get("has_urgent")),
                    urgent_measures=str(entry.get("urgent_measures") or "") or None,
                    attachment_file_ids=[
                        uuid.UUID(str(file_id))
                        for file_id in (entry.get("attachment_file_ids") or [])
                        if _is_uuid(file_id)
                    ],
                    updated_at=_as_datetime(entry.get("updated_at")),
                )
                for entry in (row.investigation_drafts or [])
                if isinstance(entry, dict) and viewer_id is not None and _as_uuid(entry.get("author_id")) == viewer_id
            ],
            return_targets=return_targets,
            countersigns=self._build_countersign_items(row, profiles, names, viewer_id),
        )

    @staticmethod
    def _return_targets(
        row: DeviationLedger,
        current_step: str | None,
        flow: FlowContext,
        actions: Sequence[str],
    ) -> list[ReturnTargetItem]:
        """当前查看人可退回的前置环节；无退回权限时返回空列表（前端据此隐藏弹窗数据）。"""
        if not current_step or "reject" not in actions:
            return []
        return [
            ReturnTargetItem(
                step=step,
                label=STEP_DEFS[step].label,
                role_label=STEP_DEFS[step].role_label,
                handlers=[
                    StepHandlerPerson(id=ref.id, name=ref.name, avatar_url=ref.avatar_url) for ref in flow.refs(step)
                ],
            )
            for step in returnable_steps(row, current_step, flow.handlers)
        ]

    @staticmethod
    def _build_countersign_items(
        row: DeviationLedger,
        profiles: dict[str, _UserProfile],
        names: dict[str, str],
        viewer_id: uuid.UUID | None,
    ) -> list[CountersignRoundItem]:
        """仅返回进行中的加签轮次；已完成 / 已退回 / 已撤回的轮次保留在库内用于追溯。"""
        items: list[CountersignRoundItem] = []
        for entry in row.countersigns or []:
            if not isinstance(entry, dict) or entry.get("state") != COUNTERSIGN_STATE_ACTIVE:
                continue
            round_id = _as_uuid(entry.get("id"))
            if round_id is None:
                continue
            step = str(entry.get("step") or "")
            department = str(entry.get("department") or "").strip() or None
            step_label = _step_label(step) or step
            if department:
                step_label = f"{step_label}（{department}）"
            approvers: list[CountersignApproverItem] = []
            for approver in entry.get("approvers") or []:
                if not isinstance(approver, dict):
                    continue
                approver_id = _as_uuid(approver.get("user_id"))
                if approver_id is None:
                    continue
                approvers.append(
                    CountersignApproverItem(
                        user_id=approver_id,
                        name=str(approver.get("user_name") or names.get(str(approver_id)) or "-"),
                        avatar_url=_avatar_of(profiles, approver_id),
                        kind=str(approver.get("kind") or COUNTERSIGN_KIND_ADDED),
                        state=str(approver.get("state") or COUNTERSIGN_APPROVER_PENDING),
                        content=(str(approver.get("content")) if approver.get("content") is not None else None),
                        acted_at=_as_datetime(approver.get("acted_at")),
                    )
                )
            items.append(
                CountersignRoundItem(
                    id=round_id,
                    step=step,
                    step_label=step_label,
                    department=department,
                    created_by=_as_uuid(entry.get("created_by")),
                    created_by_name=(
                        str(entry.get("created_by_name") or "") or names.get(str(entry.get("created_by"))) or None
                    ),
                    created_at=_as_datetime(entry.get("created_at")),
                    approvers=approvers,
                    can_withdraw=countersign_can_withdraw(entry, viewer_id),
                )
            )
        return items

    @staticmethod
    def _build_cross_dept_item(
        entry: dict[str, Any],
        flow: FlowContext,
        names: dict[str, str],
        row: DeviationLedger,
        viewer_id: uuid.UUID | None,
        viewer_is_superuser: bool,
    ) -> CrossDeptReviewerItem:
        """跨部门行输出：审核人解析（行内负责人优先）+ 两节点状态 + 查看人可操作标记。"""
        reviewer_ids = cross_dept_row_reviewer_ids(entry, flow.contacts, flow.directory)
        investigator_ids_resolved = cross_dept_row_investigator_ids(entry, flow.directory)
        approved = is_cross_dept_row_approved(entry)
        investigated = is_cross_dept_row_investigated(entry)
        dept_head_id = _as_uuid(entry.get("dept_head_id"))
        in_cross_step = row.status == LedgerStatus.PENDING_CROSS_DEPT_HEAD_REVIEW.value
        is_quality_head = viewer_id is not None and viewer_id in set(flow.handlers.get("quality_head_review", []))
        department_name = str(entry.get("department") or "").strip()
        active_round = find_active_countersign(row, CROSS_DEPT_STEP, department_name)
        round_approver = (
            find_countersign_approver(active_round, viewer_id)
            if active_round is not None and viewer_id is not None
            else None
        )
        base_can_approve = bool(
            not approved
            and (not cross_dept_row_requires_investigation(entry) or investigated)
            and in_cross_step
            and viewer_id is not None
            and (viewer_is_superuser or is_quality_head or viewer_id in set(reviewer_ids))
        )
        base_can_reject = bool(
            in_cross_step
            and viewer_id is not None
            and (viewer_is_superuser or is_quality_head or viewer_id in set(reviewer_ids))
        )
        if active_round is not None:
            if round_approver is not None and round_approver.get("state") == COUNTERSIGN_APPROVER_PENDING:
                can_approve = bool(
                    not approved
                    and (not cross_dept_row_requires_investigation(entry) or investigated)
                    and in_cross_step
                )
                can_reject = bool(in_cross_step)
                can_add_sign = bool(
                    in_cross_step
                    and viewer_id is not None
                    and str(active_round.get("created_by") or "") == str(viewer_id)
                    and round_approver.get("kind") == COUNTERSIGN_KIND_ORIGINAL
                )
            else:
                can_approve = False
                can_reject = False
                can_add_sign = False
        else:
            can_approve = base_can_approve
            can_reject = base_can_reject
            can_add_sign = bool(
                not approved
                and in_cross_step
                and viewer_id is not None
                and (viewer_is_superuser or is_quality_head or viewer_id in set(reviewer_ids))
            )
        return CrossDeptReviewerItem(
            department=str(entry.get("department") or ""),
            investigator_ids=[uuid.UUID(token) for token in (entry.get("investigator_ids") or []) if _is_uuid(token)],
            investigator_names=[names.get(str(token), "-") for token in (entry.get("investigator_ids") or [])],
            dept_head_id=dept_head_id,
            dept_head_name=names.get(str(entry.get("dept_head_id") or ""), None) if entry.get("dept_head_id") else None,
            reviewer_names=[flow.directory.name(uid) or "-" for uid in reviewer_ids],
            investigate_state=(
                CROSS_DEPT_INVESTIGATION_SUBMITTED if investigated else CROSS_DEPT_INVESTIGATION_PENDING
            ),
            investigate_submitted_name=str(entry.get("investigate_submitted_name") or "") or None,
            investigate_submitted_at=_as_datetime(entry.get("investigate_submitted_at")),
            review_state=CROSS_DEPT_ROW_APPROVED if approved else CROSS_DEPT_ROW_PENDING,
            approved_by=_as_uuid(entry.get("approved_by")),
            approved_name=str(entry.get("approved_name") or "") or None,
            approved_at=_as_datetime(entry.get("approved_at")),
            opinion=str(entry.get("opinion") or "") or None,
            can_approve=can_approve,
            can_reject=can_reject,
            can_investigate=bool(
                not approved
                and in_cross_step
                and viewer_id is not None
                and (viewer_is_superuser or viewer_id in set(investigator_ids_resolved))
            ),
            can_add_sign=can_add_sign,
        )

    async def _load_user_profiles(
        self, row: DeviationLedger, extra_ids: Iterable[uuid.UUID]
    ) -> dict[str, _UserProfile]:
        ids: set[uuid.UUID] = set(extra_ids)
        ids.add(row.discoverer_id)
        ids.add(row.reporter_id)
        ids.update(row.handler_ids or [])
        ids.update(_capa_executor_ids(row))
        if not ids:
            return {}
        briefs = await identity_public_api.resolve_user_briefs(self.db, ids)
        return {
            str(user_id): _UserProfile(id=user_id, name=brief.name or "-", avatar_url=brief.avatar_url)
            for user_id, brief in briefs.items()
        }

    # ── 内部：列表组装 ────────────────────────────────────────────────

    def _resolve_handler(
        self,
        row: DeviationLedger,
        contacts: dict[str, Any],
        directory: HandlerDirectory,
    ) -> str | None:
        """按状态推导当前处理人：先按部门联系人解析，为空回落角色名。"""
        step = row.returned_step if row.status == LedgerStatus.RETURNED.value else STATUS_TO_STEP.get(row.status)
        if step:
            handlers = resolve_step_handlers(row, contacts, directory).get(step, [])
            names = [ref.name for ref in directory.refs(handlers)]
            if names:
                return "、".join(names)
        return constants.HANDLER_ROLE_LABELS.get(row.status)

    def _overdue(self, row: DeviationLedger, now: datetime) -> tuple[bool, int]:
        """超期判定：待办状态且 now - status_updated_at 超过环节阈值。"""
        threshold = constants.STEP_OVERDUE_DAYS.get(row.status)
        if threshold is None or not row.status.startswith("pending_") or row.status_updated_at is None:
            return False, 0
        updated = row.status_updated_at
        if updated.tzinfo is None:
            updated = updated.replace(tzinfo=UTC)
        elapsed_days = int((now - updated).total_seconds() // 86400)
        overdue_days = elapsed_days - threshold
        if overdue_days > 0:
            return True, overdue_days
        return False, 0

    def _to_item(
        self,
        row: DeviationLedger,
        names: dict[str, str],
        profiles: dict[str, _UserProfile],
        contacts: dict[str, Any],
        directory: HandlerDirectory,
        now: datetime,
        *,
        viewer_id: uuid.UUID | None = None,
        viewer_is_superuser: bool = False,
        viewer_is_module_admin: bool = False,
    ) -> LedgerItem:
        is_overdue, overdue_days = self._overdue(row, now)
        handlers = resolve_step_handlers(row, contacts, directory)
        handler_names = [names.get(str(handler_id), "-") for handler_id in (row.handler_ids or [])]
        return LedgerItem(
            id=row.id,
            code=row.code,
            final_code=row.final_code,
            display_code=row.final_code or row.code,
            title=row.title,
            department=row.department,
            discovery_date=row.discovery_date,
            status=row.status,
            status_label=constants.status_label(row.status),
            is_overdue=is_overdue,
            overdue_days=overdue_days,
            current_handler=self._resolve_handler(row, contacts, directory),
            current_handlers=self._current_handler_people(row, contacts, directory),
            deviation_level=row.deviation_level,
            level_label=constants.level_label(row.deviation_level),
            reason_category=row.reason_category,
            source=row.source,
            reporter_name=names.get(str(row.reporter_id)),
            reporter=_person(profiles, row.reporter_id),
            handler_names=handler_names,
            handlers=[
                person
                for person in (_person(profiles, handler_id) for handler_id in (row.handler_ids or []))
                if person is not None
            ],
            returned_step=row.returned_step,
            returned_step_label=_step_label(row.returned_step),
            returned_by=row.returned_by,
            returned_by_name=row.returned_by_name,
            returned_at=row.returned_at,
            returned_from_step=row.returned_from_step,
            returned_from_step_label=_step_label(row.returned_from_step),
            can_delete=_can_delete_ledger(
                row,
                viewer_id,
                viewer_is_superuser,
                set(handlers.get("quality_head_review", [])),
                viewer_is_module_admin=viewer_is_module_admin,
            ),
            can_manage_edit=viewer_is_superuser or viewer_is_module_admin,
            created_at=row.created_at,
        )

    def _current_handler_people(
        self,
        row: DeviationLedger,
        contacts: dict[str, Any],
        directory: HandlerDirectory,
    ) -> list[StepHandlerPerson]:
        """当前处理人（含头像）：与 ``current_handler`` 同一解析口径。"""
        step = row.returned_step if row.status == LedgerStatus.RETURNED.value else STATUS_TO_STEP.get(row.status)
        if not step:
            return []
        refs = directory.refs(resolve_step_handlers(row, contacts, directory).get(step, []))
        return [StepHandlerPerson(id=ref.id, name=ref.name, avatar_url=ref.avatar_url) for ref in refs]

    # ── 内部：通知 ────────────────────────────────────────────────────

    def _name_of(self, outcome: TransitionOutcome, user_id: uuid.UUID) -> str:
        return outcome.directory.name(user_id) or "-"

    def _schedule_closed_notice(self, outcome: TransitionOutcome) -> None:
        """关闭通知：上报人 + 所属 QA + 调查人 + 群聊（系统自动确认 / 历史手工录编号共用）。

        所属 QA 取本部门联系人配置的 ``qa_review`` 处理人；未配置（或该环节被自动跳过）时
        只通知其余对象并记一条告警，便于排查「没人收到关闭通知」。
        """
        ledger = outcome.ledger
        notice = notify.to_notice(ledger, reporter_name=self._name_of(outcome, ledger.reporter_id))
        targets: list[HandlerRef] = []

        def _add(ref: HandlerRef | None) -> None:
            if ref is not None and all(existing.id != ref.id for existing in targets):
                targets.append(ref)

        _add(outcome.directory.ref(ledger.reporter_id))
        own_qa_refs = outcome.refs_for("qa_review")
        if not own_qa_refs:
            logger.warning(
                "deviation closed notice: own QA not configured",
                extra={
                    "app_module": "quality",
                    "ledger_id": str(ledger.id),
                    "department": ledger.department,
                },
            )
        for ref in own_qa_refs:
            _add(ref)
        for ref in outcome.directory.refs(list(ledger.handler_ids or [])):
            _add(ref)
        notify.spawn(notify.notify_closed(notice, actor_name=outcome.actor_name, recipients=targets))

    def _schedule_transition_notice(self, outcome: TransitionOutcome) -> None:
        """提交成功后异步发送流转通知（不阻塞接口、不影响事务）。

        退回通知发给「目标环节」处理人（新语义下状态已落到该环节待办），并抄送上报人。
        质量负责人通过后流程直接关闭，改发「偏差已关闭」通知。
        """
        if outcome.countersign_pending:
            #: 会签尚未集齐，流程未离开原节点，不发送下一环节流转通知
            return
        if outcome.next_status == LedgerStatus.CLOSED.value:
            self._schedule_closed_notice(outcome)
            return
        ledger = outcome.ledger
        next_step = STATUS_TO_STEP.get(outcome.next_status)
        deadline_days: int | None
        if outcome.result == REJECTED:
            recipients = list(outcome.next_handlers)
            reporter = outcome.directory.ref(ledger.reporter_id)
            if reporter is not None and all(ref.id != reporter.id for ref in recipients):
                recipients.append(reporter)
            next_role_label = STEP_DEFS[next_step].role_label if next_step else "上报人/调查人"
            deadline_days = None
        else:
            recipients = outcome.next_handlers
            next_role_label = STEP_DEFS[next_step].role_label if next_step else ""
            deadline_days = constants.STEP_OVERDUE_DAYS.get(outcome.next_status)
        cross_recipients: list[HandlerRef] = []
        if outcome.next_status == LedgerStatus.PENDING_CROSS_DEPT_HEAD_REVIEW.value:
            cross_recipients = outcome.refs_for("cross_dept_head_review")
        notice = notify.to_notice(ledger, reporter_name=self._name_of(outcome, ledger.reporter_id))
        notify.spawn(
            notify.notify_transition(
                notice,
                step_label=STEP_DEFS[outcome.step].label,
                result=outcome.result,
                content=outcome.content,
                actor_name=outcome.actor_name,
                next_status_label=constants.status_label(outcome.next_status),
                recipients=recipients,
                reporter=outcome.directory.ref(ledger.reporter_id),
                cross_recipients=cross_recipients,
                next_role_label=next_role_label,
                return_step_label=_step_label(ledger.returned_step) if outcome.result == REJECTED else None,
                elapsed_hours=outcome.elapsed_hours,
                deadline_days=deadline_days,
            )
        )

    async def _schedule_countersign_notice(
        self,
        ledger: DeviationLedger,
        *,
        step: str,
        department: str | None,
        added_ids: Sequence[uuid.UUID],
        actor_name: str,
    ) -> None:
        """加签发起后给新增加签人发飞书邀请（失败只记日志，不影响接口）。"""
        if not added_ids:
            return
        flow = await build_flow_context(self.db, ledger)
        recipients = flow.directory.refs(list(added_ids))
        if not recipients:
            return
        reporter_ref = flow.directory.ref(ledger.reporter_id)
        notice = notify.to_notice(ledger, reporter_name=reporter_ref.name if reporter_ref else "-")
        step_label = STEP_DEFS[step].label
        if step == CROSS_DEPT_STEP and department:
            step_label = f"{step_label}（{department.strip()}）"
        notify.spawn(
            notify.notify_countersign(
                notice,
                step_label=step_label,
                actor_name=actor_name,
                recipients=recipients,
            )
        )

    def _schedule_cross_dept_row_reject_notice(self, outcome: TransitionOutcome, *, department: str) -> None:
        """跨部门单行退回：只通知该行的调查人与审核人，并抄送上报人。"""
        ledger = outcome.ledger
        recipients = list(outcome.next_handlers)
        reporter = outcome.directory.ref(ledger.reporter_id)
        if reporter is not None and all(ref.id != reporter.id for ref in recipients):
            recipients.append(reporter)
        if not recipients:
            return
        notice = notify.to_notice(ledger, reporter_name=self._name_of(outcome, ledger.reporter_id))
        notify.spawn(
            notify.notify_transition(
                notice,
                step_label=f"{STEP_DEFS[CROSS_DEPT_STEP].label}（{department}）",
                result=REJECTED,
                content=outcome.content,
                actor_name=outcome.actor_name,
                next_status_label=constants.status_label(outcome.next_status),
                recipients=recipients,
                reporter=None,
                next_role_label="该部门调查人/部门负责人",
                return_step_label=STEP_DEFS[CROSS_DEPT_STEP].label,
                elapsed_hours=outcome.elapsed_hours,
            )
        )

    # ── 内部：权限 ────────────────────────────────────────────────────

    async def _current_review_step(self, ledger_id: uuid.UUID) -> str:
        row = await self.repo.get_by_id(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        if row.status == LedgerStatus.RETURNED.value:
            return row.returned_step or ""
        return STATUS_TO_STEP.get(row.status, "")

    async def _can_edit_analysis(
        self,
        row: DeviationLedger,
        actor_id: uuid.UUID,
        actor_is_superuser: bool,
    ) -> bool:
        """AI 分析权限：上报人 / 调查人 / 当前环节处理人 / 质量负责人，超管放行。"""
        if actor_is_superuser or actor_id == row.reporter_id:
            return True
        if actor_id in set(row.handler_ids or []):
            return True
        flow = await build_flow_context(self.db, row)
        step = _current_step(row)
        return actor_id in set(flow.handlers.get(step or "", [])) or actor_id in set(
            flow.handlers.get("quality_head_review", [])
        )

    # ── AI 分析历史 ────────────────────────────────────────────────────

    async def list_ai_analysis_records(
        self,
        ledger_id: uuid.UUID,
        *,
        analysis_type: str | None = None,
        document_version: int | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> AiAnalysisRecordListData:
        """按时间倒序返回分析记录，支持按类型 / 文档版本切换。"""
        row = await self.repo.get_by_id(ledger_id)
        if row is None:
            raise NotFoundException("偏差记录不存在")
        records, total = await self.ai_repo.list_by_ledger(
            ledger_id,
            analysis_type=analysis_type,
            document_version=document_version,
            page=page,
            page_size=page_size,
        )
        profiles = await self._load_record_profiles(records)
        versions = await self.ai_repo.versions(ledger_id)
        return AiAnalysisRecordListData(
            items=[_ai_record_item(record, profiles) for record in records],
            total=total,
            page=page,
            page_size=page_size,
            versions=versions,
        )

    async def get_ai_analysis_record(self, ledger_id: uuid.UUID, record_id: uuid.UUID) -> AiAnalysisRecordItem:
        """单条分析记录详情。"""
        record = await self.ai_repo.get(ledger_id, record_id)
        if record is None:
            raise NotFoundException("分析记录不存在")
        profiles = await self._load_record_profiles([record])
        return _ai_record_item(record, profiles)

    async def compare_ai_analysis_records(
        self,
        ledger_id: uuid.UUID,
        base_id: uuid.UUID,
        target_id: uuid.UUID,
    ) -> AiAnalysisCompareData:
        """两次分析对比：按问题清单做差集（新增 / 已整改 / 仍存在），并给出四段文本差异。"""
        if base_id == target_id:
            raise BadRequestException("请选择两条不同的分析记录进行对比")
        base = await self.ai_repo.get(ledger_id, base_id)
        target = await self.ai_repo.get(ledger_id, target_id)
        if base is None or target is None:
            raise NotFoundException("分析记录不存在")
        base_data = _analysis_result(base)
        target_data = _analysis_result(target)
        base_issues = _issue_map(base_data)
        target_issues = _issue_map(target_data)
        added = [target_issues[key] for key in target_issues.keys() - base_issues.keys()]
        resolved = [base_issues[key] for key in base_issues.keys() - target_issues.keys()]
        persisting = [target_issues[key] for key in target_issues.keys() & base_issues.keys()]
        field_diff = [
            AiFieldDiffItem(field=field, base=_text(base_data.get(field)), target=_text(target_data.get(field)))
            for field in ("description", "reason", "risk_assessment", "capa_suggestion")
            if _text(base_data.get(field)) != _text(target_data.get(field))
        ]
        return AiAnalysisCompareData(
            base_id=base.id,
            target_id=target.id,
            base_label=_record_label(base),
            target_label=_record_label(target),
            added=added,
            resolved=resolved,
            persisting=persisting,
            field_diff=field_diff,
        )

    async def _load_record_profiles(self, records: Sequence[DeviationAiAnalysisRecord]) -> dict[str, _UserProfile]:
        ids: set[uuid.UUID] = {record.actor_id for record in records if record.actor_id is not None}
        if not ids:
            return {}
        briefs = await identity_public_api.resolve_user_briefs(self.db, ids)
        return {
            str(user_id): _UserProfile(id=user_id, name=brief.name or "-", avatar_url=brief.avatar_url)
            for user_id, brief in briefs.items()
        }

    def _assert_can_edit_description_images(
        self,
        row: DeviationLedger,
        actor_id: uuid.UUID,
        *,
        actor_is_superuser: bool = False,
    ) -> None:
        """偏差描述图片随基础信息维护：口径与 ``update()`` 的基础信息编辑保持一致。"""
        is_returned = row.status == LedgerStatus.RETURNED.value or bool(row.returned_step)
        if row.status not in _EDITABLE_STATUSES and not is_returned:
            raise BadRequestException("当前状态不允许修改偏差描述图片")
        if is_returned and not actor_is_superuser:
            actors = set(row.handler_ids or []) | {row.reporter_id}
            if actor_id not in actors:
                raise ForbiddenException("只有上报人或调查人可以修改已退回偏差的描述图片")

    def _assert_can_edit_investigation(
        self,
        row: DeviationLedger,
        actor_id: uuid.UUID,
        *,
        actor_is_superuser: bool = False,
    ) -> None:
        """调查记录 / 调查文档的编辑校验：待 AI 分析、调查中与审核阶段均允许，限调查人与上报人。

        跨部门行的调查人同样可编辑（用于上传本部门调查报告），否则附件路线无法提交。
        """
        step = row.returned_step if row.status == LedgerStatus.RETURNED.value else STATUS_TO_STEP.get(row.status)
        if step not in _INVESTIGATION_DOC_STEPS and not actor_is_superuser:
            raise BadRequestException("当前状态不允许编辑调查记录与调查文档")
        actors = set(row.handler_ids or []) | {row.reporter_id}
        if not actor_is_superuser and actor_id not in actors and not _is_cross_dept_investigator(row, actor_id):
            raise ForbiddenException("只有调查人可以编辑调查记录与调查文档")

    def _assert_can_delete_attachment(
        self,
        row: DeviationLedger,
        actor_id: uuid.UUID,
        *,
        actor_is_superuser: bool = False,
    ) -> None:
        """附件删除窗口：仅调查节点、本人提交前；提交后附件只能预览与下载。"""
        if actor_is_superuser:
            return
        stage = _investigation_stage(row)
        if stage == "investigation":
            if actor_id not in (set(row.handler_ids or []) | {row.reporter_id}):
                raise ForbiddenException("只有调查人可以删除调查附件")
            return
        if stage == CROSS_DEPT_STEP:
            target = str(actor_id)
            mine = [
                entry
                for entry in cross_dept_review_rows(row)
                if target in {str(token) for token in (entry.get("investigator_ids") or [])}
            ]
            if not mine:
                raise ForbiddenException("只有该部门调查人可以删除调查附件")
            if all(is_cross_dept_row_approved(entry) or is_cross_dept_row_investigated(entry) for entry in mine):
                raise BadRequestException("本部门调查已提交，附件只能预览与下载")
            return
        raise BadRequestException("提交后调查附件只能预览与下载；删除仅在调查节点、本人提交前开放")


# ── 模块级辅助 ────────────────────────────────────────────────────────


# ── AI 分析 / 删除矩阵辅助 ────────────────────────────────────────────


class _AnalysisDocument(NamedTuple):
    """分析所针对的报告附件上下文。"""

    file_id: uuid.UUID
    name: str
    version: int
    hash: str


def _current_step(row: DeviationLedger) -> str | None:
    """当前所处环节（退回后取修改责任环节）。"""
    if row.status == LedgerStatus.RETURNED.value:
        return row.returned_step
    return STATUS_TO_STEP.get(row.status)


def _has_saved_ai_analysis(row: DeviationLedger) -> bool:
    """是否已有保存成功的 AI 分析（上传调查报告 / 提交审核的前置条件）。"""
    data = row.ai_analysis or {}
    if any(_text(data.get(field)) for field in ("description", "reason", "risk_assessment", "capa_suggestion")):
        return True
    return bool(_normalize_issues(data.get("issues")))


def _resolve_analysis_document(
    row: DeviationLedger,
    file_id: uuid.UUID | None = None,
) -> _AnalysisDocument | None:
    """定位分析针对的报告附件：显式 file_id 优先，缺省取最新一份报告。"""
    reports = [
        entry
        for entry in _live_attachments(row)
        if str(entry.get("kind") or "report") == "report" and _is_uuid(entry.get("file_id"))
    ]
    reports.sort(key=lambda entry: str(entry.get("uploaded_at") or ""))
    target: dict[str, Any] | None = None
    if file_id is not None:
        target = next((entry for entry in reports if str(entry.get("file_id")) == str(file_id)), None)
        if target is None:
            raise BadRequestException("分析所针对的报告附件不存在")
    elif reports:
        target = reports[-1]
    if target is None:
        return None
    raw = "|".join(str(target.get(key) or "") for key in ("file_id", "file_name", "size", "uploaded_at"))
    return _AnalysisDocument(
        file_id=uuid.UUID(str(target["file_id"])),
        name=str(target.get("file_name") or "attachment"),
        version=reports.index(target) + 1,
        hash=hashlib.sha256(raw.encode("utf-8")).hexdigest(),
    )


def _normalize_issues(value: Any) -> list[AiIssueItem]:
    """把 LLM 返回的问题清单归一化为固定结构（最多 50 条）。"""
    if not isinstance(value, list):
        return []
    issues: list[AiIssueItem] = []
    for item in value[:50]:
        if isinstance(item, dict):
            quote = str(item.get("quote") or item.get("text") or "").strip()
            if not quote:
                continue
            issues.append(
                AiIssueItem(
                    issue_type=str(item.get("issue_type") or item.get("type") or "logic")[:32] or "logic",
                    severity=str(item.get("severity") or "medium")[:16] or "medium",
                    quote=quote[:1000],
                    suggestion=str(item.get("suggestion") or "")[:2000],
                )
            )
        elif isinstance(item, str) and item.strip():
            issues.append(AiIssueItem(quote=item.strip()[:1000]))
    return issues


def _analysis_result(record: DeviationAiAnalysisRecord) -> dict[str, Any]:
    """分析记录的结果字典（容错非 dict 脏数据）。"""
    return record.result if isinstance(record.result, dict) else {}


def _issue_map(data: Mapping[str, Any]) -> dict[tuple[str, str], AiIssueItem]:
    """问题清单的归一化索引：类型 + 去空白小写引文。"""
    result: dict[tuple[str, str], AiIssueItem] = {}
    for issue in _normalize_issues(data.get("issues")):
        key = (issue.issue_type, " ".join(issue.quote.split()).lower())
        result.setdefault(key, issue)
    return result


def _record_label(record: DeviationAiAnalysisRecord) -> str:
    created = record.created_at
    stamp = created.strftime("%Y-%m-%d %H:%M") if created else "-"
    version = f"V{record.document_version}" if record.document_version else "无版本"
    return f"{stamp} · {record.actor_name or '-'} · {version}"


def _ai_record_item(
    record: DeviationAiAnalysisRecord,
    profiles: Mapping[str, _UserProfile],
) -> AiAnalysisRecordItem:
    data = _analysis_result(record)
    profile = profiles.get(str(record.actor_id)) if record.actor_id else None
    return AiAnalysisRecordItem(
        id=record.id,
        ledger_id=record.ledger_id,
        analysis_type=record.analysis_type,
        analysis_type_label=constants.analysis_type_label(record.analysis_type),
        result=AiAnalysisData(
            description=_text(data.get("description")),
            reason=_text(data.get("reason")),
            risk_assessment=_text(data.get("risk_assessment")),
            capa_suggestion=_text(data.get("capa_suggestion")),
            issues=_normalize_issues(data.get("issues")),
            analysis_type=str(data.get("analysis_type") or record.analysis_type),
            model=record.model,
            generated_at=_as_datetime(data.get("generated_at")),
        ),
        model=record.model,
        prompt_version=record.prompt_version,
        document_file_id=record.document_file_id,
        document_name=record.document_name,
        document_version=record.document_version,
        actor_id=record.actor_id,
        actor_name=record.actor_name or (profile.name if profile else None),
        actor_avatar=profile.avatar_url if profile else None,
        created_at=record.created_at,
    )


def _can_delete_ledger(
    row: DeviationLedger,
    viewer_id: uuid.UUID | None,
    viewer_is_superuser: bool,
    quality_head_ids: set[uuid.UUID],
    viewer_is_module_admin: bool = False,
) -> bool:
    """删除矩阵：超管/模块负责人/代表任意状态；创建者仅草稿；部门质量负责人可删草稿/已关闭/已取消。"""
    if viewer_id is None:
        return False
    if viewer_is_superuser or viewer_is_module_admin:
        return True
    deletable = (LedgerStatus.DRAFT.value, LedgerStatus.CLOSED.value, LedgerStatus.CANCELLED.value)
    if row.status not in deletable:
        return False
    if row.status == LedgerStatus.DRAFT.value and viewer_id in {row.reporter_id, row.created_by}:
        return True
    return viewer_id in quality_head_ids


def _can_early_close_ledger(
    row: DeviationLedger,
    *,
    viewer_is_superuser: bool,
    viewer_is_module_admin: bool,
) -> bool:
    """提前关闭准入：未结束（非已关闭/已取消）+ 模块负责人/代表或超级管理员。"""
    if row.status in (LedgerStatus.CLOSED.value, LedgerStatus.CANCELLED.value):
        return False
    return viewer_is_superuser or viewer_is_module_admin


def _investigation_stage(row: DeviationLedger) -> str:
    """当前所处环节：退回态取退回环节，其余按状态映射。"""
    if row.status == LedgerStatus.RETURNED.value:
        return row.returned_step or ""
    return STATUS_TO_STEP.get(row.status, "")


def _has_investigation_material(row: DeviationLedger) -> bool:
    """提交审核前的二选一校验：有调查记录（文本 / CAPA / 引用附件）或台账已有调查报告附件。

    与表单校验口径一致：调查报告附件走「引用附件即可」的入口，两者有其一就能提交。
    """
    for record in row.investigation_records or []:
        if not isinstance(record, dict) or record.get("department"):
            continue
        if any(
            str(record.get(field) or "").strip()
            for field in ("content", "nonconformity_description", "root_cause_analysis", "risk_assessment")
        ):
            return True
        if record.get("attachments") or record.get("capa_proposals"):
            return True
    #: 偏差描述图片不属于调查报告/佐证材料，不能让「二选一」校验通过
    return any(str(item.get("kind") or "") != _ATTACHMENT_KIND_DESCRIPTION_IMAGE for item in _live_attachments(row))


def _capa_executor_ids(row: DeviationLedger) -> set[uuid.UUID]:
    """调查记录 / 草稿里 CAPA 执行人的账号 ID（历史记录可能只有姓名，忽略）。"""
    ids: set[uuid.UUID] = set()
    for entry in (*(row.investigation_records or []), *(row.investigation_drafts or [])):
        if not isinstance(entry, dict):
            continue
        for capa in entry.get("capa_proposals") or []:
            if not isinstance(capa, dict):
                continue
            value = _as_uuid(capa.get("executor_id"))
            if value is not None:
                ids.add(value)
    return ids


def _capa_item(entry: dict[str, Any], names: Mapping[str, str]) -> CapaProposalItem:
    """CAPA 条目：执行人姓名优先取账号实名，历史记录回落到存储的姓名字面值。"""
    item = CapaProposalItem(**entry)
    if item.executor_id is not None:
        item.executor = names.get(str(item.executor_id)) or item.executor
    return item


def _live_attachments(row: DeviationLedger) -> list[dict[str, Any]]:
    """台账当前有效（未软删）的附件元数据。"""
    return [entry for entry in (row.attachments or []) if isinstance(entry, dict) and not entry.get("is_deleted")]


def _can_delete_attachment(
    row: DeviationLedger,
    viewer_id: uuid.UUID | None,
    viewer_is_superuser: bool,
) -> bool:
    """与 ``_assert_can_delete_attachment`` 保持同一判定，供详情输出开关。"""
    if viewer_id is None:
        return False
    if viewer_is_superuser:
        return True
    stage = _investigation_stage(row)
    if stage == "investigation":
        return viewer_id in (set(row.handler_ids or []) | {row.reporter_id})
    if stage == CROSS_DEPT_STEP:
        target = str(viewer_id)
        mine = [
            entry
            for entry in cross_dept_review_rows(row)
            if target in {str(token) for token in (entry.get("investigator_ids") or [])}
        ]
        return any(
            not is_cross_dept_row_approved(entry) and not is_cross_dept_row_investigated(entry) for entry in mine
        )
    return False


def _drop_investigation_draft(
    drafts: list[dict[str, Any]] | None,
    author_id: uuid.UUID,
    department: str | None,
) -> list[dict[str, Any]]:
    """移除指定（作者, 部门）的草稿，其余草稿原样保留（JSONB 需整体重新赋值）。"""
    target_author = str(author_id)
    target_department = department.strip() if department else None
    kept: list[dict[str, Any]] = []
    for entry in drafts or []:
        if not isinstance(entry, dict):
            continue
        entry_department = str(entry.get("department") or "").strip() or None
        if str(entry.get("author_id") or "") == target_author and entry_department == target_department:
            continue
        kept.append(dict(entry))
    return kept


def _allowed_actions(
    row: DeviationLedger,
    current_step: str | None,
    flow: FlowContext,
    *,
    viewer_id: uuid.UUID | None,
    viewer_is_superuser: bool,
) -> list[str]:
    """按状态 + 当前处理人（含加签轮次）计算可执行动作，前端据此显示按钮。"""
    if viewer_id is None:
        return []
    status = row.status
    handler_ids = set(flow.handlers.get(current_step or "", []))
    is_handler = viewer_is_superuser or (viewer_id in handler_ids if handler_ids else False)
    is_reporter = viewer_id == row.reporter_id
    is_investigator = viewer_id in set(row.handler_ids or [])
    is_quality_head = viewer_id in set(flow.handlers.get("quality_head_review", []))

    #: AI 分析：填报/调查人 + 当前环节处理人 + 质量负责人（跨节点）+ 超管，满足各环节入口一致
    can_edit_analysis = viewer_is_superuser or is_reporter or is_investigator or is_handler or is_quality_head
    actions: list[str] = []
    if status == LedgerStatus.PENDING_AI_ANALYSIS.value:
        #: 分析只保存不流转，调查报告的提交才是流程推进入口，故此处同时放行调查
        active_round = find_active_countersign(row, "investigation")
        round_approver = find_countersign_approver(active_round, viewer_id) if active_round is not None else None
        if active_round is not None:
            if round_approver is not None:
                if round_approver.get("state") == COUNTERSIGN_APPROVER_PENDING:
                    if round_approver.get("kind") == COUNTERSIGN_KIND_ORIGINAL:
                        actions = ["investigate"]
                        if str(active_round.get("created_by") or "") == str(viewer_id):
                            actions.append("add_sign")
                    else:
                        actions = ["approve"]
                elif round_approver.get("kind") == COUNTERSIGN_KIND_ADDED:
                    actions = ["countersign"]
        elif can_edit_analysis:
            actions = ["investigate"]
            if is_handler or is_reporter or is_investigator or viewer_is_superuser:
                actions.append("add_sign")
    elif status == LedgerStatus.RETURNED.value:
        #: 历史 returned 态：重新提交 + 重新分析
        if can_edit_analysis:
            actions = ["resubmit", "edit"]
    elif status == LedgerStatus.PENDING_INVESTIGATION.value:
        active_round = find_active_countersign(row, "investigation")
        round_approver = find_countersign_approver(active_round, viewer_id) if active_round is not None else None
        if active_round is not None:
            if round_approver is not None and round_approver.get("state") == COUNTERSIGN_APPROVER_PENDING:
                if round_approver.get("kind") == COUNTERSIGN_KIND_ORIGINAL:
                    actions = ["investigate"]
                    if str(active_round.get("created_by") or "") == str(viewer_id):
                        actions.append("add_sign")
                else:
                    actions = ["approve"]
        elif is_handler or is_investigator:
            actions = ["investigate", "add_sign"]
    elif status == LedgerStatus.PENDING_FINAL_CODE.value:
        #: 仅历史遗留单据可能停在该状态；新流程由系统自动确认编号，不再产生人工待办
        if is_handler:
            actions = ["final_code"]
    elif current_step in _REVIEW_STEPS:
        definition = STEP_DEFS[current_step]
        active_round = find_active_countersign(row, current_step) if current_step != CROSS_DEPT_STEP else None
        if active_round is not None:
            round_approver = find_countersign_approver(active_round, viewer_id)
            if round_approver is None:
                actions = []
            elif round_approver.get("state") == COUNTERSIGN_APPROVER_PENDING:
                actions = ["approve"]
                if definition.allow_reject:
                    actions.append("reject")
                if "deviation_level" in definition.requires:
                    actions.append("grade")
                if "reason_category" in definition.requires:
                    actions.append("reason_category")
                if "source" in definition.requires:
                    actions.append("source")
                if round_approver.get("kind") == COUNTERSIGN_KIND_ORIGINAL and str(
                    active_round.get("created_by") or ""
                ) == str(viewer_id):
                    actions.append("add_sign")
            else:
                #: 已通过，等待其他加签人；保留 markers 让审核卡持续展示等待状态
                actions = ["countersign"]
        elif is_handler or is_quality_head:
            if current_step == CROSS_DEPT_STEP:
                #: 跨部门环节改由逐行审批（cross_dept_reviewers[].can_approve），整环节只保留退回
                if definition.allow_reject:
                    actions.append("reject")
                if "deviation_level" in definition.requires:
                    actions.append("grade")
                if "reason_category" in definition.requires:
                    actions.append("reason_category")
                if "source" in definition.requires:
                    actions.append("source")
            else:
                actions = ["approve"]
                if definition.allow_reject:
                    actions.append("reject")
                if "deviation_level" in definition.requires:
                    actions.append("grade")
                if "reason_category" in definition.requires:
                    actions.append("reason_category")
                if "source" in definition.requires:
                    actions.append("source")
                actions.append("add_sign")

    #: 新语义退回：状态落在修改责任环节，退回人非空即视为「未消费退回」，允许重新提交
    if (
        status not in _AI_ANALYSIS_FROZEN_STATUSES
        and row.returned_by is not None
        and row.returned_step
        and current_step in _REVIEW_STEPS + ("investigation",)
        and (is_reporter or is_investigator or is_handler)
        and "resubmit" not in actions
    ):
        actions.append("resubmit")

    if can_edit_analysis and status not in _AI_ANALYSIS_FROZEN_STATUSES:
        actions.append("analyze")
    return actions


def _is_cross_dept_investigator(row: DeviationLedger, actor_id: uuid.UUID) -> bool:
    """操作人是否为任一跨部门行的调查人（跨部门调查与文档维护的权限来源）。"""
    target = str(actor_id)
    for entry in row.cross_dept_reviewers or []:
        if not isinstance(entry, dict):
            continue
        if target in {str(token) for token in (entry.get("investigator_ids") or [])}:
            return True
    return False


def _collect_detail_user_ids(
    row: DeviationLedger,
) -> tuple[set[uuid.UUID], set[uuid.UUID], set[uuid.UUID], set[uuid.UUID]]:
    """收集详情里出现的所有用户 ID，供一次查询解析姓名。"""
    opinion_ids = {
        uuid_value for entry in (row.review_opinions or []) if (uuid_value := _as_uuid(entry.get("author_id")))
    }
    investigation_ids = {
        uuid_value for entry in (row.investigation_records or []) if (uuid_value := _as_uuid(entry.get("author_id")))
    }
    investigation_ids |= {
        uuid_value for entry in (row.investigation_drafts or []) if (uuid_value := _as_uuid(entry.get("author_id")))
    }
    uploader_ids = {
        uuid_value for entry in (row.attachments or []) if (uuid_value := _as_uuid(entry.get("uploaded_by")))
    }
    version_ids = {
        uuid_value for entry in (row.report_versions or []) if (uuid_value := _as_uuid(entry.get("editor_id")))
    }
    for entry in row.cross_dept_reviewers or []:
        for token in entry.get("investigator_ids") or []:
            parsed = _as_uuid(token)
            if parsed is not None:
                uploader_ids.add(parsed)
        for token in (
            entry.get("dept_head_id"),
            entry.get("investigate_submitted_by"),
            entry.get("approved_by"),
        ):
            parsed = _as_uuid(token)
            if parsed is not None:
                uploader_ids.add(parsed)
    for entry in row.countersigns or []:
        if not isinstance(entry, dict):
            continue
        created_by = _as_uuid(entry.get("created_by"))
        if created_by is not None:
            uploader_ids.add(created_by)
        for approver in entry.get("approvers") or []:
            if not isinstance(approver, dict):
                continue
            parsed = _as_uuid(approver.get("user_id"))
            if parsed is not None:
                uploader_ids.add(parsed)
    return opinion_ids, investigation_ids, uploader_ids, version_ids


_ANALYSIS_TYPE_INSTRUCTIONS: dict[str, str] = {
    "logic": "重点检查偏差描述的完整性、时间线、逻辑自洽与因果链，指出缺失信息与矛盾点。",
    "regulation": "重点检查是否符合 GMP 与相关法规要求，指出缺失的合规要素与整改方向。",
    "proofread": "重点做文字校对：错别字、术语不一致、日期/数量/单位错误、语句不通顺，不改变审核结论。",
}


def _build_ai_messages(row: DeviationLedger, analysis_type: str = "logic") -> list[dict[str, Any]]:
    """构造 AI 结构化分析提示词：四段结论 + 问题清单，按分析类型切换侧重点。"""
    focus = _ANALYSIS_TYPE_INSTRUCTIONS.get(analysis_type, _ANALYSIS_TYPE_INSTRUCTIONS["logic"])
    system = (
        "你是制药企业GMP质量管理专家，负责偏差结构化分析与报告审核辅助。"
        f"本次任务类型：{constants.analysis_type_label(analysis_type)}。{focus}"
        "请严格输出 JSON 对象，包含 description（偏差描述复核）、reason（可能原因分析）、"
        "risk_assessment（风险评估）、capa_suggestion（CAPA建议）、"
        "issues（问题清单，数组，每项含 issue_type / severity / quote / suggestion）五个字段，"
        "使用简体中文，内容具体、可执行，不要输出多余字段；issues 为空数组表示未发现问题。"
    )
    user = (
        f"偏差标题：{row.title}\n"
        f"发生部门：{row.department}\n"
        f"发现日期：{row.discovery_date}\n"
        f"发现地点：{row.discovery_location}\n"
        f"涉及物料/批次：{row.affected_items} / {row.batch_number}\n"
        f"偏差描述：{row.description}"
    )
    report = (row.report_content or "").strip()
    if report:
        user += f"\n调查报告正文（节选）：\n{report[:6000]}"
    return [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ]


def _text(value: Any) -> str:
    return str(value).strip() if value is not None else ""


def _step_label(step: str | None) -> str | None:
    if not step:
        return None
    definition = STEP_DEFS.get(step)
    return definition.label if definition else constants.status_label(step)


class _UserProfile(NamedTuple):
    """用户展示信息：姓名 + 头像（飞书缩略图优先）。"""

    id: uuid.UUID
    name: str
    avatar_url: str | None = None


def _person(profiles: dict[str, _UserProfile], user_id: uuid.UUID | None) -> StepHandlerPerson | None:
    """从档案映射取「头像 + 姓名」；无对应档案返回 None（前端不渲染空占位）。"""
    if user_id is None:
        return None
    profile = profiles.get(str(user_id))
    if profile is None:
        return None
    return StepHandlerPerson(id=profile.id, name=profile.name, avatar_url=profile.avatar_url)


def _avatar_of(profiles: dict[str, _UserProfile], user_id: Any) -> str | None:
    if not user_id:
        return None
    profile = profiles.get(str(user_id))
    return profile.avatar_url if profile else None


def _preview_cache_key(ledger_id: uuid.UUID, file_id: uuid.UUID) -> str:
    """``.doc`` 转换结果的缓存 key，按台账 + 附件隔离。"""
    return f"deviation-ledger/{ledger_id}/.preview/{file_id}.docx"


def _docx_file_name(file_name: str) -> str:
    """``.doc`` 转换后对外展示的文件名（保留原名，仅换扩展名）。"""
    stem = os.path.splitext(file_name)[0] or "attachment"
    return f"{stem}.docx"


def _is_uuid(value: Any) -> bool:
    try:
        uuid.UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        return False
    return True


def _as_uuid(value: Any) -> uuid.UUID | None:
    if isinstance(value, uuid.UUID):
        return value
    if not value:
        return None
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError):
        return None


def _as_datetime(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value))
    except ValueError:
        return None


__all__ = ["DeviationLedgerService"]
