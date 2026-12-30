"""物料重复检测：同一物质被录了多条（同 CAS，或没 CAS 时同名）。

为什么只提示不自动合并：中文化之后，「H2O（产物）」与「水（洗涤溶剂）」是同 CAS 的
两条物料，但它们角色不同、在物料表里各有意义，机械合并会把信息抹平。
所以这里只给出「疑似重复」清单，由人判断删哪条。

按 CAS 分组；没有 CAS 的按名称分组（内部代号本来就该各占一行，不会误判）。
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.research.safety_assessment.models import SaMaterial

#: 角色中文名，用于提示「这两条角色不同，可能不是重复」
ROLE_LABELS = {
    "reactant": "反应物",
    "product": "产物",
    "reagent": "试剂",
    "solvent": "溶剂",
    "catalyst": "催化剂",
    "impurity": "杂质",
}


@dataclass
class DuplicateGroup:
    """一组疑似重复的物料。"""

    key: str
    cas_number: str | None
    name: str
    members: list[dict[str, Any]] = field(default_factory=list)
    #: 角色不一致时提示「可能不是真重复」
    same_role: bool = True

    def as_dict(self) -> dict[str, Any]:
        return {
            "key": self.key,
            "cas_number": self.cas_number,
            "name": self.name,
            "same_role": self.same_role,
            "members": self.members,
        }


def find_duplicates(materials: list[SaMaterial]) -> list[DuplicateGroup]:
    """按 CAS（无 CAS 时按名称）分组，返回成员数 > 1 的组。"""
    buckets: dict[str, list[SaMaterial]] = {}
    order: list[str] = []
    for material in materials:
        cas = (material.cas_number or "").strip()
        name = (material.name or "").strip()
        if not cas and not name:
            continue
        key = f"cas:{cas}" if cas else f"name:{name}"
        if key not in buckets:
            buckets[key] = []
            order.append(key)
        buckets[key].append(material)

    groups: list[DuplicateGroup] = []
    for key in order:
        rows = buckets[key]
        if len(rows) < 2:
            continue
        roles = {(row.role or "") for row in rows}
        groups.append(
            DuplicateGroup(
                key=key,
                cas_number=(rows[0].cas_number or "").strip() or None,
                name=(rows[0].name or "").strip(),
                same_role=len(roles) == 1,
                members=[
                    {
                        "id": str(row.id),
                        "name": (row.name or "").strip(),
                        "cas_number": (row.cas_number or "").strip() or None,
                        "role": row.role,
                        "role_label": ROLE_LABELS.get(row.role or "", row.role or ""),
                        "mass": row.mass,
                        "equivalents": row.equivalents,
                    }
                    for row in rows
                ],
            )
        )
    return groups


async def list_duplicates(db: AsyncSession, reaction_id: uuid.UUID) -> list[DuplicateGroup]:
    rows = list(
        (
            await db.execute(
                select(SaMaterial)
                .where(SaMaterial.reaction_id == reaction_id, SaMaterial.is_deleted.is_(False))
                .order_by(SaMaterial.sort_order, SaMaterial.created_at)
            )
        ).scalars()
    )
    return find_duplicates(rows)
