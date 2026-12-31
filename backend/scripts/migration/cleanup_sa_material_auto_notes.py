"""清掉物料备注里由系统自动写入的痕迹。

`sa_materials.notes` 曾被两处自动化写入占用，把业务人员的备注位置占满：

- 结构文件解析：`SMILES: CCO`
- 工艺描述提取：`由工艺描述自动提取（溶剂）`

两处写入已停用（备注只留人工内容），存量数据用本脚本还原成空。
只清匹配上述前缀的行，人工写的备注一律不动；清理前先把原值打印成清单备份。

用法（容器内）：

    python scripts/migration/cleanup_sa_material_auto_notes.py
    python scripts/migration/cleanup_sa_material_auto_notes.py --apply
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import sys

from sqlalchemy import or_, select, update

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from app.core.database import async_session_factory
from app.modules.research.safety_assessment.models import SaMaterial

logger = logging.getLogger(__name__)

SMILES_PREFIX = "SMILES:"
AUTO_PREFIX = "由工艺描述自动提取"


def is_auto_note(value: str | None) -> bool:
    """只有系统写入的痕迹才命中；人工备注哪怕提到 SMILES 也不动。"""
    text = (value or "").strip()
    return text.startswith(SMILES_PREFIX) or text.startswith(AUTO_PREFIX)


async def cleanup(dry_run: bool = True) -> int:
    """返回被清理的物料条数。"""
    changed = 0
    backup: list[dict[str, str]] = []
    async with async_session_factory() as session:
        rows = (
            await session.execute(
                select(SaMaterial.id, SaMaterial.name, SaMaterial.notes).where(
                    SaMaterial.notes.is_not(None),
                    or_(
                        SaMaterial.notes.like(f"{SMILES_PREFIX}%"),
                        SaMaterial.notes.like(f"{AUTO_PREFIX}%"),
                    ),
                )
            )
        ).all()

        for row in rows:
            if not is_auto_note(row[2]):
                continue
            changed += 1
            backup.append({"id": str(row[0]), "name": row[1], "notes": row[2] or ""})
            logger.info(
                "自动备注: %s -> %r",
                row[1],
                row[2],
                extra={"biz_module": "research", "material_name": row[1], "material_id": str(row[0])},
            )
            if dry_run:
                continue
            await session.execute(update(SaMaterial).where(SaMaterial.id == row[0]).values(notes=None))

        if dry_run:
            await session.rollback()
        else:
            await session.commit()

    # 原值清单：清完若发现误伤人工备注，可据此逐条还原
    if backup:
        print(json.dumps(backup, ensure_ascii=False, indent=2))
    return changed


async def main() -> None:
    parser = argparse.ArgumentParser(description="清理物料备注里系统自动写入的 SMILES / 提取来源")
    parser.add_argument("--apply", action="store_true", help="真正写入（默认只统计并打印清单）")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(message)s")
    dry_run = not args.apply
    count = await cleanup(dry_run=dry_run)
    mode = "待清理" if dry_run else "已清理"
    # 汇总走 stderr：stdout 只留 JSON 清单，便于 `> backup.json` 直接当备份用
    print(f"[cleanup] {mode} {count} 条自动备注", file=sys.stderr)
    if dry_run and count:
        print("[cleanup] 确认清单无误后加 --apply 执行", file=sys.stderr)


if __name__ == "__main__":
    asyncio.run(main())
