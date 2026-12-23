"""Feishu Bitable operations for product output sync.

外部调用遵循 `backend/AGENTS.md`「错误处理与容错」：最多 3 次重试、指数退避
1s/2s/4s，且重试只用于幂等请求；飞书返回错误码时抛 `RuntimeError`，不再用
空字典/空列表冒充成功（否则调用方会把失败记录标记为 synced）。
"""

import asyncio
import logging
from datetime import UTC, date, datetime, timedelta, timezone
from typing import Any

import httpx

from app.modules.production.product.feishu.client import get_production_tenant_token

logger = logging.getLogger(__name__)

BITABLE_BASE = "https://open.feishu.cn/open-apis/bitable/v1"

# 多维表格时区为 Asia/Shanghai；日期单元格存的是本地零点对应的毫秒时间戳，
# 按 UTC 换算会早一天（如 2026-12-02 00:00 CST 会变成 2026-12-01）。
BEIJING_TZ = timezone(timedelta(hours=8))

# 外部调用重试策略：最多 3 次尝试，指数退避 1s/2s/4s（backend/AGENTS.md「错误处理与容错」）
_MAX_ATTEMPTS = 3
_RETRY_BACKOFF_SECONDS = (1, 2, 4)
# list_records 分页上限：避免接口返回重复 page_token 时无限翻页
_MAX_LIST_PAGES = 50

_TIMEOUT_DEFAULT = 15.0
_TIMEOUT_LIST = 30.0


def _describe_bitable_error(code: Any, msg: Any) -> str:
    """把飞书多维表格错误码翻译成可操作的提示，避免只看到 Forbidden。"""
    if code == 91403 or msg == "Forbidden":
        return "飞书多维表格访问被拒绝（Forbidden）：请确认飞书应用已被添加为该多维表格的协作者，并拥有可编辑权限"
    return f"飞书多维表格接口调用失败：{msg}（code={code}）"


def _to_ms_timestamp(value: date | datetime | str | None) -> int | str:
    """Convert date/datetime to Feishu Bitable millisecond timestamp (Asia/Shanghai)."""
    if value is None:
        return ""
    if isinstance(value, str):
        try:
            value = datetime.strptime(value, "%Y-%m-%d").date()
        except ValueError:
            return value  # type: ignore[return-value]
    if isinstance(value, (date, datetime)):
        if isinstance(value, date) and not isinstance(value, datetime):
            dt = datetime(value.year, value.month, value.day, tzinfo=BEIJING_TZ)
        else:
            dt = value if value.tzinfo else value.replace(tzinfo=BEIJING_TZ)
        return int(dt.timestamp() * 1000)
    return value


def _extract_text(raw_value: Any) -> str:
    """Extract text from Feishu Bitable field value."""
    if raw_value is None:
        return ""
    if isinstance(raw_value, str):
        return raw_value
    if isinstance(raw_value, list):
        return "".join(item.get("text", "") for item in raw_value if isinstance(item, dict))
    return str(raw_value)


def _extract_number(raw_value: Any) -> float:
    """Extract number from Feishu Bitable field value."""
    if raw_value is None:
        return 0.0
    if isinstance(raw_value, (int, float)):
        return float(raw_value)
    if isinstance(raw_value, str):
        try:
            return float(raw_value)
        except ValueError:
            return 0.0
    return 0.0


def _extract_date(raw_value: Any) -> str:
    """Extract date string from Feishu Bitable field value (Asia/Shanghai)."""
    if raw_value is None:
        return ""
    if isinstance(raw_value, int):
        try:
            dt = datetime.fromtimestamp(raw_value / 1000, tz=UTC).astimezone(BEIJING_TZ)
            return dt.strftime("%Y-%m-%d")
        except (ValueError, OSError):
            return ""
    if isinstance(raw_value, str):
        return raw_value
    return str(raw_value)


class ProductBitableClient:
    """Product output specific Bitable client."""

    def __init__(self, app_token: str, table_id: str) -> None:
        self.app_token = app_token
        self.table_id = table_id

    def _path(self, suffix: str = "") -> str:
        base = f"{BITABLE_BASE}/apps/{self.app_token}/tables/{self.table_id}"
        return f"{base}{suffix}"

    async def _token(self) -> str:
        return await get_production_tenant_token()

    async def _request(
        self,
        method: str,
        suffix: str,
        *,
        json: dict[str, Any] | None = None,
        params: dict[str, Any] | None = None,
        timeout: float = _TIMEOUT_DEFAULT,
        idempotent: bool = True,
    ) -> dict[str, Any]:
        """发起一次扁平化飞书 HTTP 请求，返回响应中的 `data` 字段。

        - 传输层失败（超时/网络/HTTP 5xx）按 3 次、1s/2s/4s 退避重试；
        - 非幂等请求（create）只在连接阶段失败（请求尚未送达服务端）时重试，避免重复写入；
        - 飞书业务错误码（code != 0）不重试，直接抛出带原因的 RuntimeError。
        """
        url = self._path(suffix)
        token = await self._token()
        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json; charset=utf-8",
        }
        data: dict[str, Any] = {}
        for attempt in range(1, _MAX_ATTEMPTS + 1):
            try:
                async with httpx.AsyncClient(timeout=timeout) as http:
                    resp = await http.request(method, url, headers=headers, json=json, params=params)
                resp.raise_for_status()
                try:
                    parsed = resp.json()
                except ValueError as exc:
                    logger.error(
                        "Bitable 响应解析失败",
                        extra={
                            "biz_module": "production",
                            "table_id": self.table_id,
                            "method": method,
                            "path": suffix,
                            "status_code": resp.status_code,
                            "attempt": attempt,
                        },
                    )
                    raise RuntimeError(f"飞书多维表格响应解析失败（HTTP {resp.status_code}）") from exc
                data = parsed if isinstance(parsed, dict) else {}
                break
            except httpx.HTTPError as exc:
                # 非幂等请求（POST 创建）只有「请求未送达」的连接类异常才能安全重试
                retry_safe = idempotent or isinstance(exc, (httpx.ConnectError, httpx.ConnectTimeout))
                if not retry_safe or attempt >= _MAX_ATTEMPTS:
                    logger.error(
                        "Bitable 请求失败",
                        extra={
                            "biz_module": "production",
                            "table_id": self.table_id,
                            "method": method,
                            "path": suffix,
                            "attempt": attempt,
                            "max_attempts": _MAX_ATTEMPTS,
                            "error": str(exc),
                        },
                    )
                    raise RuntimeError(f"飞书多维表格请求失败（{method} {suffix}）：{exc}") from exc
                logger.warning(
                    "Bitable 请求失败，准备重试",
                    extra={
                        "biz_module": "production",
                        "table_id": self.table_id,
                        "method": method,
                        "path": suffix,
                        "attempt": attempt,
                        "max_attempts": _MAX_ATTEMPTS,
                        "error": str(exc),
                    },
                )
                await asyncio.sleep(_RETRY_BACKOFF_SECONDS[attempt - 1])

        if data.get("code") != 0:
            code = data.get("code")
            msg = data.get("msg")
            logger.error(
                "Bitable 接口返回错误",
                extra={
                    "biz_module": "production",
                    "table_id": self.table_id,
                    "method": method,
                    "path": suffix,
                    "feishu_code": code,
                    "feishu_msg": msg,
                },
            )
            raise RuntimeError(_describe_bitable_error(code, msg))

        result = data.get("data")
        return result if isinstance(result, dict) else {}

    async def create_record(self, fields: dict[str, Any]) -> dict[str, Any]:
        """Create a single record (非幂等：只在连接失败时重试)."""
        data = await self._request("POST", "/records", json={"fields": fields}, idempotent=False)
        record = data.get("record")
        return record if isinstance(record, dict) else {}

    async def update_record(self, record_id: str, fields: dict[str, Any]) -> dict[str, Any]:
        """Update a single record (PUT 幂等，可重试)."""
        data = await self._request("PUT", f"/records/{record_id}", json={"fields": fields})
        record = data.get("record")
        return record if isinstance(record, dict) else {}

    async def delete_record(self, record_id: str) -> None:
        """Delete a single record (DELETE 幂等，可重试)."""
        await self._request("DELETE", f"/records/{record_id}")

    async def search_records(
        self,
        *,
        filter_str: str | None = None,
        page_size: int = 500,
    ) -> list[dict[str, Any]]:
        """Search records with optional filter (只读，可重试)."""
        payload: dict[str, Any] = {"page_size": page_size}
        if filter_str:
            payload["filter"] = filter_str
        data = await self._request("POST", "/records/search", json=payload, timeout=_TIMEOUT_LIST)
        items = data.get("items")
        return items if isinstance(items, list) else []

    async def list_records(self, page_size: int = 500, max_pages: int = _MAX_LIST_PAGES) -> list[dict[str, Any]]:
        """List all records with pagination (只读，可重试；翻页有上限保护)."""
        all_records: list[dict[str, Any]] = []
        page_token: str | None = None
        for _page in range(1, max_pages + 1):
            params: dict[str, Any] = {"page_size": page_size}
            if page_token:
                params["page_token"] = page_token
            data = await self._request("GET", "/records", params=params, timeout=_TIMEOUT_LIST)
            items = data.get("items")
            if isinstance(items, list):
                all_records.extend(items)
            page_token = data.get("page_token")
            has_more = data.get("has_more", False)
            if not has_more or not page_token:
                return all_records

        logger.error(
            "Bitable 分页超过上限，已中止读取",
            extra={
                "biz_module": "production",
                "table_id": self.table_id,
                "max_pages": max_pages,
                "record_count": len(all_records),
            },
        )
        raise RuntimeError(f"飞书多维表格分页超过上限（{max_pages} 页），已中止读取")
