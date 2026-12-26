"""Unit tests for DB-only multi-provider LLM catalog & explicit feature model choice."""

from __future__ import annotations

import inspect
import json
import uuid

import pytest

from app.core.llm.client import LLMClient
from app.core.llm.config import LLMConfigData, parse_available_models
from app.core.llm.exceptions import LLMConfigError, LLMFeatureConfigError
from app.shared.module_settings import reader as settings_reader


def test_parse_available_models_respects_explicit_empty_list() -> None:
    """Explicit [] must stay empty and never fall back to legacy default_model."""
    assert parse_available_models([], default_model="gpt-4o") == []
    assert parse_available_models("[]", default_model="gpt-4o") == []
    assert parse_available_models(None, default_model="gpt-4o") == ["gpt-4o"]
    assert parse_available_models(None, default_model="") == []
    assert parse_available_models(["gpt-4o", "deepseek-chat", "gpt-4o", " "]) == [
        "gpt-4o",
        "deepseek-chat",
    ]


def test_llm_client_has_no_temperature_parameter() -> None:
    """Per-call temperature override is forbidden; temperature comes strictly from DB config."""
    for method_name in ("chat", "chat_vision", "chat_json"):
        sig = inspect.signature(getattr(LLMClient, method_name))
        assert "temperature" not in sig.parameters
        assert "config_id" in sig.parameters
        assert "model_name" in sig.parameters


def test_feature_config_error_messages_never_mention_env() -> None:
    for err in (
        LLMFeatureConfigError.not_configured("隐患分析"),
        LLMFeatureConfigError.vision_not_configured("图片识别"),
        LLMFeatureConfigError.unavailable("隐患分析"),
    ):
        assert isinstance(err, LLMConfigError)
        assert ".env" not in err.message.lower()
        assert "环境变量" not in err.message


async def test_llm_client_rejects_missing_explicit_choice() -> None:
    client = LLMClient()
    with pytest.raises(LLMFeatureConfigError) as text_exc:
        await client._get_client_and_config(
            config_id="",
            model_name="",
            config_type="text",
            feature_name="安全分析",
        )
    assert "尚未选择模型" in text_exc.value.message

    with pytest.raises(LLMFeatureConfigError) as vision_exc:
        await client._get_client_and_config(
            config_id="",
            model_name="",
            config_type="vision",
            feature_name="巡检识图",
        )
    assert "视觉模型" in vision_exc.value.message


async def test_llm_client_rejects_model_not_in_available_models(monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = LLMConfigData(
        id=str(uuid.uuid4()),
        config_name="DeepSeek",
        config_type="text",
        api_base_url="https://api.deepseek.com/v1",
        api_key="sk-test-key",
        model_name="deepseek-chat",
        temperature=0.2,
        timeout_seconds=60,
        available_models=["deepseek-chat"],
    )

    async def fake_get_config_by_id(_config_id: str, *_args, **_kwargs):  # type: ignore[no-untyped-def]
        return cfg

    monkeypatch.setattr("app.core.llm.client.get_config_by_id", fake_get_config_by_id)
    client = LLMClient()

    http_client, resolved_cfg, resolved_model = await client._get_client_and_config(
        config_id=cfg.id,
        model_name="deepseek-chat",
        config_type="text",
        feature_name="测试功能",
    )
    await http_client.aclose()
    assert resolved_cfg.id == cfg.id
    assert resolved_model == "deepseek-chat"

    with pytest.raises(LLMFeatureConfigError) as exc:
        await client._get_client_and_config(
            config_id=cfg.id,
            model_name="removed-model",
            config_type="text",
            feature_name="测试功能",
        )
    assert "不可用" in exc.value.message


async def test_resolve_feature_llm_states(monkeypatch: pytest.MonkeyPatch) -> None:
    cfg_id = str(uuid.uuid4())
    cfg_data = LLMConfigData(
        id=cfg_id,
        config_name="Provider A",
        config_type="text",
        api_base_url="https://api.example.com/v1",
        api_key="sk-test",
        model_name="m1",
        temperature=0.1,
        timeout_seconds=60,
        available_models=["m1", "m2"],
    )
    current_raw = ""
    current_cfg: LLMConfigData | None = cfg_data

    async def fake_get_setting(_module: str, _key: str, default: str = "", *, db=None) -> str:  # type: ignore[no-untyped-def]
        return current_raw or default

    async def fake_get_config_by_id(_cid: str, *_args, **_kwargs):  # type: ignore[no-untyped-def]
        return current_cfg

    monkeypatch.setattr(settings_reader, "get_setting", fake_get_setting)
    monkeypatch.setattr(settings_reader, "get_config_by_id", fake_get_config_by_id)

    # 1. Empty -> not_configured
    current_raw = ""
    with pytest.raises(LLMFeatureConfigError) as exc1:
        await settings_reader.resolve_feature_llm(
            "safety",
            "HAZARD_TEXT_AI_CONFIG",
            feature_label="隐患文本分析",
        )
    assert "尚未选择模型" in exc1.value.message

    # 2. Valid JSON + model present -> resolved
    current_raw = json.dumps({"config_id": cfg_id, "model_name": "m2"})
    choice = await settings_reader.resolve_feature_llm(
        "safety",
        "HAZARD_TEXT_AI_CONFIG",
        feature_label="隐患文本分析",
    )
    assert choice.config_id == cfg_id
    assert choice.model_name == "m2"
    assert choice.feature_name == "隐患文本分析"

    # 3. Model removed from available_models -> unavailable
    current_raw = json.dumps({"config_id": cfg_id, "model_name": "m3"})
    with pytest.raises(LLMFeatureConfigError) as exc3:
        await settings_reader.resolve_feature_llm(
            "safety",
            "HAZARD_TEXT_AI_CONFIG",
            feature_label="隐患文本分析",
        )
    assert "不可用" in exc3.value.message

    # 4. Config deleted -> unavailable
    current_cfg = None
    current_raw = json.dumps({"config_id": cfg_id, "model_name": "m1"})
    with pytest.raises(LLMFeatureConfigError) as exc4:
        await settings_reader.resolve_feature_llm(
            "safety",
            "HAZARD_TEXT_AI_CONFIG",
            feature_label="隐患文本分析",
        )
    assert "不可用" in exc4.value.message
