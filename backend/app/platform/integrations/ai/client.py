"""业务侧 AI 适配层。

薄适配层：所有请求转给全局单例 `llm_client`，并按功能组从模块设置表解析显式
`(config_id, model_name)`，不再支持按调用覆盖 `temperature` 或无配置默认回退。
"""

from __future__ import annotations

from typing import Any

from app.core.llm import llm_client
from app.core.llm.exceptions import LLMOutputError
from app.shared.module_settings import resolve_feature_llm


class AIOutputError(Exception):
    """Raised when AI response cannot be parsed into expected structure."""

    def __init__(self, message: str, raw_response: str | None = None):
        self.message = message
        self.raw_response = raw_response
        super().__init__(message)

    def __str__(self) -> str:
        if self.raw_response:
            return f"{self.message} (raw: {self.raw_response[:200]})"
        return self.message


class AIService:
    """全局 `llm_client` 的业务侧适配器（绑定功能组设置键或显式传 config_id/model_name）。"""

    def __init__(
        self,
        *,
        module_code: str = "",
        text_setting_key: str = "",
        vision_setting_key: str = "",
        feature_label: str = "AI 功能",
    ) -> None:
        self.module_code = module_code
        self.text_setting_key = text_setting_key
        self.vision_setting_key = vision_setting_key
        self.feature_label = feature_label

    async def close(self) -> None:
        """兼容历史 `finally: await ai.close()` 调用（底层为全局单例，不做关闭）。"""
        return None

    async def _resolve_text(
        self,
        config_id: str | None = None,
        model_name: str | None = None,
    ) -> tuple[str, str, str]:
        if config_id and model_name:
            return config_id, model_name, self.feature_label
        choice = await resolve_feature_llm(
            self.module_code,
            self.text_setting_key,
            feature_label=self.feature_label,
            expected_type="text",
        )
        return choice.config_id, choice.model_name, choice.feature_name

    async def _resolve_vision(
        self,
        config_id: str | None = None,
        model_name: str | None = None,
    ) -> tuple[str, str, str]:
        if config_id and model_name:
            return config_id, model_name, self.feature_label
        choice = await resolve_feature_llm(
            self.module_code,
            self.vision_setting_key,
            feature_label=self.feature_label,
            expected_type="vision",
        )
        return choice.config_id, choice.model_name, choice.feature_name

    async def chat(
        self,
        messages: list[dict[str, Any]],
        response_format: str | None = "json_object",
        max_tokens: int = 16384,
        *,
        config_id: str | None = None,
        model_name: str | None = None,
    ) -> str:
        """发送对话请求，返回文本响应。"""
        cid, model, label = await self._resolve_text(config_id, model_name)
        fmt = None if response_format == "text" else response_format
        return await llm_client.chat(
            messages,
            config_id=cid,
            model_name=model,
            response_format=fmt,
            max_tokens=max_tokens,
            feature_name=label,
        )

    async def chat_parsed(
        self,
        messages: list[dict[str, Any]],
        expected_keys: list[str],
        *,
        config_id: str | None = None,
        model_name: str | None = None,
    ) -> dict[str, Any]:
        """对话 + 解析 JSON，并校验必需字段。"""
        cid, model, label = await self._resolve_text(config_id, model_name)
        try:
            return await llm_client.chat_json(
                messages,
                config_id=cid,
                model_name=model,
                expected_keys=expected_keys,
                feature_name=label,
            )
        except LLMOutputError as exc:
            raise AIOutputError(str(exc)) from exc

    async def chat_vision(
        self,
        text_prompt: str,
        image_urls: list[str],
        max_tokens: int = 16384,
        *,
        config_id: str | None = None,
        model_name: str | None = None,
    ) -> str:
        """发送多模态（视觉）对话请求，返回文本响应。"""
        cid, model, label = await self._resolve_vision(config_id, model_name)
        return await llm_client.chat_vision(
            text_prompt,
            image_urls,
            config_id=cid,
            model_name=model,
            max_tokens=max_tokens,
            feature_name=label,
        )

    async def chat_vision_parsed(
        self,
        text_prompt: str,
        image_urls: list[str],
        expected_keys: list[str],
        *,
        config_id: str | None = None,
        model_name: str | None = None,
    ) -> dict[str, Any]:
        """视觉对话 + 解析 JSON，并校验必需字段。"""
        cid, model, label = await self._resolve_vision(config_id, model_name)
        try:
            return await llm_client.chat_vision_json(
                text_prompt,
                image_urls,
                config_id=cid,
                model_name=model,
                expected_keys=expected_keys,
                feature_name=label,
            )
        except LLMOutputError as exc:
            raise AIOutputError(str(exc)) from exc


__all__ = ["AIOutputError", "AIService"]
