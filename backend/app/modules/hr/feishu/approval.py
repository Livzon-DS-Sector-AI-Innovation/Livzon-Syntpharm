"""飞书审批 v4 只读客户端（离职流程专用）。

只做读取：实例枚举、实例详情（状态 / 任务 / 动态 / 表单）。平台不创建、
不审批、不撤回飞书审批单，节点与签字责任以飞书为唯一事实源。

凭证策略：优先使用 HR 独立应用（FEISHU__HR__CREDENTIALS__*）；未配置时
回落到平台应用令牌（FeishuAuth）。两者都需要 `approval:approval:readonly`
（或 `approval:instance`）权限点，缺权限会抛 FeishuApprovalError。
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

from app.core.config import get_settings
from app.platform.integrations.feishu.auth import FeishuAuth

logger = logging.getLogger(__name__)

_BASE_URL = "https://open.feishu.cn/open-apis"
_TOKEN_URL = f"{_BASE_URL}/auth/v3/tenant_access_token/internal"
_MAX_ATTEMPTS = 3
_BACKOFF_SECONDS = (1, 2, 4)
#: 实例枚举接口单次查询区间上限 10 小时
MAX_QUERY_WINDOW = timedelta(hours=10)


class FeishuApprovalError(RuntimeError):
    """飞书审批接口返回非 0 code 或网络失败。"""

    def __init__(self, message: str, *, code: int | None = None) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class ApprovalTask:
    task_id: str
    node_id: str
    node_name: str
    custom_node_id: str
    open_id: str
    status: str
    task_type: str
    start_time: datetime | None
    end_time: datetime | None


@dataclass(frozen=True)
class ApprovalTimeline:
    action_type: str
    create_time: datetime | None
    open_id: str
    comment: str
    node_key: str
    task_id: str


@dataclass(frozen=True)
class ApprovalFormField:
    custom_id: str
    name: str
    field_type: str
    value: Any


@dataclass(frozen=True)
class ApprovalInstance:
    instance_code: str
    approval_code: str
    approval_name: str
    status: str
    start_time: datetime | None
    end_time: datetime | None
    open_id: str
    serial_number: str
    reverted: bool
    form: list[ApprovalFormField] = field(default_factory=list)
    tasks: list[ApprovalTask] = field(default_factory=list)
    timeline: list[ApprovalTimeline] = field(default_factory=list)

    def form_value(self, *names: str) -> Any:
        """按控件名（或 custom_id）取表单值；支持包含匹配。"""
        for wanted in names:
            for item in self.form:
                if item.custom_id == wanted or item.name == wanted:
                    return item.value
        for wanted in names:
            for item in self.form:
                if wanted and (wanted in item.name or wanted in item.custom_id):
                    return item.value
        return None


def _parse_ms(value: Any) -> datetime | None:
    """飞书时间字段是毫秒时间戳字符串，未完成时为 "0"。"""
    if value in (None, "", "0", 0):
        return None
    try:
        return datetime.fromtimestamp(int(str(value)) / 1000, tz=UTC)
    except (ValueError, TypeError, OSError):
        return None


def _parse_form(raw: Any) -> list[ApprovalFormField]:
    if not raw:
        return []
    payload = raw
    if isinstance(raw, str):
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError:
            logger.warning("飞书审批表单不是合法 JSON，已跳过", extra={"biz_module": "hr"})
            return []
    if not isinstance(payload, list):
        return []
    fields: list[ApprovalFormField] = []
    for item in payload:
        if not isinstance(item, dict):
            continue
        fields.append(
            ApprovalFormField(
                custom_id=str(item.get("custom_id") or item.get("id") or ""),
                name=str(item.get("name") or ""),
                field_type=str(item.get("type") or ""),
                value=item.get("value"),
            )
        )
    return fields


class FeishuApprovalClient:
    """审批实例只读客户端（自带 tenant token 缓存）。"""

    _token: str | None = None
    _expire_at: float = 0.0

    def __init__(self) -> None:
        settings = get_settings()
        self._app_id = settings.feishu.hr.credentials.app_id
        self._app_secret = settings.feishu.hr.credentials.app_secret
        self._client: httpx.AsyncClient | None = None

    @property
    def uses_hr_app(self) -> bool:
        return bool(self._app_id and self._app_secret)

    async def _http(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                base_url=_BASE_URL,
                timeout=httpx.Timeout(20.0, connect=5.0),
                limits=httpx.Limits(max_connections=10, max_keepalive_connections=5),
            )
        return self._client

    async def _tenant_token(self) -> str:
        if not self.uses_hr_app:
            return await FeishuAuth.get_tenant_access_token()
        now = time.time()
        if self._token and now < self._expire_at - 60:
            return self._token
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                _TOKEN_URL,
                json={"app_id": self._app_id, "app_secret": self._app_secret},
            )
            resp.raise_for_status()
            payload = resp.json()
        if payload.get("code") != 0:
            raise FeishuApprovalError(
                f"获取 HR 应用 tenant_access_token 失败: code={payload.get('code')}, msg={payload.get('msg')}",
                code=payload.get("code"),
            )
        cls = type(self)
        cls._token = str(payload["tenant_access_token"])
        cls._expire_at = now + float(payload.get("expire", 7200))
        return cls._token

    async def _request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        token = await self._tenant_token()
        client = await self._http()
        last_error: Exception | None = None
        for attempt in range(1, _MAX_ATTEMPTS + 1):
            try:
                resp = await client.request(
                    method,
                    path,
                    params=params,
                    headers={"Authorization": f"Bearer {token}"},
                )
                payload = resp.json()
                code = payload.get("code")
                if code == 0:
                    return dict(payload.get("data") or {})
                if code == 99991663:
                    # 令牌对审批域无效：多半是应用未开通审批权限
                    raise FeishuApprovalError(
                        "飞书审批接口拒绝该应用令牌（99991663），请确认应用已开通 "
                        "approval:approval:readonly 并发布版本",
                        code=code,
                    )
                if code in (1395001, 99991400) and attempt < _MAX_ATTEMPTS:
                    last_error = FeishuApprovalError(f"飞书审批接口限流: code={code}", code=code)
                else:
                    raise FeishuApprovalError(
                        f"飞书审批接口返回错误: code={code}, msg={payload.get('msg')}, path={path}",
                        code=code,
                    )
            except FeishuApprovalError:
                raise
            except (httpx.HTTPError, ValueError) as exc:
                last_error = exc
                if attempt == _MAX_ATTEMPTS:
                    break
            await asyncio.sleep(_BACKOFF_SECONDS[attempt - 1])
        raise FeishuApprovalError(f"飞书审批接口请求失败: {last_error}")

    async def list_instance_codes(
        self,
        *,
        approval_code: str,
        start_time: datetime,
        end_time: datetime,
        page_token: str | None = None,
    ) -> tuple[list[str], str | None, bool]:
        """枚举时间窗内的实例 code；单次窗口不得超过 10 小时。"""
        if end_time - start_time > MAX_QUERY_WINDOW:
            raise FeishuApprovalError("飞书审批实例枚举单次时间窗不得超过 10 小时")
        params: dict[str, Any] = {
            "approval_code": approval_code,
            "start_time": str(int(start_time.timestamp() * 1000)),
            "end_time": str(int(end_time.timestamp() * 1000)),
            "page_size": 100,
        }
        if page_token:
            params["page_token"] = page_token
        data = await self._request("GET", "/approval/v4/instances", params=params)
        codes = [str(code) for code in (data.get("instance_code_list") or [])]
        return codes, data.get("page_token"), bool(data.get("has_more"))

    async def get_instance(self, instance_code: str) -> ApprovalInstance:
        data = await self._request(
            "GET",
            f"/approval/v4/instances/{instance_code}",
            params={"locale": "zh-CN", "user_id_type": "open_id"},
        )
        tasks = [
            ApprovalTask(
                task_id=str(item.get("id") or ""),
                node_id=str(item.get("node_id") or ""),
                node_name=str(item.get("node_name") or ""),
                custom_node_id=str(item.get("custom_node_id") or ""),
                open_id=str(item.get("open_id") or ""),
                status=str(item.get("status") or ""),
                task_type=str(item.get("type") or ""),
                start_time=_parse_ms(item.get("start_time")),
                end_time=_parse_ms(item.get("end_time")),
            )
            for item in (data.get("task_list") or [])
            if isinstance(item, dict)
        ]
        timeline = [
            ApprovalTimeline(
                action_type=str(item.get("type") or ""),
                create_time=_parse_ms(item.get("create_time")),
                open_id=str(item.get("open_id") or ""),
                comment=str(item.get("comment") or ""),
                node_key=str(item.get("node_key") or ""),
                task_id=str(item.get("task_id") or ""),
            )
            for item in (data.get("timeline") or [])
            if isinstance(item, dict)
        ]
        return ApprovalInstance(
            instance_code=str(data.get("instance_code") or instance_code),
            approval_code=str(data.get("approval_code") or ""),
            approval_name=str(data.get("approval_name") or ""),
            status=str(data.get("status") or ""),
            start_time=_parse_ms(data.get("start_time")),
            end_time=_parse_ms(data.get("end_time")),
            open_id=str(data.get("open_id") or ""),
            serial_number=str(data.get("serial_number") or ""),
            reverted=bool(data.get("reverted")),
            form=_parse_form(data.get("form")),
            tasks=tasks,
            timeline=timeline,
        )

    async def health_check(self) -> dict[str, Any]:
        """连通性自测：返回凭证来源与审批定义可见性，不输出任何密钥。"""
        result: dict[str, Any] = {
            "credential": "hr_app" if self.uses_hr_app else "platform_app",
            "approval_reachable": False,
            "approval_count": 0,
            "error": None,
        }
        try:
            data = await self._request("GET", "/approval/v4/approvals", params={"page_size": 20})
            items = data.get("approval_list") or data.get("items") or []
            result["approval_reachable"] = True
            result["approval_count"] = len(items)
        except Exception as exc:  # noqa: BLE001 - 自测需要把失败原因如实带回
            result["error"] = str(exc)
        return result
