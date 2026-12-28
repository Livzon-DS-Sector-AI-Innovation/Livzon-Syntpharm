"""Safety AI 模型工厂."""

import logging
import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.safety.repository import SafetyRepository
from app.platform.integrations.ai.client import AIService

logger = logging.getLogger(__name__)

# ═══════════════════════════════════════════════════════════
# AI 模型配置（按功能组从 safety.module_settings 解析）
# ═══════════════════════════════════════════════════════════


async def create_ai_service(
    config_type: str = "text",
    *,
    text_setting_key: str = "HAZARD_TEXT_AI_CONFIG",
    vision_setting_key: str = "HAZARD_VISION_AI_CONFIG",
    feature_label: str = "隐患识别与整改复核",
) -> AIService:
    """创建绑定安全模块功能设置键的 AI 服务适配器。"""
    logger.debug("创建安全模块 AIService (config_type=%s, feature=%s)", config_type, feature_label)
    return AIService(
        module_code="safety",
        text_setting_key=text_setting_key,
        vision_setting_key=vision_setting_key,
        feature_label=feature_label,
    )


class ConfigService:
    """AI workflow config CRUD service."""

    def __init__(self, session: AsyncSession):
        self.repo = SafetyRepository(session)
        self.session = session

    async def get_ai_workflow_configs(
        self,
        skip: int = 0,
        limit: int = 100,
        module_code: str | None = None,
        is_enabled: bool | None = None,
    ) -> tuple[list[Any], int]:
        return await self.repo.get_ai_workflow_configs(skip, limit, module_code, is_enabled)  # type: ignore[attr-defined,no-any-return]

    async def get_ai_workflow_config(self, config_id: uuid.UUID) -> Any:
        return await self.repo.get_ai_workflow_config_by_id(config_id)  # type: ignore[attr-defined]

    async def create_ai_workflow_config(self, data: Any) -> Any:
        task_data = data.model_dump() if hasattr(data, "model_dump") else data
        return await self.repo.create_ai_workflow_config(task_data)  # type: ignore[attr-defined]

    async def update_ai_workflow_config(self, config_id: uuid.UUID, data: Any) -> Any:
        update_data = data.model_dump(exclude_unset=True) if hasattr(data, "model_dump") else data
        return await self.repo.update_ai_workflow_config(config_id, update_data)  # type: ignore[attr-defined]

    async def delete_ai_workflow_config(self, config_id: uuid.UUID) -> bool:
        return await self.repo.delete_ai_workflow_config(config_id)  # type: ignore[attr-defined,no-any-return]
