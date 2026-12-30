"""反应安全评估的模型选择解析（需求 #255 决策 32；对齐 ADR 0011 显式功能选型）。

模型**不写死在代码里**，也不使用全局默认配置：模块负责人在本模块设置页的
「反应安全评估模型」项（`research.SA_AI_CONFIG`，llm_choice）显式选择配置与模型；
未配置或所选配置不可用时，由 `resolve_feature_llm` 抛出明确的业务错误。
"""

from __future__ import annotations

from app.shared.module_settings import ResolvedLLMChoice, resolve_feature_llm

MODULE = "research"
SETTING_KEY = "SA_AI_CONFIG"
FEATURE_LABEL = "反应安全评估"


async def resolve_llm() -> ResolvedLLMChoice:
    """解析反应安全评估使用的 LLM 配置与模型。"""
    return await resolve_feature_llm(
        MODULE,
        SETTING_KEY,
        feature_label=FEATURE_LABEL,
        expected_type="text",
    )


__all__ = ["resolve_llm"]
