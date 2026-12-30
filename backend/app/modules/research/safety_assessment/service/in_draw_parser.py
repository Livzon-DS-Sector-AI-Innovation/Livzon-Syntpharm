"""InDraw 导出的 `.int` 解析（移植自原 safety-assessment 系统的 chemical_parser）。

InDraw 的 `.int` 不是标准 MDL：文件形如

    INDRAW_INT_COMPRESSED
    H4sIA...（base64 + gzip）

解压后是「一行 InDraw JSON 元数据 + 标准 MDL V2000 块」。**反应箭头位置与分子分组
只存在于 JSON 元数据里**，标准 MDL 解析器读不到，所以必须单独处理：

1. 解压，拆出 JSON 元数据与 MDL 文本；
2. 从 MDL 读原子（含 InDraw 的原子 ID）、键、超原子组（M STY/SAL/SMT）；
3. 用 RDKit 按原子与键重建分子，按连通分量（以及超原子组）切成物质；
4. 用 JSON 里 textfieldes 的 groupFlag 与原子 ID 对齐，判定物质在箭头左侧还是右侧；
5. 两侧分别算元素总量，判断配平。

RDKit 只用于建分子与算分子式/SMILES，不参与画图，因此不需要 X11 运行库。
"""

from __future__ import annotations

import base64
import gzip
import json
import logging
import re
from dataclasses import dataclass, field
from typing import Any

from app.core.exceptions import AppException

logger = logging.getLogger(__name__)

#: InDraw 压缩格式首行的固定标识
INDRAW_HEADER = "INDRAW_INT_COMPRESSED"

#: 原子行里 InDraw 的原子 ID，形如 7f93-1787566669428-41350
_ATOM_ID = re.compile(r"([a-f0-9]+-\d+-\d+)")
#: 超原子组的原子列表行：M  SAL <序号> <原子数> <原子号...>
_SUPERATOM_ATOMS = re.compile(r"^M  SAL\s+\d+\s+\d+\s+([\d\s]+)$")
#: 超原子组的标签行：M  SMT <序号> <标签>
_SUPERATOM_LABEL = re.compile(r"^M  SMT\s+\d+\s+(.+)$")
#: HTML 标签，用于把 InDraw 文本框里的富文本还原成纯文字
_HTML_TAG = re.compile(r"<[^>]+>")

#: 忽略的纯符号文本（加号、箭头等），它们不是物质名称
_SYMBOL_TEXTS = {"+", "-", "×", "÷", "→", "="}


@dataclass
class ParsedSubstance:
    """InDraw 里识别出的一个物质（分子）。"""

    smiles: str
    formula: str
    name: str
    molfile: str
    x: float
    coefficient: int = 1


@dataclass
class ParsedEquation:
    """一份 InDraw 反应文件解析出的方程式。"""

    reactants: list[ParsedSubstance] = field(default_factory=list)
    products: list[ParsedSubstance] = field(default_factory=list)
    is_balanced: bool | None = None
    balance_message: str = ""
    element_delta: dict[str, int] = field(default_factory=dict)


def is_indraw(content: bytes) -> bool:
    """判断是否为 InDraw 压缩格式。"""
    return content[: len(INDRAW_HEADER)].decode("ascii", errors="ignore") == INDRAW_HEADER


def decompress(content: bytes) -> str:
    """解压 InDraw 内容，返回「JSON 元数据 + MDL」的文本。"""
    try:
        text = content.decode("utf-8", errors="replace").strip()
        lines = text.splitlines()
        payload = "".join(line.strip() for line in lines[1:])
        raw = base64.b64decode(payload)
        return gzip.decompress(raw).decode("utf-8", errors="replace")
    except (ValueError, OSError, IndexError) as error:
        raise AppException(status_code=400, message=f"InDraw 文件解压失败：{error}") from error


def _extract_metadata(text: str) -> dict[str, Any]:
    """从解压内容里取出 InDraw 的 JSON 元数据（箭头、分组、电荷、文字）。"""
    start = text.find("{")
    end = text.find("}\n")
    if start < 0 or end < 0 or end <= start:
        return {}
    try:
        raw = json.loads(text[start : end + 1])
        return raw if isinstance(raw, dict) else {}
    except json.JSONDecodeError:
        logger.warning("in_draw metadata is not valid json", extra={"biz_module": "research"})
        return {}


def _load_nested(value: Any) -> Any:
    """InDraw 的 JSON 里常常把对象再序列化成字符串，这里统一解一层。"""
    if isinstance(value, str):
        try:
            return json.loads(value)
        except json.JSONDecodeError:
            return value
    return value


def _arrow_and_groups(meta: dict[str, Any]) -> tuple[float | None, dict[str, str], str | None]:
    """解析箭头中心 x、groupFlag→左右侧映射、箭头自身的 groupFlag。"""
    arrow_x: float | None = None
    arrow_group: str | None = None
    arrow = _load_nested(meta.get("straightArrow"))
    if isinstance(arrow, dict):
        try:
            arrow_x = (float(arrow["startPoint"]["x"]) + float(arrow["endPoint"]["x"])) / 2
        except (KeyError, TypeError, ValueError):
            arrow_x = None
        arrow_group = arrow.get("groupFlag")

    groups: dict[str, str] = {}
    raw_texts = meta.get("textfieldes")
    if isinstance(raw_texts, str) and arrow_x is not None:
        for index, part in enumerate(raw_texts.split(";{")):
            chunk = part if index == 0 else "{" + part
            try:
                text_field = json.loads(chunk)
            except json.JSONDecodeError:
                continue
            group_flag = text_field.get("groupFlag")
            center = text_field.get("center") or {}
            x_pos = center.get("x")
            if not group_flag or group_flag == "False" or group_flag == arrow_group or x_pos is None:
                continue
            try:
                groups[str(group_flag)] = "reactant" if float(x_pos) < arrow_x else "product"
            except (TypeError, ValueError):
                continue
    return arrow_x, groups, (str(arrow_group) if arrow_group else None)


def _text_names(meta: dict[str, Any], arrow_group: str | None) -> dict[str, str]:
    """从文本框提取物质名称（按 groupFlag 归位）。"""
    names: dict[str, str] = {}
    raw_texts = meta.get("textfieldes")
    if not isinstance(raw_texts, str):
        return names
    for index, part in enumerate(raw_texts.split(";{")):
        chunk = part if index == 0 else "{" + part
        try:
            text_field = json.loads(chunk)
        except json.JSONDecodeError:
            continue
        group_flag = text_field.get("groupFlag")
        if not group_flag or group_flag == "False" or str(group_flag) == arrow_group:
            continue
        raw_value = text_field.get("value", "")
        text = " ".join(_HTML_TAG.sub(" ", str(raw_value)).split())
        if text and text not in _SYMBOL_TEXTS:
            names[str(group_flag)] = text
    return names


def _atom_charges(meta: dict[str, Any]) -> dict[int, int]:
    """从 chargeLabel 读取形式电荷（键是原子的位置下标）。"""
    charges: dict[int, int] = {}
    raw = _load_nested(meta.get("chargeLabel"))
    if not isinstance(raw, dict):
        return charges
    for key, info in raw.items():
        try:
            index = int(key)
        except (TypeError, ValueError):
            continue
        if isinstance(info, dict) and info.get("value") is not None:
            try:
                charges[index] = int(info["value"])
            except (TypeError, ValueError):
                continue
    return charges


@dataclass
class _MdlBlock:
    atoms: list[dict[str, Any]]
    atom_ids: list[str | None]
    bonds: list[dict[str, int]]
    superatoms: list[tuple[str, list[int]]]


def _parse_mdl(text: str) -> _MdlBlock | None:
    """解析 MDL V2000 块：原子（含 ID）、键、超原子组。"""
    lines = text.splitlines()
    counts_index = -1
    for index, line in enumerate(lines):
        if "V2000" in line and len(line) >= 6 and line[:3].strip().isdigit():
            counts_index = index
            break
    if counts_index < 0:
        return None

    try:
        atom_total = int(lines[counts_index][:3])
        bond_total = int(lines[counts_index][3:6])
    except (ValueError, IndexError):
        return None

    atoms: list[dict[str, Any]] = []
    atom_ids: list[str | None] = []
    for offset in range(atom_total):
        position = counts_index + 1 + offset
        if position >= len(lines):
            break
        raw_line = lines[position]
        line = raw_line.split("#", 1)[0].rstrip()
        parts = line.split()
        if len(parts) < 4:
            atoms.append({"x": 0.0, "y": 0.0, "z": 0.0, "element": "C", "charge": 0})
            atom_ids.append(None)
            continue
        try:
            x, y, z = float(parts[0]), float(parts[1]), float(parts[2])
        except ValueError:
            x = y = z = 0.0
        atoms.append({"x": x, "y": y, "z": z, "element": parts[3][:2], "charge": 0})
        matched = _ATOM_ID.search(raw_line)
        atom_ids.append(matched.group(1) if matched else None)

    bonds: list[dict[str, int]] = []
    bond_start = counts_index + 1 + atom_total
    for offset in range(bond_total):
        position = bond_start + offset
        if position >= len(lines):
            break
        parts = lines[position].split("#", 1)[0].split()
        if len(parts) < 3:
            continue
        try:
            atom1 = int(parts[0]) - 1
            atom2 = int(parts[1]) - 1
            bond_type = int(parts[2])
        except ValueError:
            continue
        if 0 <= atom1 < len(atoms) and 0 <= atom2 < len(atoms):
            bonds.append({"atom1": atom1, "atom2": atom2, "type": bond_type})

    # 超原子组：绘图工具把「一个盐/水合物」当作一个物质，原子之间可能没有键，
    # 只靠 M SAL（原子清单）+ M SMT（标签）声明，必须单独读出来。
    superatoms: list[tuple[str, list[int]]] = []
    pending_atoms: list[int] | None = None
    for raw_line in lines[counts_index:]:
        stripped = raw_line.strip()
        sal = _SUPERATOM_ATOMS.match(stripped)
        if sal:
            pending_atoms = [int(token) - 1 for token in sal.group(1).split()]
            continue
        smt = _SUPERATOM_LABEL.match(stripped)
        if smt and pending_atoms:
            superatoms.append((smt.group(1).strip(), pending_atoms))
            pending_atoms = None

    return _MdlBlock(atoms=atoms, atom_ids=atom_ids, bonds=bonds, superatoms=superatoms)


def _build_molecule(block: _MdlBlock, charges: dict[int, int]) -> Any:
    """用 RDKit 按原子与键重建分子；电荷来自 InDraw 元数据。"""
    from rdkit import Chem

    editable = Chem.RWMol()
    for index, atom_data in enumerate(block.atoms):
        atom = Chem.Atom(atom_data["element"] or "C")
        if index in charges:
            atom.SetFormalCharge(charges[index])
        editable.AddAtom(atom)

    bond_types = {1: Chem.BondType.SINGLE, 2: Chem.BondType.DOUBLE, 3: Chem.BondType.TRIPLE}
    for bond in block.bonds:
        editable.AddBond(bond["atom1"], bond["atom2"], bond_types.get(bond["type"], Chem.BondType.SINGLE))

    mol = editable.GetMol()
    # InDraw 的图常带缺失价态，严格消毒会失败；这里只做属性缓存，能算分子式即可
    try:
        Chem.SanitizeMol(mol)
    except Exception:  # noqa: BLE001 - RDKit 抛的是通用异常，失败时降级继续
        try:
            mol.UpdatePropertyCache(strict=False)
            Chem.SanitizeMol(mol, catchErrors=True)
        except Exception:  # noqa: BLE001
            logger.warning("in_draw molecule sanitize failed", extra={"biz_module": "research"})
    return mol


def _submol_for_atoms(mol: Any, atom_indices: list[int]) -> Any:
    """取出分子里指定原子的子结构（超原子组靠它当一个物质）。"""
    from rdkit import Chem

    keep = set(atom_indices)
    editable = Chem.RWMol()
    remap: dict[int, int] = {}
    for old_index in atom_indices:
        remap[old_index] = editable.AddAtom(mol.GetAtomWithIdx(old_index))
    for bond in mol.GetBonds():
        begin, end = bond.GetBeginAtomIdx(), bond.GetEndAtomIdx()
        if begin in keep and end in keep:
            editable.AddBond(remap[begin], remap[end], bond.GetBondType())
    return editable.GetMol()


def _molfile_for_atoms(atom_indices: list[int], block: _MdlBlock) -> str:
    """为单个物质生成独立的 MDL Molfile 文本。"""
    old_to_new = {old_index: new_index + 1 for new_index, old_index in enumerate(atom_indices)}
    inner_bonds = [b for b in block.bonds if b["atom1"] in old_to_new and b["atom2"] in old_to_new]

    lines = ["", "", "", f"{len(atom_indices):3d}{len(inner_bonds):3d}  0  0  0  0  0  0  0  0999 V2000"]
    for old_index in atom_indices:
        atom = block.atoms[old_index]
        charge = atom.get("charge", 0)
        charge_code = 3 if charge == 1 else 7 if charge == -1 else 0
        lines.append(
            f"{atom['x']:10.4f}{atom['y']:10.4f}{atom.get('z', 0.0):10.4f} "
            f"{atom['element']:<3s} 0  {charge_code}  0  0  0  0  0  0  0  0  0  0"
        )
    for bond in inner_bonds:
        lines.append(f"{old_to_new[bond['atom1']]:3d}{old_to_new[bond['atom2']]:3d}{bond['type']:3d}  0  0  0  0")
    lines.append("M  END")
    return "\n".join(lines)


def _formula_of(smiles: str, mol: Any) -> str:
    """分子式（RDKit 会补齐隐式氢，比按元素数原子更准）。

    优先从 SMILES 重建分子再算：InDraw 的原始分子常因价态问题消毒不完整，
    直接 CalcMolFormula 会抛异常；而 SMILES 能生成说明结构可读，重建后必然干净。
    """
    from rdkit import Chem
    from rdkit.Chem import rdMolDescriptors

    if smiles:
        rebuilt = Chem.MolFromSmiles(smiles)
        if rebuilt is not None:
            try:
                return rdMolDescriptors.CalcMolFormula(rebuilt)
            except Exception:  # noqa: BLE001 - 回退到原始分子的式量计算
                logger.warning(
                    "in_draw formula calc from smiles failed",
                    exc_info=True,
                    extra={"biz_module": "research", "smiles": smiles[:120]},
                )
    try:
        mol.UpdatePropertyCache(strict=False)
        return rdMolDescriptors.CalcMolFormula(mol)
    except Exception:  # noqa: BLE001
        logger.warning(
            "in_draw formula calc failed",
            exc_info=True,
            extra={"biz_module": "research", "smiles": smiles[:120]},
        )
        return ""


def _element_counts(formula: str) -> dict[str, int]:
    """把分子式拆成元素计数，用于配平比较。"""
    counts: dict[str, int] = {}
    for symbol, number in re.findall(r"([A-Z][a-z]?)(\d*)", formula):
        if not symbol:
            continue
        counts[symbol] = counts.get(symbol, 0) + (int(number) if number else 1)
    return counts


def parse_indraw(content: bytes) -> ParsedEquation | None:
    """解析 InDraw 反应文件；无法识别时返回 None（交给通用 MDL 解析）。"""
    text = decompress(content)
    meta = _extract_metadata(text)
    block = _parse_mdl(text)
    if block is None or not block.atoms:
        return None

    charges = _atom_charges(meta)
    for index, charge in charges.items():
        if 0 <= index < len(block.atoms):
            block.atoms[index]["charge"] = charge

    mol = _build_molecule(block, charges)
    _, groups, arrow_group = _arrow_and_groups(meta)
    names = _text_names(meta, arrow_group)

    from rdkit import Chem

    components: list[dict[str, Any]] = []
    grouped: set[int] = set()

    # 超原子组优先成组（一个盐/水合物是一个物质）
    for label, atom_indices in block.superatoms:
        grouped.update(atom_indices)
        sub = _submol_for_atoms(mol, atom_indices)
        smiles = _safe_smiles(sub)
        components.append(
            {
                "atom_indices": list(atom_indices),
                "smiles": smiles,
                "formula": _formula_of(smiles, sub),
                "name": label,
                "x": sum(block.atoms[i]["x"] for i in atom_indices) / max(len(atom_indices), 1),
            }
        )

    # 其余按连通分量切分
    for fragment in Chem.GetMolFrags(mol, asMols=False):
        atom_indices = [index for index in fragment if index not in grouped]
        if not atom_indices:
            continue
        sub = _submol_for_atoms(mol, atom_indices)
        smiles = _safe_smiles(sub)
        components.append(
            {
                "atom_indices": atom_indices,
                "smiles": smiles,
                "formula": _formula_of(smiles, sub),
                "name": "",
                "x": sum(block.atoms[i]["x"] for i in atom_indices) / max(len(atom_indices), 1),
            }
        )

    if not components:
        return None

    # 用带标签的物质界定箭头左右边界：落在两侧之外的才是计量物质，
    # 夹在中间的（画在箭头上下）是试剂/条件，不参与配平。
    for component in components:
        side = None
        for index in component["atom_indices"]:
            if index < len(block.atom_ids) and block.atom_ids[index]:
                side = groups.get(str(block.atom_ids[index]))
                if side:
                    break
        component["side"] = side
        if not component["name"] and side:
            # 名称按 groupFlag 归位：原子 ID 与文本框 groupFlag 同源
            for index in component["atom_indices"]:
                if index < len(block.atom_ids) and block.atom_ids[index]:
                    name = names.get(str(block.atom_ids[index]))
                    if name:
                        component["name"] = name
                        break

    left_xs = [c["x"] for c in components if c["side"] == "reactant"]
    right_xs = [c["x"] for c in components if c["side"] == "product"]
    arrow_left = max(left_xs) if left_xs else None
    arrow_right = min(right_xs) if right_xs else None

    reactants: list[ParsedSubstance] = []
    products: list[ParsedSubstance] = []
    for component in components:
        if arrow_left is not None and arrow_right is not None:
            if component["x"] <= arrow_left:
                side = "reactant"
            elif component["x"] >= arrow_right:
                side = "product"
            else:
                continue  # 箭头范围的中间：试剂或反应条件
        else:
            side = component["side"] or "reactant"

        substance = ParsedSubstance(
            smiles=component["smiles"],
            formula=component["formula"],
            name=component["name"],
            molfile=_molfile_for_atoms(component["atom_indices"], block),
            x=component["x"],
        )
        (products if side == "product" else reactants).append(substance)

    equation = ParsedEquation(
        reactants=_deduplicate(reactants),
        products=_deduplicate(products),
    )
    _fill_balance(equation)
    return equation


def _safe_smiles(mol: Any) -> str:
    from rdkit import Chem

    try:
        return Chem.MolToSmiles(mol)
    except Exception:  # noqa: BLE001
        logger.warning("in_draw smiles generation failed", exc_info=True, extra={"biz_module": "research"})
        return ""


def _deduplicate(substances: list[ParsedSubstance]) -> list[ParsedSubstance]:
    """同一 SMILES 合并为一个物质并累加系数。"""
    merged: dict[str, ParsedSubstance] = {}
    for substance in substances:
        key = substance.smiles or substance.formula or substance.molfile
        existing = merged.get(key)
        if existing is None:
            merged[key] = substance
        else:
            existing.coefficient += 1
    return list(merged.values())


def _fill_balance(equation: ParsedEquation) -> None:
    """按两侧元素总量判断配平，并给出缺哪个元素的说明。"""
    left: dict[str, int] = {}
    right: dict[str, int] = {}
    for substance in equation.reactants:
        for symbol, count in _element_counts(substance.formula).items():
            left[symbol] = left.get(symbol, 0) + count * substance.coefficient
    for substance in equation.products:
        for symbol, count in _element_counts(substance.formula).items():
            right[symbol] = right.get(symbol, 0) + count * substance.coefficient

    if not equation.reactants or not equation.products:
        equation.is_balanced = None
        equation.balance_message = "箭头一侧没有识别到物质，无法校验配平"
        return

    delta = {symbol: left.get(symbol, 0) - right.get(symbol, 0) for symbol in set(left) | set(right)}
    nonzero = {symbol: value for symbol, value in delta.items() if value != 0}
    equation.element_delta = nonzero
    if nonzero:
        equation.is_balanced = False
        equation.balance_message = "未配平：" + "；".join(
            f"{symbol} 左 {value:+d}" for symbol, value in sorted(nonzero.items())
        )
    else:
        equation.is_balanced = True
        equation.balance_message = "已配平"
