"""Environment module public API — cross-module access points."""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.environment.schemas import EnvironmentOverviewData
from app.modules.environment.service import EnvironmentService


async def get_environment_summary(session: AsyncSession) -> EnvironmentOverviewData:
    """Return read-only environment module summary counts."""
    service = EnvironmentService(session)
    return await service.get_overview(user_perms=set(), is_superuser=True)


__all__ = ["get_environment_summary"]
