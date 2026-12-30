"""Feishu IM message sending."""

import json
import logging
from dataclasses import dataclass
from typing import Any

import httpx

from app.platform.integrations.feishu.auth import FeishuAuth
from app.platform.integrations.feishu.utils import OPEN_API_BASE_URL

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class FeishuMessageSendResult:
    ok: bool
    message_id: str | None = None
    code: int | None = None
    error_message: str | None = None
    raw: dict[str, Any] | None = None


def build_text_message_content(text: str) -> str:
    return json.dumps({"text": text}, ensure_ascii=False)


def build_simple_card_content(
    *,
    title: str,
    markdown: str,
    header_template: str = "blue",
    button_text: str | None = None,
    button_url: str | None = None,
) -> str:
    card: dict[str, Any] = {
        "config": {"wide_screen_mode": True},
        "header": {
            "template": header_template,
            "title": {"tag": "plain_text", "content": title},
        },
        "elements": [{"tag": "markdown", "content": markdown}],
    }
    if button_text and button_url:
        card["elements"].append(
            {
                "tag": "action",
                "actions": [
                    {
                        "tag": "button",
                        "text": {"tag": "plain_text", "content": button_text},
                        "type": "primary",
                        "url": button_url,
                    }
                ],
            }
        )
    return json.dumps(card, ensure_ascii=False)


def build_callback_card_content(
    *,
    title: str,
    markdown: str,
    actions: list[dict[str, str]],
    header_template: str = "blue",
) -> str:
    card: dict[str, Any] = {
        "config": {"wide_screen_mode": True},
        "header": {
            "template": header_template,
            "title": {"tag": "plain_text", "content": title},
        },
        "elements": [{"tag": "markdown", "content": markdown}],
    }
    button_actions: list[dict[str, Any]] = []
    for action in actions:
        button_actions.append(
            {
                "tag": "button",
                "text": {
                    "tag": "plain_text",
                    "content": action["label"],
                },
                "type": action.get("button_type") or "primary",
                "value": {
                    "action_id": action["action_id"],
                    "action_key": action["action_key"],
                },
                "confirm": {
                    "title": {"tag": "plain_text", "content": "确认操作"},
                    "text": {
                        "tag": "plain_text",
                        "content": f"确认{action['label']}？",
                    },
                },
            }
        )
    if button_actions:
        card["elements"].append({"tag": "action", "actions": button_actions})
    return json.dumps(card, ensure_ascii=False)


def build_callback_status_card_dict(
    *,
    title: str,
    markdown: str,
    status_text: str,
    header_template: str = "green",
) -> dict[str, Any]:
    return {
        "config": {"wide_screen_mode": True},
        "header": {
            "template": header_template,
            "title": {"tag": "plain_text", "content": title},
        },
        "elements": [
            {"tag": "markdown", "content": markdown},
            {"tag": "hr"},
            {"tag": "markdown", "content": status_text},
        ],
    }


def build_callback_status_card_content(
    *,
    title: str,
    markdown: str,
    status_text: str,
    header_template: str = "green",
) -> str:
    return json.dumps(
        build_callback_status_card_dict(
            title=title,
            markdown=markdown,
            status_text=status_text,
            header_template=header_template,
        ),
        ensure_ascii=False,
    )


def build_callback_status_card_v2_dict(
    *,
    title: str,
    markdown: str,
    status_text: str,
    header_template: str = "green",
) -> dict[str, Any]:
    """构造飞书 Card JSON 2.0 状态回写卡片（供 card.action.trigger 原地刷新使用）."""
    return {
        "schema": "2.0",
        "config": {"update_multi": True},
        "header": {
            "template": header_template,
            "title": {"tag": "plain_text", "content": title},
        },
        "body": {
            "direction": "vertical",
            "elements": [
                {"tag": "markdown", "content": markdown},
                {"tag": "hr"},
                {"tag": "markdown", "content": status_text},
            ],
        },
    }


def build_form_callback_card_dict(
    *,
    title: str,
    markdown: str,
    action_id: str,
    action_key: str,
    submit_label: str = "标记已安排校准",
    date_field_name: str = "planned_date",
    date_placeholder: str = "请选择计划校准日期",
    note_field_name: str = "planned_note",
    note_placeholder: str = "选填：备注说明（如送检机构/联系人）",
    form_name: str = "qc_calibration_schedule_form",
    header_template: str = "orange",
    detail_url: str | None = None,
) -> dict[str, Any]:
    """构造纯飞书 Card JSON 2.0 表单交互卡片（支持卡片内直选日期提交回调并原地刷新）."""
    form_elements: list[dict[str, Any]] = [
        {
            "tag": "date_picker",
            "name": date_field_name,
            "required": True,
            "placeholder": {"tag": "plain_text", "content": date_placeholder},
        },
        {
            "tag": "input",
            "name": note_field_name,
            "required": False,
            "placeholder": {"tag": "plain_text", "content": note_placeholder},
        },
        {
            "tag": "button",
            "name": "submit_btn",
            "text": {"tag": "plain_text", "content": submit_label},
            "type": "primary",
            "form_action_type": "submit",
            "behaviors": [
                {
                    "type": "callback",
                    "value": {
                        "action_id": action_id,
                        "action_key": action_key,
                    },
                }
            ],
        },
    ]
    body_elements: list[dict[str, Any]] = [
        {"tag": "markdown", "content": markdown},
        {"tag": "hr"},
        {
            "tag": "form",
            "name": form_name,
            "elements": form_elements,
        },
    ]
    if detail_url:
        body_elements.append(
            {
                "tag": "button",
                "text": {"tag": "plain_text", "content": "打开 QC 设备台账"},
                "type": "default",
                "behaviors": [
                    {
                        "type": "open_url",
                        "default_url": detail_url,
                        "pc_url": "",
                        "ios_url": "",
                        "android_url": "",
                    }
                ],
            }
        )
    return {
        "schema": "2.0",
        "config": {"update_multi": True},
        "header": {
            "template": header_template,
            "title": {"tag": "plain_text", "content": title},
        },
        "body": {
            "direction": "vertical",
            "elements": body_elements,
        },
    }


def build_form_callback_card_content(
    *,
    title: str,
    markdown: str,
    action_id: str,
    action_key: str,
    submit_label: str = "标记已安排校准",
    date_field_name: str = "planned_date",
    date_placeholder: str = "请选择计划校准日期",
    note_field_name: str = "planned_note",
    note_placeholder: str = "选填：备注说明（如送检机构/联系人）",
    form_name: str = "qc_calibration_schedule_form",
    header_template: str = "orange",
    detail_url: str | None = None,
) -> str:
    return json.dumps(
        build_form_callback_card_dict(
            title=title,
            markdown=markdown,
            action_id=action_id,
            action_key=action_key,
            submit_label=submit_label,
            date_field_name=date_field_name,
            date_placeholder=date_placeholder,
            note_field_name=note_field_name,
            note_placeholder=note_placeholder,
            form_name=form_name,
            header_template=header_template,
            detail_url=detail_url,
        ),
        ensure_ascii=False,
    )


async def send_feishu_message(
    *,
    tenant_access_token: str,
    receive_id: str,
    msg_type: str,
    content: str,
    receive_id_type: str = "open_id",
) -> FeishuMessageSendResult:
    """Send one Feishu IM message with an explicit tenant access token."""
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{OPEN_API_BASE_URL}/im/v1/messages",
            headers={
                "Authorization": f"Bearer {tenant_access_token}",
                "Content-Type": "application/json; charset=utf-8",
            },
            params={"receive_id_type": receive_id_type},
            json={
                "receive_id": receive_id,
                "msg_type": msg_type,
                "content": content,
            },
        )
        resp.raise_for_status()
        body = resp.json()

    code = body.get("code")
    data = body.get("data") or {}
    if code == 0:
        return FeishuMessageSendResult(
            ok=True,
            message_id=data.get("message_id"),
            code=0,
            raw=body,
        )
    return FeishuMessageSendResult(
        ok=False,
        code=code,
        error_message=body.get("msg") or str(body),
        raw=body,
    )


async def update_feishu_message(
    *,
    tenant_access_token: str,
    message_id: str,
    content: str,
) -> FeishuMessageSendResult:
    """Update an existing Feishu interactive card message with explicit token."""
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.patch(
            f"{OPEN_API_BASE_URL}/im/v1/messages/{message_id}",
            headers={
                "Authorization": f"Bearer {tenant_access_token}",
                "Content-Type": "application/json; charset=utf-8",
            },
            json={"content": content},
        )
        resp.raise_for_status()
        body = resp.json()

    code = body.get("code")
    data = body.get("data") or {}
    if code == 0:
        return FeishuMessageSendResult(
            ok=True,
            message_id=data.get("message_id") or message_id,
            code=0,
            raw=body,
        )
    return FeishuMessageSendResult(
        ok=False,
        code=code,
        error_message=body.get("msg") or str(body),
        raw=body,
    )


class FeishuIM:
    """Send messages via Feishu IM API."""

    base_url = "https://open.feishu.cn/open-apis"

    def __init__(self, auth: FeishuAuth | None = None) -> None:
        self._auth = auth or FeishuAuth.default()

    async def _batch_get_ids(self, payload: dict[str, Any]) -> dict[str, str]:
        """Internal helper to call batch_get_id and extract open_id mapping."""
        token = await self._auth.get_token()
        async with httpx.AsyncClient() as client:
            resp = await client.post(
                f"{self.base_url}/contact/v3/users/batch_get_id",
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": "application/json; charset=utf-8",
                },
                json=payload,
                timeout=15.0,
            )
            resp.raise_for_status()
            data = resp.json()

        if data.get("code") != 0:
            raise RuntimeError(f"Feishu batch_get_id failed: code={data.get('code')}, msg={data.get('msg')}")

        result: dict[str, str] = {}
        for item in data.get("data", {}).get("user_list", []):
            open_id = item.get("open_id") or item.get("user_id")
            if not open_id:
                continue
            # Match back by whichever key was in the request
            if "mobiles" in payload:
                key = item.get("mobile")
            elif "emails" in payload:
                key = item.get("email")
            elif "employee_ids" in payload:
                key = item.get("employee_id")
            else:
                key = None
            if key:
                result[key] = open_id
        return result

    async def batch_get_open_ids_by_mobile(self, mobiles: list[str]) -> dict[str, str]:
        """Return mapping mobile -> open_id."""
        return await self._batch_get_ids({"mobiles": mobiles, "include_resigned": True})

    async def batch_get_open_ids_by_email(self, emails: list[str]) -> dict[str, str]:
        """Return mapping email -> open_id."""
        return await self._batch_get_ids({"emails": emails, "include_resigned": True})

    async def batch_get_open_ids_by_employee_id(self, employee_ids: list[str]) -> dict[str, str]:
        """Return mapping employee_id -> open_id."""
        return await self._batch_get_ids({"employee_ids": employee_ids, "include_resigned": True})

    async def send_text_message(self, receive_id: str, content: str, *, receive_id_type: str = "open_id") -> None:
        """Send text message to a single user."""
        token = await self._auth.get_token()
        result = await send_feishu_message(
            tenant_access_token=token,
            receive_id=receive_id,
            receive_id_type=receive_id_type,
            msg_type="text",
            content=build_text_message_content(content),
        )
        if not result.ok:
            raise RuntimeError(f"Feishu send message failed: code={result.code}, msg={result.error_message}")
