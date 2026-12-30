"""QC 设备校准提醒接收人维护、手动批量推送与定时扫描服务."""

from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory
from app.core.exceptions import BadRequestException, NotFoundException
from app.core.jobs import submit_job
from app.modules.hr import public_api as hr_public_api
from app.modules.quality.qc_equipment import repository as repo
from app.modules.quality.qc_equipment.models import (
    QcEquipment,
    QcEquipmentReminderLog,
    QcEquipmentReminderRecipient,
    QcEquipmentStatus,
)
from app.modules.quality.qc_equipment.schemas import (
    CalibrationType,
    QcReminderPushRequest,
    QcReminderPushResult,
    QcReminderPushTarget,
    QcReminderRecipientBatchCreate,
    QcReminderRecipientCreate,
    QcReminderRecipientItem,
    QcReminderRecipientUpdate,
)
from app.modules.quality.qc_equipment.service.audit import record_audit_log
from app.modules.quality.qc_equipment.service.feishu_card import (
    BIZ_TYPE_QC_EQUIPMENT,
    build_reminder_card_markdown,
)
from app.modules.quality.qc_equipment.service.ledger import SHANGHAI_TZ, compute_calibration_state, today_shanghai
from app.modules.quality.qc_equipment.service.settings import QcEquipmentSettings, load_qc_equipment_settings
from app.platform.identity.service import send_livzon_feishu_form_callback_card

logger = logging.getLogger(__name__)

_SYNC_PUSH_THRESHOLD = 10
_RETRY_BACKOFF_SECONDS: tuple[int, ...] = (1, 2, 4)
_MAX_SCHEDULED_FAILURES_PER_DAY = 2

# 定时扫描无接收人 WARNING 日志进程内当日去重状态（跨天自动清空，不影响手动推送）
_no_recipient_warned_date: date | None = None
_no_recipient_warned_keys: set[tuple[uuid.UUID, str]] = set()


def _should_log_no_recipient_warning(*, source: str, today: date, equipment_id: uuid.UUID, cal_type: str) -> bool:
    global _no_recipient_warned_date
    if source != "scheduler":
        return True
    if _no_recipient_warned_date != today:
        _no_recipient_warned_date = today
        _no_recipient_warned_keys.clear()
    key = (equipment_id, cal_type)
    if key in _no_recipient_warned_keys:
        return False
    _no_recipient_warned_keys.add(key)
    return True


def reset_no_recipient_warning_cache() -> None:
    """仅供单元测试清理进程内日志去重缓存."""
    global _no_recipient_warned_date
    _no_recipient_warned_date = None
    _no_recipient_warned_keys.clear()


_SCOPE_LABELS: dict[str, str] = {"team": "按班组匹配", "global_engineering": "全局设备工程部"}
_CAL_LABELS: dict[str, str] = {"all": "外校+内校", "external": "仅外部校准", "internal": "仅内部校准"}
_ROLE_LABELS: dict[str, str] = {"qc_owner": "QC设备负责人", "engineering_calibrator": "设备工程部校准人"}


# ── 接收人映射 CRUD（全量 ALCOA+ 审计留痕） ───────────────────────────


async def list_reminder_recipients(
    db: AsyncSession,
    *,
    scope_type: str | None = None,
    team_dept_id: uuid.UUID | None = None,
) -> list[QcReminderRecipientItem]:
    rows = await repo.list_recipients(db, scope_type=scope_type, team_dept_id=team_dept_id)
    return [QcReminderRecipientItem.model_validate(r) for r in rows]


async def create_reminder_recipient(
    db: AsyncSession,
    *,
    payload: QcReminderRecipientCreate,
    operator_id: uuid.UUID,
    operator_name: str = "管理员",
) -> QcReminderRecipientItem:
    if payload.scope_type == "team" and payload.team_dept_id is None and not payload.team_name:
        raise BadRequestException("按班组配置接收人时必须选择归属班组")
    row = QcEquipmentReminderRecipient(
        scope_type=payload.scope_type,
        team_dept_id=payload.team_dept_id if payload.scope_type == "team" else None,
        team_name=payload.team_name if payload.scope_type == "team" else None,
        cal_type=payload.cal_type,
        role_tag=payload.role_tag,
        user_id=payload.user_id,
        user_name=payload.user_name,
        is_active=payload.is_active,
        created_by=operator_id,
        updated_by=operator_id,
    )
    db.add(row)
    await db.flush()
    record_audit_log(
        db,
        action="recipient_created",
        operator_id=operator_id,
        operator_name=operator_name,
        source="web",
        summary=(
            f"新增提醒接收人规则：{row.user_name}（{_SCOPE_LABELS.get(row.scope_type, row.scope_type)}"
            f"{'/' + row.team_name if row.team_name else ''}，{_CAL_LABELS.get(row.cal_type, row.cal_type)}）"
        ),
    )
    await db.flush()
    await db.refresh(row)
    return QcReminderRecipientItem.model_validate(row)


async def batch_create_reminder_recipients(
    db: AsyncSession,
    *,
    payload: QcReminderRecipientBatchCreate,
    operator_id: uuid.UUID,
    operator_name: str = "管理员",
) -> list[QcReminderRecipientItem]:
    if payload.scope_type == "team" and payload.team_dept_id is None and not payload.team_name:
        raise BadRequestException("按班组配置接收人时必须选择归属班组")

    team_dept_id = payload.team_dept_id if payload.scope_type == "team" else None
    team_name = payload.team_name if payload.scope_type == "team" else None

    existing_rows = await repo.list_recipients(db, scope_type=payload.scope_type, team_dept_id=team_dept_id)
    existing_keys = {(r.scope_type, r.team_dept_id, r.cal_type, r.role_tag, r.user_id) for r in existing_rows}

    created_rows: list[QcEquipmentReminderRecipient] = []
    seen_in_batch: set[uuid.UUID] = set()
    for user_ref in payload.users:
        if user_ref.user_id in seen_in_batch:
            continue
        seen_in_batch.add(user_ref.user_id)
        dedup_key = (payload.scope_type, team_dept_id, payload.cal_type, payload.role_tag, user_ref.user_id)
        if dedup_key in existing_keys:
            continue
        row = QcEquipmentReminderRecipient(
            scope_type=payload.scope_type,
            team_dept_id=team_dept_id,
            team_name=team_name,
            cal_type=payload.cal_type,
            role_tag=payload.role_tag,
            user_id=user_ref.user_id,
            user_name=user_ref.user_name,
            is_active=payload.is_active,
            created_by=operator_id,
            updated_by=operator_id,
        )
        db.add(row)
        created_rows.append(row)

    if created_rows:
        await db.flush()
        names = "、".join(r.user_name for r in created_rows)
        record_audit_log(
            db,
            action="recipient_created",
            operator_id=operator_id,
            operator_name=operator_name,
            source="web",
            summary=(
                f"批量新增 {len(created_rows)} 条提醒接收人规则：{names}（"
                f"{_SCOPE_LABELS.get(payload.scope_type, payload.scope_type)}"
                f"{'/' + team_name if team_name else ''}，{_CAL_LABELS.get(payload.cal_type, payload.cal_type)}）"
            ),
        )
        await db.flush()
        for r in created_rows:
            await db.refresh(r)

    return [QcReminderRecipientItem.model_validate(r) for r in created_rows]


async def update_reminder_recipient(
    db: AsyncSession,
    *,
    recipient_id: uuid.UUID,
    payload: QcReminderRecipientUpdate,
    operator_id: uuid.UUID,
    operator_name: str = "管理员",
) -> QcReminderRecipientItem:
    res = await db.execute(
        select(QcEquipmentReminderRecipient).where(
            QcEquipmentReminderRecipient.id == recipient_id,
            QcEquipmentReminderRecipient.is_deleted.is_(False),
        )
    )
    row = res.scalars().first()
    if row is None:
        raise NotFoundException("提醒接收人配置", str(recipient_id))

    before = {
        "scope_type": _SCOPE_LABELS.get(row.scope_type, row.scope_type),
        "team_name": row.team_name,
        "cal_type": _CAL_LABELS.get(row.cal_type, row.cal_type),
        "role_tag": _ROLE_LABELS.get(row.role_tag, row.role_tag),
        "user_name": row.user_name,
        "is_active": "启用" if row.is_active else "停用",
    }

    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(row, k, v)
    if row.scope_type == "global_engineering":
        row.team_dept_id = None
        row.team_name = None
    elif row.team_dept_id is None and not row.team_name:
        raise BadRequestException("按班组配置接收人时必须选择归属班组")
    row.updated_by = operator_id
    await db.flush()

    after = {
        "scope_type": _SCOPE_LABELS.get(row.scope_type, row.scope_type),
        "team_name": row.team_name,
        "cal_type": _CAL_LABELS.get(row.cal_type, row.cal_type),
        "role_tag": _ROLE_LABELS.get(row.role_tag, row.role_tag),
        "user_name": row.user_name,
        "is_active": "启用" if row.is_active else "停用",
    }
    labels = {
        "scope_type": "规则范围",
        "team_name": "归属班组",
        "cal_type": "适用校准类型",
        "role_tag": "岗位标识",
        "user_name": "接收人",
        "is_active": "规则状态",
    }
    changes = [
        {"field": f, "label": labels[f], "old": before[f], "new": after[f]} for f in labels if before[f] != after[f]
    ]
    if changes:
        record_audit_log(
            db,
            action="recipient_updated",
            operator_id=operator_id,
            operator_name=operator_name,
            source="web",
            changed_fields=changes,
            summary=f"更新提醒接收人规则：{row.user_name}（变更 {len(changes)} 项）",
        )
        await db.flush()

    await db.refresh(row)
    return QcReminderRecipientItem.model_validate(row)


async def delete_reminder_recipient(
    db: AsyncSession,
    *,
    recipient_id: uuid.UUID,
    operator_id: uuid.UUID,
    operator_name: str = "管理员",
) -> None:
    res = await db.execute(
        select(QcEquipmentReminderRecipient).where(
            QcEquipmentReminderRecipient.id == recipient_id,
            QcEquipmentReminderRecipient.is_deleted.is_(False),
        )
    )
    row = res.scalars().first()
    if row is None:
        raise NotFoundException("提醒接收人配置", str(recipient_id))
    row.is_deleted = True
    row.updated_by = operator_id
    await db.flush()
    record_audit_log(
        db,
        action="recipient_deleted",
        operator_id=operator_id,
        operator_name=operator_name,
        source="web",
        summary=(
            f"删除提醒接收人规则：{row.user_name}（{_SCOPE_LABELS.get(row.scope_type, row.scope_type)}"
            f"{'/' + row.team_name if row.team_name else ''}）"
        ),
    )
    await db.flush()


# ── 精准接收人聚合（Q12：设备负责人 ∪ 班组配置 ∪ 全局工程部） ─────────


async def load_recipient_dept_subtree_map(
    db: AsyncSession,
    active_recipients: list[QcEquipmentReminderRecipient],
) -> dict[uuid.UUID, set[uuid.UUID]] | None:
    """存在按班组配置的活跃接收人规则时，单次查询构建部门子树映射（零 N+1）."""
    if not any(rec.scope_type == "team" and rec.team_dept_id is not None for rec in active_recipients):
        return None
    return await hr_public_api.build_department_subtree_map(db)


def resolve_recipients_for_equipment(
    eq: QcEquipment,
    *,
    cal_type: CalibrationType,
    active_recipients: list[QcEquipmentReminderRecipient],
    dept_subtree_map: dict[uuid.UUID, set[uuid.UUID]] | None = None,
) -> list[uuid.UUID]:
    ordered: list[uuid.UUID] = []
    seen: set[uuid.UUID] = set()

    def _add(uid: uuid.UUID | None) -> None:
        if uid is not None and uid not in seen:
            seen.add(uid)
            ordered.append(uid)

    _add(eq.owner_user_id)

    for rec in active_recipients:
        if rec.cal_type not in ("all", cal_type):
            continue
        if rec.scope_type == "global_engineering":
            _add(rec.user_id)
        elif rec.scope_type == "team":
            if eq.team_dept_id is not None and rec.team_dept_id is not None:
                allowed_depts = (
                    dept_subtree_map.get(rec.team_dept_id, {rec.team_dept_id})
                    if dept_subtree_map is not None
                    else {rec.team_dept_id}
                )
                if eq.team_dept_id in allowed_depts:
                    _add(rec.user_id)
            elif (
                eq.team_dept_id is None
                and eq.team_name
                and rec.team_name
                and eq.team_name.strip() == rec.team_name.strip()
            ):
                _add(rec.user_id)

    return ordered


async def _send_card_with_retry(
    db: AsyncSession,
    *,
    user_ids: list[uuid.UUID],
    title: str,
    markdown: str,
    header_template: str,
    business_ref: dict[str, Any],
    expires_days: int,
) -> dict[str, Any]:
    """飞书外部调用 3 次指数退避重试（1s/2s/4s），保证容错不吞异常."""
    last_exc: Exception | None = None
    for attempt in range(len(_RETRY_BACKOFF_SECONDS) + 1):
        try:
            return await send_livzon_feishu_form_callback_card(
                db,
                user_ids=user_ids,
                title=title,
                markdown=markdown,
                header_template=header_template,
                action_key="schedule_calibration",
                action_label="标记已安排校准",
                business_ref=business_ref,
                expires_days=expires_days,
            )
        except Exception as exc:
            last_exc = exc
            if attempt < len(_RETRY_BACKOFF_SECONDS):
                delay = _RETRY_BACKOFF_SECONDS[attempt]
                logger.warning(
                    "飞书校准卡片发送失败，%ss 后第 %s 次重试: %s",
                    delay,
                    attempt + 1,
                    exc,
                    extra={"biz_module": "quality.qc_equipment"},
                )
                await asyncio.sleep(delay)
    assert last_exc is not None
    raise last_exc


async def push_single_equipment_reminder(
    db: AsyncSession,
    *,
    eq: QcEquipment,
    cal_type: CalibrationType,
    trigger_type: str,
    active_recipients: list[QcEquipmentReminderRecipient],
    triggered_by: uuid.UUID | None,
    triggered_by_name: str,
    source: str,
    today: date,
    settings: QcEquipmentSettings,
    dept_subtree_map: dict[uuid.UUID, set[uuid.UUID]] | None = None,
) -> tuple[int, int, int]:
    """为单台设备的单个校准方向推送飞书交互卡片并写留痕，返回 (sent, failed, skipped)."""
    if eq.status == QcEquipmentStatus.RETIRED.value:
        return 0, 0, 1

    due_date = eq.next_ext_cal_date if cal_type == "external" else eq.next_int_cal_date
    days_remaining = (due_date - today).days if due_date is not None else None
    recipient_ids = resolve_recipients_for_equipment(
        eq,
        cal_type=cal_type,
        active_recipients=active_recipients,
        dept_subtree_map=dept_subtree_map,
    )
    if not recipient_ids:
        if _should_log_no_recipient_warning(source=source, today=today, equipment_id=eq.id, cal_type=cal_type):
            logger.warning(
                "设备缺少校准提醒接收人，跳过推送: code=%s cal_type=%s",
                eq.equipment_code,
                cal_type,
                extra={"biz_module": "quality.qc_equipment"},
            )
        return 0, 0, 1

    round_id = uuid.uuid4()
    title, header_template, markdown = build_reminder_card_markdown(
        eq, cal_type=cal_type, due_date=due_date, days_remaining=days_remaining
    )
    expires_days = max(90, (settings.ext_physical_remind_days + 30))
    business_ref = {
        "biz_type": BIZ_TYPE_QC_EQUIPMENT,
        "reminder_round_id": str(round_id),
        "equipment_id": str(eq.id),
        "equipment_code": eq.equipment_code,
        "cal_type": cal_type,
        "due_date": due_date.isoformat() if due_date else None,
    }

    sent_cnt = 0
    failed_cnt = 0
    try:
        send_res = await _send_card_with_retry(
            db,
            user_ids=recipient_ids,
            title=title,
            markdown=markdown,
            header_template=header_template,
            business_ref=business_ref,
            expires_days=expires_days,
        )
        for item in send_res.get("results") or []:
            ok = item.get("status") == "sent"
            if ok:
                sent_cnt += 1
            else:
                failed_cnt += 1
            rec_uid = uuid.UUID(item["user_id"]) if item.get("user_id") else None
            db.add(
                QcEquipmentReminderLog(
                    reminder_round_id=round_id,
                    equipment_id=eq.id,
                    equipment_code=eq.equipment_code,
                    equipment_name=eq.name,
                    cal_type=cal_type,
                    trigger_type=trigger_type,
                    due_date_snapshot=due_date,
                    days_remaining=days_remaining,
                    recipient_user_id=rec_uid,
                    recipient_name=str(item.get("name") or ""),
                    feishu_open_id=item.get("feishu_open_id"),
                    feishu_message_id=item.get("message_id"),
                    feishu_card_id=item.get("card_id"),
                    status="sent" if ok else "failed",
                    error_message=item.get("error_message"),
                    triggered_by=triggered_by,
                    triggered_by_name=triggered_by_name,
                )
            )
    except Exception as exc:
        logger.exception(
            "QC 设备校准卡片发送异常: code=%s cal_type=%s",
            eq.equipment_code,
            cal_type,
            extra={"biz_module": "quality.qc_equipment"},
        )
        failed_cnt = len(recipient_ids)
        for uid in recipient_ids:
            db.add(
                QcEquipmentReminderLog(
                    reminder_round_id=round_id,
                    equipment_id=eq.id,
                    equipment_code=eq.equipment_code,
                    equipment_name=eq.name,
                    cal_type=cal_type,
                    trigger_type=trigger_type,
                    due_date_snapshot=due_date,
                    days_remaining=days_remaining,
                    recipient_user_id=uid,
                    recipient_name="",
                    status="failed",
                    error_message=str(exc),
                    triggered_by=triggered_by,
                    triggered_by_name=triggered_by_name,
                )
            )

    if sent_cnt > 0:
        now_utc = datetime.now(UTC)
        if cal_type == "external":
            eq.ext_last_reminded_at = now_utc
        else:
            eq.int_last_reminded_at = now_utc

    cal_label = "外部" if cal_type == "external" else "内部"
    record_audit_log(
        db,
        action="reminder_pushed",
        operator_id=triggered_by,
        operator_name=triggered_by_name,
        source=source,
        equipment=eq,
        summary=f"推送{cal_label}校准飞书提醒（成功 {sent_cnt} 人，失败 {failed_cnt} 人）",
        batch_id=round_id,
    )
    await db.flush()
    return sent_cnt, failed_cnt, 0


async def push_manual_reminders(
    db: AsyncSession,
    *,
    payload: QcReminderPushRequest,
    operator_id: uuid.UUID,
    operator_name: str,
) -> QcReminderPushResult:
    """手动单个或批量推送提醒（>10 条自动转异步任务，满足 5 秒红线）."""
    targets = payload.targets
    if len(targets) > _SYNC_PUSH_THRESHOLD:
        serialized = [{"equipment_id": str(t.equipment_id), "cal_type": t.cal_type} for t in targets]

        async def _batch_runner(job_id: uuid.UUID) -> dict[str, Any]:
            async with async_session_factory() as bg_db:
                req = QcReminderPushRequest(
                    targets=[
                        QcReminderPushTarget(equipment_id=uuid.UUID(item["equipment_id"]), cal_type=item["cal_type"])
                        for item in serialized
                    ]
                )
                res = await _execute_manual_push_sync(
                    bg_db,
                    targets=req.targets,
                    operator_id=operator_id,
                    operator_name=operator_name,
                    trigger_type="manual_batch",
                )
                await bg_db.commit()
                return res.model_dump(mode="json")

        job_id = await submit_job("quality.qc-equipment-reminder-push", _batch_runner)
        return QcReminderPushResult(
            mode="async",
            job_id=job_id,
            total_targets=len(targets),
            message=f"已提交 {len(targets)} 条后台推送任务，稍后可在推送记录中查看结果",
        )

    trigger_type = "manual_single" if len(targets) == 1 else "manual_batch"
    return await _execute_manual_push_sync(
        db,
        targets=targets,
        operator_id=operator_id,
        operator_name=operator_name,
        trigger_type=trigger_type,
    )


async def _execute_manual_push_sync(
    db: AsyncSession,
    *,
    targets: list[QcReminderPushTarget],
    operator_id: uuid.UUID,
    operator_name: str,
    trigger_type: str,
) -> QcReminderPushResult:
    settings = await load_qc_equipment_settings(db)
    today = today_shanghai()
    active_recipients = await repo.list_recipients(db, active_only=True)
    dept_subtree_map = await load_recipient_dept_subtree_map(db, active_recipients)

    total_sent = 0
    total_failed = 0
    total_skipped = 0

    for target in targets:
        eq = await repo.get_equipment_by_id(db, target.equipment_id)
        if eq is None:
            total_skipped += 1
            continue
        s, f, sk = await push_single_equipment_reminder(
            db,
            eq=eq,
            cal_type=target.cal_type,
            trigger_type=trigger_type,
            active_recipients=active_recipients,
            triggered_by=operator_id,
            triggered_by_name=operator_name,
            source="web",
            today=today,
            settings=settings,
            dept_subtree_map=dept_subtree_map,
        )
        total_sent += s
        total_failed += f
        total_skipped += sk

    return QcReminderPushResult(
        mode="sync",
        total_targets=len(targets),
        sent_count=total_sent,
        failed_count=total_failed,
        skipped_count=total_skipped,
        message=f"推送完成：成功 {total_sent} 人次，失败 {total_failed} 人次，跳过 {total_skipped} 台",
    )


# ── 定时扫描（动态读取配置 + 当日幂等去重 + 超期再催频次） ─────────────


def _should_repeat_overdue(
    *,
    repeat_freq: str,
    today: date,
    last_sent_date: date | None,
) -> bool:
    if last_sent_date is None:
        return True
    if last_sent_date >= today:
        return False
    if repeat_freq == "daily":
        return True
    if repeat_freq == "every_3_days":
        return (today - last_sent_date).days >= 3
    # weekly_mon：每周一自动再催一次
    return today.weekday() == 0


async def run_scheduled_reminder_scan(db: AsyncSession, *, force: bool = False) -> dict[str, int]:
    """执行一次 QC 设备校准到期定时扫描（支持动态配置时间、当日幂等防重）."""
    settings = await load_qc_equipment_settings(db)
    if not force and not settings.reminder_enabled:
        return {"scanned": 0, "sent": 0, "failed": 0, "skipped": 0}

    now_local = datetime.now(SHANGHAI_TZ)
    today = now_local.date()
    if not force and now_local.strftime("%H:%M") < settings.daily_remind_time:
        return {"scanned": 0, "sent": 0, "failed": 0, "skipped": 0}

    # ISS-21(1)：SQL 层按到期窗口直接下推候选过滤（命中 ix_qc_equipments_ext_due / ix_qc_equipments_int_due 部分索引）
    max_ext_lead = max(settings.ext_remind_days, settings.ext_physical_remind_days)
    max_ext_cutoff = today + timedelta(days=max_ext_lead)
    int_cutoff = today + timedelta(days=settings.int_remind_days)

    stmt = select(QcEquipment).where(
        QcEquipment.is_deleted.is_(False),
        QcEquipment.status != QcEquipmentStatus.RETIRED.value,
        or_(
            and_(
                QcEquipment.need_ext_calibration.is_(True),
                QcEquipment.next_ext_cal_date.is_not(None),
                QcEquipment.next_ext_cal_date <= max_ext_cutoff,
            ),
            and_(
                QcEquipment.need_int_calibration.is_(True),
                QcEquipment.next_int_cal_date.is_not(None),
                QcEquipment.next_int_cal_date <= int_cutoff,
            ),
        ),
    )
    equipments = list((await db.execute(stmt)).scalars().all())
    if not equipments:
        return {"scanned": 0, "sent": 0, "failed": 0, "skipped": 0}

    candidate_ids = [eq.id for eq in equipments]
    active_recipients = await repo.list_recipients(db, active_only=True)
    dept_subtree_map = await load_recipient_dept_subtree_map(db, active_recipients)

    # 预查候选设备的当日与历史推送记录（限定 equipment_id IN candidate_ids，避免全表扫日志）
    day_start_utc = datetime(today.year, today.month, today.day, tzinfo=SHANGHAI_TZ).astimezone(UTC)
    sent_today_res = await db.execute(
        select(QcEquipmentReminderLog.equipment_id, QcEquipmentReminderLog.cal_type).where(
            QcEquipmentReminderLog.equipment_id.in_(candidate_ids),
            QcEquipmentReminderLog.status == "sent",
            QcEquipmentReminderLog.created_at >= day_start_utc,
        )
    )
    sent_today_keys: set[tuple[uuid.UUID, str]] = {(row[0], str(row[1])) for row in sent_today_res.all()}

    # ISS-24：按 distinct reminder_round_id 统计当日定时失败轮次数（单轮多接收人只计 1 轮，达上限当日熔断）
    failed_rounds_res = await db.execute(
        select(
            QcEquipmentReminderLog.equipment_id,
            QcEquipmentReminderLog.cal_type,
            func.count(func.distinct(QcEquipmentReminderLog.reminder_round_id)),
        )
        .where(
            QcEquipmentReminderLog.equipment_id.in_(candidate_ids),
            QcEquipmentReminderLog.status == "failed",
            QcEquipmentReminderLog.trigger_type.like("scheduled_%"),
            QcEquipmentReminderLog.created_at >= day_start_utc,
        )
        .group_by(
            QcEquipmentReminderLog.equipment_id,
            QcEquipmentReminderLog.cal_type,
        )
    )
    failed_today_rounds: dict[tuple[uuid.UUID, str], int] = {
        (row[0], str(row[1])): int(row[2]) for row in failed_rounds_res.all()
    }

    due_sent_res = await db.execute(
        select(
            QcEquipmentReminderLog.equipment_id,
            QcEquipmentReminderLog.cal_type,
            QcEquipmentReminderLog.due_date_snapshot,
        ).where(
            QcEquipmentReminderLog.equipment_id.in_(candidate_ids),
            QcEquipmentReminderLog.status == "sent",
            QcEquipmentReminderLog.trigger_type == "scheduled_due",
        )
    )
    due_already_sent: set[tuple[uuid.UUID, str, date | None]] = {
        (row[0], str(row[1]), row[2]) for row in due_sent_res.all()
    }

    # ISS-06 / B-03：按 (equipment_id, cal_type, due_date_snapshot) 分别聚合超期/计划逾期最近发送本地日期（零迁移）
    overdue_sent_res = await db.execute(
        select(
            QcEquipmentReminderLog.equipment_id,
            QcEquipmentReminderLog.cal_type,
            QcEquipmentReminderLog.due_date_snapshot,
            func.max(QcEquipmentReminderLog.created_at),
        )
        .where(
            QcEquipmentReminderLog.equipment_id.in_(candidate_ids),
            QcEquipmentReminderLog.status == "sent",
            QcEquipmentReminderLog.trigger_type == "scheduled_overdue",
        )
        .group_by(
            QcEquipmentReminderLog.equipment_id,
            QcEquipmentReminderLog.cal_type,
            QcEquipmentReminderLog.due_date_snapshot,
        )
    )
    overdue_last_sent: dict[tuple[uuid.UUID, str, date | None], date] = {
        (row[0], str(row[1]), row[2]): row[3].astimezone(SHANGHAI_TZ).date()
        for row in overdue_sent_res.all()
        if row[3] is not None
    }

    plan_overdue_sent_res = await db.execute(
        select(
            QcEquipmentReminderLog.equipment_id,
            QcEquipmentReminderLog.cal_type,
            QcEquipmentReminderLog.due_date_snapshot,
            func.max(QcEquipmentReminderLog.created_at),
        )
        .where(
            QcEquipmentReminderLog.equipment_id.in_(candidate_ids),
            QcEquipmentReminderLog.status == "sent",
            QcEquipmentReminderLog.trigger_type == "scheduled_planned_overdue",
        )
        .group_by(
            QcEquipmentReminderLog.equipment_id,
            QcEquipmentReminderLog.cal_type,
            QcEquipmentReminderLog.due_date_snapshot,
        )
    )
    plan_overdue_last_sent: dict[tuple[uuid.UUID, str, date | None], date] = {
        (row[0], str(row[1]), row[2]): row[3].astimezone(SHANGHAI_TZ).date()
        for row in plan_overdue_sent_res.all()
        if row[3] is not None
    }

    scanned = 0
    total_sent = 0
    total_failed = 0
    total_skipped = 0

    for eq in equipments:
        for cal_type in ("external", "internal"):
            ct: CalibrationType = "external" if cal_type == "external" else "internal"
            need_cal = eq.need_ext_calibration if ct == "external" else eq.need_int_calibration
            next_date = eq.next_ext_cal_date if ct == "external" else eq.next_int_cal_date
            planned_date = eq.ext_planned_cal_date if ct == "external" else eq.int_planned_cal_date
            lead_days = (
                (settings.ext_physical_remind_days if eq.is_ext_physical_send else settings.ext_remind_days)
                if ct == "external"
                else settings.int_remind_days
            )

            _, due_state, plan_state = compute_calibration_state(
                status=eq.status,
                need_cal=need_cal,
                next_cal_date=next_date,
                lead_days=lead_days,
                planned_cal_date=planned_date,
                today=today,
            )
            if due_state not in ("overdue", "due_soon"):
                continue

            scanned += 1
            if (eq.id, ct) in sent_today_keys:
                total_skipped += 1
                continue
            if failed_today_rounds.get((eq.id, ct), 0) >= _MAX_SCHEDULED_FAILURES_PER_DAY:
                total_skipped += 1
                continue

            # 计划校准有效期内（today <= planned_date）暂停自动催办
            if plan_state == "scheduled":
                total_skipped += 1
                continue

            trigger_type: str | None = None
            if plan_state == "plan_overdue":
                last_po_date = plan_overdue_last_sent.get((eq.id, ct, next_date))
                # 首次进入计划逾期或当前 planned_date 逾期后尚未发过计划逾期提醒 → 当日立即发送
                if last_po_date is None or (planned_date is not None and last_po_date <= planned_date):
                    trigger_type = "scheduled_planned_overdue"
                elif _should_repeat_overdue(
                    repeat_freq=settings.overdue_repeat_freq,
                    today=today,
                    last_sent_date=last_po_date,
                ):
                    trigger_type = "scheduled_planned_overdue"
            elif due_state == "overdue":
                last_od_date = overdue_last_sent.get((eq.id, ct, next_date))
                # 本轮 due_date_snapshot 首次进入已超期 → 当日立即发送
                if last_od_date is None:
                    trigger_type = "scheduled_overdue"
                elif _should_repeat_overdue(
                    repeat_freq=settings.overdue_repeat_freq,
                    today=today,
                    last_sent_date=last_od_date,
                ):
                    trigger_type = "scheduled_overdue"
            elif due_state == "due_soon":
                if (eq.id, ct, next_date) not in due_already_sent:
                    trigger_type = "scheduled_due"

            if trigger_type is None:
                total_skipped += 1
                continue

            s, f, sk = await push_single_equipment_reminder(
                db,
                eq=eq,
                cal_type=ct,
                trigger_type=trigger_type,
                active_recipients=active_recipients,
                triggered_by=None,
                triggered_by_name="系统定时任务",
                source="scheduler",
                today=today,
                settings=settings,
                dept_subtree_map=dept_subtree_map,
            )
            total_sent += s
            total_failed += f
            total_skipped += sk
            if s > 0:
                sent_today_keys.add((eq.id, ct))
            elif f > 0:
                new_fail_rounds = failed_today_rounds.get((eq.id, ct), 0) + 1
                failed_today_rounds[(eq.id, ct)] = new_fail_rounds
                if new_fail_rounds >= _MAX_SCHEDULED_FAILURES_PER_DAY:
                    logger.warning(
                        "QC 设备定时提醒当日连续失败 %s 轮，今日不再自动重试: code=%s cal_type=%s",
                        new_fail_rounds,
                        eq.equipment_code,
                        ct,
                        extra={"biz_module": "quality.qc_equipment"},
                    )

    return {
        "scanned": scanned,
        "sent": total_sent,
        "failed": total_failed,
        "skipped": total_skipped,
    }
