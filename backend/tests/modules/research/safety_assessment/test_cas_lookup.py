"""CAS 查询的纯逻辑测试（校验位、同义词提取、中文识别、出口模式）。

真实网络调用不在单测里跑：CI 与外网无关，且 PubChem 有速率限制。
"""

import pytest

from app.modules.research.safety_assessment.service import cas_lookup


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("64-17-5", True),  # 乙醇
        ("121-44-8", True),  # 三乙胺
        ("67-64-1", True),  # 丙酮
        ("7732-18-5", True),  # 水
        ("64-17-6", False),  # 校验位错
        ("121-44-9", False),  # 校验位错
        ("abc", False),
        ("64-17", False),
        ("", False),
    ],
)
def test_is_valid_cas(value: str, expected: bool) -> None:
    assert cas_lookup.is_valid_cas(value) is expected


def test_extract_cas_skips_noise() -> None:
    synonyms = ["ETHANOL", "酒精", "64-17-6", "64-17-5", "200-578-6"]

    assert cas_lookup.extract_cas(synonyms) == "64-17-5"


def test_extract_cas_returns_none_when_absent() -> None:
    assert cas_lookup.extract_cas(["ETHANOL", "200-578-6"]) is None


def test_contains_chinese() -> None:
    assert cas_lookup.contains_chinese("二氯甲烷") is True
    assert cas_lookup.contains_chinese("dichloromethane") is False


def test_common_dictionary_covers_typical_solvents() -> None:
    for name in ("甲醇", "乙醇", "丙酮", "二氯甲烷", "三乙胺"):
        assert name in cas_lookup.COMMON_ZH_TO_EN


def test_base_name_strips_parenthesis_suffix() -> None:
    assert cas_lookup._base_name("乙醇（无水）") == "乙醇"
    assert cas_lookup._base_name("acetone (99.5%)") == "acetone"
    assert cas_lookup._base_name("乙醇") == "乙醇"


class _Settings:
    def __init__(self, allow_direct: bool) -> None:
        self.CAS_LOOKUP_ALLOW_DIRECT = allow_direct


def test_egress_blocked_without_proxy_or_flag(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in ("HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setattr(cas_lookup, "get_settings", lambda: _Settings(False))

    assert cas_lookup.egress_mode() == "blocked"


def test_egress_direct_when_flag_on(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in ("HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setattr(cas_lookup, "get_settings", lambda: _Settings(True))

    assert cas_lookup.egress_mode() == "direct"


def test_egress_proxy_takes_precedence(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HTTPS_PROXY", "http://proxy.local:8080")
    monkeypatch.setattr(cas_lookup, "get_settings", lambda: _Settings(False))

    assert cas_lookup.egress_mode() == "proxy"


def test_cache_stats_and_clear(monkeypatch: pytest.MonkeyPatch) -> None:
    cas_lookup._cache_by_name["乙醇"] = {"cas_number": "64-17-5"}
    stats = cas_lookup.cache_stats()
    assert stats["name"] >= 1

    cas_lookup.clear_cache()
    assert cas_lookup.cache_stats() == {"name": 0, "smiles": 0}
