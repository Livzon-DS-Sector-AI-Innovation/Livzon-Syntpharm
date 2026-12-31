"""AI 客户端 — 使用 core.llm 统一客户端与设备模块显式模型选择。"""

from app.core.llm import LLMProviderError, llm_client
from app.shared.module_settings import resolve_feature_llm


class AIAnalysisError(Exception):
    """AI 分析异常。"""

    def __init__(self, message: str, raw_response: str | None = None):
        self.message = message
        self.raw_response = raw_response
        super().__init__(message)

    def __str__(self) -> str:
        if self.raw_response:
            return f"{self.message} (raw: {self.raw_response[:200]})"
        return self.message


async def analyze_image(
    image_base64: str,
    image_mime_type: str,
    system_prompt: str,
    user_prompt: str,
) -> str:
    """发送多模态请求，返回 AI 响应文本。"""
    combined_prompt = f"{system_prompt}\n\n{user_prompt}"
    choice = await resolve_feature_llm(
        "equipment",
        "INSPECTION_VISION_AI_CONFIG",
        feature_label="设备巡检图片识别",
        expected_type="vision",
    )

    try:
        return await llm_client.chat_vision(
            text_prompt=combined_prompt,
            image_urls=[f"data:{image_mime_type};base64,{image_base64}"],
            config_id=choice.config_id,
            model_name=choice.model_name,
            feature_name=choice.feature_name,
        )
    except LLMProviderError as exc:
        raise AIAnalysisError(f"AI API 返回错误 (HTTP {exc.status_code}): {exc.raw_response or ''}") from exc


async def parse_correction(
    system_prompt: str,
    user_prompt: str,
) -> str:
    """发送纯文本修正请求，返回 AI 响应文本。"""
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]
    choice = await resolve_feature_llm(
        "equipment",
        "INSPECTION_TEXT_AI_CONFIG",
        feature_label="设备巡检文本分析",
        expected_type="text",
    )

    try:
        return await llm_client.chat(
            messages=messages,
            config_id=choice.config_id,
            model_name=choice.model_name,
            response_format="json_object",
            feature_name=choice.feature_name,
        )
    except LLMProviderError as exc:
        raise AIAnalysisError(f"AI API 返回错误 (HTTP {exc.status_code}): {exc.raw_response or ''}") from exc
