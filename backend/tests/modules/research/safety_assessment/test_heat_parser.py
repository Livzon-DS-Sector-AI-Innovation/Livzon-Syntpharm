"""放热报告解析的纯逻辑测试（数值化、单位换算、区间校验、等级差异）。"""

import pytest

from app.modules.research.safety_assessment.service import heat_parser


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (12.5, 12.5),
        ("78.3", 78.3),
        ("78.3 ℃", 78.3),
        ("≈ 95", 95.0),
        ("-114.1", -114.1),
        (None, None),
        ("", None),
        (True, None),  # bool 不能当数值
        ("无法读取", None),
    ],
)
def test_to_number(raw, expected) -> None:
    assert heat_parser._to_number(raw) == expected


def test_tmrad_converts_minutes_to_hours() -> None:
    notes: list[str] = []
    assert heat_parser._normalize_tmrad("150 min", notes) == 2.5
    assert any("分钟" in note for note in notes)


def test_tmrad_converts_seconds_to_hours() -> None:
    notes: list[str] = []
    assert heat_parser._normalize_tmrad("9000 s", notes) == 2.5
    assert any("秒" in note for note in notes)


def test_tmrad_keeps_hours() -> None:
    notes: list[str] = []
    assert heat_parser._normalize_tmrad("12.5 h", notes) == 12.5
    assert notes == []


def test_normalize_result_keeps_valid_values() -> None:
    raw = {
        "params": {"tp": 25, "mtt": "78.3 ℃", "mtsr": 95, "td24": 110, "tmrad": "12.5 h"},
        "reported": {"severity": "2级", "matrix": "II级", "ref": "RC1-2026-001"},
        "evidence": {"tp": "工艺温度 Tp = 25 ℃"},
        "notes": None,
    }
    result = heat_parser.normalize_result(raw)

    assert result["params"] == {"tp": 25.0, "mtt": 78.3, "mtsr": 95.0, "td24": 110.0, "tmrad": 12.5}
    assert result["reported"]["matrix"] == "II级"
    assert result["reported"]["ref"] == "RC1-2026-001"
    assert result["evidence"]["tp"].startswith("工艺温度")


def test_normalize_result_drops_out_of_range() -> None:
    """温度 9999 明显是误读，必须丢弃并留言，而不是写进参数。"""
    raw = {"params": {"tp": 9999, "mtt": 78}, "reported": {}, "evidence": {}}
    result = heat_parser.normalize_result(raw)

    assert "tp" not in result["params"]
    assert result["params"]["mtt"] == 78.0
    assert any("超出合理区间" in note for note in result["notes"])


def test_normalize_result_ignores_unknown_keys() -> None:
    raw = {"params": {"tp": 25, "unknown_field": 1}, "reported": {}, "evidence": {}}
    result = heat_parser.normalize_result(raw)

    assert set(result["params"]) == {"tp"}


def test_normalize_result_handles_empty_input() -> None:
    result = heat_parser.normalize_result({})

    assert result["params"] == {}
    assert result["reported"] == {}
    assert result["evidence"] == {}


def test_normalize_result_truncates_long_evidence() -> None:
    raw = {"params": {}, "reported": {}, "evidence": {"tp": "x" * 500}}
    result = heat_parser.normalize_result(raw)

    assert len(result["evidence"]["tp"]) <= 200


def test_compare_levels_reports_difference() -> None:
    """报告说 II 级、按抽到的参数算出来不是 II 级时，必须留下差异说明。"""
    params = {"tp": 25.0, "mtt": 78.0, "mtsr": 95.0, "td24": 110.0, "tmrad": 1.0, "delta_tad": 200.0}
    differences = heat_parser._compare_levels(params, {"matrix": "I级"})

    assert differences
    assert any("风险矩阵" in line for line in differences)
