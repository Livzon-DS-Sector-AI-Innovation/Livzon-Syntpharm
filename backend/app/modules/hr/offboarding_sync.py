"""Background sync / reconcile / reminder runners for HR offboarding workflow."""

from __future__ import annotations

import logging

from app.core.database import async_session_factory
from app.modules.hr.offboarding_service import OffboardingService

logger = logging.getLogger(__name__)


async def run_scheduled_offboarding_sync() -> None:
    """Periodic 5-minute incremental Feishu approval sync."""
    try:
        async with async_session_factory() as session:
            result = await OffboardingService(session).run_incremental_sync(lookback_days=3)
            logger.info("HR offboarding incremental sync finished", extra={"biz_module": "hr", **result})
    except Exception:
        logger.exception("HR offboarding incremental sync failed", extra={"biz_module": "hr"})


async def run_scheduled_offboarding_reconcile() -> None:
    """Daily 01:00 Asia/Shanghai reconciliation check (past 30 days)."""
    try:
        async with async_session_factory() as session:
            result = await OffboardingService(session).run_reconciliation(days=30)
            logger.info("HR offboarding reconcile finished", extra={"biz_module": "hr", **result})
    except Exception:
        logger.exception("HR offboarding reconcile failed", extra={"biz_module": "hr"})


async def run_scheduled_offboarding_remind() -> None:
    """Hourly SLA overdue & stuck escalation reminder scan."""
    try:
        async with async_session_factory() as session:
            result = await OffboardingService(session).run_overdue_reminders()
            logger.info("HR offboarding reminder scan finished", extra={"biz_module": "hr", **result})
    except Exception:
        logger.exception("HR offboarding reminder scan failed", extra={"biz_module": "hr"})
