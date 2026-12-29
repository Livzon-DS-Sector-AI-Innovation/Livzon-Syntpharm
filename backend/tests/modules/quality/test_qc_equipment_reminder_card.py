"""QC 设备飞书提醒接收人聚合、超期再催节流与交互卡片直填闭环测试."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.qc_equipment.models import (
    QcEquipment,
    QcEquipmentAuditLog,
    QcEquipmentReminderRecipient,
    QcEquipmentStatus,
)
from app.modules.quality.qc_equipment.service import feishu_card as card_service
from app.modules.quality.qc_equipment.service import reminder as reminder_service
from app.platform.identity.models import FeishuCardAction, User
from app.platform.identity.service import handle_livzon_feishu_card_action_event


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
    assert "header" in resp_ok["card"]["data"]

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
