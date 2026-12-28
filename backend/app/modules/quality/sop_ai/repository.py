"""SOP AI 模块数据访问层

提供数据库操作的封装，包括配置、校验记录和问题明细的数据访问。
"""

import logging
from datetime import datetime
from typing import Any

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.quality.settings_model import QualityModuleSetting
from app.modules.quality.sop_ai.models import (
    CheckStatus,
    HandleStatus,
    SopAiCheckMain,
    SopAiCheckProblem,
    SopAiConfig,
)

logger = logging.getLogger(__name__)

_SOP_AI_PREFIX = "SOP_AI_"
_LLM_CHOICE_KEY = "SOP_AI_CONFIG"


def _to_sop_ai_config(row: QualityModuleSetting) -> SopAiConfig:
    return SopAiConfig(
        id=str(row.id),
        config_key=row.key.removeprefix(_SOP_AI_PREFIX),
        config_value=row.value,
        description=row.description,
        operator=None,
        is_deleted=row.is_deleted,
        is_enabled=True,
        sort_order=0,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def _storage_key(config_key: str) -> str:
    return config_key if config_key.startswith(_SOP_AI_PREFIX) else f"{_SOP_AI_PREFIX}{config_key}"


class SopAiConfigRepository:
    """配置数据访问层（底层存储于 `quality.module_settings`，前缀 `SOP_AI_`）。"""

    def __init__(self, session: AsyncSession):
        self.session = session

    async def get_by_key(self, config_key: str) -> SopAiConfig | None:
        """根据键获取配置"""
        result = await self.session.execute(
            select(QualityModuleSetting).where(
                QualityModuleSetting.key == _storage_key(config_key),
                QualityModuleSetting.is_deleted.is_(False),
            )
        )
        row = result.scalars().first()
        return _to_sop_ai_config(row) if row is not None else None

    async def get_all(self) -> list[SopAiConfig]:
        """获取所有 SOP AI 参数配置"""
        result = await self.session.execute(
            select(QualityModuleSetting)
            .where(
                QualityModuleSetting.key.like(f"{_SOP_AI_PREFIX}%"),
                QualityModuleSetting.key != _LLM_CHOICE_KEY,
                QualityModuleSetting.is_deleted.is_(False),
            )
            .order_by(QualityModuleSetting.created_at.desc())
        )
        return [_to_sop_ai_config(r) for r in result.scalars().all()]

    async def create(
        self,
        config_key: str,
        config_value: str,
        description: str | None = None,
        operator: str | None = None,
    ) -> SopAiConfig:
        """创建配置"""
        row = QualityModuleSetting(
            key=_storage_key(config_key),
            value=config_value,
            value_type="string",
            label=f"SOP AI · {config_key}",
            group_name="SOP AI 参数",
            description=description,
        )
        self.session.add(row)
        await self.session.flush()
        await self.session.refresh(row)
        return _to_sop_ai_config(row)

    async def update(
        self,
        config_key: str,
        config_value: str,
        description: str | None = None,
        operator: str | None = None,
    ) -> SopAiConfig | None:
        """更新配置"""
        result = await self.session.execute(
            select(QualityModuleSetting).where(
                QualityModuleSetting.key == _storage_key(config_key),
                QualityModuleSetting.is_deleted.is_(False),
            )
        )
        row = result.scalars().first()
        if row is None:
            return None
        row.value = config_value
        if description is not None:
            row.description = description
        await self.session.flush()
        await self.session.refresh(row)
        return _to_sop_ai_config(row)

    async def upsert(
        self,
        config_key: str,
        config_value: str,
        description: str | None = None,
        operator: str | None = None,
    ) -> SopAiConfig:
        """创建或更新配置"""
        existing = await self.update(config_key, config_value, description, operator)
        if existing is not None:
            return existing
        return await self.create(config_key, config_value, description, operator)


class SopAiCheckMainRepository:
    """校验主表数据访问层"""

    def __init__(self, session: AsyncSession):
        self.session = session

    async def get_by_id(self, id: str) -> SopAiCheckMain | None:
        """根据ID获取记录"""
        result = await self.session.execute(select(SopAiCheckMain).where(SopAiCheckMain.id == id))
        return result.scalars().first()

    async def get_by_file_code(self, file_code: str) -> SopAiCheckMain | None:
        """根据文件编号获取记录"""
        result = await self.session.execute(select(SopAiCheckMain).where(SopAiCheckMain.file_code == file_code))
        return result.scalars().first()

    async def list(
        self,
        status: str | None = None,
        file_code: str | None = None,
        start_date: datetime | None = None,
        end_date: datetime | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[SopAiCheckMain], int]:
        """查询列表"""
        conditions = []

        if status:
            conditions.append(SopAiCheckMain.status == status)
        if file_code:
            conditions.append(SopAiCheckMain.file_code.like(f"%{file_code}%"))
        if start_date:
            conditions.append(SopAiCheckMain.created_at >= start_date)
        if end_date:
            conditions.append(SopAiCheckMain.created_at <= end_date)

        where_clause = and_(*conditions) if conditions else True

        # 查询语句
        query = (
            select(SopAiCheckMain)
            .where(where_clause)
            .order_by(SopAiCheckMain.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )

        # 统计语句
        count_query = select(func.count()).select_from(SopAiCheckMain).where(where_clause)

        result = await self.session.execute(query)
        total_result = await self.session.execute(count_query)

        items = list(result.scalars().all())
        total = total_result.scalar() or 0

        return items, total

    async def create(
        self,
        file_code: str | None = None,
        file_name: str | None = None,
        file_type: str | None = None,
        check_type: str | None = None,
        operator: str | None = None,
    ) -> SopAiCheckMain:
        """创建记录"""
        record = SopAiCheckMain(
            file_code=file_code,
            file_name=file_name,
            file_type=file_type,
            check_type=check_type,
            status=CheckStatus.PENDING,
            operator=operator,
        )
        self.session.add(record)
        await self.session.flush()
        return record

    async def update_status(
        self,
        id: str,
        status: CheckStatus,
        result_summary: str | None = None,
    ) -> SopAiCheckMain | None:
        """更新状态"""
        record = await self.get_by_id(id)
        if record:
            record.status = status
            if result_summary is not None:
                record.result_summary = result_summary
            record.updated_at = datetime.now()
            await self.session.flush()
        return record

    async def update_result(
        self,
        id: str,
        result_summary: str | None = None,
        total_problems: int = 0,
        risk_high: int = 0,
        risk_medium: int = 0,
        risk_low: int = 0,
    ) -> SopAiCheckMain | None:
        """更新结果汇总"""
        record = await self.get_by_id(id)
        if record:
            if result_summary is not None:
                record.result_summary = result_summary
            record.total_problems = total_problems
            record.risk_high = risk_high
            record.risk_medium = risk_medium
            record.risk_low = risk_low
            record.updated_at = datetime.now()
            await self.session.flush()
        return record


class SopAiCheckProblemRepository:
    """问题明细数据访问层"""

    def __init__(self, session: AsyncSession):
        self.session = session

    async def get_by_id(self, id: str) -> SopAiCheckProblem | None:
        """根据ID获取问题"""
        result = await self.session.execute(select(SopAiCheckProblem).where(SopAiCheckProblem.id == id))
        return result.scalars().first()

    async def get_by_main_id(self, main_id: str) -> list[SopAiCheckProblem]:
        """根据主记录ID获取问题列表"""
        result = await self.session.execute(
            select(SopAiCheckProblem)
            .where(SopAiCheckProblem.main_id == main_id)
            .order_by(
                # 高风险优先
                SopAiCheckProblem.risk_level.desc(),
                SopAiCheckProblem.created_at.desc(),
            )
        )
        return list(result.scalars().all())

    async def create(
        self,
        main_id: str,
        problem_type: str | None = None,
        risk_level: str | None = None,
        location: str | None = None,
        description: str | None = None,
        source_file: str | None = None,
        suggestion: str | None = None,
        operator: str | None = None,
    ) -> SopAiCheckProblem:
        """创建问题记录"""
        problem = SopAiCheckProblem(
            main_id=main_id,
            problem_type=problem_type,
            risk_level=risk_level,
            location=location,
            description=description,
            source_file=source_file,
            suggestion=suggestion,
            handle_status=HandleStatus.PENDING,
            operator=operator,
        )
        self.session.add(problem)
        await self.session.flush()
        return problem

    async def create_batch(
        self,
        problems_data: list[dict[str, Any]],
    ) -> list[SopAiCheckProblem]:
        """批量创建问题"""
        problems = []
        for data in problems_data:
            problem = SopAiCheckProblem(
                main_id=data["main_id"],
                problem_type=data.get("problem_type"),
                risk_level=data.get("risk_level"),
                location=data.get("location"),
                description=data.get("description"),
                source_file=data.get("source_file"),
                suggestion=data.get("suggestion"),
                handle_status=HandleStatus.PENDING,
                operator=data.get("operator"),
            )
            self.session.add(problem)
            problems.append(problem)

        await self.session.flush()
        return problems

    async def update_handle_status(
        self,
        id: str,
        handle_status: HandleStatus,
        ignore_reason: str | None = None,
        operator: str | None = None,
    ) -> SopAiCheckProblem | None:
        """更新处理状态"""
        problem = await self.get_by_id(id)
        if problem:
            problem.handle_status = handle_status
            if ignore_reason is not None:
                problem.ignore_reason = ignore_reason
            if operator is not None:
                problem.operator = operator
            problem.updated_at = datetime.now()
            await self.session.flush()
        return problem

    async def count_by_main_id(self, main_id: str) -> dict[str, Any]:
        """统计问题数量"""
        result = await self.session.execute(
            select(
                func.count().label("total"),
                func.sum(func.case((SopAiCheckProblem.risk_level == "high", 1), else_=0)).label("high"),
                func.sum(func.case((SopAiCheckProblem.risk_level == "medium", 1), else_=0)).label("medium"),
                func.sum(func.case((SopAiCheckProblem.risk_level == "low", 1), else_=0)).label("low"),
            ).where(SopAiCheckProblem.main_id == main_id)
        )
        row = result.first()
        return {
            "total": row.total or 0,
            "high": row.high or 0,
            "medium": row.medium or 0,
            "low": row.low or 0,
        }
