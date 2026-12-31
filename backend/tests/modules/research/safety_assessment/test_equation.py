"""方程式解析与配平校验用例（不依赖 rdkit，纯标准库实现）。"""

import pytest

from app.core.exceptions import AppException
from app.modules.research.safety_assessment.service.equation import (
    assess_equation,
    parse_cdxml,
    parse_int,
)

_ARROW = '<graphic id="99" BoundingBox="0 40 200 60"><arrow id="100" BoundingBox="60 45 140 55"/></graphic>'


def _fragment(fid: int, atoms: str, x: int) -> str:
    return f'<fragment id="{fid}">{atoms.replace("@", str(x))}</fragment>'


def _cdxml(fragments: str, with_arrow: bool = True) -> str:
    arrow = _ARROW if with_arrow else ""
    return f'<?xml version="1.0" encoding="UTF-8"?><CDXML><page id="1">{fragments}{arrow}</page></CDXML>'


# 2 H2 + O2 -> 2 H2O：左侧 4H+2O，右侧 4H+2O
_BALANCED = _cdxml(
    _fragment(2, '<n id="3" p="10 10" Element="1" NumHydrogens="0"/><n id="4" p="20 10" Element="1"/>', 10)
    + _fragment(4, '<n id="5" p="25 10" Element="1"/><n id="6" p="30 10" Element="1"/>', 25)
    + _fragment(7, '<n id="8" p="35 10" Element="8"/><n id="9" p="40 10" Element="8"/>', 35)
    + _fragment(
        11,
        '<n id="12" p="150 10" Element="8" NumHydrogens="2"/><n id="13" p="160 10" Element="8" NumHydrogens="2"/>',
        150,
    )
)

# CH4 + O2 -> CO2（缺 H2O）：碳氧可能平，但氢不平
_UNBALANCED = _cdxml(
    _fragment(2, '<n id="3" p="10 10" Element="6" NumHydrogens="4"/>', 10)
    + _fragment(4, '<n id="5" p="35 10" Element="8"/><n id="6" p="40 10" Element="8"/>', 35)
    + _fragment(
        11,
        '<n id="12" p="150 10" Element="6"/><n id="13" p="160 10" Element="8"/><n id="14" p="170 10" Element="8"/>',
        150,
    )
)


def test_balanced_reaction_detected() -> None:
    result = parse_cdxml(_BALANCED)
    assert result.is_balanced is True
    assert result.reactants and result.products
    assert "已配平" in result.message


def test_unbalanced_reaction_reports_element_delta() -> None:
    result = parse_cdxml(_UNBALANCED)
    assert result.is_balanced is False
    assert result.element_delta.get("H") == 4
    assert "H" in result.message


def test_without_arrow_cannot_check_balance() -> None:
    result = parse_cdxml(
        _cdxml(_fragment(2, '<n id="3" p="10 10" Element="6" NumHydrogens="4"/>', 10), with_arrow=False)
    )
    assert result.is_balanced is None
    assert "箭头" in result.message


def test_broken_xml_rejected() -> None:
    with pytest.raises(AppException) as exc:
        parse_cdxml("<CDXML><page>")
    assert "解析" in exc.value.message


def test_int_single_structure_counts_atoms() -> None:
    int_text = (
        "  RDKit          2D\n"
        "\n"
        "  3  2  0  0  0  0  0  0  0  0999 V2000\n"
        "    0.0000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\n"
        "    1.0000    0.0000    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0\n"
        "    0.0000    1.0000    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0\n"
        "  1  2  1  0\n"
        "  1  3  1  0\n"
        "M  END\n"
    )
    counts = parse_int(int_text)
    assert counts["O"] == 1
    assert counts["H"] == 2


def test_invalid_cdx_reports_readable_error() -> None:
    """非法 .cdx 必须转成 400 提示；OpenBabel 在子进程里 abort 不影响主进程。"""
    with pytest.raises(AppException) as exc:
        assess_equation("cdx", b"\x00binary")
    assert ".cdx 解析失败" in exc.value.message


def test_assess_equation_dispatch() -> None:
    result = assess_equation("cdxml", _BALANCED.encode("utf-8"))
    assert result.is_balanced is True
