"""ChemDraw .cdx 解析的单元测试。

OpenBabel 只能读 cdx、不能写 cdx，无法在测试里构造二进制样例，
因此这里覆盖「反应 SMILES → 物质清单 → 配平」这段纯逻辑；
真实 .cdx 文件的端到端验收依赖一份 ChemDraw 导出的样本。
"""

from typing import Any

import pytest

from app.modules.research.safety_assessment.service import cdx_parser


def test_substances_from_smiles_part_splits_components() -> None:
    items = cdx_parser._substances_from_smiles_part("CC(=O)O.CCO")

    assert len(items) == 2
    assert items[0].smiles == "CC(=O)O"
    assert items[0].formula == "C2H4O2"
    assert items[1].formula == "C2H6O"


def test_substances_from_smiles_part_skips_invalid() -> None:
    items = cdx_parser._substances_from_smiles_part("CCO.this-is-not-smiles")

    assert len(items) == 1
    assert items[0].formula == "C2H6O"


def test_equation_from_reaction_smiles_ignores_reagents() -> None:
    # 酯化：乙酸 + 乙醇 >(催化剂)> 乙酸乙酯 + 水
    equation = cdx_parser._equation_from_reaction_smiles("CC(=O)O.CCO>H2SO4>CC(=O)OCC.O")

    assert equation is not None
    assert [item.formula for item in equation.reactants] == ["C2H4O2", "C2H6O"]
    assert [item.formula for item in equation.products] == ["C4H8O2", "H2O"]
    assert equation.is_balanced is True
    assert equation.balance_message == "已配平"


def test_equation_from_reaction_smiles_detects_unbalanced() -> None:
    # 少一个水，元素不守恒
    equation = cdx_parser._equation_from_reaction_smiles("CC(=O)O.CCO>>CC(=O)OCC")

    assert equation is not None
    assert equation.is_balanced is False
    assert equation.element_delta == {"H": 2, "O": 1}


def test_equation_from_reaction_smiles_rejects_single_molecule() -> None:
    assert cdx_parser._equation_from_reaction_smiles("CCO") is None


def test_total_element_counts_applies_coefficient() -> None:
    from app.modules.research.safety_assessment.service.in_draw_parser import ParsedSubstance

    item = ParsedSubstance(smiles="O", formula="H2O", name="水", molfile="", x=0.0, coefficient=2)
    totals = cdx_parser.total_element_counts([item])

    assert totals == {"H": 4, "O": 2}


def test_parse_cdx_raises_when_openbabel_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    """OpenBabel 未安装时应给出可读提示，而不是 500 堆栈。"""
    import builtins

    from app.core.exceptions import AppException

    real_import = builtins.__import__

    def fake_import(name: str, *args: Any, **kwargs: Any) -> Any:
        if name == "openbabel":
            raise ImportError("no openbabel")
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", fake_import)

    with pytest.raises(AppException) as error:
        cdx_parser.parse_cdx(b"fake-cdx")

    assert "OpenBabel" in error.value.message
