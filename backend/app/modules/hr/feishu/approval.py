"""Read-only Feishu Approval v4 client for HR offboarding sync."""

from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.modules.hr.org_feishu import load_hr_bot_credentials
from app.platform.integrations.feishu.auth import FeishuAuth
from app.platform.integrations.feishu.utils import OPEN_API_BASE_URL, get_tenant_access_token

logger = logging.getLogger(__name__)

_MAX_RETRIES = 3
_BACKOFF_SECONDS = (1, 2, 4)
_WINDOW_HOURS = 10
_PAGE_SIZE = 100


def parse_ms(raw: Any) -> datetime | None:
    """Safely convert Feishu millisecond timestamp (string/int/0/None) to UTC datetime."""
    if raw is None or raw == "" or raw == "0" or raw == 0:
        return None
    try:
        ms = int(str(raw).strip())
    except (ValueError, TypeError):
        return None
    if ms <= 0:
        return None
    return datetime.fromtimestamp(ms / 1000.0, tz=UTC)


@dataclass(frozen=True)
class FeishuApprovalTask:
    task_id: str
    node_id: str
    node_name: str
    user_open_id: str
    user_name: str
    status: str
    start_time: datetime | None = None
    end_time: datetime | None = None
    comment: str | None = None


@dataclass(frozen=True)
class FeishuApprovalTimelineEvent:
    event_type: str
    node_key: str
    node_name: str
    user_open_id: str
    create_time: datetime | None = None
    comment: str | None = None


@dataclass(frozen=True)
class FeishuApprovalInstance:
    instance_code: str
    approval_code: str
    serial_number: str
    status: str
    user_open_id: str
    department_id: str
    start_time: datetime | None = None
    end_time: datetime | None = None
    form_raw: Any = None
    tasks: list[FeishuApprovalTask] = field(default_factory=list)
    timeline: list[FeishuApprovalTimelineEvent] = field(default_factory=list)


@dataclass(frozen=True)
class FeishuApprovalHealth:
    ok: bool
    credential_source: str
    approval_code: str
    approval_name: str | None = None
    error: str | None = None


class FeishuApprovalClient:
    """Read-only Feishu Approval v4 API client with 3-tier credential resolution."""

    def __init__(
        self,
        *,
        app_id: str,
        app_secret: str,
        credential_source: str = "hr_system_settings",
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._app_id = app_id
        self._app_secret = app_secret
        self.credential_source = credential_source
        self._client = client

    @classmethod
    async def from_session(cls, session: AsyncSession) -> FeishuApprovalClient:
        """Resolve credentials: hr.system_settings -> settings.feishu.hr -> FeishuAuth(platform)."""
        try:
            app_id, app_secret = await load_hr_bot_credentials(session)
            if app_id and app_secret:
                return cls(app_id=app_id, app_secret=app_secret, credential_source="hr_system_settings")
        except Exception:
            logger.info(
                "HR bot credentials unavailable, falling back to deployment settings", extra={"biz_module": "hr"}
            )

        settings = get_settings()
        hr_creds = settings.feishu.hr.credentials
        if hr_creds.app_id and hr_creds.app_secret:
            return cls(
                app_id=hr_creds.app_id,
                app_secret=hr_creds.app_secret,
                credential_source="settings_feishu_hr",
            )

        platform_creds = settings.feishu.platform
        if platform_creds.app_id and platform_creds.app_secret:
            return cls(
                app_id=platform_creds.app_id,
                app_secret=platform_creds.app_secret,
                credential_source="settings_feishu_platform",
            )

        # Fallback via FeishuAuth.default() (uses deployment tenant credentials)
        return cls(
            app_id="",
            app_secret="",
            credential_source="feishu_auth_default",
        )

    async def get_token(self, *, force_refresh: bool = False) -> str:
        if self.credential_source == "feishu_auth_default" or (not self._app_id and not self._app_secret):
            return await FeishuAuth.default().get_token()
        return await get_tenant_access_token(
            self._app_id,
            self._app_secret,
            cache_key=f"hr-approval:{self._app_id}",
            force_refresh=force_refresh,
        )

    async def _request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        token = await self.get_token()
        last_error: Exception | None = None
        refreshed = False

        own_client = self._client is None
        client = self._client or httpx.AsyncClient(
            base_url=OPEN_API_BASE_URL,
            timeout=httpx.Timeout(20.0, connect=5.0),
        )
        try:
            for attempt in range(_MAX_RETRIES):
                try:
                    resp = await client.request(
                        method,
                        path,
                        headers={
                            "Authorization": f"Bearer {token}",
                            "Content-Type": "application/json; charset=utf-8",
                        },
                        params=params,
                        json=json_body,
                    )
                    if resp.status_code >= 500 or resp.status_code == 429:
                        raise RuntimeError(f"飞书审批接口 {path} 返回 HTTP {resp.status_code}")
                    payload = resp.json()
                    code = payload.get("code")
                    if code == 99991663 and not refreshed:
                        refreshed = True
                        token = await self.get_token(force_refresh=True)
                        continue
                    if code not in (0, None):
                        raise RuntimeError(f"飞书审批接口错误: code={code}, msg={payload.get('msg', '')}")
                    data = payload.get("data")
                    return data if isinstance(data, dict) else {}
                except (httpx.HTTPError, RuntimeError) as exc:
                    last_error = exc
                    if attempt >= _MAX_RETRIES - 1:
                        break
                    await asyncio.sleep(_BACKOFF_SECONDS[attempt])
        finally:
            if own_client:
                await client.aclose()

        assert last_error is not None
        raise last_error

    async def list_instance_codes(
        self,
        approval_code: str,
        start_time: datetime,
        end_time: datetime,
    ) -> list[str]:
        """List instance codes across [start_time, end_time] in 10-hour windows."""
        if not approval_code:
            return []
        seen: set[str] = set()
        result: list[str] = []
        cursor = start_time
        window = timedelta(hours=_WINDOW_HOURS)

        while cursor < end_time:
            window_end = min(cursor + window, end_time)
            page_token = ""
            while True:
                params: dict[str, Any] = {
                    "approval_code": approval_code,
                    "start_time": str(int(cursor.timestamp() * 1000)),
                    "end_time": str(int(window_end.timestamp() * 1000)),
                    "page_size": _PAGE_SIZE,
                }
                if page_token:
                    params["page_token"] = page_token
                data = await self._request("GET", "/approval/v4/instances", params=params)
                for code in data.get("instance_code_list") or []:
                    code_str = str(code).strip()
                    if code_str and code_str not in seen:
                        seen.add(code_str)
                        result.append(code_str)
                if not data.get("has_more"):
                    break
                page_token = str(data.get("page_token") or "")
                if not page_token:
                    break
            cursor = window_end
        return result

    async def get_instance(self, instance_code: str) -> FeishuApprovalInstance:
        """Fetch one approval instance and normalize task_list/timeline."""
        data = await self._request(
            "GET",
            f"/approval/v4/instances/{instance_code}",
            params={"user_id_type": "open_id"},
        )
        form_raw = data.get("form")
        if isinstance(form_raw, str):
            try:
                form_raw = json.loads(form_raw)
            except json.JSONDecodeError:
                pass

        tasks: list[FeishuApprovalTask] = []
        for raw_task in data.get("task_list") or []:
            if not isinstance(raw_task, dict):
                continue
            tasks.append(
                FeishuApprovalTask(
                    task_id=str(raw_task.get("id") or "").strip(),
                    node_id=str(raw_task.get("node_id") or "").strip(),
                    node_name=str(raw_task.get("node_name") or "").strip(),
                    user_open_id=str(raw_task.get("open_id") or raw_task.get("user_id") or "").strip(),
                    user_name=str(raw_task.get("user_name") or "").strip(),
                    status=str(raw_task.get("status") or "").strip().upper(),
                    start_time=parse_ms(raw_task.get("start_time")),
                    end_time=parse_ms(raw_task.get("end_time")),
                    comment=str(raw_task.get("comment") or "").strip() or None,
                )
            )

        timeline: list[FeishuApprovalTimelineEvent] = []
        for raw_ev in data.get("timeline") or []:
            if not isinstance(raw_ev, dict):
                continue
            timeline.append(
                FeishuApprovalTimelineEvent(
                    event_type=str(raw_ev.get("type") or "").strip().upper(),
                    node_key=str(raw_ev.get("node_key") or "").strip(),
                    node_name=str(raw_ev.get("node_name") or "").strip(),
                    user_open_id=str(raw_ev.get("open_id") or raw_ev.get("user_id") or "").strip(),
                    create_time=parse_ms(raw_ev.get("create_time")),
                    comment=str(raw_ev.get("comment") or "").strip() or None,
                )
            )

        return FeishuApprovalInstance(
            instance_code=str(data.get("instance_code") or instance_code),
            approval_code=str(data.get("approval_code") or ""),
            serial_number=str(data.get("serial_number") or ""),
            status=str(data.get("status") or "").strip().upper(),
            user_open_id=str(data.get("open_id") or data.get("user_id") or "").strip(),
            department_id=str(data.get("department_id") or "").strip(),
            start_time=parse_ms(data.get("start_time")),
            end_time=parse_ms(data.get("end_time")),
            form_raw=form_raw,
            tasks=tasks,
            timeline=timeline,
        )

    async def health_check(self, approval_code: str) -> FeishuApprovalHealth:
        try:
            await self.get_token()
            approval_name: str | None = None
            if approval_code:
                data = await self._request("GET", f"/approval/v4/approvals/{approval_code}")
                approval_name = str(data.get("approval_name") or "").strip() or None
            return FeishuApprovalHealth(
                ok=True,
                credential_source=self.credential_source,
                approval_code=approval_code,
                approval_name=approval_name,
            )
        except Exception as exc:
            return FeishuApprovalHealth(
                ok=False,
                credential_source=self.credential_source,
                approval_code=approval_code,
                error=str(exc),
            )
