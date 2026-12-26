"""CQA AI 趋势分析：正常返回、超时降级、输出异常降级。"""

from __future__ import annotations

import uuid
from types import SimpleNamespace

import pytest

from app.core.llm.exceptions import LLMConfigError, LLMOutputError
from app.modules.quality.cpv.service import cpv_cqa_ai
from app.shared.module_settings import ResolvedLLMChoice


@pytest.fixture(autouse=True)
def _stub_feature_llm(monkeypatch: pytest.MonkeyPatch) -> None:
    async def _fake_resolve(*_args: object, **_kwargs: object) -> ResolvedLLMChoice:
        return ResolvedLLMChoice(
            config_id="cfg-cpv-1",
            model_name="unit-test-model",
            feature_name="CPV 关键质量属性分析",
            config_type="text",
        )

    monkeypatch.setattr("app.shared.module_settings.resolve_feature_llm", _fake_resolve)


def _fake_analysis(sample_count: int = 100) -> SimpleNamespace:
    stats = SimpleNamespace(
        sample_count=sample_count,
        minimum=1.0,
        maximum=9.0,
        median=5.0,
        mean=5.0,
        std_dev=1.0,
        cp=1.5,
        cpk=1.4,
        grade="良",
        grade_reason=None,
        over_internal_count=1,
        over_legal_count=0,
        trend_direction="平稳",
    )
    item = SimpleNamespace(name="水分（%）", unit="%")
    series = [SimpleNamespace(batch_no=f"QS{i:04d}", value=5.0, judge="正常") for i in range(5)]
    return SimpleNamespace(
        cqa_name="水分",
        item=item,
        stats=stats,
        series=series,
        batch_count=sample_count,
    )


async def test_generate_analysis_uses_llm(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_analyze(*args: object, **kwargs: object) -> SimpleNamespace:
        return _fake_analysis()

    async def fake_chat_json(*args: object, **kwargs: object) -> dict[str, object]:
        return {
            "summary": "过程稳定，均值控制在限值内。",
            "conclusion": "Cpk 1.4，评级良，未见漂移。",
            "suggestions": ["保持现有监控频次", "关注均值偏移"],
        }

    monkeypatch.setattr(cpv_cqa_ai, "analyze", fake_analyze)
    monkeypatch.setattr(cpv_cqa_ai.llm_client, "chat_json", fake_chat_json)

    result = await cpv_cqa_ai.generate_analysis(object(), uuid.uuid4(), "水分")  # type: ignore[arg-type]

    assert result.source == "llm"
    assert result.degraded is False
    assert len(result.paragraphs) == 3
    assert "改进建议" in result.paragraphs[-1]


async def test_generate_analysis_falls_back_on_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_analyze(*args: object, **kwargs: object) -> SimpleNamespace:
        return _fake_analysis()

    async def slow_chat_json(*args: object, **kwargs: object) -> dict[str, object]:
        raise TimeoutError

    monkeypatch.setattr(cpv_cqa_ai, "analyze", fake_analyze)
    monkeypatch.setattr(cpv_cqa_ai.llm_client, "chat_json", slow_chat_json)

    result = await cpv_cqa_ai.generate_analysis(object(), uuid.uuid4(), "水分")  # type: ignore[arg-type]

    assert result.source == "rule"
    assert result.degraded is True
    assert result.reason is not None and "超时" in result.reason
    assert len(result.paragraphs) >= 3


async def test_generate_analysis_falls_back_on_bad_output(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_analyze(*args: object, **kwargs: object) -> SimpleNamespace:
        return _fake_analysis()

    async def empty_chat_json(*args: object, **kwargs: object) -> dict[str, object]:
        return {}

    monkeypatch.setattr(cpv_cqa_ai, "analyze", fake_analyze)
    monkeypatch.setattr(cpv_cqa_ai.llm_client, "chat_json", empty_chat_json)

    result = await cpv_cqa_ai.generate_analysis(object(), uuid.uuid4(), "水分")  # type: ignore[arg-type]

    assert result.source == "rule"
    assert result.degraded is True
    assert result.paragraphs


async def test_generate_analysis_falls_back_when_llm_not_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_analyze(*args: object, **kwargs: object) -> SimpleNamespace:
        return _fake_analysis()

    async def no_config(*args: object, **kwargs: object) -> dict[str, object]:
        raise LLMConfigError("no config")

    monkeypatch.setattr(cpv_cqa_ai, "analyze", fake_analyze)
    monkeypatch.setattr(cpv_cqa_ai.llm_client, "chat_json", no_config)

    result = await cpv_cqa_ai.generate_analysis(object(), uuid.uuid4(), "水分")  # type: ignore[arg-type]

    assert result.source == "rule"
    assert result.degraded is True


async def test_generate_analysis_qualitative_item_skips_llm(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_analyze(*args: object, **kwargs: object) -> SimpleNamespace:
        data = _fake_analysis()
        data.stats = None
        return data

    async def should_not_call(*args: object, **kwargs: object) -> dict[str, object]:
        raise AssertionError("定性项目不应调用大模型")

    monkeypatch.setattr(cpv_cqa_ai, "analyze", fake_analyze)
    monkeypatch.setattr(cpv_cqa_ai.llm_client, "chat_json", should_not_call)

    result = await cpv_cqa_ai.generate_analysis(object(), uuid.uuid4(), "性状")  # type: ignore[arg-type]

    assert result.source == "rule"
    assert result.degraded is False


def test_llm_output_error_is_imported() -> None:
    """确保降级分支覆盖的输出异常类型来自公共模块。"""
    assert issubclass(LLMOutputError, Exception)
