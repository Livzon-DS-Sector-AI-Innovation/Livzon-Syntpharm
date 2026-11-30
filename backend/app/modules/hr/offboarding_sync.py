"""离职流程同步与催办：5 分钟增量同步、每日全量对账、每小时催办。

所有任务由 scheduler 触发，单次失败只记日志与 `sync_error`，不抛出到调度器；
禁用开关（hr.offboarding.enabled=false）时直接跳过，便于回滚。
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from app.core.database import async_session_factory
from app.modules.hr.feishu.approval import FeishuApprovalClient, FeishuApprovalError
from app.modules.hr.models import OffboardingFlow
from app.modules.hr.offboarding_domain import count_business_days
from app.modules.hr.offboarding_repository import OffboardingRepository
from app.modules.hr.offboarding_schemas import OffboardingReconciliationItem
from app.modules.hr.offboarding_service import OffboardingService, load_offboarding_config

logger = logging.getLogger(__name__)

_MAX_INSTANCES_PER_RUN = 200
_INITIAL_LOOKBACK = timedelta(days=7)
_RECONCILE_LOOKBACK = timedelta(days=30)
_WINDOW = timedelta(hours=10)


def _now() -> datetime:
    return datetime.now(UTC)


def _windows(start: datetime, end: datetime) -> list[tuple[datetime, datetime]]:
    windows: list[tuple[datetime, datetime]] = []
    cursor = start
    while cursor < end:
        nxt = min(cursor + _WINDOW, end)
        windows.append((cursor, nxt))
        cursor = nxt
    return windows


async def _respect_switch() -> bool:
    config = await load_offboarding_config()
    if not config.enabled:
        logger.info("离职流程同步已关闭（hr.offboarding.enabled=false），跳过", extra={"biz_module": "hr"})
        return False
    if not config.approval_code:
        logger.info("未配置 hr.offboarding.approval_code，跳过同步", extra={"biz_module": "hr"})
        return False
    return True


async def sync_instance_code(
    instance_code: str,
    *,
    source: str = "feishu_sync",
    client: FeishuApprovalClient | None = None,
) -> OffboardingFlow:
    """同步单条实例（手动刷新与补建共用）。"""
    approval_client = client or FeishuApprovalClient()
    instance = await approval_client.get_instance(instance_code)
    async with async_session_factory() as session:
        service = OffboardingService(session)
        flow = await service.sync_instance(instance, source=source)
        await session.commit()
        return flow


async def run_offboarding_sync() -> dict[str, Any]:
    if not await _respect_switch():
        return {"skipped": True, "synced": 0, "failed": 0}
    config = await load_offboarding_config()
    client = FeishuApprovalClient()
    if not client.uses_hr_app:
        logger.warning(
            "HR 飞书应用未配置，审批读取将使用平台应用令牌（需 approval:approval:readonly）",
            extra={"biz_module": "hr"},
        )

    async with async_session_factory() as session:
        repo = OffboardingRepository(session)
        cursor = await repo.last_synced_at()
    start = (cursor or (_now() - _INITIAL_LOOKBACK)) - timedelta(hours=2)
    end = _now()

    synced = 0
    failed = 0
    abort_error: str | None = None
    for window_start, window_end in _windows(start, end):
        page_token: str | None = None
        while True:
            try:
                codes, page_token, has_more = await client.list_instance_codes(
                    approval_code=config.approval_code,
                    start_time=window_start,
                    end_time=window_end,
                    page_token=page_token,
                )
            except FeishuApprovalError as exc:
                abort_error = str(exc)
                logger.exception("枚举飞书离职审批实例失败", extra={"biz_module": "hr"})
                break
            for code in codes:
                if synced + failed >= _MAX_INSTANCES_PER_RUN:
                    break
                try:
                    await sync_instance_code(code, client=client)
                    synced += 1
                except FeishuApprovalError as exc:
                    failed += 1
                    logger.warning(
                        "同步单条离职审批失败",
                        extra={"biz_module": "hr", "instance_code": code, "error": str(exc)},
                    )
                    await _mark_sync_error(code, str(exc))
                except Exception:
                    failed += 1
                    logger.exception(
                        "同步单条离职审批异常",
                        extra={"biz_module": "hr", "instance_code": code},
                    )
            if not has_more or not page_token or abort_error:
                break
        if abort_error:
            break

    if abort_error:
        logger.error("离职流程同步中止：%s", abort_error, extra={"biz_module": "hr"})
    logger.info(
        "离职流程同步完成",
        extra={"biz_module": "hr", "synced": synced, "failed": failed, "abort": bool(abort_error)},
    )
    return {"skipped": False, "synced": synced, "failed": failed, "error": abort_error}


async def _mark_sync_error(instance_code: str, message: str) -> None:
    async with async_session_factory() as session:
        repo = OffboardingRepository(session)
        flow = await repo.get_flow_by_instance(instance_code)
        if flow is None:
            return
        flow.sync_error = message[:2000]
        await repo.save(flow)
        await session.commit()


async def collect_reconciliation() -> list[OffboardingReconciliationItem]:
    """飞书已完成但平台无对应流程的实例（TC-09）。"""
    if not await _respect_switch():
        return []
    config = await load_offboarding_config()
    client = FeishuApprovalClient()
    async with async_session_factory() as session:
        existing = await OffboardingRepository(session).existing_instance_codes()

    missing: list[OffboardingReconciliationItem] = []
    end = _now()
    start = end - _RECONCILE_LOOKBACK
    for window_start, window_end in _windows(start, end):
        page_token: str | None = None
        while True:
            try:
                codes, page_token, has_more = await client.list_instance_codes(
                    approval_code=config.approval_code,
                    start_time=window_start,
                    end_time=window_end,
                    page_token=page_token,
                )
            except FeishuApprovalError as exc:
                logger.warning("对账枚举失败：%s", exc, extra={"biz_module": "hr"})
                return missing
            for code in codes:
                if code in existing:
                    continue
                try:
                    instance = await client.get_instance(code)
                except FeishuApprovalError:
                    logger.warning("对账读取实例失败", extra={"biz_module": "hr", "instance_code": code})
                    continue
                if instance.status != "APPROVED":
                    continue
                missing.append(
                    OffboardingReconciliationItem(
                        instance_code=code,
                        approval_name=instance.approval_name,
                        raw_status=instance.status,
                        started_at=instance.start_time,
                    )
                )
            if not has_more or not page_token:
                break
    return missing


async def run_offboarding_reconcile() -> dict[str, int]:
    items = await collect_reconciliation()
    logger.info("离职流程对账完成", extra={"biz_module": "hr", "missing": len(items)})
    return {"missing": len(items)}


async def run_offboarding_reminders() -> dict[str, int]:
    """当前节点超时提醒责任人；超一个时限再提醒上级；超阈值工作日标记卡点。"""
    if not await _respect_switch():
        return {"sent": 0}
    from app.platform.integrations.feishu.auth import FeishuAuth
    from app.platform.integrations.feishu.im import build_simple_card_content, send_feishu_message

    config = await load_offboarding_config()
    sent = 0
    now = _now()
    async with async_session_factory() as session:
        service = OffboardingService(session, config)
        flows = await service.repo.list_active_flows()
        token: str | None = None
        for flow in flows:
            if not flow.current_node_deadline_at or flow.status in ("closed", "archived", "withdrawn"):
                continue
            overdue = now > flow.current_node_deadline_at
            stuck = bool(
                flow.current_node_entered_at
                and count_business_days(flow.current_node_entered_at, now, config.holidays) > config.stuck_workdays
            )
            if not overdue and not stuck:
                continue
            if token is None:
                try:
                    token = await FeishuAuth.get_tenant_access_token()
                except Exception:
                    logger.exception("获取飞书租户令牌失败，跳过本轮催办", extra={"biz_module": "hr"})
                    return {"sent": sent}
            targets: list[tuple[str, str, int]] = []
            for open_id in flow.next_owner_open_ids or []:
                targets.append((open_id, "current", 1))
            leaders = (flow.org_snapshot or {}).get("leader_open_ids") or []
            if overdue and (now - flow.current_node_deadline_at) > timedelta(hours=config.sla_hours):
                for open_id in leaders:
                    targets.append((str(open_id), "leader", 2))
            if not targets and config.fallback_open_id:
                targets.append((config.fallback_open_id, "fallback", 1))

            for open_id, role, level in targets:
                alert_type = "stuck_2_workdays" if stuck else "node_timeout"
                alert = await service.record_alert(
                    flow=flow,
                    node_scope="approval",
                    node_seq=0,
                    alert_type=alert_type,
                    level=level if role != "leader" else 2,
                    target_open_id=open_id,
                    target_name=None,
                    status="pending",
                    payload={"role": role, "node": flow.current_node_name},
                )
                if alert is None:
                    continue
                markdown = (
                    f"流程：{flow.flow_no}（{flow.name} / {flow.department_level1}）\n"
                    f"当前节点：{flow.current_node_name or '—'}\n"
                    f"已停留超过约定时限，请尽快处理。"
                )
                title = "离职流程超时催办" if not stuck else "离职流程卡点提醒"
                content = build_simple_card_content(title=title, markdown=markdown, header_template="red")
                result = await send_feishu_message(
                    tenant_access_token=token,
                    receive_id=open_id,
                    msg_type="interactive",
                    content=content,
                )
                alert.status = "sent" if result.ok else "failed"
                if result.ok:
                    sent += 1
                await service.repo.save(alert)
        await session.commit()
    logger.info("离职流程催办完成", extra={"biz_module": "hr", "sent": sent})
    return {"sent": sent}


async def send_manual_reminder(
    *,
    flow_id: UUID,
    node_scope: str,
    node_seq: int,
    force: bool,
) -> dict[str, Any]:
    """手动催办单条流程的当前节点（幂等，force 时允许重复发送）。"""
    from app.platform.integrations.feishu.auth import FeishuAuth
    from app.platform.integrations.feishu.im import build_simple_card_content, send_feishu_message

    config = await load_offboarding_config()
    async with async_session_factory() as session:
        service = OffboardingService(session, config)
        flow = await service.repo.get_flow(flow_id)
        if flow is None:
            return {"sent": False, "reason": "流程不存在"}
        targets: list[str] = []
        if node_scope == "approval":
            targets = [open_id for open_id in (flow.next_owner_open_ids or []) if open_id]
        else:
            item = await service.repo.get_clearance_by_seq(flow.id, node_seq)
            if item is not None and item.assignee_open_id:
                targets = [item.assignee_open_id]
        if not targets and config.fallback_open_id:
            targets = [config.fallback_open_id]
        if not targets:
            return {"sent": False, "reason": "没有可提醒的责任人"}

        try:
            token = await FeishuAuth.get_tenant_access_token()
        except Exception:
            logger.exception("获取飞书租户令牌失败", extra={"biz_module": "hr"})
            return {"sent": False, "reason": "飞书令牌不可用"}

        sent = 0
        for open_id in targets:
            if not force and await service.repo.alert_exists(
                flow_id=flow.id,
                node_scope=node_scope,
                node_seq=node_seq,
                alert_type="manual_remind",
                level=1,
            ):
                continue
            alert = await service.record_alert(
                flow=flow,
                node_scope=node_scope,
                node_seq=node_seq,
                alert_type="manual_remind",
                level=1,
                target_open_id=open_id,
                target_name=None,
                status="pending",
                payload={"manual": True, "operator": "platform"},
            )
            if alert is None and not force:
                continue
            markdown = (
                f"流程：{flow.flow_no}（{flow.name} / {flow.department_level1}）\n"
                f"当前节点：{flow.current_node_name or '—'}\n"
                "HR 已发起催办，请尽快处理。"
            )
            content = build_simple_card_content(title="离职流程催办", markdown=markdown, header_template="orange")
            result = await send_feishu_message(
                tenant_access_token=token,
                receive_id=open_id,
                msg_type="interactive",
                content=content,
            )
            if alert is not None:
                alert.status = "sent" if result.ok else "failed"
                await service.repo.save(alert)
            if result.ok:
                sent += 1
        await session.commit()
        return {"sent": sent > 0, "count": sent}
