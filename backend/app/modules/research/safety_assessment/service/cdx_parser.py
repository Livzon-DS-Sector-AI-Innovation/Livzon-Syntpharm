"""ChemDraw 二进制 `.cdx` 解析（移植自原 safety-assessment 系统）。

`.cdx` 是 ChemDraw 的私有二进制格式，RDKit 读不了，必须借 OpenBabel：
`pybel.readfile('cdx', path)` 把整份绘图读成若干分子，反应则输出带 `>>` 的
反应 SMILES（`反应物>试剂>产物`）。本模块只做「读 → 拆反应式 → 组装物质」，
配平与去重复用 `in_draw_parser` 里同一套纯函数，保证两种格式结论一致。

OpenBabel 只能读 cdx、不能写 cdx，因此无法在测试里动态造样例，
真实解析的验收依赖一份 ChemDraw 导出的 .cdx 文件。
"""

from __future__ import annotations

import logging
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

from app.core.exceptions import AppException
from app.modules.research.safety_assessment.service.in_draw_parser import (
    ParsedEquation,
    ParsedSubstance,
    _deduplicate,
    _element_counts,
    _fill_balance,
)

logger = logging.getLogger(__name__)

#: 隔离子进程脚本；OpenBabel 遇到坏文件会 abort，必须放到子进程里跑
_WORKER = Path(__file__).with_name("cdx_worker.py")
#: 单个 .cdx 的解析上限（正常文件毫秒级完成，超时说明文件异常）
_TIMEOUT_SECONDS = 30


def _openbabel() -> Any:
    """延迟导入 OpenBabel：未安装时只影响 .cdx，不影响其它格式。"""
    try:
        from openbabel import pybel  # type: ignore[import-untyped]
    except ImportError as error:  # pragma: no cover - 环境缺依赖时才会走到
        raise AppException(
            status_code=500,
            message="服务器未安装 OpenBabel，暂时无法解析 .cdx，请先另存为 .cdxml",
        ) from error
    return pybel


def _read_reaction_smiles(path: str) -> list[str]:
    """在子进程里读 .cdx，返回含 `>` 的反应 SMILES 列表。

    OpenBabel 对损坏文件会在 C 层 abort，直接把主进程带走，所以这里必须隔离：
    子进程崩了只是一个非 0 退出码，主进程转成 400 提示即可。
    """
    try:
        completed = subprocess.run(  # noqa: S603 - 参数固定，路径来自临时文件
            [sys.executable, str(_WORKER), path],
            capture_output=True,
            text=True,
            timeout=_TIMEOUT_SECONDS,
            check=False,
        )
    except subprocess.TimeoutExpired as error:
        raise AppException(status_code=400, message=".cdx 解析超时，请确认文件是否过大或已损坏") from error
    except OSError as error:
        raise AppException(status_code=500, message=f".cdx 解析进程启动失败：{error}") from error

    if completed.returncode != 0:
        reason = (completed.stderr or "").strip().splitlines()
        detail = reason[-1] if reason else f"退出码 {completed.returncode}"
        logger.warning(
            "cdx worker failed",
            extra={"biz_module": "research", "returncode": completed.returncode, "reason": detail[:200]},
        )
        raise AppException(
            status_code=400,
            message=".cdx 解析失败：文件可能已损坏或不是 ChemDraw 格式，请尝试另存为 .cdxml",
        )

    return [line.strip() for line in (completed.stdout or "").splitlines() if ">" in line]


def _substances_from_smiles_part(part: str) -> list[ParsedSubstance]:
    """把 `A.B` 这样的 SMILES 片段拆成物质，分子式用 RDKit 计算。"""
    from rdkit import Chem
    from rdkit.Chem import rdMolDescriptors

    items: list[ParsedSubstance] = []
    for raw in part.split("."):
        smiles = raw.strip()
        if not smiles:
            continue
        mol = Chem.MolFromSmiles(smiles)
        if mol is None:
            logger.warning(
                "cdx smiles fragment ignored",
                extra={"biz_module": "research", "fragment": smiles[:60]},
            )
            continue
        try:
            formula = rdMolDescriptors.CalcMolFormula(mol)
        except Exception:  # noqa: BLE001
            logger.warning(
                "cdx formula calc failed",
                exc_info=True,
                extra={"biz_module": "research", "smiles": smiles[:120]},
            )
            formula = ""
        items.append(
            ParsedSubstance(
                smiles=smiles,
                formula=formula,
                name="",  # ChemDraw 不提供物质名，名称由工艺描述或人工补
                molfile="",
                x=0.0,
            )
        )
    return items


def _equation_from_reaction_smiles(smiles: str) -> ParsedEquation | None:
    """`反应物>试剂>产物` → ParsedEquation；第二段（试剂）不参与配平。"""
    parts = smiles.split(">")
    if len(parts) < 3:
        return None
    reactants = _substances_from_smiles_part(parts[0])
    products = _substances_from_smiles_part(parts[2])
    if not reactants and not products:
        return None

    equation = ParsedEquation(
        reactants=_deduplicate(reactants),
        products=_deduplicate(products),
    )
    _fill_balance(equation)
    return equation


def parse_cdx(content: bytes) -> ParsedEquation | None:
    """解析 .cdx，返回第一个反应；没有反应结构时返回 None。"""
    _openbabel()  # 先确认依赖存在：未安装时给出明确提示，而不是让子进程静默失败

    tmp_path = ""
    try:
        with tempfile.NamedTemporaryFile(suffix=".cdx", delete=False) as tmp:
            tmp.write(content)
            tmp_path = tmp.name

        for smiles in _read_reaction_smiles(tmp_path):
            equation = _equation_from_reaction_smiles(smiles)
            if equation is not None:
                return equation
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.unlink(tmp_path)

    return None


def total_element_counts(substances: list[ParsedSubstance]) -> dict[str, int]:
    """给定物质的元素总量（含化学计量系数），供上层判断配平。"""
    totals: dict[str, int] = {}
    for item in substances:
        for symbol, count in _element_counts(item.formula).items():
            totals[symbol] = totals.get(symbol, 0) + count * item.coefficient
    return totals
