"""从工艺描述里抽取「物料的投料质量 / 当量」。

为什么需要：物料表的当量、质量是报告表1 的两列，也是三废估量的依据；但录物料时
通常只有名称和结构式，数字都写在工艺描述里（「加入甲醇336 mL（265 g，11.7 V）」
「哌啶24.32 g（1.59当量）」）。手工逐条填 10 多个物料既慢又容易错。

做法：确定性规则，不调模型——
1. 先按名称长度倒序在描述里找提及位置（避免「水」在「无水乙醇」里被误命中）；
2. 每个提及往后取 60 字窗口，取第一个 `数字 g/kg` 作为质量（优先 g，避免把体积当质量）；
3. 窗口里找 `数字 当量` 作为当量。

结果先给前端预览，人确认后才写库，并且只填空白字段（不覆盖手工录入）。
"""

from __future__ import annotations

import logging
import re
import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.research.safety_assessment.models import SaMaterial

logger = logging.getLogger(__name__)

#: 每个提及往后看多少字（还要在下一个物料名 / 句读处截断）
_WINDOW = 40
#: 紧跟在名称后的质量（必须先出现数字，隔了别的文字就不是这个物料的量）
_MASS_IMMEDIATE = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*(kg|g)(?![a-zA-Z])", re.I)
#: 紧跟名称的体积，质量通常写在后面的括号里（甲醇336 mL（265 g））
_VOLUME_IMMEDIATE = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*(mL|L)(?![a-zA-Z])", re.I)
#: 体积后括号里的质量
_MASS_IN_PAREN = re.compile(r"[（(]\s*(\d+(?:\.\d+)?)\s*(kg|g)(?![a-zA-Z])", re.I)
#: 当量：只认括号里的「X 当量」，避免抓到隔壁物料的当量
_EQUIV = re.compile(r"[（(]\s*(\d+(?:\.\d+)?)\s*(?:当量|eq)", re.I)
#: 句子/分句边界：窗口到这里就停，不能跨到下一句话
_STOP = re.compile(r"[。；;\n，,]")
#: 名称前面的质量/当量（「配制22.08 g碳酸钾（0.89当量）」这类倒装写法）
_MASS_BEFORE = re.compile(r"(\d+(?:\.\d+)?)\s*(kg|g)(?![a-zA-Z])\s*$", re.I)
_EQUIV_BEFORE = re.compile(r"(\d+(?:\.\d+)?)\s*(?:当量|eq)\s*$", re.I)


@dataclass
class QuantityProposal:
    """一条待确认的抽取结果。"""

    material_id: uuid.UUID
    name: str
    role: str
    current_mass: float | None
    current_equivalents: float | None
    mass: float | None
    equivalents: float | None
    volume: str | None
    snippet: str

    def as_dict(self) -> dict[str, Any]:
        return {
            "material_id": str(self.material_id),
            "name": self.name,
            "role": self.role,
            "current_mass": self.current_mass,
            "current_equivalents": self.current_equivalents,
            "mass": self.mass,
            "equivalents": self.equivalents,
            "volume": self.volume,
            "snippet": self.snippet,
            # 只填空白字段：已经有值的不建议改，界面据此标灰
            "fillable": self.current_mass is None or self.current_equivalents is None,
        }


def _name_candidates(material: Any) -> list[str]:
    """物料的匹配名：规范名 + 别名（别名多个用 / 分隔）。"""
    candidates = [(material.name or "").strip()]
    for part in str(getattr(material, "alias", "") or "").replace("；", "/").replace(";", "/").split("/"):
        part = part.strip()
        if part:
            candidates.append(part)
    return [item for item in candidates if item]


def _mentions(text: str, names: list[str]) -> dict[str, list[int]]:
    """按名称找提及位置；长名先去占位，避免短名命中长名内部。"""
    taken: list[tuple[int, int]] = []
    found: dict[str, list[int]] = {}
    for name in sorted(set(names), key=len, reverse=True):
        for match in re.finditer(re.escape(name), text):
            start, end = match.span()
            if any(start < t_end and end > t_start for t_start, t_end in taken):
                continue
            taken.append((start, end))
            found.setdefault(name, []).append(start)
    return found


def extract_quantities(
    process_description: str | None, materials: list[SaMaterial]
) -> list[QuantityProposal]:
    """从描述里抽出每个物料的质量/当量（不改数据）。

    只认「紧跟在名称后面」的数字：隔了别的文字就不是这个物料的量。
    早期版本取固定 60 字窗口，结果把下一句话里别的物料的质量算进来了
    （「水淋洗」取到了「80-100 g」），所以必须做严格相邻 + 句读截断。
    """
    text = process_description or ""
    if not text:
        return []

    # 规范名 + 别名一起匹配：物料名是「6-氯嘧啶-2,4-二胺」，
    # 描述里可能写代号（MN-SMA DM002 B）或另一种命名（2,4-二氨基-6-氯嘧啶）。
    names: list[str] = []
    for material in materials:
        for candidate in _name_candidates(material):
            if candidate not in names:
                names.append(candidate)
    positions = _mentions(text, names)
    all_starts = sorted({pos for starts in positions.values() for pos in starts})

    proposals: list[QuantityProposal] = []
    for material in materials:
        name = (material.name or "").strip()
        # 位置要连同「命中的是哪个名字」一起记：别名与规范名长度不同，
        # 用规范名长度算窗口会错位（「2,4-二氨基-6-氯嘧啶40 g」会从「啶40 g」开始读）。
        starts: list[tuple[int, int]] = []
        for candidate in _name_candidates(material):
            for start in positions.get(candidate) or []:
                starts.append((start, len(candidate)))
        starts.sort()
        if not starts:
            continue

        mass: float | None = None
        equivalents: float | None = None
        volume: str | None = None
        snippet = ""
        for start, name_len in starts:
            tail_start = start + name_len
            # 窗口终点：下一个物料提及 / 句读 / 40 字上限，三者取最小
            limit = min(tail_start + _WINDOW, len(text))
            for other in all_starts:
                if other > tail_start:
                    limit = min(limit, other)
                    break
            window = text[tail_start:limit]
            stop = _STOP.search(window)
            if stop:
                window = window[: stop.start()]
            mass_end = 0

            if mass is None:
                immediate = _MASS_IMMEDIATE.match(window)
                if immediate:
                    value = float(immediate.group(1))
                    if immediate.group(2).lower() == "kg":
                        value *= 1000
                    mass = value
                    mass_end = immediate.end()
                    snippet = (name + window[: mass_end]).strip()
                else:
                    volume_match = _VOLUME_IMMEDIATE.match(window)
                    if volume_match:
                        volume = f"{volume_match.group(1)} {volume_match.group(2)}"
                        paren = _MASS_IN_PAREN.search(window)
                        if paren:
                            value = float(paren.group(1))
                            if paren.group(2).lower() == "kg":
                                value *= 1000
                            mass = value
                            mass_end = paren.end()
                            snippet = (name + window[: mass_end]).strip()
                        elif not snippet:
                            snippet = (name + window[: volume_match.end()]).strip()

            # 当量只认「紧跟在自己质量后面的括号」，或「紧贴名称前面的 X 当量」；
            # 否则会把隔壁物料的当量算进来（水溶液(0.6当量) 的 0.6 属于亚硫酸钠）
            if equivalents is None and mass_end:
                after = window[mass_end : mass_end + 16]
                equiv_match = _EQUIV.match(after.strip()) or _EQUIV.search(after)
                if equiv_match and after.strip().startswith(("（", "(")):
                    equivalents = float(equiv_match.group(1))
            if equivalents is None and mass is None:
                head_start = max(0, start - 16)
                head = text[head_start:start]
                stop_head = _STOP.search(head)
                if stop_head:
                    head = head[stop_head.end() :]
                before = _EQUIV_BEFORE.search(head)
                if before:
                    equivalents = float(before.group(1))

            if mass is None:
                # 倒装写法：「配制22.08 g碳酸钾（0.89当量）」
                head_start = max(0, start - 16)
                head = text[head_start:start]
                stop_head = _STOP.search(head)
                if stop_head:
                    head = head[stop_head.end() :]
                before = _MASS_BEFORE.search(head)
                if before:
                    value = float(before.group(1))
                    if before.group(2).lower() == "kg":
                        value *= 1000
                    mass = value
                    snippet = (head.strip() + name).strip()
                    if equivalents is None:
                        after = window[:16]
                        equiv_after = _EQUIV.search(after)
                        if equiv_after and after.lstrip().startswith(("（", "(")):
                            equivalents = float(equiv_after.group(1))

            if mass is not None and equivalents is not None:
                break

        if mass is None and equivalents is None and volume is None:
            continue
        proposals.append(
            QuantityProposal(
                material_id=material.id,
                name=name,
                role=material.role,
                current_mass=material.mass,
                current_equivalents=material.equivalents,
                mass=mass,
                equivalents=equivalents,
                volume=volume,
                snippet=snippet or name,
            )
        )
    return proposals


async def apply_quantities(
    db: AsyncSession, reaction_id: uuid.UUID, items: list[dict[str, Any]], user_id: Any = None
) -> dict[str, Any]:
    """把用户确认过的值写回物料；只填空白，不覆盖已有值。"""
    materials = {
        str(row.id): row
        for row in (
            await db.execute(
                select(SaMaterial).where(
                    SaMaterial.reaction_id == reaction_id, SaMaterial.is_deleted.is_(False)
                )
            )
        ).scalars()
    }

    updated = 0
    changed: list[dict[str, Any]] = []
    for item in items:
        material = materials.get(str(item.get("material_id") or ""))
        if material is None:
            continue
        fields: dict[str, Any] = {}
        mass = item.get("mass")
        equivalents = item.get("equivalents")
        if mass is not None and material.mass is None:
            material.mass = float(mass)
            fields["mass"] = material.mass
        if equivalents is not None and material.equivalents is None:
            material.equivalents = float(equivalents)
            fields["equivalents"] = material.equivalents
        if fields:
            material.updated_by = user_id
            updated += 1
            changed.append({"material_id": str(material.id), "name": material.name, **fields})

    if updated:
        await db.flush()
        logger.info(
            "material quantities applied",
            extra={"biz_module": "research", "reaction_id": str(reaction_id), "updated": updated},
        )
    return {"updated": updated, "changed": changed}
