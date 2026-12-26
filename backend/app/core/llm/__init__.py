"""Centralized LLM service for all modules.

Usage:
    from app.core.llm import llm_client
    from app.shared.module_settings import resolve_feature_llm

    choice = await resolve_feature_llm(db, "safety", "PPT_GEN_AI_CONFIG", feature_label="安全培训 PPT 生成")
    parsed = await llm_client.chat_json(
        messages,
        config_id=choice.config_id,
        model_name=choice.model_name,
        feature_name=choice.feature_name,
    )
"""

from .client import LLMClient, extract_provider_models, llm_client
from .config import (
    LLMConfigData,
    LLMConfigModel,
    get_config_by_id,
    list_system_catalog,
    list_visible_configs,
    parse_available_models,
)
from .encryption import decrypt_api_key, encrypt_api_key, mask_api_key
from .exceptions import (
    LLMConfigError,
    LLMError,
    LLMFeatureConfigError,
    LLMOutputError,
    LLMProviderError,
    LLMRateLimitError,
)
from .providers import PROVIDERS, ProviderConfig, ProviderType, get_provider_config

__all__ = [
    # Client
    "LLMClient",
    "llm_client",
    "extract_provider_models",
    # Config
    "LLMConfigData",
    "LLMConfigModel",
    "get_config_by_id",
    "list_system_catalog",
    "list_visible_configs",
    "parse_available_models",
    # Exceptions
    "LLMError",
    "LLMConfigError",
    "LLMFeatureConfigError",
    "LLMProviderError",
    "LLMRateLimitError",
    "LLMOutputError",
    # Encryption
    "encrypt_api_key",
    "decrypt_api_key",
    "mask_api_key",
    # Providers
    "ProviderConfig",
    "ProviderType",
    "PROVIDERS",
    "get_provider_config",
]
