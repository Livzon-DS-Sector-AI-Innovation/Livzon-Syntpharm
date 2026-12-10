"""厂内批号生成与人工改号校验。

批号默认规则（可通过运行时配置调整）：``YYYYMMDD`` + 3 位流水，按日递增，
作废批号不回收。序列用 ``INSERT ... ON CONFLICT DO UPDATE ... RETURNING``
原子递增，同日并发不会重号。

配置项（``core.module_settings``，module = ``warehouse``）：
- ``WAREHOUSE_BATCH_NO_SEQ_SCOPE``：``daily``（默认）/``yearly``，流水按日或按年重置
- ``WAREHOUSE_BATCH_NO_YEAR_DIGITS``：``4``（默认）/``2``，年份位数
- ``WAREHOUSE_BATCH_NO_SEQ_WIDTH``：流水位数，默认 ``3``

人工改号：批号允许被人工修改，写入前必须调用 :func:`ensure_batch_no_available`
校验两张入库表内不重号。
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException, DuplicateException
from app.modules.warehouse.models import RawMaterialInboundRecord, TankerInboundRecord
from app.shared.config_reader import get_module_setting, get_module_setting_int

logger = logging.getLogger(__name__)

MODULE = "warehouse"
SEQ_SCOPE_DAILY = "daily"
SEQ_SCOPE_YEARLY = "yearly"
_VALID_YEAR_DIGITS = (2, 4)
_DEFAULT_YEAR_DIGITS = 4
_DEFAULT_SEQ_WIDTH = 3
_MAX_BATCH_NO_LENGTH = 64

_INCREMENT_SQL = text(
    """
    INSERT INTO warehouse.inbound_batch_sequences
        (id, sequence_key, last_seq, created_at, updated_at, is_deleted)
    VALUES (gen_random_uuid(), :sequence_key, 1, now(), now(), false)
    ON CONFLICT (sequence_key) DO UPDATE
    SET last_seq = warehouse.inbound_batch_sequences.last_seq + 1,
        updated_at = now()
    RETURNING last_seq
    """
)


@dataclass(frozen=True)
class BatchNoConfig:
    """批号生成规则。"""

    seq_scope: str = SEQ_SCOPE_DAILY
    year_digits: int = _DEFAULT_YEAR_DIGITS
    seq_width: int = _DEFAULT_SEQ_WIDTH

    def date_part(self, day: date) -> str:
        """批号前缀，同时作为流水序列键。"""
        year = str(day.year)
        if self.year_digits == 2:
            year = year[-2:]
        if self.seq_scope == SEQ_SCOPE_YEARLY:
            return year
        return f"{year}{day.month:02d}{day.day:02d}"

    def format(self, day: date, seq: int) -> str:
        return f"{self.date_part(day)}{str(seq).zfill(self.seq_width)}"


async def load_batch_no_config() -> BatchNoConfig:
    """从运行时配置读取批号规则，非法值降级为默认。"""
    scope = (await get_module_setting(MODULE, "WAREHOUSE_BATCH_NO_SEQ_SCOPE", SEQ_SCOPE_DAILY)).strip().lower()
    if scope not in (SEQ_SCOPE_DAILY, SEQ_SCOPE_YEARLY):
        logger.warning(
            "invalid batch no scope, fallback to daily",
            extra={"biz_module": MODULE, "setting_value": scope},
        )
        scope = SEQ_SCOPE_DAILY

    year_digits = await get_module_setting_int(MODULE, "WAREHOUSE_BATCH_NO_YEAR_DIGITS", _DEFAULT_YEAR_DIGITS)
    if year_digits not in _VALID_YEAR_DIGITS:
        logger.warning(
            "invalid batch no year digits, fallback to 4",
            extra={"biz_module": MODULE, "setting_value": year_digits},
        )
        year_digits = _DEFAULT_YEAR_DIGITS

    seq_width = await get_module_setting_int(MODULE, "WAREHOUSE_BATCH_NO_SEQ_WIDTH", _DEFAULT_SEQ_WIDTH)
    if not 1 <= seq_width <= 6:
        logger.warning(
            "invalid batch no seq width, fallback to 3",
            extra={"biz_module": MODULE, "setting_value": seq_width},
        )
        seq_width = _DEFAULT_SEQ_WIDTH

    return BatchNoConfig(seq_scope=scope, year_digits=year_digits, seq_width=seq_width)


async def next_batch_no(
    session: AsyncSession,
    *,
    config: BatchNoConfig | None = None,
    day: date | None = None,
) -> str:
    """分配下一个厂内批号（原子递增，作废不回收）。"""
    resolved_config = config or await load_batch_no_config()
    resolved_day = day or datetime.now().date()
    sequence_key = resolved_config.date_part(resolved_day)

    result = await session.execute(_INCREMENT_SQL, {"sequence_key": sequence_key})
    seq = int(result.scalar_one())
    batch_no = resolved_config.format(resolved_day, seq)
    logger.info(
        "internal batch no allocated",
        extra={"biz_module": MODULE, "sequence_key": sequence_key, "sequence": seq, "batch_no": batch_no},
    )
    return batch_no


def normalize_manual_batch_no(value: str | None) -> str:
    """清洗人工输入的批号；空值或超长直接拒绝。"""
    cleaned = (value or "").strip()
    if not cleaned:
        raise AppException(message="厂内批号不能为空")
    if len(cleaned) > _MAX_BATCH_NO_LENGTH:
        raise AppException(message=f"厂内批号长度不能超过 {_MAX_BATCH_NO_LENGTH} 个字符")
    return cleaned


async def ensure_batch_no_available(
    session: AsyncSession,
    batch_no: str,
    *,
    exclude_record_id: UUID | None = None,
) -> str:
    """人工改号前的唯一性校验（两张入库表全局不重号）。"""
    cleaned = normalize_manual_batch_no(batch_no)

    for model in (RawMaterialInboundRecord, TankerInboundRecord):
        conditions: list[Any] = [
            model.internal_batch_no == cleaned,
            model.is_deleted.is_(False),
        ]
        if exclude_record_id is not None:
            conditions.append(model.id != exclude_record_id)
        count = await session.scalar(select(func.count()).select_from(model).where(*conditions))
        if int(count or 0) > 0:
            raise DuplicateException("厂内批号", cleaned)

    return cleaned
