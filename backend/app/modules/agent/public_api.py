"""Agent 模块对外公开的 Public API。

跨模块需要查询智能体模块存量 LLM 配置引用时统一经此入口，不直接引用内部 ORM。
"""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.agent.models import PptVideoProject
from app.modules.agent.settings_model import AgentModuleSetting
from app.shared.module_settings.schemas import LLMConfigReference
from app.shared.module_settings.service import register_llm_reference_finder

_LEGACY_GLOBAL_CONFIG_KEY = "AGENT_PPT_VIDEO_SCRIPT_AI_CONFIG_ID"
_LEGACY_GLOBAL_MODEL_KEY = "AGENT_PPT_VIDEO_SCRIPT_AI_MODEL"

__all__ = ["find_llm_config_references"]


async def find_llm_config_references(db: AsyncSession, config_id: str) -> list[LLMConfigReference]:
    """查询智能体模块中引用了指定 `config_id` 的全局默认设置与存量 PPT 视频项目。"""
    refs: list[LLMConfigReference] = []

    setting_rows = (
        await db.execute(
            select(AgentModuleSetting.key, AgentModuleSetting.value).where(
                AgentModuleSetting.key.in_([_LEGACY_GLOBAL_CONFIG_KEY, _LEGACY_GLOBAL_MODEL_KEY]),
                AgentModuleSetting.is_deleted.is_(False),
            )
        )
    ).all()
    kv = {str(k): str(v or "").strip() for k, v in setting_rows}
    if kv.get(_LEGACY_GLOBAL_CONFIG_KEY) == config_id:
        refs.append(
            LLMConfigReference(
                module_code="agent",
                module_name="智能体",
                setting_key=_LEGACY_GLOBAL_CONFIG_KEY,
                feature_label="PPT 配音视频全局默认模型",
                model_name=kv.get(_LEGACY_GLOBAL_MODEL_KEY) or None,
            )
        )

    try:
        parsed_uuid = uuid.UUID(config_id)
    except ValueError:
        return refs

    project_rows = (
        await db.execute(
            select(PptVideoProject.id, PptVideoProject.name, PptVideoProject.llm_model_name).where(
                PptVideoProject.llm_config_id == parsed_uuid,
                PptVideoProject.is_deleted.is_(False),
            )
        )
    ).all()
    for project_id, project_name, model_name in project_rows:
        refs.append(
            LLMConfigReference(
                module_code="agent",
                module_name="智能体",
                setting_key=f"ppt_video_project:{project_id}",
                feature_label=f"PPT 配音视频项目「{project_name or project_id}」",
                model_name=(model_name or "").strip() or None,
            )
        )

    return refs


register_llm_reference_finder("agent_ppt_video", find_llm_config_references)
