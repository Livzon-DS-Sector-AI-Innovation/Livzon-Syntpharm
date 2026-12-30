"""导入四类法规清单（易制毒 / 易制爆 / 监控化学品 / 危险化学品）。

数据来源：原 safety-assessment 系统的 `data/*.json`，已随模块放在
`app/modules/research/safety_assessment/data/` 下。

幂等：每次执行会先删掉该清单下 `source='seed'` 的旧条目再重新导入，
人工维护（source='manual'）的记录不受影响。

用法（在 backend 容器内执行，工作目录 /app）：

    # 导入/刷新全部清单
    python scripts/seed/seed_regulatory_lists.py

    # 只看会写入多少条，不落库
    python scripts/seed/seed_regulatory_lists.py --dry-run

    # 清空四类清单（连同命中记录）
    python scripts/seed/seed_regulatory_lists.py --clean
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import sys
from pathlib import Path
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

_BACKEND_DIR = Path(__file__).resolve().parents[2]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.core.database import async_session_factory  # noqa: E402
from app.modules.research.safety_assessment.models import SaRegulatoryHit, SaRegulatoryList  # noqa: E402

#: 清单数据目录
DATA_DIR = _BACKEND_DIR / "app/modules/research/safety_assessment/data"

#: 法规条目名称里可能带浓度限制，例如「高氯酸[浓度＞72%]」
_LIMIT_SUFFIX = re.compile(r"[\[【]([^\]】]+)[\]】]\s*$")

#: 四类清单定义：编码、名称、数据文件、发布机构、版本
LISTS: tuple[dict[str, str], ...] = (
    {
        "code": "precursor",
        "name": "易制毒化学品",
        "file": "precursor_chemicals.json",
        "authority": "国务院",
        "version": "2005",
        "description": "《易制毒化学品管理条例》所列品种，分第一、二、三类；第一类、第二类物质的盐类同样纳入管制。",
    },
    {
        "code": "explosive_precursor",
        "name": "易制爆危险化学品",
        "file": "explosive_precursor_chemicals.json",
        "authority": "公安部",
        "version": "2017",
        "description": "《易制爆危险化学品名录》（2017 年版）。",
    },
    {
        "code": "monitored",
        "name": "监控化学品",
        "file": "monitored_chemicals.json",
        "authority": "国务院",
        "version": "2020",
        "description": "《各类监控化学品名录》，含第一至第四类监控化学品。",
    },
    {
        "code": "hazardous",
        "name": "危险化学品",
        "file": "hazardous_chemicals.json",
        "authority": "应急管理部",
        "version": "2015",
        "description": "《危险化学品分类信息表》，按 GHS 危险性类别标注。",
    },
)


def _split_limit(raw_name: str) -> tuple[str, str | None]:
    """拆出名称末尾的浓度/纯度限制，例如「高氯酸[浓度＞72%]」。"""
    matched = _LIMIT_SUFFIX.search(raw_name)
    if matched is None:
        return raw_name.strip(), None
    return _LIMIT_SUFFIX.sub("", raw_name).strip(), matched.group(1).strip()


def _first_line(text: str | None, limit: int = 100) -> str | None:
    """取首行并限长：危化品的危险类别是多行文本（最长 228 字），
    `category` 列宽 100，因此只存首行（最长 18 字），完整值进 raw_payload。"""
    if not text:
        return None
    for line in str(text).splitlines():
        cleaned = line.strip()
        if cleaned:
            return cleaned[:limit]
    return None


def _load_precursor(path: Path) -> list[dict[str, Any]]:
    """易制毒：按第一/二/三类分组，category 记录类别。"""
    data = json.loads(path.read_text(encoding="utf-8"))
    entries: list[dict[str, Any]] = []
    for category, group in (data.get("categories") or {}).items():
        for item in group.get("chemicals") or []:
            cas = (item.get("cas") or "").strip()
            name = (item.get("chinese_name") or "").strip()
            if not cas or not name:
                continue
            entries.append(
                {
                    "cas_number": cas,
                    "name": name,
                    "category": category,
                    "limit_value": None,
                    "raw": item,
                }
            )
    return entries


def _load_entries(path: Path, category_field: str | None = None) -> list[dict[str, Any]]:
    """其余三类：统一的 entries 数组；category_field 指定用哪个字段当类别。"""
    data = json.loads(path.read_text(encoding="utf-8"))
    entries: list[dict[str, Any]] = []
    for item in data.get("entries") or []:
        cas = (item.get("cas_number") or "").strip()
        raw_name = (item.get("name") or "").strip()
        if not cas or not raw_name:
            continue
        name, limit_value = _split_limit(raw_name)
        category = _first_line(item.get(category_field)) if category_field else None
        entries.append(
            {
                "cas_number": cas,
                "name": name,
                "category": category,
                "limit_value": limit_value,
                "raw": item,
            }
        )
    return entries


def load_all() -> list[tuple[dict[str, str], list[dict[str, Any]]]]:
    """读取四份数据文件，返回（清单定义, 条目列表）。"""
    loaded: list[tuple[dict[str, str], list[dict[str, Any]]]] = []
    for definition in LISTS:
        path = DATA_DIR / definition["file"]
        if not path.exists():
            raise SystemExit(f"缺少数据文件：{path}")
        if definition["code"] == "precursor":
            entries = _load_precursor(path)
        elif definition["code"] == "hazardous":
            entries = _load_entries(path, category_field="hazard_category")
        else:
            entries = _load_entries(path)
        loaded.append((definition, entries))
    return loaded


async def _sync_list(db: AsyncSession, definition: dict[str, str], entries: list[dict[str, Any]]) -> tuple[int, int]:
    """写入/更新一份清单及其条目，返回（清单条数, 写入条数）。"""
    existing = (
        await db.execute(select(SaRegulatoryList).where(SaRegulatoryList.code == definition["code"]))
    ).scalar_one_or_none()
    if existing is None:
        row = SaRegulatoryList(
            code=definition["code"],
            name=definition["name"],
            authority=definition.get("authority"),
            version=definition.get("version"),
            description=definition.get("description"),
            is_active=True,
            sort_order=LISTS.index(definition),
        )
        db.add(row)
        await db.flush()
        list_id = row.id
    else:
        existing.name = definition["name"]
        existing.authority = definition.get("authority")
        existing.version = definition.get("version")
        existing.description = definition.get("description")
        existing.is_active = True
        existing.sort_order = LISTS.index(definition)
        list_id = existing.id
        await db.flush()

    # 只清种子数据，保留人工维护的记录
    await db.execute(
        delete(SaRegulatoryHit).where(
            SaRegulatoryHit.list_id == list_id,
            SaRegulatoryHit.source == "seed",
        )
    )

    for entry in entries:
        db.add(
            SaRegulatoryHit(
                list_id=list_id,
                cas_number=entry["cas_number"],
                material_name=entry["name"],
                matched_item=entry["name"],
                category=entry.get("category"),
                limit_value=entry.get("limit_value"),
                source="seed",
                raw_payload=entry.get("raw"),
            )
        )
    await db.flush()
    return len(entries), len(entries)


async def main() -> int:
    parser = argparse.ArgumentParser(description="导入四类法规清单（幂等）")
    parser.add_argument("--dry-run", action="store_true", help="只统计，不写库")
    parser.add_argument("--clean", action="store_true", help="清空四类清单及其命中记录后退出")
    args = parser.parse_args()

    loaded = load_all()
    total = sum(len(entries) for _, entries in loaded)
    for definition, entries in loaded:
        print(f"  {definition['code']:<20}{definition['name']:<16}{len(entries):>5} 条")

    if args.dry_run:
        print(f"\ndry-run：共 {total} 条，未写库")
        return 0

    async with async_session_factory() as db:
        if args.clean:
            codes = [definition["code"] for definition in LISTS]
            lists = (await db.execute(select(SaRegulatoryList).where(SaRegulatoryList.code.in_(codes)))).scalars().all()
            ids = [row.id for row in lists]
            if ids:
                await db.execute(delete(SaRegulatoryHit).where(SaRegulatoryHit.list_id.in_(ids)))
                await db.execute(delete(SaRegulatoryList).where(SaRegulatoryList.id.in_(ids)))
            await db.commit()
            print(f"\n已清空 {len(ids)} 份清单及其条目")
            return 0

        written = 0
        for definition, entries in loaded:
            _, count = await _sync_list(db, definition, entries)
            written += count
        await db.commit()

    print(f"\n完成：4 份清单，共写入 {written} 条（已用 seed 数据覆盖同名清单的旧条目）")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
