"""研发项目状态回填脚本。

背景：``research.rd_projects.status`` 列早已存在，但历史上 API 契约未开放写入，
所有项目的 status 恒为默认值 ``initiation``。研发概览页的「进行中」「已完成」
两张卡片改为按 status 统计后，存量项目必须回填，否则这两张卡片永远为 0。

回填规则（按优先级）：
    1. status 已是合法取值（initiation/active/completed/on_hold/terminated）→ 跳过
    2. current_stage 为终态阶段（filing）→ completed
    3. current_stage 为推进中的阶段（route_dev/optimization/pilot/validation）→ active
    4. current_stage 为立项阶段或为空 → initiation
    5. 显式传 --status <值> 时，所有待回填行统一写成该值

用法：
    cd backend
    .venv/bin/python scripts/migration/backfill_rd_project_status.py --dry-run
    .venv/bin/python scripts/migration/backfill_rd_project_status.py --apply
"""

import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))

from sqlalchemy import text  # noqa: E402

from app.core.database import engine  # noqa: E402

VALID_STATUSES = ("initiation", "active", "completed", "on_hold", "terminated")

# 已推进到这些阶段 → 进行中
ACTIVE_STAGES = ("route_dev", "optimization", "pilot", "validation")
# 终态阶段 → 已完成
COMPLETED_STAGES = ("filing",)

# 尚待回填的 status 值（历史默认值）
STALE_STATUSES = ("initiation", "", None)


def derive_status(current_stage: str | None, override: str | None) -> str:
    """按当前阶段推导目标状态。"""
    if override:
        return override
    stage = (current_stage or "").strip()
    if stage in COMPLETED_STAGES:
        return "completed"
    if stage in ACTIVE_STAGES:
        return "active"
    return "initiation"


async def main() -> None:
    parser = argparse.ArgumentParser(description="回填研发项目 status")
    parser.add_argument("--apply", action="store_true", help="真正执行（默认只预览，不写库）")
    parser.add_argument(
        "--status",
        choices=VALID_STATUSES,
        default=None,
        help="统一写入的状态值；不传则按 current_stage 推导",
    )
    parser.add_argument("--include-deleted", action="store_true", help="连同已软删除的项目一起回填")
    args = parser.parse_args()

    async with engine.begin() as conn:
        rows = (
            (
                await conn.execute(
                    text(
                        "SELECT id, name, status, current_stage FROM research.rd_projects "
                        + ("" if args.include_deleted else "WHERE is_deleted = false ")
                        + "ORDER BY created_at"
                    )
                )
            )
            .mappings()
            .all()
        )

        plan: list[tuple[str, str, str, str]] = []  # (id, name, old_status, new_status)
        for row in rows:
            old_status = row["status"]
            if old_status in VALID_STATUSES and old_status != "initiation":
                continue
            if old_status in VALID_STATUSES and old_status == "initiation":
                # 合法但可能是历史默认值，仍按阶段推导以修正
                pass
            new_status = derive_status(row["current_stage"], args.status)
            if new_status == old_status:
                continue
            plan.append((str(row["id"]), row["name"] or "", old_status or "", new_status))

        if not plan:
            print("✓ 无需回填：所有项目状态均已与规则一致")
            return

        print(f"待回填 {len(plan)} 条：")
        for pid, name, old, new in plan:
            print(f"  - {name} ({pid})：{old or '(空)'} → {new}")

        if not args.apply:
            print("\n[dry-run] 未写入任何数据。加 --apply 执行。")
            return

        for pid, _name, _old, new in plan:
            await conn.execute(
                text("UPDATE research.rd_projects SET status = :status WHERE id = :id"),
                {"status": new, "id": pid},
            )
        print(f"\n✓ 已回填 {len(plan)} 条")


if __name__ == "__main__":
    asyncio.run(main())
