"""InDraw 压缩 .int 解析的表驱动测试。

样例在此动态构造，不引入真实业务结构文件。
"""

import base64
import gzip

import pytest

from app.modules.research.safety_assessment.service import in_draw_parser as parser


def _wrap(indraw_text: str) -> bytes:
    """按 InDraw 的真实形态打包：首行标识 + base64(gzip(内容))。"""
    compressed = base64.b64encode(gzip.compress(indraw_text.encode("utf-8")))
    return parser.INDRAW_HEADER.encode("ascii") + b"\n" + compressed


# 两个甲醇：左侧 x=0/2，右侧 x=10/12，箭头夹在中间
_MDL = """InDraw 08242618182D 1   1.00000     0.00000     0 8.0.0
  InDraw test

  4  2  0     0  0            999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0 #000000 0 0 0 aaaa-1000000000000-1
    2.0000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0 #000000 0 0 0 aaaa-1000000000000-2
   10.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0 #000000 0 0 0 bbbb-1000000000000-1
   12.0000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0 #000000 0 0 0 bbbb-1000000000000-2
  1  2  1  0  0  0  0
  3  4  1  0  0  0  0
M  END
"""

_META = (
    '{"straightArrow":"{\\"startPoint\\":{\\"x\\":5,\\"y\\":0},'
    '\\"endPoint\\":{\\"x\\":8,\\"y\\":0},\\"groupFlag\\":\\"arrow-1\\"}",'
    '"textfieldes":"{\\"groupFlag\\":\\"aaaa-1000000000000-1\\",\\"center\\":{\\"x\\":0,\\"y\\":0},'
    '\\"value\\":\\"<p>甲醇</p>\\"};{\\"groupFlag\\":\\"bbbb-1000000000000-1\\",'
    '\\"center\\":{\\"x\\":10,\\"y\\":0},\\"value\\":\\"<p>甲氧基甲醇</p>\\"}'
    '"}'
)

_SAMPLE = _META + "\n" + _MDL


def test_is_indraw_detects_header() -> None:
    assert parser.is_indraw(_wrap(_SAMPLE)) is True
    assert parser.is_indraw(b"M  END\n") is False
    assert parser.is_indraw(b"<CDXML></CDXML>") is False


def test_decompress_returns_inner_text() -> None:
    inner = parser.decompress(_wrap(_SAMPLE))
    assert "V2000" in inner
    assert "straightArrow" in inner


def test_decompress_rejects_broken_payload() -> None:
    from app.core.exceptions import AppException

    with pytest.raises(AppException):
        parser.decompress(parser.INDRAW_HEADER.encode() + b"\nnot-base64!")


def test_parse_mdl_reads_atoms_bonds_and_ids() -> None:
    block = parser._parse_mdl(_MDL)
    assert block is not None
    assert len(block.atoms) == 4
    assert len(block.bonds) == 2
    assert [atom["element"] for atom in block.atoms] == ["C", "O", "C", "O"]
    assert block.atom_ids[0] == "aaaa-1000000000000-1"


def test_parse_indraw_separates_reactants_and_products() -> None:
    equation = parser.parse_indraw(_wrap(_SAMPLE))

    assert equation is not None
    assert [item.name for item in equation.reactants] == ["甲醇"]
    assert [item.name for item in equation.products] == ["甲氧基甲醇"]
    # 两侧都是 CH4O，元素守恒
    assert equation.reactants[0].formula == "CH4O"
    assert equation.products[0].formula == "CH4O"
    assert equation.is_balanced is True
    assert equation.balance_message == "已配平"


def test_element_counts_parses_formula() -> None:
    assert parser._element_counts("C4H5ClN4O") == {"C": 4, "H": 5, "Cl": 1, "N": 4, "O": 1}
    assert parser._element_counts("H2O") == {"H": 2, "O": 1}


def test_fill_balance_reports_missing_elements() -> None:
    equation = parser.ParsedEquation(
        reactants=[parser.ParsedSubstance(smiles="O", formula="H2O", name="水", molfile="", x=0.0)],
        products=[parser.ParsedSubstance(smiles="O", formula="O", name="氧", molfile="", x=1.0)],
    )
    parser._fill_balance(equation)

    assert equation.is_balanced is False
    assert equation.element_delta == {"H": 2}
    assert "H 左 +2" in equation.balance_message


def test_fill_balance_without_one_side_is_unknown() -> None:
    equation = parser.ParsedEquation(
        reactants=[parser.ParsedSubstance(smiles="O", formula="H2O", name="水", molfile="", x=0.0)],
        products=[],
    )
    parser._fill_balance(equation)

    assert equation.is_balanced is None
    assert "无法校验配平" in equation.balance_message


def test_deduplicate_merges_same_smiles() -> None:
    first = parser.ParsedSubstance(smiles="O", formula="H2O", name="水", molfile="", x=0.0)
    second = parser.ParsedSubstance(smiles="O", formula="H2O", name="水", molfile="", x=1.0)

    merged = parser._deduplicate([first, second])

    assert len(merged) == 1
    assert merged[0].coefficient == 2
