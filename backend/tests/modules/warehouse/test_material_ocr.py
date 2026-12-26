# mypy: ignore-errors
"""物料档案 OCR 管线测试：文件校验、视觉优先、OCR/文本兜底与字段清洗。"""

from __future__ import annotations

import pytest

from app.modules.warehouse import material_ocr
from app.modules.warehouse.schemas import MaterialOcrResultPayload
from app.shared.module_settings import ResolvedLLMChoice


@pytest.fixture(autouse=True)
def _stub_feature_llm(monkeypatch: pytest.MonkeyPatch) -> None:
    async def _fake_resolve(*_args, **kwargs) -> ResolvedLLMChoice:
        expected_type = kwargs.get("expected_type", "text")
        return ResolvedLLMChoice(
            config_id=f"cfg-wh-{expected_type}",
            model_name=f"unit-{expected_type}-model",
            feature_name=kwargs.get("feature_label", "物料信息解析"),
            config_type=expected_type,
        )

    monkeypatch.setattr(material_ocr, "resolve_feature_llm", _fake_resolve)


def test_validate_upload_rejects_bad_mime_and_size() -> None:
    allowed = {"application/pdf", "image/png"}

    assert material_ocr.validate_upload(
        file_name="a.pdf",
        content_type="application/pdf",
        size=10,
        max_mb=1,
        allowed=allowed,
    )

    cases = (
        ("text/plain", 10, "不支持的文件类型"),
        ("application/pdf", 2 * 1024 * 1024, "超过"),
        ("application/pdf", 0, "为空"),
    )
    for content_type, size, keyword in cases:
        with pytest.raises(Exception) as exc_info:
            material_ocr.validate_upload(
                file_name="a.pdf",
                content_type=content_type,
                size=size,
                max_mb=1,
                allowed=allowed,
            )
        assert keyword in str(getattr(exc_info.value, "detail", exc_info.value))


async def test_vision_path_returns_cleaned_payload(monkeypatch: pytest.MonkeyPatch) -> None:
    captured: dict[str, object] = {}

    async def _fake_vision(prompt, image_urls, expected_keys=None, **_kwargs):
        captured["prompt"] = prompt
        captured["expected_keys"] = expected_keys
        return {
            "name": "  物料A  ",
            "material_code": "",
            "spec": " 1kg/袋 ",
            "confidence": "88",
        }

    monkeypatch.setattr(material_ocr.llm_client, "chat_vision_json", _fake_vision)

    payload = await material_ocr.extract_document_payload(
        b"fake-image",
        "image/png",
        "label.png",
        prompt="测试 prompt",
        payload_model=MaterialOcrResultPayload,
        expected_keys=["name", "material_code"],
    )

    assert captured["prompt"] == "测试 prompt"
    assert captured["expected_keys"] == ["name", "material_code"]
    assert payload.name == "物料A"
    assert payload.spec == "1kg/袋"
    assert payload.material_code is None
    assert payload.confidence == 0.88


async def test_empty_vision_payload_falls_back_to_ocr_and_text_model(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """视觉模型不支持图片时会返回 200 + 全空 JSON，必须降级而不是当成功。"""

    async def _empty_vision(*_args, **_kwargs):  # type: ignore[no-untyped-def]
        return {
            "name": "",
            "material_code": "",
            "spec": "",
            "unit": "",
            "supplier_name": "",
            "producer_name": "",
            "material_attribute": "",
            "confidence": 0.0,
        }

    async def _fake_ocr(_data: bytes, _file_name: str) -> str:
        return "物料C 规格 3kg"

    async def _fake_chat_json(_messages, expected_keys=None, **_kwargs):
        return {"name": "物料C", "spec": "3kg", "confidence": 0.8}

    monkeypatch.setattr(material_ocr.llm_client, "chat_vision_json", _empty_vision)
    monkeypatch.setattr(material_ocr, "_ocr_text", _fake_ocr)
    monkeypatch.setattr(material_ocr.llm_client, "chat_json", _fake_chat_json)

    payload = await material_ocr.extract_document_payload(
        b"fake-image",
        "image/png",
        "label.png",
        prompt="测试 prompt",
        payload_model=MaterialOcrResultPayload,
        expected_keys=["name"],
    )

    assert payload.name == "物料C"
    assert payload.spec == "3kg"


async def test_all_empty_results_raise_readable_error(monkeypatch: pytest.MonkeyPatch) -> None:
    async def _empty_vision(*_args, **_kwargs):  # type: ignore[no-untyped-def]
        return {}

    async def _fake_ocr(_data: bytes, _file_name: str) -> str:
        return "看不清的文字"

    async def _empty_chat_json(_messages, expected_keys=None, **_kwargs):
        return {"name": "", "material_code": "", "spec": "", "unit": "", "confidence": 0.0}

    monkeypatch.setattr(material_ocr.llm_client, "chat_vision_json", _empty_vision)
    monkeypatch.setattr(material_ocr, "_ocr_text", _fake_ocr)
    monkeypatch.setattr(material_ocr.llm_client, "chat_json", _empty_chat_json)

    with pytest.raises(Exception) as exc_info:
        await material_ocr.extract_document_payload(
            b"fake-image",
            "image/png",
            "label.png",
            prompt="测试 prompt",
            payload_model=MaterialOcrResultPayload,
            expected_keys=[],
        )

    assert "未识别到有效字段" in str(getattr(exc_info.value, "detail", exc_info.value))


async def test_vision_failure_falls_back_to_ocr_and_text_model(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _vision_down(*_args, **_kwargs):  # type: ignore[no-untyped-def]
        raise RuntimeError("vision unavailable")

    async def _fake_ocr(_data: bytes, _file_name: str) -> str:
        return "物料B 规格 2kg 供应商B"

    async def _fake_chat_json(messages, expected_keys=None, **_kwargs):
        assert expected_keys == ["name"]
        assert "物料B 规格 2kg 供应商B" in messages[-1]["content"]
        return {"name": "物料B", "spec": "2kg", "supplier_name": "供应商B", "confidence": 0.7}

    monkeypatch.setattr(material_ocr.llm_client, "chat_vision_json", _vision_down)
    monkeypatch.setattr(material_ocr, "_ocr_text", _fake_ocr)
    monkeypatch.setattr(material_ocr.llm_client, "chat_json", _fake_chat_json)

    payload = await material_ocr.extract_document_payload(
        b"fake-image",
        "image/png",
        "label.png",
        prompt="测试 prompt",
        payload_model=MaterialOcrResultPayload,
        expected_keys=["name"],
    )

    assert payload.name == "物料B"
    assert payload.spec == "2kg"
    assert payload.supplier_name == "供应商B"
