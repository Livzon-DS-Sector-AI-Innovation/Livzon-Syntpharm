"""QC 设备校准飞书交互卡片构造与回调处理（支持卡片内直填「已安排校准」并原地刷新）."""

from __future__ import annotations

import logging
import re
import uuid
from datetime import date
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.modules.quality.qc_equipment import repository as repo
from app.modules.quality.qc_equipment.models import QcEquipment, QcEquipmentStatus
from app.modules.quality.qc_equipment.schemas import CalibrationType
from app.modules.quality.qc_equipment.service.ledger import mark_calibration_scheduled, today_shanghai
from app.platform.identity.repository import FeishuCardActionRepository, UserRepository
from app.platform.identity.service import register_feishu_card_action_handler
from app.platform.integrations.feishu.im import build_callback_status_card_v2_dict

logger = logging.getLogger(__name__)

BIZ_TYPE_QC_EQUIPMENT = "qc_equipment_calibration"
_DATE_RE = re.compile(r"(\d{4}-\d{2}-\d{2})")


def build_reminder_card_markdown(
    eq: QcEquipment,
    *,
    cal_type: CalibrationType,
    due_date: date | None,
    days_remaining: int | None,
) -> tuple[str, str, str]:
    """生成飞书提醒卡片（title, header_template, markdown），覆盖 F4 全部必推字段."""
    if cal_type == "external":
        cal_label = "外部校准（实物需送外）" if eq.is_ext_physical_send else "外部校准"
        basis = eq.ext_cal_basis or "未填写"
    else:
        cal_label = "内部校准"
        basis = eq.int_cal_basis or "未填写"

    if days_remaining is None:
        days_text = "未设置日期"
        header_template = "orange"
        title = f"【QC校准提醒】{eq.equipment_code} {eq.name}"
    elif days_remaining < 0:
        days_text = f"**已超期 {abs(days_remaining)} 天**"
        header_template = "red"
        title = f"【QC校准超期】{eq.equipment_code} {eq.name}"
    else:
        days_text = f"剩余 **{days_remaining}** 天"
        header_template = "orange"
        title = f"【QC校准即将到期】{eq.equipment_code} {eq.name}"

    due_text = due_date.isoformat() if due_date else "未填写"
    markdown = "\n".join(
        [
            f"**设备编号**：{eq.equipment_code}",
            f"**设备名称**：{eq.name}",
            f"**归属班组**：{eq.team_name or '未分配'}",
            f"**存放位置**：{eq.location_name or '未填写'}",
            f"**校准类型**：{cal_label}",
            f"**下次校准时间**：{due_text}",
            f"**到期状态**：{days_text}",
            f"**校准依据**：{basis}",
        ]
    )
    return title, header_template, markdown


def _parse_feishu_date(raw: Any) -> date | None:
    """兼容飞书 date_picker 可能附带的时区后缀（如 '2026-06-15 +0800'）."""
    if raw is None:
        return None
    match = _DATE_RE.search(str(raw).strip())
    if not match:
        return None
    try:
        return date.fromisoformat(match.group(1))
    except ValueError:
        return None


async def handle_qc_equipment_card_action(
    db: AsyncSession,
    *,
    action: Any,
    clicked_open_id: str | None,
    form_value: dict[str, Any],
    superseded_reason: str | None = None,
) -> dict[str, Any]:
    """处理 QC 设备校准卡片「已安排校准」回调（带设备行锁、幂等刷新与并发作废）."""
    biz_ref: dict[str, Any] = action.business_ref if isinstance(action.business_ref, dict) else {}
    eq_id_str = biz_ref.get("equipment_id")
    cal_type_raw = biz_ref.get("cal_type")
    due_date_str = biz_ref.get("due_date")

    cal_type: CalibrationType = "internal" if cal_type_raw == "internal" else "external"
    try:
        equipment_id = uuid.UUID(str(eq_id_str))
    except (TypeError, ValueError):
        return {
            "keep_pending": False,
            "new_status": "failed",
            "toast": {"type": "warning", "content": "卡片关联的设备标识无效"},
        }

    eq = await repo.get_equipment_by_id(db, equipment_id, for_update=True)
    if eq is None:
        return {
            "keep_pending": False,
            "new_status": "processed",
            "toast": {"type": "warning", "content": "关联设备不存在或已删除"},
        }

    today = today_shanghai()
    cur_due = eq.next_ext_cal_date if cal_type == "external" else eq.next_int_cal_date
    cur_days = (cur_due - today).days if cur_due else None
    title, _tpl, markdown = build_reminder_card_markdown(
        eq, cal_type=cal_type, due_date=cur_due, days_remaining=cur_days
    )

    if superseded_reason:
        planned_date = eq.ext_planned_cal_date if cal_type == "external" else eq.int_planned_cal_date
        planned_by = eq.ext_planned_by_name if cal_type == "external" else eq.int_planned_by_name
        status_md = (
            f"✅ **已由同事安排校准**\n计划校准日期：{planned_date.isoformat() if planned_date else '-'}"
            f"（登记人：{planned_by or '同事'}）"
        )
        return {
            "toast": {"type": "info", "content": superseded_reason},
            "card": {
                "type": "raw",
                "data": build_callback_status_card_v2_dict(
                    title=title, markdown=markdown, status_text=status_md, header_template="green"
                ),
            },
        }

    if eq.status == QcEquipmentStatus.RETIRED.value:
        status_md = "ℹ️ **该设备已退役，无需安排校准**"
        return {
            "keep_pending": False,
            "new_status": "processed",
            "summary": "设备已退役",
            "toast": {"type": "info", "content": "该设备已退役，无需安排校准"},
            "card": {
                "type": "raw",
                "data": build_callback_status_card_v2_dict(
                    title=title, markdown=markdown, status_text=status_md, header_template="grey"
                ),
            },
        }

    # 若本轮校准已经完成更新（下次校准日期已向后推进），直接刷新为闭环态
    if due_date_str and cur_due:
        try:
            ref_due = date.fromisoformat(str(due_date_str))
            if cur_due > ref_due:
                status_md = f"✅ **本轮校准已完成并更新**\n最新下次校准时间：{cur_due.isoformat()}"
                return {
                    "keep_pending": False,
                    "new_status": "processed",
                    "summary": "校准已完成更新",
                    "toast": {"type": "info", "content": "该设备已完成校准并更新日期，无需重复安排"},
                    "card": {
                        "type": "raw",
                        "data": build_callback_status_card_v2_dict(
                            title=title, markdown=markdown, status_text=status_md, header_template="green"
                        ),
                    },
                }
        except ValueError:
            pass

    # B2-02 并发幂等兜底：若在本卡片创建之后、并发请求（Web/同事卡片）已先登记有效计划日期，不覆盖写入，原地刷新为已安排
    cur_planned_date = eq.ext_planned_cal_date if cal_type == "external" else eq.int_planned_cal_date
    cur_planned_at = eq.ext_planned_at if cal_type == "external" else eq.int_planned_at
    cur_planned_by = eq.ext_planned_by_name if cal_type == "external" else eq.int_planned_by_name
    action_created_at = getattr(action, "created_at", None)
    if (
        cur_planned_date is not None
        and cur_planned_date >= today
        and cur_planned_at is not None
        and action_created_at is not None
        and cur_planned_at > action_created_at
    ):
        status_md = (
            f"✅ **已由同事安排校准**\n计划校准日期：{cur_planned_date.isoformat()}"
            f"（登记人：{cur_planned_by or '同事'}）"
        )
        return {
            "keep_pending": False,
            "new_status": "superseded",
            "summary": f"已由 {cur_planned_by or '同事'} 安排校准",
            "toast": {
                "type": "info",
                "content": (
                    f"该设备已由 {cur_planned_by or '同事'} 安排校准（计划日期：{cur_planned_date.isoformat()}）"
                ),
            },
            "card": {
                "type": "raw",
                "data": build_callback_status_card_v2_dict(
                    title=title, markdown=markdown, status_text=status_md, header_template="green"
                ),
            },
        }

    # 校验点击人对应的本地活跃用户（保障 ALCOA+ 归属真实）
    user = None
    if action.local_user_id:
        user = await UserRepository().get_by_id(db, action.local_user_id)
    if user is None or user.status != "active":
        return {
            "keep_pending": True,
            "toast": {"type": "warning", "content": "您的系统账号未启用，无法提交校准安排"},
        }

    planned_date = _parse_feishu_date(form_value.get("planned_date"))
    if planned_date is None:
        return {
            "keep_pending": True,
            "toast": {"type": "warning", "content": "请先选择有效的计划校准日期后再提交"},
        }
    if planned_date < today:
        return {
            "keep_pending": True,
            "toast": {"type": "warning", "content": f"计划校准日期不能早于今日（{today.isoformat()}）"},
        }

    planned_note = str(form_value.get("planned_note") or "").strip() or None
    operator_name = str(user.name or user.username or "用户")

    try:
        await mark_calibration_scheduled(
            db,
            equipment_id=eq.id,
            cal_type=cal_type,
            planned_date=planned_date,
            note=planned_note,
            operator_id=user.id,
            operator_name=operator_name,
            source="feishu_card",
            scope=None,  # 接收人本人已通过 recipient_open_id 严格校验
        )
    except AppException as exc:
        return {
            "keep_pending": True,
            "toast": {"type": "warning", "content": exc.message},
        }

    # ISS-19 / B2-02：作废同设备同校准方向的全部历史与当轮 pending 卡片（防跨轮覆盖 + skip_locked 防 AB-BA 死锁）
    card_repo = FeishuCardActionRepository()
    await card_repo.supersede_qc_equipment_pending_actions(
        db,
        equipment_id=str(eq.id),
        cal_type=cal_type,
        exclude_action_id=action.id,
        summary=f"该设备已由 {operator_name} 安排校准（计划日期：{planned_date.isoformat()}），无需重复提交",
    )

    note_line = f"\n备注：{planned_note}" if planned_note else ""
    status_md = (
        f"✅ **已安排校准**\n"
        f"计划校准日期：**{planned_date.isoformat()}**\n"
        f"登记人：{operator_name}（飞书卡片直填）{note_line}\n"
        f"_提示：计划日期前将暂停催办；完成校准并在台账更新校准时间后自动移出看板。_"
    )
    return {
        "keep_pending": False,
        "new_status": "processed",
        "summary": f"已安排校准 {planned_date.isoformat()}",
        "toast": {"type": "success", "content": f"已登记计划校准日期：{planned_date.isoformat()}"},
        "card": {
            "type": "raw",
            "data": build_callback_status_card_v2_dict(
                title=title,
                markdown=markdown,
                status_text=status_md,
                header_template="green",
            ),
        },
    }


def register_card_action_handler() -> None:
    register_feishu_card_action_handler(BIZ_TYPE_QC_EQUIPMENT, handle_qc_equipment_card_action)
    logger.info("QC 设备台账飞书交互卡片回调处理器已注册", extra={"biz_module": "quality.qc_equipment"})
