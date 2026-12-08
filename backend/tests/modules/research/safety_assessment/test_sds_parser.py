"""SDS 解析的纯逻辑测试（GHS 代码回收、危害标志推导、结果归一）。

PDF 抽取与 LLM 调用属于外部依赖，端到端验证在接口层用真实/模拟文件完成。
"""

import pytest

from app.modules.research.safety_assessment.service import sds_parser


@pytest.mark.parametrize(
    ("codes", "expected"),
    [
        (["H220"], {"is_flammable": True, "is_explosive": False, "is_toxic": False, "is_corrosive": False}),
        (["H224"], {"is_flammable": True, "is_explosive": False, "is_toxic": False, "is_corrosive": False}),
        (["H204"], {"is_flammable": False, "is_explosive": True, "is_toxic": False, "is_corrosive": False}),
        (["H301"], {"is_flammable": False, "is_explosive": False, "is_toxic": True, "is_corrosive": False}),
        (["H314"], {"is_flammable": False, "is_explosive": False, "is_toxic": False, "is_corrosive": True}),
        (["H350"], {"is_flammable": False, "is_explosive": False, "is_toxic": True, "is_corrosive": False}),
        # H302 属「有害」级，不应标记为有毒
        (["H302"], {"is_flammable": False, "is_explosive": False, "is_toxic": False, "is_corrosive": False}),
        ([], {"is_flammable": False, "is_explosive": False, "is_toxic": False, "is_corrosive": False}),
    ],
)
def test_derive_flags(codes: list[str], expected: dict[str, bool]) -> None:
    assert sds_parser.derive_flags(codes) == expected


def test_derive_flags_handles_combined_codes() -> None:
    """组合码按段判定：H301 + H311 + H331 每一段都要参与。"""
    flags = sds_parser.derive_flags(["H301 + H311 + H331"])

    assert flags["is_toxic"] is True


def test_split_codes_recovers_from_statements() -> None:
    codes = sds_parser.split_codes(
        ["H315 造成皮肤刺激", "H319 造成严重眼刺激"],
        ["P305 + P351 如进入眼睛：用水小心冲洗"],
    )

    assert "H315" in codes
    assert "H319" in codes
    # 组合码保持组合，且规范掉加号两侧空格
    assert "P305+P351" in codes


def test_normalize_result_fills_codes_and_flags() -> None:
    raw = {
        "product_name": "甲醇",
        "ghs_codes": [],
        "hazard_statements": ["H225 高度易燃液体和蒸气", "H301 吞咽会中毒"],
        "precautionary_statements": ["P210 远离热源"],
        "flash_point": "11 °C",
        "boiling_point": "64.7 °C",
        "physical_state": "液体",
    }
    result = sds_parser.normalize_result(raw)

    assert result["product_name"] == "甲醇"
    assert set(result["ghs_codes"]) == {"H225", "H301", "P210"}
    physical = result["physical_properties"]
    assert physical["is_flammable"] is True
    assert physical["is_toxic"] is True
    assert physical["flash_point"] == "11 °C"
    assert physical["physical_state"] == "液体"


def test_normalize_result_drops_chinese_category_in_codes() -> None:
    """模型把中文危险性类别塞进 ghs_codes 时，必须回退到 H 码，否则易燃会被误判。"""
    raw = {
        "ghs_codes": ["易燃液体 类别2", "严重眼损伤/眼刺激 类别2"],
        "hazard_statements": ["H225 高度易燃液体和蒸气", "H319 造成严重眼刺激"],
        "precautionary_statements": ["P210 远离热源"],
    }
    result = sds_parser.normalize_result(raw)

    assert "H225" in result["ghs_codes"]
    assert all("类别" not in code for code in result["ghs_codes"])
    assert result["physical_properties"]["is_flammable"] is True


def test_normalize_result_ignores_llm_boolean_flags() -> None:
    """模型自称「不易燃」也不能盖过 GHS 代码的客观判断。"""
    raw = {
        "ghs_codes": ["H225"],
        "hazard_statements": [],
        "precautionary_statements": [],
        "is_flammable": False,
    }
    result = sds_parser.normalize_result(raw)

    assert result["physical_properties"]["is_flammable"] is True


def test_normalize_result_keeps_empty_when_nothing_found() -> None:
    result = sds_parser.normalize_result({})

    assert result["ghs_codes"] == []
    assert result["product_name"] is None
    assert result["physical_properties"]["is_toxic"] is False
    assert result["physical_properties"]["notes"] is None
