"""反应安全评估的模型配置解析（需求 #255 决策 32）。

模型**不写死在代码里**：运行时配置 `core.module_settings → research.SA_LLM_CONFIG_ID`
填配置名称或配置 id，导出/解析时按它选择 LLM 配置；留空则用全局默认活跃配置。

为什么不直接在设置里填"模型名"：模型名在 `core.llm_configs` 里和 api_base_url/api_key
绑定在一起，单独覆盖模型名会绕过密钥与地址的校验。填"选哪条配置"才是安全的做法。
"""

from __future__ import annotations

import json
import logging
import uuid

from app.core.llm.config import get_config_by_id, list_system_catalog
from app.core.llm.exceptions import LLMFeatureConfigError
from app.shared.config_reader import get_module_setting

logger = logging.getLogger(__name__)

MODULE = "research"
SETTING_KEY = "SA_LLM_CONFIG_ID"
FEATURE_LABEL = "反应安全评估"


async def resolve_config_id() -> str | None:
    """解析出本次调用要用的 LLM 配置 id；返回 None 表示未显式指定。

    兼容三种填法：
    - JSON ``{"config_id": ..., "model_name": ...}``；
    - 配置 id（UUID）：直接使用；
    - 配置名称：在系统模型目录里按名称精确匹配。
    """
    raw = (await get_module_setting(MODULE, SETTING_KEY, "") or "").strip()
    if not raw:
        return None

    if raw.startswith("{"):
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            parsed = None
        if isinstance(parsed, dict):
            cid = str(parsed.get("config_id") or "").strip()
            if cid:
                return cid

    try:
        uuid.UUID(raw)
    except ValueError:
        pass
    else:
        return raw

    for item in await list_system_catalog("text"):
        if str(item.get("config_name") or "").strip() == raw:
            return str(item.get("id") or "") or None

    logger.warning(
        "sa llm config not found, fallback to catalog default",
        extra={"biz_module": "research", "setting_key": SETTING_KEY},
    )
    return None


async def resolve_llm_choice() -> tuple[str, str]:
    """解析反应安全评估使用的 ``(config_id, model_name)``。

    优先读取 ``research.module_settings`` 中的 ``SA_LLM_CONFIG_ID``（支持 JSON 模型选择、
    配置 UUID 或配置名称）；若未配置则回退至系统文本模型目录中首个可用模型。
    """
    raw = (await get_module_setting(MODULE, SETTING_KEY, "") or "").strip()
    if raw.startswith("{"):
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            parsed = None
        if isinstance(parsed, dict):
            cid = str(parsed.get("config_id") or "").strip()
            mname = str(parsed.get("model_name") or "").strip()
            if cid and mname:
                cfg = await get_config_by_id(cid, "text")
                if cfg is not None and mname in cfg.available_models:
                    return cfg.id, mname

    target_id = await resolve_config_id()
    if target_id:
        cfg = await get_config_by_id(target_id, "text")
        if cfg is not None and cfg.available_models:
            return cfg.id, cfg.available_models[0]

    for item in await list_system_catalog("text"):
        models = item.get("available_models")
        cid = str(item.get("id") or "").strip()
        if cid and isinstance(models, list) and models:
            return cid, str(models[0])

    raise LLMFeatureConfigError.not_configured(FEATURE_LABEL)


__all__ = ["resolve_config_id", "resolve_llm_choice"]
