"""内网 Excel 请验表 → 飞书多维表同步。

- 幂等：按「厂内批号 + 物料名称 + 供应商批号」组合键（缺失时退回行号）判重；
- 模式：``platform`` 由智合写飞书；``external`` 兼容仓库侧已有工具，只读扫描并记日志；
- 数据源异常：共享盘不可达、Excel 损坏、飞书 API 异常统一落 ``failed`` 日志并抛可读错误，
  不产生重复记录、不写半截行。
"""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, date, datetime
from typing import Any
from uuid import UUID

from app.core.database import async_session_factory
from app.core.exceptions import AppException
from app.core.secrets import decrypt_secret
from app.modules.warehouse.excel_adapter import ExcelWriteError, read_rows
from app.modules.warehouse.feishu_client import WarehouseFeishuClient
from app.modules.warehouse.inbound_config import (
    EXCEL_SYNC_MODE_EXTERNAL,
    InboundSyncConfig,
    load_excel_config,
    load_inbound_sync_config,
)
from app.modules.warehouse.models import InboundSyncLog
from app.modules.warehouse.repository import WarehouseRepository

logger = logging.getLogger(__name__)

MODULE = "warehouse"
DIRECTION = "excel_to_feishu"
PAGE_SIZE = 500
MAX_PAGES = 200

_TEXT_FIELDS = (
    "material_name",
    "material_code",
    "spec",
    "supplier_name",
    "supplier_batch_no",
    "unit",
    "warehouse_location",
    "material_attribute",
    "workshop_code",
    "vehicle_no",
    "tank_no",
)
_NUMBER_FIELDS = ("quantity", "gross_weight", "tare_weight", "net_weight")


def _to_ms(value: Any) -> int | str:
    """日期 → 飞书毫秒时间戳（UTC）；无法解析时原样返回。"""
    if isinstance(value, datetime):
        moment = value if value.tzinfo else value.replace(tzinfo=UTC)
        return int(moment.timestamp() * 1000)
    if isinstance(value, date):
        return int(datetime(value.year, value.month, value.day, tzinfo=UTC).timestamp() * 1000)
    return str(value)


def _row_key(values: dict[str, Any], row_number: int) -> str:
    parts = [
        str(values.get("internal_batch_no") or "").strip(),
        str(values.get("material_name") or "").strip(),
        str(values.get("supplier_batch_no") or "").strip(),
        str(values.get("spec") or "").strip(),
    ]
    key = "|".join(part for part in parts if part)
    return key or f"row:{row_number}"


def _to_text(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d")
    if isinstance(value, date):
        return value.isoformat()
    text = str(value).strip()
    return text or None


def _to_number(value: Any) -> float | None:
    if value is None or value == "":
        return None
    if isinstance(value, int | float):
        return float(value)
    text = str(value).replace(",", "").replace("，", "")
    digits = "".join(ch for ch in text if ch.isdigit() or ch in ".-")
    if not digits:
        return None
    try:
        return float(digits)
    except ValueError:
        return None


def _build_feishu_fields(row: dict[str, Any], config: InboundSyncConfig) -> dict[str, Any]:
    fields: dict[str, Any] = {}
    for business_field, feishu_field in config.field_mapping.items():
        if not isinstance(feishu_field, str) or not feishu_field:
            continue
        if business_field not in row:
            continue
        value = row.get(business_field)
        if business_field in _NUMBER_FIELDS:
            number = _to_number(value)
            if number is not None:
                fields[feishu_field] = number
        elif business_field == "inbound_date":
            if value not in (None, ""):
                fields[feishu_field] = _to_ms(value)
        elif business_field in _TEXT_FIELDS:
            text = _to_text(value)
            if text:
                fields[feishu_field] = text
    return fields


def _existing_key(record: dict[str, Any], config: InboundSyncConfig) -> str:
    raw_fields = record.get("fields") or {}
    if not isinstance(raw_fields, dict):
        return ""
    values: dict[str, Any] = {}
    for business_field in ("internal_batch_no", "material_name", "supplier_batch_no", "spec"):
        feishu_field = config.field_mapping.get(business_field)
        if isinstance(feishu_field, str):
            raw = raw_fields.get(feishu_field)
            values[business_field] = _flatten(raw)
    if not any(value for value in values.values()):
        return ""
    return _row_key(values, 0)


def _flatten(value: Any) -> Any:
    if isinstance(value, list):
        parts = [_flatten(item) for item in value]
        return "".join(str(part) for part in parts if part) or None
    if isinstance(value, dict):
        for key in ("text", "name", "value"):
            if key in value:
                return _flatten(value[key])
        return None
    return value


async def _load_client(config: InboundSyncConfig) -> WarehouseFeishuClient:
    if not config.configured:
        raise AppException(message="入库多维表未配置，请先在仓储模块配置中填写 App Token 与 Table ID")
    async with async_session_factory() as session:
        feishu_config = await WarehouseRepository(session).get_active_feishu_config()
    if feishu_config is None or not feishu_config.app_id or not feishu_config.encrypted_app_secret:
        raise AppException(message="仓储飞书应用凭证未配置，无法同步到飞书多维表")
    return WarehouseFeishuClient(
        app_id=feishu_config.app_id,
        app_secret=decrypt_secret(feishu_config.encrypted_app_secret),
        app_token=config.app_token,
    )


async def _fetch_existing_keys(client: WarehouseFeishuClient, config: InboundSyncConfig) -> dict[str, str]:
    """分页拉取现有记录，返回 组合键 → record_id。"""
    existing: dict[str, str] = {}
    page_token: str | None = None
    for page in range(MAX_PAGES):
        try:
            data = await client.search_records(config.table_id, page_size=PAGE_SIZE, page_token=page_token)
        except Exception as exc:  # noqa: BLE001
            logger.exception("fetch feishu records failed", extra={"biz_module": MODULE, "page": page})
            raise AppException(message=f"飞书多维表读取失败：{_error_message(exc)}") from exc
        for item in data.get("items") or []:
            if not isinstance(item, dict):
                continue
            record_id = str(item.get("record_id") or "")
            key = _existing_key(item, config)
            if record_id and key:
                existing[key] = record_id
        if not data.get("has_more"):
            return existing
        page_token = str(data.get("page_token") or "")
        if not page_token:
            return existing
    raise AppException(message="飞书多维表记录过多，单次同步超过上限，请联系管理员分批处理")


async def sync_excel_to_feishu(*, trigger_type: str = "manual") -> UUID:
    """执行一次 Excel → 飞书同步，返回同步日志 ID。"""
    async with async_session_factory() as session:
        log = await WarehouseRepository(session).create_sync_log(direction=DIRECTION, trigger_type=trigger_type)
        await session.commit()
        log_id = log.id

    try:
        excel_config = await load_excel_config()
        if not excel_config.configured:
            raise AppException(message="请验表路径未配置，请联系仓储管理员在模块配置中填写")
        # 共享盘读取 + openpyxl 全量解析是同步阻塞调用，放线程池避免卡住事件循环
        rows = await asyncio.to_thread(read_rows, excel_config)
        if excel_config.sync_mode == EXCEL_SYNC_MODE_EXTERNAL:
            counts = await _finish_external(log_id, rows)
        else:
            inbound_config = await load_inbound_sync_config()
            counts = await _sync_rows(log_id, rows, inbound_config)
    except Exception as exc:  # noqa: BLE001 - 统一落失败日志
        logger.exception("excel to feishu sync failed", extra={"biz_module": MODULE, "log_id": str(log_id)})
        await _mark_failed(log_id, _error_message(exc))
        raise AppException(message=f"请验表同步失败：{_error_message(exc)}") from exc

    logger.info("excel to feishu sync finished", extra={"biz_module": MODULE, "log_id": str(log_id), **counts})
    return log_id


async def _finish_external(log_id: UUID, rows: list[dict[str, Any]]) -> dict[str, int]:
    """外部工具模式：只统计已补录行数，不写飞书。"""
    counts = {"total": len(rows), "inserted": 0, "updated": 0, "tanker": 0, "skipped": 0}
    async with async_session_factory() as session:
        log_row = await session.get(InboundSyncLog, log_id)
        if log_row is not None:
            await WarehouseRepository(session).finish_sync_log(
                log_row,
                status="success",
                total_count=counts["total"],
                skipped_count=counts["skipped"],
            )
            await session.commit()
    return counts


async def _sync_rows(
    log_id: UUID,
    rows: list[dict[str, Any]],
    inbound_config: InboundSyncConfig,
) -> dict[str, int]:
    client = await _load_client(inbound_config)
    existing = await _fetch_existing_keys(client, inbound_config)

    counts = {"total": len(rows), "inserted": 0, "updated": 0, "tanker": 0, "skipped": 0}
    creates: list[dict[str, Any]] = []
    updates: list[dict[str, Any]] = []
    seen: set[str] = set()

    for row in rows:
        fields = _build_feishu_fields(row, inbound_config)
        if not fields:
            counts["skipped"] += 1
            continue
        key = _row_key(row, int(row.get("row_number") or 0))
        if key in seen:
            # 同一份请验表里重复的行只同步第一条，避免重复建记录
            counts["skipped"] += 1
            continue
        seen.add(key)

        record_id = existing.get(key)
        if record_id:
            updates.append({"record_id": record_id, "fields": fields})
        else:
            creates.append({"fields": fields})

    await _batch_write(client, inbound_config, creates=creates, updates=updates)
    counts["inserted"] = len(creates)
    counts["updated"] = len(updates)

    async with async_session_factory() as session:
        log_row = await session.get(InboundSyncLog, log_id)
        if log_row is not None:
            await WarehouseRepository(session).finish_sync_log(
                log_row,
                status="success",
                total_count=counts["total"],
                inserted_count=counts["inserted"],
                updated_count=counts["updated"],
                skipped_count=counts["skipped"],
            )
            await session.commit()
    return counts


async def _batch_write(
    client: WarehouseFeishuClient,
    config: InboundSyncConfig,
    *,
    creates: list[dict[str, Any]],
    updates: list[dict[str, Any]],
) -> None:
    """按飞书批量接口写入，减少逐条失败造成的半截数据。"""
    base = f"/bitable/v1/apps/{config.app_token}/tables/{config.table_id}/records"
    for start in range(0, len(creates), PAGE_SIZE):
        chunk = creates[start : start + PAGE_SIZE]
        try:
            await client.request("POST", f"{base}/batch_create", json_body={"records": chunk})
        except Exception as exc:  # noqa: BLE001
            logger.exception("feishu batch create failed", extra={"biz_module": MODULE, "offset": start})
            raise AppException(message=f"写入飞书失败（新增第 {start + 1} 条起）：{_error_message(exc)}") from exc

    for start in range(0, len(updates), PAGE_SIZE):
        chunk = updates[start : start + PAGE_SIZE]
        try:
            await client.request("PUT", f"{base}/batch_update", json_body={"records": chunk})
        except Exception as exc:  # noqa: BLE001
            logger.exception("feishu batch update failed", extra={"biz_module": MODULE, "offset": start})
            raise AppException(message=f"更新飞书失败（第 {start + 1} 条起）：{_error_message(exc)}") from exc


async def _mark_failed(log_id: UUID, message: str) -> None:
    try:
        async with async_session_factory() as session:
            log_row = await session.get(InboundSyncLog, log_id)
            if log_row is not None:
                await WarehouseRepository(session).finish_sync_log(
                    log_row,
                    status="failed",
                    error_message=message[:2000],
                )
                await session.commit()
    except Exception:  # noqa: BLE001
        logger.exception("mark excel sync failed log error", extra={"biz_module": MODULE, "log_id": str(log_id)})


def _error_message(exc: Exception) -> str:
    message = getattr(exc, "message", None)
    if isinstance(message, str) and message:
        return message
    if isinstance(exc, ExcelWriteError):
        return str(exc.detail)
    return str(exc)[:300]
