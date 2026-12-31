"""Unified LLM exception types."""

from typing import Literal

LLMFeatureConfigReason = Literal["not_configured", "unavailable", "vision_not_configured"]


class LLMError(Exception):
    """Base exception for all LLM-related errors."""


class LLMConfigError(LLMError):
    """Raised when server-side LLM configuration/encryption is invalid or missing."""


class LLMFeatureConfigError(LLMConfigError):
    """Business-level error when an AI feature lacks a valid model selection.

    Mapped to HTTP 400 by the global exception handler (never 500).
    Error messages must never tell users to configure `.env` or `LLM_API_KEY`.
    """

    def __init__(
        self,
        message: str,
        *,
        feature_name: str,
        reason: LLMFeatureConfigReason,
    ) -> None:
        self.message = message
        self.feature_name = feature_name
        self.reason: LLMFeatureConfigReason = reason
        super().__init__(message)

    @classmethod
    def not_configured(cls, feature_name: str) -> "LLMFeatureConfigError":
        return cls(
            f"功能「{feature_name}」尚未选择模型，请联系模块负责人前往本模块设置页完成配置。",
            feature_name=feature_name,
            reason="not_configured",
        )

    @classmethod
    def vision_not_configured(cls, feature_name: str) -> "LLMFeatureConfigError":
        return cls(
            f"功能「{feature_name}」视觉模型未配置，请联系模块负责人前往本模块设置页选择视觉模型。",
            feature_name=feature_name,
            reason="vision_not_configured",
        )

    @classmethod
    def unavailable(cls, feature_name: str) -> "LLMFeatureConfigError":
        return cls(
            f"功能「{feature_name}」所选模型已不可用，请联系模块负责人前往本模块设置页重新选择。",
            feature_name=feature_name,
            reason="unavailable",
        )


class LLMProviderError(LLMError):
    """Raised when LLM provider returns an error."""

    def __init__(
        self,
        message: str,
        status_code: int | None = None,
        raw_response: str | None = None,
    ) -> None:
        self.message = message
        self.status_code = status_code
        self.raw_response = raw_response
        super().__init__(message)


class LLMRateLimitError(LLMProviderError):
    """Raised when rate limit is exceeded."""


class LLMOutputError(LLMError):
    """Raised when LLM response cannot be parsed."""

    def __init__(self, message: str, raw_response: str | None = None) -> None:
        self.message = message
        self.raw_response = raw_response
        super().__init__(message)

    def __str__(self) -> str:
        if self.raw_response:
            return f"{self.message} (raw: {self.raw_response[:200]})"
        return self.message
