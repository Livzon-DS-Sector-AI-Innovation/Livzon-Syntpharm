"""反应安全评估的模型配置解析（需求 #255 决策 32）。

模型**不写死在代码里**：运行时配置 `core.module_settings → research.SA_LLM_CONFIG_ID`
填配置名称或配置 id，导出/解析时按它选择 LLM 配置；留空则用全局默认活跃配置。

为什么不直接在设置里填"模型名"：模型名在 `core.llm_configs` 里和 api_base_url/api_key
绑定在一起，单独覆盖模型名会绕过密钥与地址的校验。填"选哪条配置"才是安全的做法。
"""

from __future__ import annotations

import logging
import uuid

from app.core.llm.config import list_visible_configs
from app.shared.config_reader import get_module_setting

logger = logging.getLogger(__name__)

MODULE = "research"
SETTING_KEY = "SA_LLM_CONFIG_ID"


async def resolve_config_id() -> str | None:
    """解析出本次调用要用的 LLM 配置 id；返回 None 表示用全局默认。

    兼容两种填法：
    - 配置 id（UUID）：直接使用；
    - 配置名称：在可见的系统预置配置里按名称精确匹配。

    配置写错（名称不存在）时不阻断业务：记 WARNING 并回退全局默认，
    避免因为一个配置项填错就让整条评估链路不可用。
    """
    raw = (await get_module_setting(MODULE, SETTING_KEY, "") or "").strip()
    if not raw:
        return None

    try:
        uuid.UUID(raw)
    except ValueError:
        pass
    else:
        return raw

    for item in await list_visible_configs("text", None):
        if (item.config_name or "").strip() == raw:
            return item.id

    logger.warning(
        "sa llm config not found, fallback to global default",
        extra={"biz_module": "research", "setting_key": SETTING_KEY},
    )
    return None


__all__ = ["resolve_config_id"]
