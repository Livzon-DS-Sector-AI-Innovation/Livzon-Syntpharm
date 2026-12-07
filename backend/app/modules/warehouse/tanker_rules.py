"""槽车物料名称规则：匹配判定与维护。

命中规则的入库记录写入槽车专用管理表，未命中写入常规原料入库表。
匹配前统一做 NFKC 归一化、去空白、转小写，避免飞书里「30% 液甲」与
「30％液甲」这类差异导致漏分流。
"""

from __future__ import annotations

import logging
import unicodedata
from collections.abc import Iterable, Sequence
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException, DuplicateException, NotFoundException
from app.modules.warehouse.models import TankerMaterialRule
from app.modules.warehouse.repository import WarehouseRepository
from app.modules.warehouse.schemas import TankerMaterialRuleUpsert

logger = logging.getLogger(__name__)

MODULE = "warehouse"
MATCH_MODE_EXACT = "exact"
MATCH_MODE_CONTAINS = "contains"
VALID_MATCH_MODES = (MATCH_MODE_EXACT, MATCH_MODE_CONTAINS)


def normalize_material_name(value: str | None) -> str:
    """物料名称归一化：NFKC → 去所有空白 → 小写。"""
    if not value:
        return ""
    normalized = unicodedata.normalize("NFKC", value)
    return "".join(normalized.split()).lower()


def _rule_candidates(rule: TankerMaterialRule) -> list[str]:
    candidates = [rule.material_name]
    candidates.extend(rule.aliases or [])
    return [item for item in candidates if normalize_material_name(item)]


def match_tanker_material(
    material_name: str | None,
    rules: Sequence[TankerMaterialRule],
) -> TankerMaterialRule | None:
    """返回命中的槽车规则；exact 优先于 contains，同类按传入顺序。"""
    target = normalize_material_name(material_name)
    if not target:
        return None

    active_rules = [rule for rule in rules if rule.is_active]
    for rule in active_rules:
        if rule.match_mode != MATCH_MODE_EXACT:
            continue
        if any(normalize_material_name(item) == target for item in _rule_candidates(rule)):
            return rule

    for rule in active_rules:
        if rule.match_mode != MATCH_MODE_CONTAINS:
            continue
        if any(normalize_material_name(item) in target for item in _rule_candidates(rule)):
            return rule

    return None


def _normalize_aliases(aliases: Iterable[str] | None, *, material_name: str) -> list[str]:
    """别名去空、去重（归一化后去重），保留原始书写。"""
    seen = {normalize_material_name(material_name)}
    normalized_aliases: list[str] = []
    for alias in aliases or []:
        cleaned = (alias or "").strip()
        key = normalize_material_name(cleaned)
        if not key or key in seen:
            continue
        seen.add(key)
        normalized_aliases.append(cleaned)
    return normalized_aliases


class TankerRuleService:
    """槽车物料规则维护（页面可增删启停）。"""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repository = WarehouseRepository(session)

    async def list_rules(self, *, active_only: bool = False) -> list[TankerMaterialRule]:
        return await self.repository.list_tanker_rules(active_only=active_only)

    async def create_rule(self, payload: TankerMaterialRuleUpsert) -> TankerMaterialRule:
        material_name = (payload.material_name or "").strip()
        if not material_name:
            raise AppException(message="物料名称不能为空")
        if await self.repository.get_tanker_rule_by_name(material_name) is not None:
            raise DuplicateException("槽车物料规则", material_name)

        rule = TankerMaterialRule(
            material_name=material_name,
            match_mode=payload.match_mode,
            aliases=_normalize_aliases(payload.aliases, material_name=material_name),
            is_active=payload.is_active,
            remark=payload.remark,
        )
        self.session.add(rule)
        await self.session.flush()
        logger.info(
            "tanker rule created",
            extra={"biz_module": MODULE, "material_name": material_name},
        )
        return rule

    async def update_rule(self, rule_id: UUID, payload: TankerMaterialRuleUpsert) -> TankerMaterialRule:
        rule = await self.repository.get_tanker_rule(rule_id)
        if rule is None:
            raise NotFoundException("槽车物料规则", str(rule_id))

        material_name = (payload.material_name or "").strip()
        if not material_name:
            raise AppException(message="物料名称不能为空")
        duplicate = await self.repository.get_tanker_rule_by_name(material_name)
        if duplicate is not None and duplicate.id != rule.id:
            raise DuplicateException("槽车物料规则", material_name)

        rule.material_name = material_name
        rule.match_mode = payload.match_mode
        rule.aliases = _normalize_aliases(payload.aliases, material_name=material_name)
        rule.is_active = payload.is_active
        rule.remark = payload.remark
        await self.session.flush()
        # updated_at 由 onupdate=func.now() 生成，flush 后属性被标记过期，重新加载避免序列化时惰性 IO
        await self.session.refresh(rule)
        logger.info(
            "tanker rule updated",
            extra={"biz_module": MODULE, "rule_id": str(rule.id), "material_name": material_name},
        )
        return rule

    async def delete_rule(self, rule_id: UUID) -> TankerMaterialRule:
        rule = await self.repository.get_tanker_rule(rule_id)
        if rule is None:
            raise NotFoundException("槽车物料规则", str(rule_id))

        rule.is_deleted = True
        rule.is_active = False
        await self.session.flush()
        await self.session.refresh(rule)
        logger.info(
            "tanker rule deleted",
            extra={"biz_module": MODULE, "rule_id": str(rule.id)},
        )
        return rule
