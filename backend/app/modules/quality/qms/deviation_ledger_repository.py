"""偏差台账数据访问层。"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any, cast
from zoneinfo import ZoneInfo

from sqlalchemy import Select, func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import load_only

from .deviation_ai_models import DeviationAiAnalysisRecord
from .deviation_ledger_constants import (
    ACTIVITY_SUBMITTED,
    STEP_OVERDUE_DAYS,
    LedgerStatus,
    activity_action_for,
)
from .deviation_ledger_models import DeviationAttachmentComment, DeviationLedger

#: 当日取号的会话级咨询锁 key，保证并发创建不会撞号
_CODE_LOCK_KEY = "quality.deviation_ledger.code"

#: 事件流取最近条数（与前端「最近动态」展示数量一致）
_ACTIVITY_LIMIT = 20

#: 「当日」按北京时间自然日划分（业务人员口径）
_BUSINESS_TZ = ZoneInfo("Asia/Shanghai")

#: review_opinions.create_time 为 ISO 字符串，先做形状校验再转 timestamptz，避免脏数据让整条查询报错
_OPINION_TIME_PATTERN = r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}"


def _opt_str(value: object) -> str | None:
    if value is None:
        return None
    cleaned = str(value).strip()
    return cleaned or None


def _parse_uuid(value: str | None) -> uuid.UUID | None:
    if not value:
        return None
    try:
        return uuid.UUID(value)
    except ValueError:
        return None


def _ensure_utc(value: datetime) -> datetime:
    return value if value.tzinfo is not None else value.replace(tzinfo=UTC)


@dataclass(slots=True)
class LedgerActivityRow:
    """看盘实时动态原始行。"""

    ledger_id: uuid.UUID
    code: str
    final_code: str | None
    title: str
    department: str
    action: str
    step: str | None
    step_label: str | None
    actor_id: uuid.UUID | None
    actor_name: str | None
    content: str | None
    occurred_at: datetime


@dataclass(slots=True)
class LedgerStatisticsRow:
    """看盘统计聚合结果。"""

    total: int
    pending: int
    returned: int
    closed: int
    overdue: int
    today_review_count: int
    department_distribution: list[tuple[str, int]]
    status_distribution: list[tuple[str, int]]
    activities: list[LedgerActivityRow]


class DeviationLedgerRepository:
    """偏差台账仓储。"""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    # ── 查询 ──────────────────────────────────────────────────────────

    def _apply_filters(
        self,
        stmt: Select[Any],
        *,
        status: str | None,
        department: str | None,
        title: str | None = None,
        reason_category: str | None = None,
        source: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> Select[Any]:
        stmt = stmt.where(DeviationLedger.is_deleted.is_(False))
        if status == LedgerStatus.RETURNED.value:
            #: 新语义下退回不再落 returned 态，改按「存在未处理的退回标记」筛选
            stmt = stmt.where(
                DeviationLedger.returned_step.isnot(None),
                DeviationLedger.status.notin_((LedgerStatus.CLOSED.value, LedgerStatus.CANCELLED.value)),
            )
        elif status:
            stmt = stmt.where(DeviationLedger.status == status)
        if department:
            stmt = stmt.where(DeviationLedger.department == department)
        if title:
            #: 名称模糊查询：转义 LIKE 通配符，避免用户输入的 % / _ 放大匹配范围
            escaped = title.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            stmt = stmt.where(DeviationLedger.title.ilike(f"%{escaped}%", escape="\\"))
        if reason_category:
            stmt = stmt.where(DeviationLedger.reason_category == reason_category)
        if source:
            stmt = stmt.where(DeviationLedger.source == source)
        if start_date:
            stmt = stmt.where(DeviationLedger.discovery_date >= start_date)
        if end_date:
            stmt = stmt.where(DeviationLedger.discovery_date <= end_date)
        return stmt

    async def list_items(
        self,
        *,
        status: str | None = None,
        department: str | None = None,
        title: str | None = None,
        reason_category: str | None = None,
        source: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[DeviationLedger], int]:
        """台账分页查询，按发现日期倒序（同日按创建时间倒序）。"""
        base = self._apply_filters(
            select(DeviationLedger),
            status=status,
            department=department,
            title=title,
            reason_category=reason_category,
            source=source,
            start_date=start_date,
            end_date=end_date,
        )
        total = await self.db.scalar(
            self._apply_filters(
                select(func.count()).select_from(DeviationLedger),
                status=status,
                department=department,
                title=title,
                reason_category=reason_category,
                source=source,
                start_date=start_date,
                end_date=end_date,
            )
        )
        stmt = (
            base.options(
                load_only(
                    DeviationLedger.id,
                    DeviationLedger.code,
                    DeviationLedger.final_code,
                    DeviationLedger.title,
                    DeviationLedger.department,
                    DeviationLedger.discovery_date,
                    DeviationLedger.status,
                    DeviationLedger.status_updated_at,
                    DeviationLedger.returned_step,
                    DeviationLedger.returned_by,
                    DeviationLedger.returned_by_name,
                    DeviationLedger.returned_at,
                    DeviationLedger.returned_from_step,
                    DeviationLedger.deviation_level,
                    DeviationLedger.reason_category,
                    DeviationLedger.source,
                    DeviationLedger.discoverer_id,
                    DeviationLedger.reporter_id,
                    DeviationLedger.handler_ids,
                    DeviationLedger.cross_dept_reviewers,
                    DeviationLedger.created_at,
                )
            )
            .order_by(
                DeviationLedger.discovery_date.desc().nullslast(),
                DeviationLedger.created_at.desc(),
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        rows = (await self.db.scalars(stmt)).all()
        return list(rows), int(total or 0)

    async def get_by_id(self, ledger_id: uuid.UUID) -> DeviationLedger | None:
        stmt = select(DeviationLedger).where(
            DeviationLedger.id == ledger_id,
            DeviationLedger.is_deleted.is_(False),
        )
        return cast(DeviationLedger | None, await self.db.scalar(stmt))

    async def get_by_id_for_update(self, ledger_id: uuid.UUID) -> DeviationLedger | None:
        """流转前加行锁，避免同一环节被两人并发通过导致状态跳变。"""
        stmt = (
            select(DeviationLedger)
            .where(
                DeviationLedger.id == ledger_id,
                DeviationLedger.is_deleted.is_(False),
            )
            .with_for_update()
        )
        return cast(DeviationLedger | None, await self.db.scalar(stmt))

    # ── 统计 ──────────────────────────────────────────────────────────

    async def statistics(self) -> LedgerStatisticsRow:
        """一次往返取四卡数值，另两次分组取部门 / 状态分布，并附当日审核次数与最近动态。"""
        active = DeviationLedger.is_deleted.is_(False)
        card_stmt = select(
            func.count().label("total"),
            func.count().filter(DeviationLedger.status.like("pending_%")).label("pending"),
            #: 「已退回」= 存在未处理退回标记（目标环节重新通过后服务端会清空）
            func.count()
            .filter(
                DeviationLedger.returned_step.isnot(None),
                DeviationLedger.status.notin_((LedgerStatus.CLOSED.value, LedgerStatus.CANCELLED.value)),
            )
            .label("pending_returned"),
            func.count().filter(DeviationLedger.status == LedgerStatus.CLOSED.value).label("closed"),
        ).where(active)
        card = (await self.db.execute(card_stmt)).one()

        dept_stmt = (
            select(DeviationLedger.department, func.count().label("cnt"))
            .where(active)
            .group_by(DeviationLedger.department)
            .order_by(func.count().desc(), DeviationLedger.department.asc())
            .limit(20)
        )
        dept_rows = (await self.db.execute(dept_stmt)).all()

        status_stmt = (
            select(DeviationLedger.status, func.count().label("cnt"))
            .where(active)
            .group_by(DeviationLedger.status)
            .order_by(func.count().desc())
        )
        status_rows = (await self.db.execute(status_stmt)).all()

        overdue_stmt = select(DeviationLedger.status, DeviationLedger.status_updated_at).where(
            active, DeviationLedger.status.like("pending_%")
        )
        overdue_rows = (await self.db.execute(overdue_stmt)).all()
        now = datetime.now(UTC)
        overdue = 0
        for status_value, updated_at in overdue_rows:
            threshold = STEP_OVERDUE_DAYS.get(str(status_value))
            if threshold is None or updated_at is None:
                continue
            moment = updated_at if updated_at.tzinfo is not None else updated_at.replace(tzinfo=UTC)
            if (now - moment).total_seconds() // 86400 > threshold:
                overdue += 1

        local_day_start = now.astimezone(_BUSINESS_TZ).replace(hour=0, minute=0, second=0, microsecond=0)
        day_start = local_day_start.astimezone(UTC)
        day_end = (local_day_start + timedelta(days=1)).astimezone(UTC)
        today_review_count = await self._today_review_count(day_start=day_start, day_end=day_end)
        activities = await self._recent_activities(limit=_ACTIVITY_LIMIT)

        return LedgerStatisticsRow(
            total=int(card.total or 0),
            pending=int(card.pending or 0),
            returned=int(card.pending_returned or 0),
            closed=int(card.closed or 0),
            overdue=overdue,
            today_review_count=today_review_count,
            department_distribution=[(str(row.department), int(row.cnt)) for row in dept_rows],
            status_distribution=[(str(row.status), int(row.cnt)) for row in status_rows],
            activities=activities,
        )

    async def _today_review_count(self, *, day_start: datetime, day_end: datetime) -> int:
        """当日审核次数：北京时间当日 review_opinions 中「通过 + 退回」条数（不含重新提交）。"""
        stmt = text(
            """
            SELECT count(*) AS cnt
            FROM quality.deviation_ledger AS l,
                 jsonb_array_elements(l.review_opinions) AS e
            WHERE l.is_deleted = false
              AND e->>'result' IN ('approved', 'rejected')
              AND e->>'create_time' ~ :time_pattern
              AND (e->>'create_time')::timestamptz >= :day_start
              AND (e->>'create_time')::timestamptz < :day_end
            """
        )
        count = await self.db.scalar(
            stmt,
            {
                "time_pattern": _OPINION_TIME_PATTERN,
                "day_start": day_start,
                "day_end": day_end,
            },
        )
        return int(count or 0)

    async def _recent_activities(self, *, limit: int) -> list[LedgerActivityRow]:
        """最近动态：展平 review_opinions 审核动作 + 单据创建（提交偏差），按时间倒序取前 limit 条。"""
        opinion_stmt = text(
            """
            SELECT
                l.id AS ledger_id,
                l.code AS code,
                l.final_code AS final_code,
                l.title AS title,
                l.department AS department,
                e->>'step' AS step,
                e->>'step_label' AS step_label,
                e->>'result' AS result,
                e->>'author_id' AS author_id,
                e->>'author_name' AS author_name,
                e->>'content' AS content,
                (e->>'create_time')::timestamptz AS occurred_at
            FROM quality.deviation_ledger AS l,
                 jsonb_array_elements(l.review_opinions) AS e
            WHERE l.is_deleted = false
              AND e->>'create_time' ~ :time_pattern
            ORDER BY (e->>'create_time')::timestamptz DESC
            LIMIT :limit
            """
        )
        opinion_rows = (
            (await self.db.execute(opinion_stmt, {"time_pattern": _OPINION_TIME_PATTERN, "limit": limit}))
            .mappings()
            .all()
        )

        created_stmt = text(
            """
            SELECT
                id AS ledger_id,
                code AS code,
                final_code AS final_code,
                title AS title,
                department AS department,
                reporter_id AS reporter_id,
                created_at AS occurred_at
            FROM quality.deviation_ledger
            WHERE is_deleted = false
              AND status <> 'draft'
            ORDER BY created_at DESC
            LIMIT :limit
            """
        )
        created_rows = (await self.db.execute(created_stmt, {"limit": limit})).mappings().all()

        activities: list[LedgerActivityRow] = []
        for row in opinion_rows:
            action = activity_action_for(_opt_str(row["result"]), _opt_str(row["step"]))
            ledger_id = row["ledger_id"]
            occurred_at = row["occurred_at"]
            if action is None or not isinstance(ledger_id, uuid.UUID) or not isinstance(occurred_at, datetime):
                continue
            activities.append(
                LedgerActivityRow(
                    ledger_id=ledger_id,
                    code=str(row["code"] or ""),
                    final_code=_opt_str(row["final_code"]),
                    title=str(row["title"] or ""),
                    department=str(row["department"] or ""),
                    action=action,
                    step=_opt_str(row["step"]),
                    step_label=_opt_str(row["step_label"]),
                    actor_id=_parse_uuid(_opt_str(row["author_id"])),
                    actor_name=_opt_str(row["author_name"]),
                    content=_opt_str(row["content"]),
                    occurred_at=_ensure_utc(occurred_at),
                )
            )
        for row in created_rows:
            ledger_id = row["ledger_id"]
            occurred_at = row["occurred_at"]
            if not isinstance(ledger_id, uuid.UUID) or not isinstance(occurred_at, datetime):
                continue
            reporter_id = row["reporter_id"]
            activities.append(
                LedgerActivityRow(
                    ledger_id=ledger_id,
                    code=str(row["code"] or ""),
                    final_code=_opt_str(row["final_code"]),
                    title=str(row["title"] or ""),
                    department=str(row["department"] or ""),
                    action=ACTIVITY_SUBMITTED,
                    step=None,
                    step_label=None,
                    actor_id=reporter_id if isinstance(reporter_id, uuid.UUID) else None,
                    actor_name=None,
                    content=None,
                    occurred_at=_ensure_utc(occurred_at),
                )
            )
        activities.sort(key=lambda item: item.occurred_at, reverse=True)
        return activities[:limit]

    # ── 写入 ──────────────────────────────────────────────────────────

    async def next_daily_code(self, today: date) -> str:
        """生成当日下一个系统编号：PC + YYYYMMDD + 3 位序号。

        用事务级咨询锁串行化当日取号；跨进程并发由 ``uq_deviation_ledger_code``
        唯一索引兜底（service 层捕获并重试）。
        """
        await self.db.execute(select(func.pg_advisory_xact_lock(func.hashtext(_CODE_LOCK_KEY))))
        prefix = f"PC{today:%Y%m%d}"
        max_code = await self.db.scalar(
            select(func.max(DeviationLedger.code)).where(DeviationLedger.code.like(f"{prefix}%"))
        )
        sequence = 1
        if max_code:
            tail = str(max_code)[len(prefix) :]
            if tail.isdigit():
                sequence = int(tail) + 1
        return f"{prefix}{sequence:03d}"

    async def create(self, **fields: Any) -> DeviationLedger:
        item = DeviationLedger(**fields)
        self.db.add(item)
        await self.db.flush()
        return item


class DeviationAttachmentCommentRepository:
    """附件批注仓储（按 ledger_id + file_id 归集）。"""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def list_by_file(
        self,
        ledger_id: uuid.UUID,
        file_id: uuid.UUID,
    ) -> list[DeviationAttachmentComment]:
        """按时间正序返回某附件的批注。"""
        stmt = (
            select(DeviationAttachmentComment)
            .where(
                DeviationAttachmentComment.ledger_id == ledger_id,
                DeviationAttachmentComment.file_id == file_id,
                DeviationAttachmentComment.is_deleted.is_(False),
            )
            .order_by(
                DeviationAttachmentComment.created_at.asc(),
                DeviationAttachmentComment.id.asc(),
            )
        )
        rows = (await self.db.scalars(stmt)).all()
        return list(rows)

    async def get(
        self,
        ledger_id: uuid.UUID,
        file_id: uuid.UUID,
        comment_id: uuid.UUID,
    ) -> DeviationAttachmentComment | None:
        stmt = select(DeviationAttachmentComment).where(
            DeviationAttachmentComment.id == comment_id,
            DeviationAttachmentComment.ledger_id == ledger_id,
            DeviationAttachmentComment.file_id == file_id,
            DeviationAttachmentComment.is_deleted.is_(False),
        )
        return cast(DeviationAttachmentComment | None, await self.db.scalar(stmt))

    async def create(self, **fields: Any) -> DeviationAttachmentComment:
        item = DeviationAttachmentComment(**fields)
        self.db.add(item)
        await self.db.flush()
        return item

    async def summary_by_ledger(
        self,
        ledger_id: uuid.UUID,
    ) -> list[tuple[uuid.UUID, int, int]]:
        """按附件聚合批注数：返回 [(file_id, open_count, total_count)]。"""
        stmt = (
            select(
                DeviationAttachmentComment.file_id,
                func.count().label("total_count"),
                func.count().filter(DeviationAttachmentComment.status == "open").label("open_count"),
            )
            .where(
                DeviationAttachmentComment.ledger_id == ledger_id,
                DeviationAttachmentComment.is_deleted.is_(False),
            )
            .group_by(DeviationAttachmentComment.file_id)
        )
        rows = (await self.db.execute(stmt)).all()
        return [(row.file_id, int(row.open_count or 0), int(row.total_count or 0)) for row in rows]

    async def soft_delete_by_file(
        self,
        ledger_id: uuid.UUID,
        file_id: uuid.UUID,
        *,
        actor_id: uuid.UUID,
    ) -> int:
        """附件被删除时级联软删其全部批注，返回受影响行数。"""
        result = await self.db.execute(
            update(DeviationAttachmentComment)
            .where(
                DeviationAttachmentComment.ledger_id == ledger_id,
                DeviationAttachmentComment.file_id == file_id,
                DeviationAttachmentComment.is_deleted.is_(False),  # noqa: E712
            )
            .values(is_deleted=True, updated_by=actor_id)
        )
        return int(result.rowcount or 0)  # type: ignore[attr-defined]


class DeviationAiAnalysisRepository:
    """AI 分析历史仓储：按台账倒序分页、按版本筛选、两两对比。"""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def create(self, **fields: Any) -> DeviationAiAnalysisRecord:
        item = DeviationAiAnalysisRecord(**fields)
        self.db.add(item)
        await self.db.flush()
        return item

    async def get(self, ledger_id: uuid.UUID, record_id: uuid.UUID) -> DeviationAiAnalysisRecord | None:
        stmt = select(DeviationAiAnalysisRecord).where(
            DeviationAiAnalysisRecord.id == record_id,
            DeviationAiAnalysisRecord.ledger_id == ledger_id,
            DeviationAiAnalysisRecord.is_deleted.is_(False),
        )
        return cast(DeviationAiAnalysisRecord | None, await self.db.scalar(stmt))

    async def list_by_ledger(
        self,
        ledger_id: uuid.UUID,
        *,
        analysis_type: str | None = None,
        document_version: int | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[DeviationAiAnalysisRecord], int]:
        """按时间倒序分页；可按分析类型 / 文档版本切换查看。"""
        conditions = [
            DeviationAiAnalysisRecord.ledger_id == ledger_id,
            DeviationAiAnalysisRecord.is_deleted.is_(False),
        ]
        if analysis_type:
            conditions.append(DeviationAiAnalysisRecord.analysis_type == analysis_type)
        if document_version is not None:
            conditions.append(DeviationAiAnalysisRecord.document_version == document_version)
        total = await self.db.scalar(select(func.count()).select_from(DeviationAiAnalysisRecord).where(*conditions))
        rows = (
            await self.db.scalars(
                select(DeviationAiAnalysisRecord)
                .where(*conditions)
                .order_by(DeviationAiAnalysisRecord.created_at.desc(), DeviationAiAnalysisRecord.id.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        ).all()
        return list(rows), int(total or 0)

    async def versions(self, ledger_id: uuid.UUID) -> list[int]:
        """该台账出现过的文档版本序号（降序，忽略空值）。"""
        stmt = (
            select(DeviationAiAnalysisRecord.document_version)
            .where(
                DeviationAiAnalysisRecord.ledger_id == ledger_id,
                DeviationAiAnalysisRecord.is_deleted.is_(False),
                DeviationAiAnalysisRecord.document_version.isnot(None),
            )
            .distinct()
            .order_by(DeviationAiAnalysisRecord.document_version.desc())
        )
        return [int(value) for value in (await self.db.scalars(stmt)).all() if value is not None]

    async def latest_for_ledger(self, ledger_id: uuid.UUID) -> DeviationAiAnalysisRecord | None:
        stmt = (
            select(DeviationAiAnalysisRecord)
            .where(
                DeviationAiAnalysisRecord.ledger_id == ledger_id,
                DeviationAiAnalysisRecord.is_deleted.is_(False),
            )
            .order_by(DeviationAiAnalysisRecord.created_at.desc())
            .limit(1)
        )
        return cast(DeviationAiAnalysisRecord | None, await self.db.scalar(stmt))
