"""反应方程式解析与配平校验。

- `.cdxml` 用标准库 ElementTree 读原子与元素符号，按箭头左右分反应物/产物
- `.int` 分两条路：
  * InDraw 压缩格式（`INDRAW_INT_COMPRESSED`）交给 `in_draw_parser`，
    用 RDKit 建分子，可给出 SMILES、精确分子式与物质名称；
  * 标准 MDL（V2000）按固定列宽数原子，只做元素守恒校验
- `.cdx`（ChemDraw 二进制）交给 `cdx_parser`，用 OpenBabel 读出反应 SMILES 再组装

配平只比较元素个数，能拦住「产物写错/漏产物」这类最常见错误；
化学计量系数是否需要归一化不在此处判断。
"""

from __future__ import annotations

import logging
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from typing import Any

from app.core.exceptions import AppException

logger = logging.getLogger(__name__)

#: 前 36 号元素，覆盖原料药合成常见元素；更大的原子序数按字符串符号处理
_SYMBOLS = (
    "",
    "H",
    "He",
    "Li",
    "Be",
    "B",
    "C",
    "N",
    "O",
    "F",
    "Ne",
    "Na",
    "Mg",
    "Al",
    "Si",
    "P",
    "S",
    "Cl",
    "Ar",
    "K",
    "Ca",
    "Sc",
    "Ti",
    "V",
    "Cr",
    "Mn",
    "Fe",
    "Co",
    "Ni",
    "Cu",
    "Zn",
    "Ga",
    "Ge",
    "As",
    "Se",
    "Br",
    "Kr",
)

_EPS = 1e-6


@dataclass
class EquationResult:
    is_balanced: bool | None
    message: str
    reactants: list[str] = field(default_factory=list)
    products: list[str] = field(default_factory=list)
    element_delta: dict[str, int] = field(default_factory=dict)
    #: 带 SMILES/名称/分子式的物质明细；只有 InDraw 解析能给出，通用 MDL 解析为空
    substances: list[dict[str, Any]] = field(default_factory=list)


def _symbol(raw: str | None) -> str:
    if raw is None or raw == "":
        return "C"  # ChemDraw 对碳省略 Element 属性
    text = raw.strip()
    if text.isdigit():
        index = int(text)
        return _SYMBOLS[index] if 0 < index < len(_SYMBOLS) else f"X{index}"
    return text[0].upper() + text[1:].lower()


def _attr_num(raw: str | None) -> int:
    if not raw:
        return 0
    try:
        return int(float(raw))
    except ValueError:
        return 0


def _add(counts: dict[str, int], symbol: str, amount: int = 1) -> None:
    counts[symbol] = counts.get(symbol, 0) + amount


def _hill(counts: dict[str, int]) -> str:
    """按 Hill 顺序拼分子式，便于界面展示。"""
    if not counts:
        return "?"

    def _order(symbol: str) -> tuple[int, str]:
        return (0, symbol) if symbol == "C" else (1, symbol) if symbol == "H" else (2, symbol)

    parts: list[str] = []
    for symbol in sorted(counts, key=_order):
        amount = counts[symbol]
        if amount <= 0:
            continue
        parts.append(symbol if amount == 1 else f"{symbol}{amount}")
    return "".join(parts)


def _bbox_center_x(node: ET.Element) -> float | None:
    box = node.get("BoundingBox")
    if not box:
        return None
    try:
        x1, _y1, x2, _y2 = (float(v) for v in box.split()[:4])
        return (x1 + x2) / 2
    except (ValueError, IndexError):
        return None


def _fragment_counts(fragment: ET.Element) -> tuple[dict[str, int], float | None]:
    counts: dict[str, int] = {}
    xs: list[float] = []
    for atom in fragment.iter("n"):
        _add(counts, _symbol(atom.get("Element")))
        _add(counts, "H", _attr_num(atom.get("NumHydrogens")))
        point = atom.get("p")
        if point:
            try:
                xs.append(float(point.split()[0]))
            except (ValueError, IndexError):
                continue
    center = (min(xs) + max(xs)) / 2 if xs else _bbox_center_x(fragment)
    return counts, center


def _arrow_center(root: ET.Element) -> float | None:
    for arrow in root.iter("arrow"):
        center = _bbox_center_x(arrow)
        if center is not None:
            return center
    for graphic in root.iter("graphic"):
        if graphic.find("arrow") is not None:
            center = _bbox_center_x(graphic)
            if center is not None:
                return center
    return None


def _merge(target: dict[str, int], extra: dict[str, int]) -> None:
    for symbol, amount in extra.items():
        target[symbol] = target.get(symbol, 0) + amount


def _balance_message(delta: dict[str, int]) -> str:
    parts = [f"{symbol} 左 {delta[symbol]:+d}" for symbol in sorted(delta) if delta[symbol] != 0]
    return "未配平：" + "；".join(parts)


def parse_cdxml(xml_text: str) -> EquationResult:
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError as exc:
        raise AppException(status_code=400, message=f"结构文件解析失败：{exc}") from exc

    arrow_x = _arrow_center(root)
    left: dict[str, int] = {}
    right: dict[str, int] = {}
    left_formulas: list[str] = []
    right_formulas: list[str] = []

    for fragment in root.iter("fragment"):
        counts, center = _fragment_counts(fragment)
        if not counts:
            continue
        if arrow_x is None or center is None:
            # 没有箭头或定位信息：按「单一结构」处理，只报分子式
            left_formulas.append(_hill(counts))
            _merge(left, counts)
            continue
        if center < arrow_x:
            left_formulas.append(_hill(counts))
            _merge(left, counts)
        else:
            right_formulas.append(_hill(counts))
            _merge(right, counts)

    if arrow_x is None:
        return EquationResult(
            is_balanced=None,
            message="未找到反应箭头，无法校验配平（已识别分子式）",
            reactants=left_formulas,
            products=right_formulas,
        )

    if not left or not right:
        return EquationResult(
            is_balanced=None,
            message="箭头一侧没有结构，无法校验配平",
            reactants=left_formulas,
            products=right_formulas,
        )

    delta = {symbol: left.get(symbol, 0) - right.get(symbol, 0) for symbol in set(left) | set(right)}
    balanced = all(value == 0 for value in delta.values())

    return EquationResult(
        is_balanced=balanced,
        message="已配平" if balanced else _balance_message(delta),
        reactants=left_formulas,
        products=right_formulas,
        element_delta={symbol: value for symbol, value in delta.items() if value != 0},
    )


def parse_int(text: str) -> dict[str, int]:
    """解析 MDL CTfile（V2000）原子块，返回元素计数；单结构无箭头，不做配平判断。"""
    lines = text.splitlines()
    counts: dict[str, int] = {}
    if not lines:
        return counts

    index = 0
    while index < len(lines):
        line = lines[index]
        # counts 行：原子数在 0-3 列、键数在 3-6 列
        if len(line) >= 6 and line[:3].strip().isdigit() and line[3:6].strip().isdigit():
            atom_total = int(line[:3])
            index += 1
            for atom_line in lines[index : index + atom_total]:
                if len(atom_line) < 34:
                    continue
                _add(counts, _symbol(atom_line[31:34].strip()))
            index += atom_total
            continue
        index += 1
    return counts


def _to_equation_result(equation: Any) -> EquationResult:
    """把解析器输出的 ParsedEquation 转成接口层的 EquationResult。"""
    substances: list[dict[str, Any]] = []
    for role, items in (("reactant", equation.reactants), ("product", equation.products)):
        for item in items:
            substances.append(
                {
                    "role": role,
                    "smiles": item.smiles,
                    "formula": item.formula,
                    "name": item.name,
                    "coefficient": item.coefficient,
                }
            )

    return EquationResult(
        is_balanced=equation.is_balanced,
        message=equation.balance_message,
        reactants=[item.formula or item.smiles for item in equation.reactants],
        products=[item.formula or item.smiles for item in equation.products],
        element_delta=equation.element_delta,
        substances=substances,
    )


def _assess_indraw(content: bytes) -> EquationResult | None:
    """内容为 InDraw 压缩格式时用专用解析器；否则返回 None 交给通用 MDL 逻辑。"""
    from app.modules.research.safety_assessment.service import in_draw_parser

    if not in_draw_parser.is_indraw(content):
        return None

    equation = in_draw_parser.parse_indraw(content)
    if equation is None:
        raise AppException(status_code=400, message="InDraw 文件里没有读到分子结构")
    return _to_equation_result(equation)


def _assess_cdx(content: bytes) -> EquationResult:
    """ChemDraw 二进制 .cdx：交给 OpenBabel 读出反应 SMILES 再组装。"""
    from app.modules.research.safety_assessment.service import cdx_parser

    equation = cdx_parser.parse_cdx(content)
    if equation is None:
        raise AppException(
            status_code=400,
            message=".cdx 里没有识别到反应结构（需要含反应箭头与反应物/产物），请检查绘图或在 ChemDraw 里另存为 .cdxml",
        )
    return _to_equation_result(equation)


def assess_equation(equation_format: str | None, content: bytes) -> EquationResult:
    fmt = (equation_format or "").lower()
    if fmt == "cdxml":
        text = content.decode("utf-8", errors="replace")
        return parse_cdxml(text)
    if fmt == "int":
        # InDraw 导出的 .int 是 base64+gzip 包裹的「JSON 元数据 + MDL」，
        # 反应箭头与分子分组只在元数据里，必须先按专用格式解，再退回通用 MDL 解析。
        indraw = _assess_indraw(content)
        if indraw is not None:
            return indraw
        counts = parse_int(content.decode("latin-1", errors="replace"))
        if not counts:
            raise AppException(status_code=400, message=".int 文件里没有读到原子")
        return EquationResult(
            is_balanced=None,
            message=".int 是单一结构文件，无法校验反应配平",
            reactants=[_hill(counts)],
        )
    if fmt == "cdx":
        return _assess_cdx(content)
    raise AppException(status_code=400, message="暂不支持该结构文件格式")
