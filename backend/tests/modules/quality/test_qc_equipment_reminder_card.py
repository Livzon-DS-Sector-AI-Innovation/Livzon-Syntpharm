"""QC 设备飞书提醒接收人聚合、超期再催节流与交互卡片直填闭环测试."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta, tzinfo

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qc_equipment.models import (
    QcEquipment,
    QcEquipmentAuditLog,
    QcEquipmentReminderLog,
    QcEquipmentReminderRecipient,
    QcEquipmentStatus,
)
from app.modules.quality.qc_equipment.schemas import (
    QcEquipmentUpdate,
    QcReminderRecipientBatchCreate,
    QcReminderRecipientUpdate,
    QcReminderRecipientUserRef,
)
from app.modules.quality.qc_equipment.service import feishu_card as card_service
from app.modules.quality.qc_equipment.service import ledger as ledger_service
from app.modules.quality.qc_equipment.service import reminder as reminder_service
from app.modules.quality.qc_equipment.service.ledger import SHANGHAI_TZ
from app.modules.quality.qc_equipment.service.settings import QcEquipmentSettings
from app.modules.quality.qc_equipment.service.team_scope import TeamEditScope
from app.platform.identity.models import FeishuCardAction, User
from app.platform.identity.service import handle_livzon_feishu_card_action_event
from app.platform.integrations.feishu.im import (
    build_callback_status_card_v2_dict,
    build_form_callback_card_dict,
)


def test_resolve_recipients_dedupes_owner_team_and_global_engineering() -> None:
    team_id = uuid.uuid4()
    u_owner = uuid.uuid4()
    u_team = uuid.uuid4()
    u_eng_ext = uuid.uuid4()
    u_eng_int = uuid.uuid4()

    eq = QcEquipment(
        equipment_code="QC-100",
        name="电子天平",
        team_dept_id=team_id,
        team_name="化测组",
        owner_user_id=u_owner,
    )
    recipients = [
        QcEquipmentReminderRecipient(
            scope_type="team",
            team_dept_id=team_id,
            cal_type="all",
            role_tag="qc_owner",
            user_id=u_owner,  # 与设备负责人重复，应去重
            user_name="张三",
            is_active=True,
        ),
        QcEquipmentReminderRecipient(
            scope_type="team",
            team_dept_id=team_id,
            cal_type="external",
            role_tag="qc_owner",
            user_id=u_team,
            user_name="李四",
            is_active=True,
        ),
        QcEquipmentReminderRecipient(
            scope_type="global_engineering",
            cal_type="external",
            role_tag="engineering_calibrator",
            user_id=u_eng_ext,
            user_name="工程外校",
            is_active=True,
        ),
        QcEquipmentReminderRecipient(
            scope_type="global_engineering",
            cal_type="internal",
            role_tag="engineering_calibrator",
            user_id=u_eng_int,
            user_name="工程内校",
            is_active=True,
        ),
    ]

    ext_ids = reminder_service.resolve_recipients_for_equipment(eq, cal_type="external", active_recipients=recipients)
    assert ext_ids == [u_owner, u_team, u_eng_ext]

    int_ids = reminder_service.resolve_recipients_for_equipment(eq, cal_type="internal", active_recipients=recipients)
    assert int_ids == [u_owner, u_eng_int]


def test_should_repeat_overdue_frequencies() -> None:
    monday = date(2026, 6, 1)  # Monday
    tuesday = date(2026, 6, 2)  # Tuesday

    assert reminder_service._should_repeat_overdue(repeat_freq="daily", today=tuesday, last_sent_date=monday) is True
    assert reminder_service._should_repeat_overdue(repeat_freq="daily", today=tuesday, last_sent_date=tuesday) is False
    assert (
        reminder_service._should_repeat_overdue(
            repeat_freq="every_3_days", today=date(2026, 6, 3), last_sent_date=monday
        )
        is False
    )
    assert (
        reminder_service._should_repeat_overdue(
            repeat_freq="every_3_days", today=date(2026, 6, 4), last_sent_date=monday
        )
        is True
    )
    assert (
        reminder_service._should_repeat_overdue(repeat_freq="weekly_mon", today=tuesday, last_sent_date=monday) is False
    )
    assert (
        reminder_service._should_repeat_overdue(repeat_freq="weekly_mon", today=date(2026, 6, 8), last_sent_date=monday)
        is True
    )


async def test_feishu_card_callback_identity_lock_supersede_and_v2_refresh(db_session: AsyncSession) -> None:
    card_service.register_card_action_handler()

    u1 = User(
        name="QC负责人",
        username=f"qc_owner_{uuid.uuid4().hex[:6]}",
        feishu_open_id=f"ou_owner_{uuid.uuid4().hex[:8]}",
        status="active",
    )
    u2 = User(
        name="工程校准人",
        username=f"eng_cal_{uuid.uuid4().hex[:6]}",
        feishu_open_id=f"ou_eng_{uuid.uuid4().hex[:8]}",
        status="active",
    )
    db_session.add_all([u1, u2])
    await db_session.flush()

    eq = QcEquipment(
        equipment_code=f"QC-CARD-{uuid.uuid4().hex[:6].upper()}",
        name="旋光仪",
        status=QcEquipmentStatus.NORMAL.value,
        need_ext_calibration=True,
        next_ext_cal_date=date.today() + timedelta(days=10),
        ext_cal_basis="JJG 536-2015",
    )
    db_session.add(eq)
    await db_session.flush()

    round_id = str(uuid.uuid4())
    biz_ref = {
        "biz_type": card_service.BIZ_TYPE_QC_EQUIPMENT,
        "reminder_round_id": round_id,
        "equipment_id": str(eq.id),
        "equipment_code": eq.equipment_code,
        "cal_type": "external",
        "due_date": eq.next_ext_cal_date.isoformat() if eq.next_ext_cal_date else None,
    }
    expires = datetime.now(UTC) + timedelta(days=90)
    act1 = FeishuCardAction(
        card_id=f"card1-{uuid.uuid4().hex[:8]}",
        local_user_id=u1.id,
        recipient_open_id=u1.feishu_open_id,
        business_ref=biz_ref,
        action_key="schedule_calibration",
        action_label="标记已安排校准",
        expires_at=expires,
    )
    act2 = FeishuCardAction(
        card_id=f"card2-{uuid.uuid4().hex[:8]}",
        local_user_id=u2.id,
        recipient_open_id=u2.feishu_open_id,
        business_ref=biz_ref,
        action_key="schedule_calibration",
        action_label="标记已安排校准",
        expires_at=expires,
    )
    db_session.add_all([act1, act2])
    await db_session.flush()

    future_date = (date.today() + timedelta(days=5)).isoformat()

    # 1. 转发代点（clicked_open_id != recipient_open_id）必须拒绝并保持 pending
    resp_forged = await handle_livzon_feishu_card_action_event(
        db_session,
        payload={
            "event": {
                "operator": {"open_id": "ou_stranger_forged"},
                "action": {
                    "value": {"action_id": str(act1.id), "action_key": "schedule_calibration"},
                    "form_value": {"planned_date": future_date},
                },
            }
        },
    )
    assert resp_forged["toast"]["type"] == "warning"
    assert "原提醒接收人" in resp_forged["toast"]["content"]
    await db_session.refresh(act1)
    assert act1.status == "pending"

    # 2. 原接收人填过去日期 -> warning 提示且保持 pending 允许重填
    past_date = (date.today() - timedelta(days=1)).isoformat()
    resp_past = await handle_livzon_feishu_card_action_event(
        db_session,
        payload={
            "event": {
                "operator": {"open_id": u1.feishu_open_id},
                "action": {
                    "value": {"action_id": str(act1.id), "action_key": "schedule_calibration"},
                    "form_value": {"planned_date": past_date},
                },
            }
        },
    )
    assert resp_past["toast"]["type"] == "warning"
    await db_session.refresh(act1)
    assert act1.status == "pending"

    # 3. 原接收人填有效日期（带飞书时区后缀）-> 更新设备、写审计、作废同事卡片、返回 v2.0 原地刷新卡片
    resp_ok = await handle_livzon_feishu_card_action_event(
        db_session,
        payload={
            "event": {
                "operator": {"open_id": u1.feishu_open_id},
                "action": {
                    "value": {"action_id": str(act1.id), "action_key": "schedule_calibration"},
                    "form_value": {"planned_date": f"{future_date} +0800", "planned_note": "已预约世通上门"},
                },
            }
        },
    )
    assert resp_ok["toast"]["type"] == "success"
    assert resp_ok["card"]["type"] == "raw"
    assert resp_ok["card"]["data"]["schema"] == "2.0"
    assert "body" in resp_ok["card"]["data"]
    assert "wide_screen_mode" not in resp_ok["card"]["data"].get("config", {})

    await db_session.refresh(eq)
    await db_session.refresh(act1)
    await db_session.refresh(act2)
    assert eq.ext_planned_cal_date == date.fromisoformat(future_date)
    assert eq.ext_planned_by_id == u1.id
    assert eq.ext_planned_note == "已预约世通上门"
    assert act1.status == "processed"
    assert act2.status == "superseded"

    # 审计日志应有 feishu_card 来源记录
    audits = list(
        (
            await db_session.execute(
                select(QcEquipmentAuditLog).where(
                    QcEquipmentAuditLog.equipment_id == eq.id,
                    QcEquipmentAuditLog.action == "schedule_marked",
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(audits) == 1
    assert audits[0].source == "feishu_card"

    # 4. 同事点击已作废的旧卡片 -> 友好 info 提示 + 原地刷新为同事已安排状态
    resp_sup = await handle_livzon_feishu_card_action_event(
        db_session,
        payload={
            "event": {
                "operator": {"open_id": u2.feishu_open_id},
                "action": {
                    "value": {"action_id": str(act2.id), "action_key": "schedule_calibration"},
                    "form_value": {"planned_date": future_date},
                },
            }
        },
    )
    assert resp_sup["toast"]["type"] == "info"
    assert "QC负责人" in resp_sup["toast"]["content"]
    assert resp_sup["card"]["type"] == "raw"
    assert resp_sup["card"]["data"]["schema"] == "2.0"


def test_feishu_form_and_status_cards_strict_card_json_2_0() -> None:
    """CHK-01 / B-05：断言表单发卡与状态刷新卡均为纯标准 Card JSON 2.0（零 1.0 残余键）."""
    form_card = build_form_callback_card_dict(
        title="【QC校准提醒】QC-011 天平",
        markdown="**设备编号**：QC-011",
        action_id="act-123",
        action_key="schedule_calibration",
        detail_url="https://erp.example.com/quality/qc-equipment",
    )
    assert form_card["schema"] == "2.0"
    assert form_card["config"] == {"update_multi": True}
    assert "elements" not in form_card
    assert form_card["body"]["direction"] == "vertical"

    body_els = form_card["body"]["elements"]
    assert all(el.get("tag") != "action" for el in body_els)

    form_block = next(el for el in body_els if el.get("tag") == "form")
    submit_btn = next(el for el in form_block["elements"] if el.get("tag") == "button")
    assert submit_btn["form_action_type"] == "submit"
    assert "action_type" not in submit_btn
    assert "value" not in submit_btn
    assert submit_btn["behaviors"] == [
        {"type": "callback", "value": {"action_id": "act-123", "action_key": "schedule_calibration"}}
    ]

    link_btn = next(el for el in body_els if el.get("tag") == "button")
    assert link_btn["behaviors"][0]["type"] == "open_url"
    assert link_btn["behaviors"][0]["default_url"] == "https://erp.example.com/quality/qc-equipment"

    status_card = build_callback_status_card_v2_dict(
        title="【QC校准提醒】QC-011 天平",
        markdown="**设备编号**：QC-011",
        status_text="✅ 已安排校准",
    )
    assert status_card["schema"] == "2.0"
    assert status_card["config"] == {"update_multi": True}
    assert "elements" not in status_card
    assert status_card["body"]["direction"] == "vertical"


async def test_first_overdue_and_plan_overdue_trigger_immediately_under_weekly_mon(
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """ISS-06 / B-03：周二首次进入已超期或计划逾期，在 weekly_mon 下必须当日立即发送，不受临期记录节流."""
    u_owner = User(name="超期负责人", username=f"od_owner_{uuid.uuid4().hex[:6]}")
    db_session.add(u_owner)
    await db_session.flush()

    tuesday_dt = datetime(2026, 6, 2, 10, 0, tzinfo=SHANGHAI_TZ)  # 周二
    tuesday = tuesday_dt.date()
    monday_dt = datetime(2026, 6, 1, 9, 0, tzinfo=SHANGHAI_TZ)  # 周一

    # 设备 1：周一发过 scheduled_due，周二变为 overdue（首次超期）
    eq_od = QcEquipment(
        equipment_code=f"QC-OD-{uuid.uuid4().hex[:6].upper()}",
        name="首次超期设备",
        status=QcEquipmentStatus.NORMAL.value,
        owner_user_id=u_owner.id,
        owner_name=u_owner.name,
        need_ext_calibration=True,
        next_ext_cal_date=tuesday - timedelta(days=1),
        ext_last_reminded_at=monday_dt.astimezone(UTC),
    )
    # 设备 2：计划日期昨日逾期（首次 plan_overdue）
    eq_po = QcEquipment(
        equipment_code=f"QC-PO-{uuid.uuid4().hex[:6].upper()}",
        name="计划逾期设备",
        status=QcEquipmentStatus.NORMAL.value,
        owner_user_id=u_owner.id,
        owner_name=u_owner.name,
        need_ext_calibration=True,
        next_ext_cal_date=tuesday + timedelta(days=5),
        ext_planned_cal_date=tuesday - timedelta(days=1),
        ext_last_reminded_at=monday_dt.astimezone(UTC),
    )
    db_session.add_all([eq_od, eq_po])
    await db_session.flush()

    # 写入周一发送的 scheduled_due 历史日志
    db_session.add(
        QcEquipmentReminderLog(
            reminder_round_id=uuid.uuid4(),
            equipment_id=eq_od.id,
            equipment_code=eq_od.equipment_code,
            equipment_name=eq_od.name,
            cal_type="external",
            trigger_type="scheduled_due",
            due_date_snapshot=eq_od.next_ext_cal_date,
            recipient_user_id=u_owner.id,
            recipient_name=u_owner.name,
            status="sent",
            triggered_by_name="系统定时任务",
            created_at=monday_dt.astimezone(UTC),
        )
    )
    await db_session.flush()

    triggered: list[tuple[str, str]] = []

    async def _fake_push(db: AsyncSession, **kwargs: object) -> tuple[int, int, int]:
        eq_arg = kwargs["eq"]
        assert isinstance(eq_arg, QcEquipment)
        triggered.append((eq_arg.equipment_code, str(kwargs["trigger_type"])))
        return 1, 0, 0

    class _FakeDateTime(datetime):
        @classmethod
        def now(cls, tz: tzinfo | None = None) -> _FakeDateTime:
            return cls(2026, 6, 2, 10, 0, tzinfo=SHANGHAI_TZ)

    monkeypatch.setattr(reminder_service, "datetime", _FakeDateTime)
    monkeypatch.setattr(reminder_service, "push_single_equipment_reminder", _fake_push)

    async def _fake_settings(_db: AsyncSession) -> QcEquipmentSettings:
        return QcEquipmentSettings(overdue_repeat_freq="weekly_mon", daily_remind_time="09:00")

    monkeypatch.setattr(reminder_service, "load_qc_equipment_settings", _fake_settings)

    await reminder_service.run_scheduled_reminder_scan(db_session, force=True)
    assert (eq_od.equipment_code, "scheduled_overdue") in triggered
    assert (eq_po.equipment_code, "scheduled_planned_overdue") in triggered


async def test_recipient_batch_create_update_delete_audit_and_log_dedup(db_session: AsyncSession) -> None:
    """ISS-11 / ISS-14(5)：验证接收人批量去重创建、编辑/删除 ALCOA+ 审计与无接收人当日日志降噪."""
    u_adm = User(name="接收人管理员", username=f"rec_adm_{uuid.uuid4().hex[:6]}")
    u_a = User(name="校准员A", username=f"rec_a_{uuid.uuid4().hex[:6]}")
    u_b = User(name="校准员B", username=f"rec_b_{uuid.uuid4().hex[:6]}")
    db_session.add_all([u_adm, u_a, u_b])
    await db_session.flush()

    created = await reminder_service.batch_create_reminder_recipients(
        db_session,
        payload=QcReminderRecipientBatchCreate(
            scope_type="global_engineering",
            cal_type="external",
            role_tag="engineering_calibrator",
            users=[
                QcReminderRecipientUserRef(user_id=u_a.id, user_name=u_a.name),
                QcReminderRecipientUserRef(user_id=u_b.id, user_name=u_b.name),
                QcReminderRecipientUserRef(user_id=u_a.id, user_name=u_a.name),  # 同批重复应去重
            ],
        ),
        operator_id=u_adm.id,
        operator_name=u_adm.name,
    )
    assert len(created) == 2

    # 再次批量添加相同规则应自动去重返回空列表
    created_dup = await reminder_service.batch_create_reminder_recipients(
        db_session,
        payload=QcReminderRecipientBatchCreate(
            scope_type="global_engineering",
            cal_type="external",
            role_tag="engineering_calibrator",
            users=[QcReminderRecipientUserRef(user_id=u_a.id, user_name=u_a.name)],
        ),
        operator_id=u_adm.id,
        operator_name=u_adm.name,
    )
    assert len(created_dup) == 0

    updated = await reminder_service.update_reminder_recipient(
        db_session,
        recipient_id=created[0].id,
        payload=QcReminderRecipientUpdate(cal_type="all"),
        operator_id=u_adm.id,
        operator_name=u_adm.name,
    )
    assert updated.cal_type == "all"

    await reminder_service.delete_reminder_recipient(
        db_session,
        recipient_id=created[1].id,
        operator_id=u_adm.id,
        operator_name=u_adm.name,
    )

    audits = list(
        (await db_session.execute(select(QcEquipmentAuditLog).where(QcEquipmentAuditLog.operator_id == u_adm.id)))
        .scalars()
        .all()
    )
    assert {"recipient_created", "recipient_updated", "recipient_deleted"}.issubset({a.action for a in audits})

    # ISS-14(5)：定时扫描同日去重、跨天重置、手动推送不去重
    reminder_service.reset_no_recipient_warning_cache()
    eq_id = uuid.uuid4()
    day1 = date(2026, 6, 1)
    day2 = date(2026, 6, 2)
    assert (
        reminder_service._should_log_no_recipient_warning(
            source="scheduler", today=day1, equipment_id=eq_id, cal_type="external"
        )
        is True
    )
    assert (
        reminder_service._should_log_no_recipient_warning(
            source="scheduler", today=day1, equipment_id=eq_id, cal_type="external"
        )
        is False
    )
    assert (
        reminder_service._should_log_no_recipient_warning(
            source="web", today=day1, equipment_id=eq_id, cal_type="external"
        )
        is True
    )
    assert (
        reminder_service._should_log_no_recipient_warning(
            source="scheduler", today=day2, equipment_id=eq_id, cal_type="external"
        )
        is True
    )


async def test_multi_round_supersede_concurrent_guard_and_web_closure_iss19(
    db_session: AsyncSession,
) -> None:
    """ISS-19 / B2-02：跨轮次卡片作废、并发滞后提交幂等防护与 Web 闭环作废残留卡片."""
    card_service.register_card_action_handler()

    u1 = User(
        name="多轮负责人1",
        username=f"mr_u1_{uuid.uuid4().hex[:6]}",
        feishu_open_id=f"ou_mr1_{uuid.uuid4().hex[:8]}",
        status="active",
    )
    u2 = User(
        name="多轮负责人2",
        username=f"mr_u2_{uuid.uuid4().hex[:6]}",
        feishu_open_id=f"ou_mr2_{uuid.uuid4().hex[:8]}",
        status="active",
    )
    db_session.add_all([u1, u2])
    await db_session.flush()

    today = ledger_service.today_shanghai()
    eq = QcEquipment(
        equipment_code=f"QC-MR-{uuid.uuid4().hex[:6].upper()}",
        name="恒温培养箱",
        status=QcEquipmentStatus.NORMAL.value,
        need_ext_calibration=True,
        next_ext_cal_date=today + timedelta(days=5),
    )
    db_session.add(eq)
    await db_session.flush()

    expires = datetime.now(UTC) + timedelta(days=90)
    # 第 1 轮与第 2 轮各自存在待处理卡片（不同 reminder_round_id）
    act_r1 = FeishuCardAction(
        card_id=f"c-r1-{uuid.uuid4().hex[:8]}",
        local_user_id=u1.id,
        recipient_open_id=u1.feishu_open_id,
        business_ref={
            "biz_type": card_service.BIZ_TYPE_QC_EQUIPMENT,
            "reminder_round_id": str(uuid.uuid4()),
            "equipment_id": str(eq.id),
            "cal_type": "external",
            "due_date": eq.next_ext_cal_date.isoformat() if eq.next_ext_cal_date else None,
        },
        action_key="schedule_calibration",
        action_label="标记已安排校准",
        expires_at=expires,
    )
    act_r2 = FeishuCardAction(
        card_id=f"c-r2-{uuid.uuid4().hex[:8]}",
        local_user_id=u2.id,
        recipient_open_id=u2.feishu_open_id,
        business_ref={
            "biz_type": card_service.BIZ_TYPE_QC_EQUIPMENT,
            "reminder_round_id": str(uuid.uuid4()),
            "equipment_id": str(eq.id),
            "cal_type": "external",
            "due_date": eq.next_ext_cal_date.isoformat() if eq.next_ext_cal_date else None,
        },
        action_key="schedule_calibration",
        action_label="标记已安排校准",
        expires_at=expires,
    )
    db_session.add_all([act_r1, act_r2])
    await db_session.flush()

    planned_date_1 = (today + timedelta(days=4)).isoformat()
    resp = await handle_livzon_feishu_card_action_event(
        db_session,
        payload={
            "event": {
                "operator": {"open_id": u2.feishu_open_id},
                "action": {
                    "value": {"action_id": str(act_r2.id), "action_key": "schedule_calibration"},
                    "form_value": {"planned_date": planned_date_1},
                },
            }
        },
    )
    assert resp["toast"]["type"] == "success"
    await db_session.refresh(act_r1)
    await db_session.refresh(act_r2)
    assert act_r2.status == "processed"
    # 跨轮次的旧卡片必须被一并作废
    assert act_r1.status == "superseded"

    # B2-02：构造一个仍为 pending 但 created_at 早于 eq.ext_planned_at 的并发滞后卡片 -> 不覆盖，自动作废并返回 info
    stale_act = FeishuCardAction(
        card_id=f"c-stale-{uuid.uuid4().hex[:8]}",
        local_user_id=u1.id,
        recipient_open_id=u1.feishu_open_id,
        business_ref={
            "biz_type": card_service.BIZ_TYPE_QC_EQUIPMENT,
            "reminder_round_id": str(uuid.uuid4()),
            "equipment_id": str(eq.id),
            "cal_type": "external",
            "due_date": eq.next_ext_cal_date.isoformat() if eq.next_ext_cal_date else None,
        },
        action_key="schedule_calibration",
        action_label="标记已安排校准",
        expires_at=expires,
        created_at=datetime.now(UTC) - timedelta(hours=2),
    )
    db_session.add(stale_act)
    await db_session.flush()

    resp_stale = await handle_livzon_feishu_card_action_event(
        db_session,
        payload={
            "event": {
                "operator": {"open_id": u1.feishu_open_id},
                "action": {
                    "value": {"action_id": str(stale_act.id), "action_key": "schedule_calibration"},
                    "form_value": {"planned_date": (today + timedelta(days=9)).isoformat()},
                },
            }
        },
    )
    assert resp_stale["toast"]["type"] == "info"
    assert resp_stale["card"]["data"]["schema"] == "2.0"
    await db_session.refresh(eq)
    await db_session.refresh(stale_act)
    assert eq.ext_planned_cal_date == date.fromisoformat(planned_date_1)
    assert stale_act.status == "superseded"

    # Web 端回填新校准日期关闭本轮后，残留的 pending 卡片必须同步作废
    act_web = FeishuCardAction(
        card_id=f"c-web-{uuid.uuid4().hex[:8]}",
        local_user_id=u1.id,
        recipient_open_id=u1.feishu_open_id,
        business_ref={
            "biz_type": card_service.BIZ_TYPE_QC_EQUIPMENT,
            "reminder_round_id": str(uuid.uuid4()),
            "equipment_id": str(eq.id),
            "cal_type": "external",
            "due_date": eq.next_ext_cal_date.isoformat() if eq.next_ext_cal_date else None,
        },
        action_key="schedule_calibration",
        action_label="标记已安排校准",
        expires_at=expires,
    )
    db_session.add(act_web)
    await db_session.flush()

    admin_scope = TeamEditScope(
        is_admin=True,
        has_active_profile=True,
        hr_department_ids=frozenset(),
        department_names=frozenset(),
        has_update_permission=True,
    )
    await ledger_service.update_equipment(
        db_session,
        equipment_id=eq.id,
        payload=QcEquipmentUpdate(
            last_ext_cal_date=today,
            next_ext_cal_date=today + timedelta(days=365),
        ),
        operator_id=u1.id,
        operator_name=u1.name,
        scope=admin_scope,
    )
    await db_session.refresh(act_web)
    assert act_web.status == "superseded"


async def test_scheduled_reminder_scan_sql_pushdown_iss21(
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """ISS-21：验证定时扫描 SQL 候选下推覆盖 max(ext, ext_physical) 且过滤远期设备."""
    u_owner = User(name="下推负责人", username=f"pd_owner_{uuid.uuid4().hex[:6]}")
    db_session.add(u_owner)
    await db_session.flush()

    today = date(2026, 6, 2)
    eq_phys = QcEquipment(
        equipment_code=f"QC-PD1-{uuid.uuid4().hex[:6].upper()}",
        name="实物送外临期设备",
        status=QcEquipmentStatus.NORMAL.value,
        owner_user_id=u_owner.id,
        owner_name=u_owner.name,
        need_ext_calibration=True,
        is_ext_physical_send=True,
        next_ext_cal_date=today + timedelta(days=50),  # 位于 60 天内，超出常规 30 天
    )
    eq_far = QcEquipment(
        equipment_code=f"QC-PD2-{uuid.uuid4().hex[:6].upper()}",
        name="远期无需提醒设备",
        status=QcEquipmentStatus.NORMAL.value,
        owner_user_id=u_owner.id,
        owner_name=u_owner.name,
        need_ext_calibration=True,
        is_ext_physical_send=True,
        next_ext_cal_date=today + timedelta(days=180),
    )
    db_session.add_all([eq_phys, eq_far])
    await db_session.flush()

    triggered_codes: list[str] = []

    async def _fake_push(db: AsyncSession, **kwargs: object) -> tuple[int, int, int]:
        eq_arg = kwargs["eq"]
        assert isinstance(eq_arg, QcEquipment)
        triggered_codes.append(eq_arg.equipment_code)
        return 1, 0, 0

    class _FakeDateTime(datetime):
        @classmethod
        def now(cls, tz: tzinfo | None = None) -> _FakeDateTime:
            return cls(2026, 6, 2, 10, 0, tzinfo=SHANGHAI_TZ)

    async def _fake_settings(_db: AsyncSession) -> QcEquipmentSettings:
        return QcEquipmentSettings(
            ext_remind_days=30,
            ext_physical_remind_days=60,
            int_remind_days=30,
            daily_remind_time="09:00",
        )

    monkeypatch.setattr(reminder_service, "datetime", _FakeDateTime)
    monkeypatch.setattr(reminder_service, "push_single_equipment_reminder", _fake_push)
    monkeypatch.setattr(reminder_service, "load_qc_equipment_settings", _fake_settings)

    await reminder_service.run_scheduled_reminder_scan(db_session, force=True)
    assert eq_phys.equipment_code in triggered_codes
    assert eq_far.equipment_code not in triggered_codes
