"""按 SMILES 渲染结构式缩略图（物料表「结构」列用）。

原系统物料表第一列是 ChemDraw 风格的结构式小图。平台手上有 SMILES（来自结构文件解析
或 CAS 查询），用 RDKit 直接画成 PNG，前端以 data URI 内联显示——不需要额外的图片
接口与鉴权，也不占存储。

渲染按 SMILES 做进程内缓存：同一物质在多个反应里重复出现时只算一次。
"""

from __future__ import annotations

import base64
import logging
from functools import lru_cache
from io import BytesIO
from typing import Any

logger = logging.getLogger(__name__)

#: 缩略图尺寸（与原系统物料表的小图比例接近；像素放大再缩放，保证线条清晰）
_IMAGE_SIZE = (300, 210)
#: 缓存上限：物料通常几十个，512 足够且不会无界增长
_CACHE_SIZE = 512


@lru_cache(maxsize=_CACHE_SIZE)
def render_smiles_data_uri(smiles: str) -> str:
    """SMILES → PNG data URI；无法渲染时返回空串（前端显示分子式兜底）。"""
    value = (smiles or "").strip()
    if not value:
        return ""
    try:
        from rdkit import Chem
        from rdkit.Chem import Draw
    except ImportError:  # pragma: no cover - 环境缺 rdkit 时才走到
        logger.warning("rdkit 未安装，结构式缩略图不可用", extra={"biz_module": "research"})
        return ""

    try:
        mol = Chem.MolFromSmiles(value)
        if mol is None:
            return ""
        drawer = Draw.MolDraw2DCairo(*_IMAGE_SIZE)
        # rdkit 的 MolDrawOptions 属性在类型 stub 里被错误标注为 MolDrawOptions 本身，
        # 逐项赋值都会被判为 assignment 错误，这里按运行时真实类型标注为 Any。
        options: Any = drawer.drawOptions()
        options.clearBackground = True
        # 对齐原系统观感：黑白线条图（原系统用 useBWAtomPalette），白底、线条略粗
        options.useBWAtomPalette()
        options.setBackgroundColour((1.0, 1.0, 1.0, 1.0))
        options.bondLineWidth = 2
        options.minFontSize = 16
        options.maxFontSize = 26
        options.padding = 0.08
        options.additionalAtomLabelPadding = 0.06
        # 显示显式氢的杂原子标签（OH、NH2 等），与原系统结构图一致
        options.explicitMethyl = False
        Chem.rdDepictor.Compute2DCoords(mol)
        drawer.DrawMolecule(mol)
        drawer.FinishDrawing()
        png = drawer.GetDrawingText()
        return "data:image/png;base64," + base64.b64encode(png).decode("ascii")
    except Exception as error:  # noqa: BLE001 - 结构异常不能影响物料列表
        logger.warning(
            "结构式渲染失败",
            extra={"biz_module": "research", "reason": str(error)[:200]},
        )
        return ""


#: 方程式结构图尺寸（横向排布，宽度按物质数量自适应）
_EQ_UNIT = (200, 150)


def _build_reaction(reactants: list[str], products: list[str]) -> Any:
    """用 SMILES 列表构造 RDKit 反应对象；任一侧为空或全部无法解析时返回 None。"""
    from rdkit.Chem import rdChemReactions

    def to_mol(smiles: str) -> Any:
        from rdkit import Chem

        mol = Chem.MolFromSmiles((smiles or "").strip())
        if mol is None:
            return None
        Chem.rdDepictor.Compute2DCoords(mol)
        return mol

    left = [mol for mol in (to_mol(item) for item in reactants) if mol is not None]
    right = [mol for mol in (to_mol(item) for item in products) if mol is not None]
    if not left or not right:
        return None

    reaction = rdChemReactions.ChemicalReaction()
    for mol in left:
        reaction.AddReactantTemplate(mol)
    for mol in right:
        reaction.AddProductTemplate(mol)
    return reaction


def render_equation_data_uri(reactants: list[str], products: list[str]) -> str:
    """反应物 → 产物 的整行结构图（PNG data URI）；画不出来返回空串。"""
    if not reactants or not products:
        return ""
    try:
        from rdkit.Chem import Draw
    except ImportError:  # pragma: no cover - 环境缺 rdkit 时才走到
        return ""

    try:
        reaction = _build_reaction(reactants, products)
        if reaction is None:
            return ""
        image = Draw.ReactionToImage(reaction, subImgSize=_EQ_UNIT)  # type: ignore[no-untyped-call]  # rdkit 无 stub
        buffer = BytesIO()
        image.save(buffer, format="PNG")
        return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")
    except Exception as error:  # noqa: BLE001 - 结构异常不能影响页面
        logger.warning(
            "方程式结构图渲染失败",
            extra={"biz_module": "research", "reason": str(error)[:200]},
        )
        return ""


def _data_uri_to_bytes(data_uri: str) -> bytes | None:
    """data URI → 原始 PNG 字节；空串返回 None。"""
    if not data_uri or "," not in data_uri:
        return None
    try:
        return base64.b64decode(data_uri.split(",", 1)[1])
    except (ValueError, TypeError):
        return None


def structure_png(smiles: str) -> bytes | None:
    """物料结构式 PNG（复用 data URI 缓存，不重复渲染）。"""
    return _data_uri_to_bytes(render_smiles_data_uri(smiles or ""))


def equation_png(reactants: list[str], products: list[str]) -> bytes | None:
    """方程式结构图 PNG。"""
    return _data_uri_to_bytes(render_equation_data_uri(reactants, products))


def clear_cache() -> None:
    """测试用：清空渲染缓存。"""
    render_smiles_data_uri.cache_clear()
