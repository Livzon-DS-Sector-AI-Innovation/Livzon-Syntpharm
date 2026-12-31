"""Unified LLM client interface — explicit config_id + model_name required."""

import asyncio
import json
from collections.abc import AsyncIterator
from typing import Any

import httpx

from .config import LLMConfigData, get_config_by_id
from .exceptions import (
    LLMFeatureConfigError,
    LLMOutputError,
    LLMProviderError,
    LLMRateLimitError,
)

_MAX_MODEL_NAME_CHARS = 128
_PROBE_TIMEOUT_SECONDS = 10.0


def extract_provider_models(payload: object) -> list[str]:
    """从供应商 OpenAI 兼容 `/models` 响应中提取去重排序的模型名列表。"""
    raw_items: list[object] = []
    if isinstance(payload, dict):
        for key in ("data", "models"):
            value = payload.get(key)
            if isinstance(value, list):
                raw_items = value
                break
    elif isinstance(payload, list):
        raw_items = payload

    seen: set[str] = set()
    models: list[str] = []
    for item in raw_items:
        name: object = None
        if isinstance(item, str):
            name = item
        elif isinstance(item, dict):
            name = item.get("id") or item.get("name") or item.get("model")
        if isinstance(name, str):
            cleaned = name.strip()[:_MAX_MODEL_NAME_CHARS]
            if cleaned and cleaned not in seen:
                seen.add(cleaned)
                models.append(cleaned)
    return sorted(models)


class LLMClient:
    """Unified LLM client for all modules.

    All calls must explicitly provide `config_id` and `model_name` resolved from
    the calling feature's module settings (`{FEATURE}_AI_CONFIG`). There is no
    default active config, no `.env` fallback, and no per-call temperature override.
    """

    async def _get_client_and_config(
        self,
        *,
        config_type: str,
        config_id: str | None,
        model_name: str | None,
        config_override: LLMConfigData | None = None,
        feature_name: str | None = None,
    ) -> tuple[httpx.AsyncClient, LLMConfigData, str]:
        label = (feature_name or "AI 功能").strip()
        cid = (config_id or "").strip()
        model = (model_name or "").strip()

        if (not cid and config_override is None) or not model:
            if config_type == "vision":
                raise LLMFeatureConfigError.vision_not_configured(label)
            raise LLMFeatureConfigError.not_configured(label)

        config = config_override if config_override is not None else await get_config_by_id(cid, config_type)
        if config is None or model not in config.available_models:
            raise LLMFeatureConfigError.unavailable(label)

        client = httpx.AsyncClient(
            base_url=config.api_base_url.rstrip("/"),
            headers={
                "Authorization": f"Bearer {config.api_key}",
                "Content-Type": "application/json",
            },
            timeout=config.timeout_seconds,
        )
        return client, config, model

    async def chat(
        self,
        messages: list[dict[str, Any]],
        *,
        config_id: str,
        model_name: str,
        response_format: str | None = "json_object",
        max_tokens: int = 16384,
        config_type: str = "text",
        config_override: LLMConfigData | None = None,
        feature_name: str | None = None,
    ) -> str:
        """Send a chat completion request using an explicit (config_id, model_name)."""
        client, config, model = await self._get_client_and_config(
            config_type=config_type,
            config_id=config_id,
            model_name=model_name,
            config_override=config_override,
            feature_name=feature_name,
        )

        try:
            msgs = [dict(m) for m in messages]
            if response_format == "json_object" and msgs:
                last = msgs[-1]
                if isinstance(last.get("content"), str) and "json" not in last["content"].lower():
                    last["content"] = last["content"] + "\n\n请以 JSON 格式返回结果。"

            body: dict[str, Any] = {
                "model": model,
                "messages": msgs,
                "temperature": config.temperature,
                "max_tokens": max_tokens,
            }
            if response_format:
                body["response_format"] = {"type": response_format}

            last_error: Exception | None = None
            for attempt in range(4):
                try:
                    resp = await client.post("/chat/completions", json=body)

                    if resp.status_code == 429:
                        raise LLMRateLimitError("Rate limit exceeded", status_code=429)

                    if resp.is_error:
                        error_text = resp.text[:500]
                        raise LLMProviderError(
                            f"LLM API error: {resp.status_code} - {error_text}",
                            status_code=resp.status_code,
                            raw_response=error_text,
                        )

                    data = resp.json()
                    return data["choices"][0]["message"]["content"]  # type: ignore[no-any-return]

                except (LLMRateLimitError, httpx.ConnectError, httpx.ReadTimeout, httpx.WriteTimeout) as exc:
                    last_error = exc
                    if attempt < 3:
                        await asyncio.sleep(2**attempt)
                        continue
                    raise

            if last_error:
                raise last_error
            raise LLMProviderError("LLM request failed after 4 attempts")

        finally:
            await client.aclose()

    async def chat_json(
        self,
        messages: list[dict[str, Any]],
        *,
        config_id: str,
        model_name: str,
        expected_keys: list[str] | None = None,
        max_tokens: int = 16384,
        config_type: str = "text",
        config_override: LLMConfigData | None = None,
        feature_name: str | None = None,
    ) -> dict[str, Any]:
        """Chat + parse JSON response."""
        raw = await self.chat(
            messages,
            config_id=config_id,
            model_name=model_name,
            response_format="json_object",
            max_tokens=max_tokens,
            config_type=config_type,
            config_override=config_override,
            feature_name=feature_name,
        )

        cleaned = raw.strip()
        if cleaned.startswith("```"):
            lines = cleaned.split("\n")
            for i, line in enumerate(lines):
                if not line.strip().startswith("```"):
                    cleaned = "\n".join(lines[i:])
                    break
            if cleaned.endswith("```"):
                cleaned = cleaned[:-3].strip()

        try:
            parsed = json.loads(cleaned)
        except json.JSONDecodeError as exc:
            raise LLMOutputError("LLM response is not valid JSON", raw) from exc

        if isinstance(parsed, list):
            if len(parsed) == 0:
                raise LLMOutputError("LLM returned empty list", raw)
            if isinstance(parsed[0], dict):
                merged: dict[str, Any] = {}
                for item in parsed:
                    for k, v in item.items():
                        if k in merged and isinstance(v, str):
                            merged[k] = merged[k] + "；" + v
                        else:
                            merged[k] = v
                parsed = merged
            else:
                parsed = {"_raw": raw}

        for k, v in parsed.items():
            if isinstance(v, str) and v.lower() in ("true", "false"):
                parsed[k] = v.lower() == "true"

        if expected_keys:
            missing = [k for k in expected_keys if k not in parsed]
            if missing:
                raise LLMOutputError(f"LLM response missing keys: {missing}", raw)

        return parsed  # type: ignore[no-any-return]

    async def chat_vision(
        self,
        text_prompt: str,
        image_urls: list[str],
        *,
        config_id: str,
        model_name: str,
        max_tokens: int = 16384,
        config_override: LLMConfigData | None = None,
        feature_name: str | None = None,
    ) -> str:
        """Send a multimodal chat request with images using an explicit vision config + model."""
        client, config, model = await self._get_client_and_config(
            config_type="vision",
            config_id=config_id,
            model_name=model_name,
            config_override=config_override,
            feature_name=feature_name,
        )

        try:
            content_parts: list[dict[str, Any]] = [{"type": "text", "text": text_prompt}]
            for url in image_urls:
                content_parts.append({"type": "image_url", "image_url": {"url": url}})

            body: dict[str, Any] = {
                "model": model,
                "messages": [{"role": "user", "content": content_parts}],
                "temperature": config.temperature,
                "max_tokens": max_tokens,
            }

            resp = await client.post("/chat/completions", json=body)

            if resp.status_code == 429:
                raise LLMRateLimitError("Rate limit exceeded", status_code=429)

            if resp.is_error:
                error_text = resp.text[:500]
                raise LLMProviderError(
                    f"Vision API error: {resp.status_code} - {error_text}",
                    status_code=resp.status_code,
                    raw_response=error_text,
                )

            data = resp.json()
            return data["choices"][0]["message"]["content"]  # type: ignore[no-any-return]

        finally:
            await client.aclose()

    async def chat_vision_json(
        self,
        text_prompt: str,
        image_urls: list[str],
        *,
        config_id: str,
        model_name: str,
        expected_keys: list[str] | None = None,
        max_tokens: int = 16384,
        config_override: LLMConfigData | None = None,
        feature_name: str | None = None,
    ) -> dict[str, Any]:
        """Vision chat + parse JSON response."""
        raw = await self.chat_vision(
            text_prompt,
            image_urls,
            config_id=config_id,
            model_name=model_name,
            max_tokens=max_tokens,
            config_override=config_override,
            feature_name=feature_name,
        )

        cleaned = raw.strip()
        if cleaned.startswith("```"):
            lines = cleaned.split("\n")
            for i, line in enumerate(lines):
                if not line.strip().startswith("```"):
                    cleaned = "\n".join(lines[i:])
                    break
            if cleaned.endswith("```"):
                cleaned = cleaned[:-3].strip()

        try:
            parsed = json.loads(cleaned)
        except json.JSONDecodeError as exc:
            raise LLMOutputError("Vision LLM response is not valid JSON", raw) from exc

        for k, v in parsed.items():
            if isinstance(v, str) and v.lower() in ("true", "false"):
                parsed[k] = v.lower() == "true"

        if expected_keys:
            missing = [k for k in expected_keys if k not in parsed]
            if missing:
                raise LLMOutputError(f"Vision LLM response missing keys: {missing}", raw)

        return parsed  # type: ignore[no-any-return]

    async def stream_chat(
        self,
        messages: list[dict[str, Any]],
        *,
        config_id: str,
        model_name: str,
        max_tokens: int = 4096,
        config_override: LLMConfigData | None = None,
        feature_name: str | None = None,
    ) -> AsyncIterator[dict[str, str]]:
        """Stream chat completion tokens using an explicit (config_id, model_name)."""
        client, config, model = await self._get_client_and_config(
            config_type="text",
            config_id=config_id,
            model_name=model_name,
            config_override=config_override,
            feature_name=feature_name,
        )

        body: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "temperature": config.temperature,
            "max_tokens": max_tokens,
            "stream": True,
        }

        try:
            async with client.stream("POST", "/chat/completions", json=body) as resp:
                if resp.status_code == 429:
                    raise LLMRateLimitError("Rate limit exceeded", status_code=429)

                if resp.is_error:
                    error_text = await resp.aread()
                    raise LLMProviderError(
                        f"Stream API error: {resp.status_code} - {error_text.decode()[:500]}",
                        status_code=resp.status_code,
                    )

                async for line in resp.aiter_lines():
                    if not line or not line.startswith("data: "):
                        continue

                    data = line[6:]
                    if data == "[DONE]":
                        break

                    try:
                        chunk = json.loads(data)
                        if not chunk.get("choices"):
                            continue

                        delta = chunk["choices"][0].get("delta", {})
                        reasoning = delta.get("reasoning_content")
                        content = delta.get("content")

                        if reasoning:
                            yield {"type": "reasoning", "text": reasoning}
                        if content:
                            yield {"type": "content", "text": content}
                    except json.JSONDecodeError:
                        continue
        finally:
            await client.aclose()

    async def probe_models(
        self,
        api_base_url: str,
        api_key: str,
        *,
        timeout_seconds: float = _PROBE_TIMEOUT_SECONDS,
    ) -> list[str]:
        """Probe available models from a saved provider config via GET /models."""
        base = api_base_url.strip().rstrip("/")
        if base.endswith("/chat/completions"):
            base = base[: -len("/chat/completions")]
        url = base if base.endswith("/models") else f"{base}/models"

        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            try:
                resp = await client.get(
                    url,
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                    },
                )
            except httpx.TimeoutException as exc:
                raise LLMProviderError(f"探测模型超时（超过 {timeout_seconds:.0f} 秒），请检查接口地址或网络") from exc
            except httpx.HTTPError as exc:
                raise LLMProviderError(f"探测模型网络失败：{exc.__class__.__name__}") from exc

        if resp.status_code in (401, 403):
            raise LLMProviderError("供应商鉴权失败，请检查已保存的 API Key", status_code=resp.status_code)
        if resp.status_code == 404:
            raise LLMProviderError("供应商接口不支持 /models 探测，请手动维护模型清单", status_code=404)
        if resp.is_error:
            raise LLMProviderError(
                f"供应商返回错误 HTTP {resp.status_code}",
                status_code=resp.status_code,
                raw_response=resp.text[:200],
            )

        try:
            payload = resp.json()
        except ValueError as exc:
            raise LLMOutputError("供应商 /models 响应不是合法 JSON", resp.text[:200]) from exc

        return extract_provider_models(payload)


# Global singleton instance
llm_client = LLMClient()
