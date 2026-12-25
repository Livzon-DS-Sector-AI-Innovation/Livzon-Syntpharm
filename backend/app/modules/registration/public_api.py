"""Registration module public API — cross-module access points.

Other modules should import from this file instead of directly accessing
internal service/repository/models.
"""

from collections.abc import Iterable
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.registration.models import Holiday
from app.modules.registration.repository import (
    authorization as authorization_repository,
)
from app.modules.registration.repository import drug as drug_repository
from app.modules.registration.service import authorization as authorization_service
from app.modules.registration.service import drug as drug_service
from app.modules.registration.utils.workday import DEFAULT_HOLIDAYS, DEFAULT_WORKDAYS

__all__ = [
    "drug_service",
    "authorization_service",
    "drug_repository",
    "authorization_repository",
    "get_holiday_calendar",
]


async def get_holiday_calendar(
    session: AsyncSession,
    years: Iterable[int],
) -> tuple[frozenset[date], frozenset[date]]:
    """Return ``(holidays, makeups)`` dates for the requested years.

    Reads ``registration.holidays`` (excluding soft-deleted rows). For any year
    with no rows in the database, falls back to ``DEFAULT_HOLIDAYS`` and
    ``DEFAULT_WORKDAYS`` so workday math stays reliable across environments.
    """
    year_set = {int(y) for y in years}
    if not year_set:
        return frozenset(), frozenset()

    stmt = select(Holiday.year, Holiday.date, Holiday.type).where(
        Holiday.is_deleted.is_(False),
        Holiday.year.in_(year_set),
    )
    rows = (await session.execute(stmt)).all()

    holidays: set[date] = set()
    makeups: set[date] = set()
    years_in_db: set[int] = set()

    for yr, day_val, day_type in rows:
        years_in_db.add(int(yr))
        if day_type == "holiday":
            holidays.add(day_val)
        elif day_type == "makeup":
            makeups.add(day_val)

    for yr in year_set - years_in_db:
        key = str(yr)
        for ds in DEFAULT_HOLIDAYS.get(key, ()):
            holidays.add(date.fromisoformat(ds))
        for ds in DEFAULT_WORKDAYS.get(key, ()):
            makeups.add(date.fromisoformat(ds))

    return frozenset(holidays), frozenset(makeups)
