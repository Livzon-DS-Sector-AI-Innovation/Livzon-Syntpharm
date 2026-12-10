"""飞书多维表 → 智合入库台账同步。

要点：
- 先把全部分页拉完再进数据库事务：任何一页失败都整批放弃，不留半截数据；
- 以 ``feishu_record_id`` 幂等：已存在只更新可变更字段，绝不重新生成厂内批号；
- 两个数据源：原料入库表按 ``tanker_material_rules`` 分流（命中只写槽车表），
  槽车溶剂表整表写入槽车表，不做规则判定；两表互斥；
- 厂内批号优先沿用飞书「批号」列（历史数据保持与多维表一致），缺失才用
  ``batch_no.next_batch_no`` 原子递增生成；批号冲突的记录跳过并计入日志，不静默改号。
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from datetime import datetime
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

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

#: 飞书多维表日期字段是毫秒时间戳，按多维表时区（北京时间）解释；
#: 容器默认 UTC 时直接 fromtimestamp 会整体早一天，必须显式换算。
FEISHU_TIMEZONE = ZoneInfo("Asia/Shanghai")

_TEXT_FIELDS = (
    "internal_batch_no",
    "material_name",
    "material_code",
    "spec",
    "supplier_name",
    "producer_name",
    "supplier_batch_no",
    "unit",
    "warehouse_location",
    "material_attribute",
    "belongs_to",
    "quality_status",
    "operator_name",
    "workshop_code",
    "vehicle_no",
    "tank_no",
)
_NUMBER_FIELDS = ("quantity", "batch_balance", "gross_weight", "tare_weight", "net_weight")
_DATE_FIELDS = ("inbound_date", "production_date", "expiry_date", "retest_date")
_ALLOWED_FIELDS = frozenset(
    (
        "internal_batch_no",
        "material_name",
        "material_code",
        "spec",
        "supplier_name",
        "producer_name",
        "supplier_batch_no",
        "unit",
        "warehouse_location",
        "material_attribute",
        "belongs_to",
        "quality_status",
        "operator_name",
        "workshop_code",
        "vehicle_no",
        "tank_no",
        "quantity",
        "batch_balance",
        "gross_weight",
        "tare_weight",
        "net_weight",
        "inbound_date",
        "production_date",
        "expiry_date",
        "retest_date",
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
    # Lookup/公式数值字段形如 {"type":2,"value":[0]}，value 是数组；
    # 多值直接拼接会得到错误数字，这里只取首个数值。
    if isinstance(value, dict):
        inner = value.get("value")
        if isinstance(inner, list):
            numbers = [item for item in inner if isinstance(item, int | float)]
            if numbers:
                return float(numbers[0])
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
            return datetime.fromtimestamp(float(value) / 1000, tz=FEISHU_TIMEZONE).date()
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


def resolve_record_kind(
    material_name: str | None,
    rules: Sequence[Any],
    *,
    force_tanker: bool = False,
) -> tuple[bool, str | None]:
    """返回 (是否写入槽车表, 命中的规则名称)。

    ``force_tanker`` 为 True 时（槽车溶剂数据源）无条件进槽车表，规则名记空；
    否则按槽车物料规则分流，命中即进槽车表。
    """
    if force_tanker:
        return True, None
    rule = match_tanker_material(material_name, rules)
    if rule is None:
        return False, None
    return True, rule.material_name


def needs_tanker_migration(current: Any, *, force_tanker: bool) -> bool:
    """槽车源接管前落在常规台账的同一条记录，需要迁到槽车表而不是就地更新。"""
    return force_tanker and isinstance(current, RawMaterialInboundRecord)


def build_record_values(
    fields: dict[str, Any],
    config: InboundSyncConfig,
    *,
    field_mapping: dict[str, str] | None = None,
) -> dict[str, Any]:
    """按字段映射把飞书字段转成入库字段（缺失键不出现在结果里）。

    ``field_mapping`` 缺省用入库表映射；槽车溶剂源传入 ``config.tanker_field_mapping``。
    """
    values: dict[str, Any] = {}
    mapping = field_mapping if field_mapping is not None else config.field_mapping
    for business_field, feishu_field in mapping.items():
        if not isinstance(feishu_field, str) or not feishu_field:
            continue
        raw_value = fields.get(feishu_field)
        if business_field in _NUMBER_FIELDS:
            number = _extract_number(raw_value)
            if number is not None:
                values[business_field] = number
        elif business_field in _DATE_FIELDS:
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


async def _load_client(session: AsyncSession, app_token: str) -> WarehouseFeishuClient:
    feishu_config = await WarehouseRepository(session).get_active_feishu_config()
    if feishu_config is None or not feishu_config.app_id or not feishu_config.encrypted_app_secret:
        raise AppException(message="仓储飞书应用凭证未配置，无法同步入库多维表")
    return WarehouseFeishuClient(
        app_id=feishu_config.app_id,
        app_secret=decrypt_secret(feishu_config.encrypted_app_secret),
        app_token=app_token,
    )


async def _fetch_all_records(
    app_token: str,
    table_id: str,
    *,
    source_label: str,
) -> list[dict[str, Any]]:
    """预检连通性后分页拉取全部记录；失败即抛错，不返回部分结果。"""
    async with async_session_factory() as session:
        client = await _load_client(session, app_token)
        await client.get_tenant_access_token(force_refresh=True)
        await client.list_fields(table_id, page_size=1)

        records: list[dict[str, Any]] = []
        page_token: str | None = None
        for page in range(MAX_PAGES):
            try:
                data = await client.search_records(
                    table_id,
                    page_size=PAGE_SIZE,
                    page_token=page_token,
                )
            except Exception as exc:  # noqa: BLE001 - 统一转业务错误，保留失败页码
                logger.exception(
                    "fetch inbound feishu records failed",
                    extra={"biz_module": MODULE, "page": page, "source_label": source_label},
                )
                raise AppException(
                    message=f"飞书{source_label}拉取失败（第 {page + 1} 页）：{_error_message(exc)}"
                ) from exc
            items = data.get("items") or []
            records.extend(item for item in items if isinstance(item, dict))
            if not data.get("has_more"):
                break
            page_token = str(data.get("page_token") or "")
            if not page_token:
                break
        else:
            raise AppException(message=f"飞书{source_label}记录过多，单次同步超过上限，请联系管理员分批处理")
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
    if not config.any_configured:
        await _mark_failed(log_id, "入库多维表未配置，请先在仓储模块配置中填写 App Token 与 Table ID")
        raise AppException(message="入库多维表未配置，请先在仓储模块配置中填写 App Token 与 Table ID")

    try:
        # 先全部拉完再落库：任一数据源失败整批放弃，避免半截数据
        raw_records = (
            await _fetch_all_records(config.app_token, config.table_id, source_label="原料入库表")
            if config.configured
            else []
        )
        tanker_records = (
            await _fetch_all_records(config.tanker_app_token, config.tanker_table_id, source_label="槽车溶剂表")
            if config.tanker_configured
            else []
        )
    except Exception as exc:  # noqa: BLE001 - 拉取失败直接落失败日志
        await _mark_failed(log_id, _error_message(exc))
        raise

    try:
        counts = await _persist_records(raw_records, tanker_records, config)
    except Exception as exc:  # noqa: BLE001 - 外层事务异常（提交失败等）落失败日志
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


async def _persist_records(
    raw_records: list[dict[str, Any]],
    tanker_records: list[dict[str, Any]],
    config: InboundSyncConfig,
) -> dict[str, int]:
    """单事务写入两个数据源，每条记录再套一层 SAVEPOINT。

    单条记录失败（脏数据、批号冲突等）只回滚该条并计入 skipped，其余记录照常落库；
    仍保留外层单事务，保证「提交前进程异常」不会留下半批数据。
    """
    counts = {
        "total": len(raw_records) + len(tanker_records),
        "inserted": 0,
        "updated": 0,
        "tanker": 0,
        "skipped": 0,
    }

    async with async_session_factory() as session:
        repo = WarehouseRepository(session)
        rules = [rule for rule in await repo.list_tanker_rules(active_only=True)]

        raw_ids = [str(item.get("record_id")) for item in raw_records if item.get("record_id")]
        tanker_ids = [str(item.get("record_id")) for item in tanker_records if item.get("record_id")]
        existing: dict[str, RawMaterialInboundRecord | TankerInboundRecord] = {
            **await repo.list_by_feishu_record_ids(RawMaterialInboundRecord, raw_ids),
            **await repo.list_by_feishu_record_ids(TankerInboundRecord, tanker_ids),
        }
        used_batch_nos = await repo.list_inbound_batch_nos()

        await _upsert_records(
            session,
            records=raw_records,
            config=config,
            field_mapping=config.field_mapping,
            source_table_id=config.table_id,
            rules=rules,
            existing=existing,
            used_batch_nos=used_batch_nos,
            counts=counts,
        )
        await _upsert_records(
            session,
            records=tanker_records,
            config=config,
            field_mapping=config.tanker_field_mapping,
            source_table_id=config.tanker_table_id,
            rules=rules,
            existing=existing,
            used_batch_nos=used_batch_nos,
            counts=counts,
            force_tanker=True,
        )

        await session.commit()
    return counts


async def _upsert_records(
    session: AsyncSession,
    *,
    records: list[dict[str, Any]],
    config: InboundSyncConfig,
    field_mapping: dict[str, str],
    source_table_id: str,
    rules: Sequence[Any],
    existing: dict[str, RawMaterialInboundRecord | TankerInboundRecord],
    used_batch_nos: set[str],
    counts: dict[str, int],
    force_tanker: bool = False,
) -> None:
    """逐条写库：每条一个 SAVEPOINT，单条失败只跳过该条，不拖垮整批。

    飞书表里的脏数据（数量非数字、批号重复等）不应让整批永远同步不进来，
    因此放弃「任一条失败整批回滚」的原子性：失败条目计入 skipped，并留
    warning 日志（含飞书 record_id），便于人工补数。
    """
    failed = 0
    for item in records:
        record_id = str(item.get("record_id") or "").strip()
        fields = item.get("fields") or {}
        if not record_id or not isinstance(fields, dict):
            counts["skipped"] += 1
            continue

        current = existing.get(record_id)
        allocated: list[str] = []
        try:
            async with session.begin_nested():
                outcome = await _upsert_one(
                    session,
                    record_id=record_id,
                    fields=fields,
                    config=config,
                    field_mapping=field_mapping,
                    source_table_id=source_table_id,
                    rules=rules,
                    existing=existing,
                    used_batch_nos=used_batch_nos,
                    allocated=allocated,
                    force_tanker=force_tanker,
                )
        except Exception as exc:  # noqa: BLE001 - 单条脏数据不得拖垮整批
            # savepoint 回滚不会还原内存态：批号需从占用集合移除，
            # 已存在记录被改过的字段需 refresh，否则后续记录会被误判重号或被脏状态污染
            for batch_no in allocated:
                used_batch_nos.discard(batch_no)
            if current is not None:
                try:
                    await session.refresh(current)
                except Exception:  # noqa: BLE001 - 恢复失败不影响其余记录
                    logger.warning(
                        "restore inbound record state failed",
                        extra={"biz_module": MODULE, "feishu_record_id": record_id},
                    )
                existing[record_id] = current
            counts["skipped"] += 1
            failed += 1
            logger.warning(
                "inbound record upsert failed, skipped",
                extra={
                    "biz_module": MODULE,
                    "feishu_record_id": record_id,
                    "source_table_id": source_table_id,
                    "error_type": exc.__class__.__name__,
                },
            )
            continue
        counts[outcome] += 1

    if failed:
        logger.warning(
            "inbound records partially skipped due to write errors",
            extra={"biz_module": MODULE, "source_table_id": source_table_id, "failed_count": failed},
        )


async def _upsert_one(
    session: AsyncSession,
    *,
    record_id: str,
    fields: dict[str, Any],
    config: InboundSyncConfig,
    field_mapping: dict[str, str],
    source_table_id: str,
    rules: Sequence[Any],
    existing: dict[str, RawMaterialInboundRecord | TankerInboundRecord],
    used_batch_nos: set[str],
    allocated: list[str],
    force_tanker: bool = False,
) -> str:
    """写入单条记录，返回 inserted / tanker / updated / skipped。"""
    values = build_record_values(fields, config, field_mapping=field_mapping)
    material_name = str(values.get("material_name") or "").strip()
    if not material_name:
        logger.warning(
            "inbound record without material name skipped",
            extra={"biz_module": MODULE, "feishu_record_id": record_id, "source_table_id": source_table_id},
        )
        return "skipped"

    if values.get("quantity") is not None and not values.get("unit"):
        values["unit"] = config.quantity_unit
    values["workshop_code"] = resolve_workshop_code(values, config)
    values["raw_fields"] = fields
    values["last_synced_at"] = datetime.now().astimezone()

    migrated_batch_no: str | None = None
    current = existing.get(record_id)
    if current is not None:
        if needs_tanker_migration(current, force_tanker=force_tanker):
            # 槽车溶剂表接入前，这些记录曾落在常规台账；改由槽车源接管时迁到槽车表，
            # 避免同一批货在两本台账各留一份。
            migrated_batch_no = str(current.internal_batch_no)
            used_batch_nos.discard(migrated_batch_no)
            current.is_deleted = True
            existing.pop(record_id, None)
            logger.info(
                "inbound record migrated to tanker table",
                extra={"biz_module": MODULE, "feishu_record_id": record_id, "batch_no": migrated_batch_no},
            )
        else:
            _apply_updates(current, values)
            return "updated"

    # 飞书已有批号（历史数据）直接沿用，缺失才按规则生成，避免同一物料两套批号
    declared_batch_no = str(values.pop("internal_batch_no", "") or "").strip() or (migrated_batch_no or "")
    if declared_batch_no:
        if declared_batch_no in used_batch_nos:
            logger.warning(
                "inbound record batch no duplicated, skipped",
                extra={
                    "biz_module": MODULE,
                    "feishu_record_id": record_id,
                    "batch_no": declared_batch_no,
                    "source_table_id": source_table_id,
                },
            )
            return "skipped"
        batch_no = declared_batch_no
    else:
        batch_no = await next_batch_no(session)
    used_batch_nos.add(batch_no)
    allocated.append(batch_no)

    is_tanker, matched_rule_name = resolve_record_kind(material_name, rules, force_tanker=force_tanker)
    record: TankerInboundRecord | RawMaterialInboundRecord
    if is_tanker:
        record = TankerInboundRecord(
            internal_batch_no=batch_no,
            feishu_record_id=record_id,
            source_table_id=source_table_id,
            matched_rule_name=matched_rule_name,
            status="inbound",
            **values,
        )
        outcome = "tanker"
    else:
        record = RawMaterialInboundRecord(
            internal_batch_no=batch_no,
            feishu_record_id=record_id,
            source_table_id=source_table_id,
            status="inbound",
            **values,
        )
        outcome = "inserted"
    session.add(record)
    logger.info(
        "inbound record created",
        extra={
            "biz_module": MODULE,
            "feishu_record_id": record_id,
            "batch_no": batch_no,
            "tanker_rule": matched_rule_name,
            "source_table_id": source_table_id,
        },
    )
    return outcome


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
