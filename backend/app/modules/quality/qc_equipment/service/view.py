"""个人自定义显示列视图服务（每人 1 套，存 quality.qc_equipment_user_views）."""

from __future__ import annotations

import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException
from app.modules.quality.qc_equipment.models import QcEquipmentUserView
from app.modules.quality.qc_equipment.schemas import ALL_LEDGER_COLUMNS, QcUserViewItem, QcUserViewUpdate

_VALID_COLUMN_SET: frozenset[str] = frozenset(ALL_LEDGER_COLUMNS)


async def get_user_view(db: AsyncSession, user_id: uuid.UUID) -> QcUserViewItem:
    res = await db.execute(select(QcEquipmentUserView).where(QcEquipmentUserView.user_id == user_id))
    row = res.scalars().first()
    if row is None or not row.visible_columns:
        return QcUserViewItem(visible_columns=list(ALL_LEDGER_COLUMNS), column_widths=None, is_default=True)
    valid_cols = [c for c in row.visible_columns if c in _VALID_COLUMN_SET]
    if not valid_cols:
        return QcUserViewItem(visible_columns=list(ALL_LEDGER_COLUMNS), column_widths=None, is_default=True)
    return QcUserViewItem(visible_columns=valid_cols, column_widths=row.column_widths, is_default=False)


async def save_user_view(
    db: AsyncSession,
    user_id: uuid.UUID,
    payload: QcUserViewUpdate,
) -> QcUserViewItem:
    deduped: list[str] = []
    for col in payload.visible_columns:
        if col not in _VALID_COLUMN_SET:
            raise BadRequestException(f"未知的显示列：{col}")
        if col not in deduped:
            deduped.append(col)
    if not deduped:
        raise BadRequestException("至少需要保留 1 个显示列")

    res = await db.execute(select(QcEquipmentUserView).where(QcEquipmentUserView.user_id == user_id))
    row = res.scalars().first()
    if row is None:
        row = QcEquipmentUserView(
            user_id=user_id,
            visible_columns=deduped,
            column_widths=payload.column_widths,
        )
        db.add(row)
    else:
        row.visible_columns = deduped
        row.column_widths = payload.column_widths
    await db.flush()
    return QcUserViewItem(visible_columns=deduped, column_widths=row.column_widths, is_default=False)


async def reset_user_view(db: AsyncSession, user_id: uuid.UUID) -> None:
    await db.execute(delete(QcEquipmentUserView).where(QcEquipmentUserView.user_id == user_id))
    await db.flush()
