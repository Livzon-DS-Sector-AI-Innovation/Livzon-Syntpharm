"""项目级报告的「合并同类项」聚合层。

背景：合并版项目报告此前是把各步骤的单步报告**拼接**在一起，于是同一类内容
（重点投料风险、物料储存、三废、建议措施）会按步骤各写一遍，重复且容易漏改。

本模块只做一件事：把「按步骤」的数据重排成「按维度」的数据，并保留
「适用步骤」以维持可追溯性（GxP 报告的底线）。

约束：
- 纯函数，不访问数据库、不生成 docx，便于单测；
- 输入是 `report.build_context()` 的产物（每个步骤一个 dict）；
- 等级冲突时取**较严**的一档，并在依据里保留各步骤原文。
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from app.modules.research.safety_assessment.constants import GRADE_LABELS, GRADE_UNKNOWN

#: 投料风险等级从轻到重（用于「取较严」）
_LEVEL_ORDER: dict[str, int] = {"low": 1, "medium": 2, "high": 3}
_LEVEL_LABELS: dict[str, str] = {"low": "低", "medium": "中", "high": "高"}

#: 三废类型排序：液→固→气
_WASTE_ORDER: dict[str, int] = {"废液": 1, "固废": 2, "废气": 3}


def step_label(context: Mapping[str, Any]) -> str:
    """统一步骤标签，如「第1步 MN-IN1」。"""
    return f"第{context.get('step_no')}步 {context.get('step_name') or ''}".strip()


def _worst_level(levels: Sequence[str]) -> str:
    best = "low"
    for level in levels:
        if _LEVEL_ORDER.get(level, 0) > _LEVEL_ORDER.get(best, 0):
            best = level
    return best


# ---------------------------------------------------------------- 物料（合并物质）
@dataclass
class MaterialGroup:
    """同一物质跨步骤只保留一行；各步骤的角色/当量分别记录。"""

    name: str
    cas_number: str = ""
    fire_class: str = ""
    physical_state: str = ""
    role_labels: list[str] = field(default_factory=list)
    steps: list[str] = field(default_factory=list)
    #: 步骤 → 「角色 当量/质量」摘要，例如 {"第1步 MN-IN1": "溶剂 5V"}
    usage_by_step: dict[str, str] = field(default_factory=dict)


def aggregate_materials(contexts: Sequence[Mapping[str, Any]]) -> list[MaterialGroup]:
    """按 (CAS, 名称) 合并物料；同一物质在不同步骤当量不同则并列展示。"""
    groups: dict[tuple[str, str], MaterialGroup] = {}
    for context in contexts:
        label = step_label(context)
        for row in context.get("materials") or []:
            name = str(row.get("name") or "").strip()
            if not name:
                continue
            cas = str(row.get("cas_number") or "").strip()
            key = (cas, name)
            group = groups.get(key)
            if group is None:
                group = MaterialGroup(
                    name=name,
                    cas_number=cas,
                    fire_class=str(row.get("fire_class") or ""),
                    physical_state=str(row.get("physical_state") or ""),
                )
                groups[key] = group
            role_label = str(row.get("role_label") or "").strip()
            if role_label and role_label not in group.role_labels:
                group.role_labels.append(role_label)
            if label not in group.steps:
                group.steps.append(label)
            amount = str(row.get("equivalents") or "").strip()
            mass = str(row.get("mass") or "").strip()
            parts = [part for part in (role_label, amount, f"{mass} g" if mass else "") if part]
            if parts:
                group.usage_by_step[label] = " ".join(parts)
    return list(groups.values())


# ---------------------------------------------------------------- 投料风险（合并关注点）
@dataclass
class FeedingGroup:
    """同一关注点（淬灭/控温要求/过滤…）合并为一条，等级取较严。"""

    step_desc: str
    level: str
    steps: list[str] = field(default_factory=list)
    #: 步骤 → (等级, 依据, 建议)
    detail_by_step: dict[str, tuple[str, str, str]] = field(default_factory=dict)

    @property
    def level_label(self) -> str:
        return _LEVEL_LABELS.get(self.level, self.level)

    @property
    def reason(self) -> str:
        """多个步骤依据不同时，按「步骤：依据」并列，便于评审追溯。"""
        reasons = {label: detail[1] for label, detail in self.detail_by_step.items() if detail[1]}
        if len(reasons) <= 1:
            return next(iter(reasons.values()), "")
        return "；".join(f"{label}：{text}" for label, text in reasons.items())

    @property
    def suggestion(self) -> str:
        seen: list[str] = []
        for _, _, suggestion in self.detail_by_step.values():
            if suggestion and suggestion not in seen:
                seen.append(suggestion)
        return "；".join(seen)


def aggregate_feeding(contexts: Sequence[Mapping[str, Any]]) -> list[FeedingGroup]:
    """按关注点合并投料风险；等级取较严，依据/建议去重后合并。"""
    groups: dict[str, FeedingGroup] = {}
    order: list[str] = []
    for context in contexts:
        label = step_label(context)
        for row in context.get("feeding_risks") or []:
            desc = str(row.get("step_desc") or "").strip()
            if not desc:
                continue
            level = str(row.get("risk_level") or "low")
            group = groups.get(desc)
            if group is None:
                group = FeedingGroup(step_desc=desc, level=level)
                groups[desc] = group
                order.append(desc)
            if _LEVEL_ORDER.get(level, 0) > _LEVEL_ORDER.get(group.level, 0):
                group.level = level
            if label not in group.steps:
                group.steps.append(label)
            group.detail_by_step[label] = (
                level,
                str(row.get("reason") or ""),
                str(row.get("suggestion") or ""),
            )
    # 输出顺序：高风险在前，其次按首次出现顺序
    return sorted(
        (groups[desc] for desc in order),
        key=lambda item: (-_LEVEL_ORDER.get(item.level, 0), order.index(item.step_desc)),
    )


# ---------------------------------------------------------------- 三废（合并类型+成分）
@dataclass
class WasteGroup:
    type_label: str
    component: str
    steps: list[str] = field(default_factory=list)
    amounts: list[str] = field(default_factory=list)
    handling: str = ""

    @property
    def amount_text(self) -> str:
        values = [item for item in dict.fromkeys(self.amounts) if item]
        return "；".join(values) if values else "未估算"


def aggregate_wastes(contexts: Sequence[Mapping[str, Any]]) -> list[WasteGroup]:
    """按 (类型, 主要成分) 合并三废；产生量按步骤并列。"""
    groups: dict[tuple[str, str], WasteGroup] = {}
    for context in contexts:
        label = step_label(context)
        for row in context.get("wastes") or []:
            type_label = str(row.get("type_label") or "").strip()
            component = str(row.get("component") or "").strip()
            key = (type_label, component)
            group = groups.get(key)
            if group is None:
                group = WasteGroup(type_label=type_label, component=component)
                groups[key] = group
            if label not in group.steps:
                group.steps.append(label)
            amount = str(row.get("amount") or "").strip()
            if amount:
                group.amounts.append(f"{amount}（{label}）")
            handling = str(row.get("handling") or "").strip()
            if handling and handling not in group.handling:
                group.handling = f"{group.handling}；{handling}" if group.handling else handling
    return sorted(
        groups.values(),
        key=lambda item: (
            _WASTE_ORDER.get(item.type_label, 9),
            item.component,
        ),
    )


# ---------------------------------------------------------------- 建议措施（合并类别）
@dataclass
class MeasureGroup:
    """同一类措施（温度联锁/加料控制/二次分解/应急方案）合并为一条。"""

    category: str
    steps: list[str] = field(default_factory=list)
    #: (步骤标签, 措施原文)
    items: list[tuple[str, str]] = field(default_factory=list)


def aggregate_measures(contexts: Sequence[Mapping[str, Any]]) -> list[MeasureGroup]:
    """按措施类别合并；同类措施在不同步骤参数不同时，逐条并列。"""
    from app.modules.research.safety_assessment.service import thermal as thermal_service

    groups: dict[str, MeasureGroup] = {}
    order: list[str] = []
    for context in contexts:
        params = context.get("thermal_raw_params") or {}
        if not params:
            continue
        label = step_label(context)
        levels = dict(context.get("gbt_levels") or {})
        for category, text in thermal_service.build_measure_items(params, levels):
            group = groups.get(category)
            if group is None:
                group = MeasureGroup(category=category)
                groups[category] = group
                order.append(category)
            if label not in group.steps:
                group.steps.append(label)
            group.items.append((label, text))
    return [groups[category] for category in order]


# ---------------------------------------------------------------- 化学方程式
@dataclass
class EquationRow:
    """一步一行；将来有副反应时同一行可扩展成多行。"""

    step_label: str
    reaction_kind: str
    png: bytes | None = None
    equation_text: str = ""
    is_balanced: bool | None = None
    balance_message: str = ""

    @property
    def balance_text(self) -> str:
        if self.is_balanced is None:
            return "未校验"
        return "已配平" if self.is_balanced else "未配平"


def aggregate_equations(contexts: Sequence[Mapping[str, Any]]) -> list[EquationRow]:
    rows: list[EquationRow] = []
    for context in contexts:
        images = context.get("_images") or {}
        png = images.get("equation")
        rows.append(
            EquationRow(
                step_label=step_label(context),
                reaction_kind="主反应",
                png=bytes(png) if isinstance(png, (bytes, bytearray)) else None,
                equation_text=str(context.get("equation_text") or ""),
                is_balanced=context.get("is_balanced"),
                balance_message=str(context.get("balance_message") or ""),
            )
        )
    return rows


# ---------------------------------------------------------------- 热风险逐步骤表
@dataclass
class ThermalRow:
    step_label: str
    grade_label: str
    hazard_level: str
    severity: str
    likelihood: str
    matrix: str
    mtsr: str
    td24: str
    report_page: str
    waived: bool = False


def thermal_rows(contexts: Sequence[Mapping[str, Any]]) -> list[ThermalRow]:
    rows: list[ThermalRow] = []
    for context in contexts:
        levels = context.get("gbt_levels") or {}
        params = context.get("thermal_raw_params") or {}
        waived = bool(context.get("thermal_waived"))
        grade = str((context.get("overall") or {}).get("grade_label") or GRADE_LABELS[GRADE_UNKNOWN])
        rows.append(
            ThermalRow(
                step_label=step_label(context),
                grade_label="免评估" if (waived and grade == GRADE_LABELS[GRADE_UNKNOWN]) else grade,
                hazard_level=str(levels.get("hazard") or "—"),
                severity=str(levels.get("severity") or "—"),
                likelihood=str(levels.get("likelihood") or "—"),
                matrix=str(levels.get("matrix") or "—"),
                mtsr=_fmt(params.get("mtsr")),
                td24=_fmt(params.get("td24")),
                report_page=str(context.get("report_page") or "—"),
                waived=waived,
            )
        )
    return rows


def _fmt(value: Any) -> str:
    if value is None or value == "":
        return "—"
    if isinstance(value, (int, float)):
        return f"{value:g}"
    return str(value)


# ---------------------------------------------------------------- 法规辨识结论
def regulation_sentences(contexts: Sequence[Mapping[str, Any]]) -> list[str]:
    """按清单聚合命中物质，输出「本项目涉及《X》所列化学品：A、B」这种结论句。"""
    by_list: dict[str, list[str]] = {}
    order: list[str] = []
    for context in contexts:
        for row in context.get("regulatory_hits") or []:
            list_name = str(row.get("list_name") or "").strip()
            material = str(row.get("material_name") or "").strip()
            if not list_name or not material:
                continue
            if list_name not in by_list:
                by_list[list_name] = []
                order.append(list_name)
            if material not in by_list[list_name]:
                by_list[list_name].append(material)
    if not order:
        return ["本项目物料未命中任何受管制化学品清单。"]
    return [f"本项目涉及《{name}》所列化学品：{'、'.join(by_list[name])}。" for name in order]


# ---------------------------------------------------------------- 物料储存与使用
@dataclass
class MaterialHazardGroup:
    name: str
    cas_number: str
    steps: list[str] = field(default_factory=list)
    ghs: str = ""
    statements: str = ""
    fire_class: str = ""


def aggregate_material_hazards(contexts: Sequence[Mapping[str, Any]]) -> list[MaterialHazardGroup]:
    """按物质合并「危险特性」，同一物质跨步骤只出现一次。"""
    groups: dict[tuple[str, str], MaterialHazardGroup] = {}
    for context in contexts:
        label = step_label(context)
        for row in context.get("hazards") or []:
            name = str(row.get("name") or "").strip()
            if not name:
                continue
            cas = str(row.get("cas_number") or "").strip()
            key = (cas, name)
            group = groups.get(key)
            if group is None:
                group = MaterialHazardGroup(name=name, cas_number=cas)
                groups[key] = group
            if label not in group.steps:
                group.steps.append(label)
            group.ghs = group.ghs or str(row.get("ghs") or "")
            group.statements = group.statements or str(row.get("statements") or "")
            group.fire_class = group.fire_class or str(row.get("fire_class") or "")
    return list(groups.values())


__all__ = [
    "EquationRow",
    "FeedingGroup",
    "MaterialGroup",
    "MaterialHazardGroup",
    "MeasureGroup",
    "ThermalRow",
    "WasteGroup",
    "aggregate_equations",
    "aggregate_feeding",
    "aggregate_material_hazards",
    "aggregate_materials",
    "aggregate_measures",
    "aggregate_wastes",
    "regulation_sentences",
    "step_label",
    "thermal_rows",
]
