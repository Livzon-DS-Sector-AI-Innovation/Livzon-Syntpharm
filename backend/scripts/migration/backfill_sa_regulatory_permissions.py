"""把「反应安全评估」的旧授权映射到法规清单独立权限码（需求 #255 决策 10）。

背景：法规清单原来借 `research:safety-assessment:read/update` 两个码，
现在独立成 `research:sa-regulatory-list:read/create/delete`。如果只改代码不动授权，
已经在用的模块管理员会在升级后突然无法维护清单。

映射规则（只增不减，旧码保留不动，避免影响其它接口）：

- 有 `research:safety-assessment:read`   → 补 `research:sa-regulatory-list:read`
- 有 `research:safety-assessment:update` → 补 `research:sa-regulatory-list:read/create/delete`

用法（容器内）：

    python scripts/migration/backfill_sa_regulatory_permissions.py          # 只预览
    python scripts/migration/backfill_sa_regulatory_permissions.py --apply  # 写库

回退：删除新增的 3 个权限码对应的 role_permissions 行（脚本输出的行就是新增行）。
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import os
import sys

from sqlalchemy import select

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from app.core.database import async_session_factory
from app.platform.permission.models import RolePermission

logger = logging.getLogger(__name__)

READ_CODE = "research:sa-regulatory-list:read"
CREATE_CODE = "research:sa-regulatory-list:create"
DELETE_CODE = "research:sa-regulatory-list:delete"

#: 旧码 → 需要补的新码
MAPPING: dict[str, tuple[str, ...]] = {
    "research:safety-assessment:read": (READ_CODE,),
    "research:safety-assessment:update": (READ_CODE, CREATE_CODE, DELETE_CODE),
}


async def backfill(dry_run: bool = True) -> int:
    added = 0
    async with async_session_factory() as session:
        rows = (await session.execute(select(RolePermission))).scalars().all()
        existing = {(row.role_id, row.permission_code): row for row in rows}

        for row in rows:
            for new_code in MAPPING.get(row.permission_code, ()):
                key = (row.role_id, new_code)
                current = existing.get(key)
                if current is not None and not current.is_deleted:
                    continue
                added += 1
                print(f"[{'DRY' if dry_run else 'APPLY'}] role={row.role_id} + {new_code}")
                if dry_run:
                    continue
                if current is not None:
                    current.is_deleted = False
                else:
                    created = RolePermission(role_id=row.role_id, permission_code=new_code)
                    session.add(created)
                    existing[key] = created

        if dry_run:
            await session.rollback()
        else:
            await session.commit()
        print(f"共 {added} 条{'（未写入，仅预览）' if dry_run else '已新增/恢复'}")
    return added


def main() -> None:
    parser = argparse.ArgumentParser(description="回填法规清单独立权限码的角色授权")
    parser.add_argument("--apply", action="store_true", help="真正写库；缺省只预览")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    asyncio.run(backfill(dry_run=not args.apply))


if __name__ == "__main__":
    main()
