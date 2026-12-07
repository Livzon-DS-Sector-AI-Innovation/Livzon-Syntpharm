"""飞书多维表 → 智合入库台账同步。

要点：
- 先把全部分页拉完再进数据库事务：任何一页失败都整批放弃，不留半截数据；
- 以 ``feishu_record_id`` 幂等：已存在只更新可变更字段，绝不重新生成厂内批号；
- 槽车物料命中 ``tanker_material_rules`` 只写槽车表，其余只写常规台账，两表互斥；
- 首次建记录才分配厂内批号（复用 ``batch_no.next_batch_no`` 的原子递增）。
"""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory
from app.core.exceptions import AppException
from app.core.secrets import decrypt_secret
from app.modules.warehouse.batch_no import next_batch_no
from app.modules.warehouse.feishu_client import WarehouseFeishuClient
from app.modules.warehouse.inbound_config import InboundSyncConfig, load_inbound_sync_config
from app.modules.warehouse.models import (
    InboundSyncLog,
    RawMaterialInboundRecord,
    TankerInboundRecord,
)
from app.modules.warehouse.repository import WarehouseRepository
from app.modules.warehouse.tanker_rules import match_tanker_material, normalize_material_name

logger = logging.getLogger(__name__)

MODULE = "warehouse"
DIRECTION = "feishu_to_inbound"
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
_ALLOWED_FIELDS = frozenset(
    (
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
        "quantity",
        "gross_weight",
        "tare_weight",
        "net_weight",
        "inbound_date",
    )
)


def _extract_text(value: Any) -> str | None:
    """飞书字段值 → 文本（支持富文本数组、查找引用、纯文本）。"""
    if value is None:
        return None
    if isinstance(value, str):
        text = value.strip()
        return text or None
    if isinstance(value, int | float):
        return str(value)
    if isinstance(value, dict):
        for key in ("text", "name", "value"):
            if key in value:
                return _extract_text(value[key])
        return None
    if isinstance(value, list):
        parts = [_extract_text(item) for item in value]
        merged = "".join(part for part in parts if part)
        return merged or None
    return None


def _extract_number(value: Any) -> float | None:
    text = _extract_text(value)
    if not text:
        return None
    cleaned = text.replace(",", "").replace("，", "")
    digits = "".join(ch for ch in cleaned if ch.isdigit() or ch in ".-")
    if not digits:
        return None
    try:
        return float(digits)
    except ValueError:
        return None


def _extract_date(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, int | float):
        try:
            return datetime.fromtimestamp(float(value) / 1000).date()
        except (OverflowError, OSError, ValueError):
            return None
    text = _extract_text(value)
    if not text:
        return None
    normalized = text.replace("/", "-").replace(".", "-")
    for fmt in ("%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%Y%m%d"):
        try:
            return datetime.strptime(normalized, fmt).date()
        except ValueError:
            continue
    return None


def build_record_values(fields: dict[str, Any], config: InboundSyncConfig) -> dict[str, Any]:
    """按字段映射把飞书字段转成入库字段（缺失键不出现在结果里）。"""
    values: dict[str, Any] = {}
    for business_field, feishu_field in config.field_mapping.items():
        if not isinstance(feishu_field, str) or not feishu_field:
            continue
        raw_value = fields.get(feishu_field)
        if business_field in _NUMBER_FIELDS:
            number = _extract_number(raw_value)
            if number is not None:
                values[business_field] = number
        elif business_field == "inbound_date":
            parsed_date = _extract_date(raw_value)
            if parsed_date is not None:
                values[business_field] = parsed_date
        elif business_field in _TEXT_FIELDS:
            text = _extract_text(raw_value)
            if text:
                values[business_field] = text
    return {key: value for key, value in values.items() if key in _ALLOWED_FIELDS}


def resolve_workshop_code(values: dict[str, Any], config: InboundSyncConfig) -> str | None:
    """车间归属：优先取字段值，其次按物料名称映射。"""
    explicit = values.get("workshop_code")
    if explicit:
        return str(explicit)
    material_name = values.get("material_name")
    if not material_name:
        return None
    for mapped_name, workshop_code in config.workshop_mapping.items():
        if normalize_material_name(mapped_name) == normalize_material_name(str(material_name)):
            return str(workshop_code) if workshop_code else None
    return None


async def _load_client(session: AsyncSession, config: InboundSyncConfig) -> WarehouseFeishuClient:
    if not config.configured:
        raise AppException(message="入库多维表未配置，请先在仓储模块配置中填写 App Token 与 Table ID")
    feishu_config = await WarehouseRepository(session).get_active_feishu_config()
    if feishu_config is None or not feishu_config.app_id or not feishu_config.encrypted_app_secret:
        raise AppException(message="仓储飞书应用凭证未配置，无法同步入库多维表")
    return WarehouseFeishuClient(
        app_id=feishu_config.app_id,
        app_secret=decrypt_secret(feishu_config.encrypted_app_secret),
        app_token=config.app_token,
    )


async def _fetch_all_records(config: InboundSyncConfig) -> list[dict[str, Any]]:
    """预检连通性后分页拉取全部记录；失败即抛错，不返回部分结果。"""
    async with async_session_factory() as session:
        client = await _load_client(session, config)
        await client.get_tenant_access_token(force_refresh=True)
        await client.list_fields(config.table_id, page_size=1)

        records: list[dict[str, Any]] = []
        page_token: str | None = None
        for page in range(MAX_PAGES):
            try:
                data = await client.search_records(
                    config.table_id,
                    page_size=PAGE_SIZE,
                    page_token=page_token,
                )
            except Exception as exc:  # noqa: BLE001 - 统一转业务错误，保留失败页码
                logger.exception(
                    "fetch inbound feishu records failed",
                    extra={"biz_module": MODULE, "page": page},
                )
                raise AppException(message=f"飞书多维表拉取失败（第 {page + 1} 页）：{_error_message(exc)}") from exc
            items = data.get("items") or []
            records.extend(item for item in items if isinstance(item, dict))
            if not data.get("has_more"):
                break
            page_token = str(data.get("page_token") or "")
            if not page_token:
                break
        else:
            raise AppException(message="飞书多维表记录过多，单次同步超过上限，请联系管理员分批处理")
        return records


def _error_message(exc: Exception) -> str:
    message = getattr(exc, "message", None)
    if isinstance(message, str) and message:
        return message
    return str(exc)[:300]


async def sync_inbound_from_feishu(*, trigger_type: str = "manual") -> UUID:
    """执行一次飞书 → 入库同步，返回同步日志 ID。"""
    async with async_session_factory() as session:
        log = await WarehouseRepository(session).create_sync_log(direction=DIRECTION, trigger_type=trigger_type)
        await session.commit()
        log_id = log.id

    config = await load_inbound_sync_config()
    try:
        records = await _fetch_all_records(config)
    except Exception as exc:  # noqa: BLE001 - 拉取失败直接落失败日志
        await _mark_failed(log_id, _error_message(exc))
        raise

    try:
        counts = await _persist_records(records, config)
    except Exception as exc:  # noqa: BLE001 - 整批回滚后落失败日志
        logger.exception("persist inbound records failed", extra={"biz_module": MODULE, "log_id": str(log_id)})
        await _mark_failed(log_id, _error_message(exc))
        raise AppException(message=f"入库同步失败：{_error_message(exc)}") from exc

    async with async_session_factory() as session:
        repo = WarehouseRepository(session)
        log_row = await session.get(InboundSyncLog, log_id)
        if log_row is not None:
            await repo.finish_sync_log(
                log_row,
                status="success",
                total_count=counts["total"],
                inserted_count=counts["inserted"],
                updated_count=counts["updated"],
                tanker_count=counts["tanker"],
                skipped_count=counts["skipped"],
            )
            await session.commit()

    logger.info(
        "inbound sync finished",
        extra={"biz_module": MODULE, "log_id": str(log_id), **counts},
    )
    return log_id


async def _mark_failed(log_id: UUID, message: str) -> None:
    try:
        async with async_session_factory() as session:
            repo = WarehouseRepository(session)
            log_row = await session.get(InboundSyncLog, log_id)
            if log_row is not None:
                await repo.finish_sync_log(log_row, status="failed", error_message=message[:2000])
                await session.commit()
    except Exception:  # noqa: BLE001 - 日志落库失败不得掩盖原始错误
        logger.exception("mark inbound sync failed log error", extra={"biz_module": MODULE, "log_id": str(log_id)})


async def _persist_records(records: list[dict[str, Any]], config: InboundSyncConfig) -> dict[str, int]:
    """单事务写入：任一条失败整批回滚。"""
    counts = {"total": len(records), "inserted": 0, "updated": 0, "tanker": 0, "skipped": 0}

    async with async_session_factory() as session:
        repo = WarehouseRepository(session)
        rules = [rule for rule in await repo.list_tanker_rules(active_only=True)]

        record_ids = [str(item.get("record_id")) for item in records if item.get("record_id")]
        existing_raw = await repo.list_by_feishu_record_ids(RawMaterialInboundRecord, record_ids)
        existing_tanker = await repo.list_by_feishu_record_ids(TankerInboundRecord, record_ids)
        existing: dict[str, RawMaterialInboundRecord | TankerInboundRecord] = {**existing_raw, **existing_tanker}

        for item in records:
            record_id = str(item.get("record_id") or "").strip()
            fields = item.get("fields") or {}
            if not record_id or not isinstance(fields, dict):
                counts["skipped"] += 1
                continue

            values = build_record_values(fields, config)
            material_name = str(values.get("material_name") or "").strip()
            if not material_name:
                logger.warning(
                    "inbound record without material name skipped",
                    extra={"biz_module": MODULE, "feishu_record_id": record_id},
                )
                counts["skipped"] += 1
                continue

            values["workshop_code"] = resolve_workshop_code(values, config)
            values["raw_fields"] = fields
            values["last_synced_at"] = datetime.now().astimezone()

            current = existing.get(record_id)
            if current is not None:
                _apply_updates(current, values)
                counts["updated"] += 1
                continue

            rule = match_tanker_material(material_name, rules)
            batch_no = await next_batch_no(session)
            record: TankerInboundRecord | RawMaterialInboundRecord
            if rule is not None:
                record = TankerInboundRecord(
                    internal_batch_no=batch_no,
                    feishu_record_id=record_id,
                    source_table_id=config.table_id,
                    matched_rule_name=rule.material_name,
                    status="inbound",
                    **values,
                )
                counts["tanker"] += 1
            else:
                record = RawMaterialInboundRecord(
                    internal_batch_no=batch_no,
                    feishu_record_id=record_id,
                    source_table_id=config.table_id,
                    status="inbound",
                    **values,
                )
            session.add(record)
            the_rule_name = rule.material_name if rule is not None else None
            logger.info(
                "inbound record created",
                extra={
                    "biz_module": MODULE,
                    "feishu_record_id": record_id,
                    "batch_no": batch_no,
                    "tanker_rule": the_rule_name,
                },
            )
            counts["inserted"] += 1

        await session.commit()
    return counts


def _apply_updates(record: RawMaterialInboundRecord | TankerInboundRecord, values: dict[str, Any]) -> None:
    """已存在记录只更新可变更字段（批号与分流结果保持不变）。"""
    for key, value in values.items():
        if key in ("internal_batch_no", "feishu_record_id"):
            continue
        if isinstance(record, TankerInboundRecord) or key not in (
            "vehicle_no",
            "tank_no",
            "gross_weight",
            "tare_weight",
            "net_weight",
        ):
            setattr(record, key, value)
