"""seed 2025-2027 holidays

Revision ID: 0265_seed_2025_2027_holidays
Revises: 0264_quality_qc_item_standard_scope
Create Date: 2026-12-20

补录 2025 / 2026 / 2027 三年中国法定节假日与调休上班日。

背景：`registration.holidays` 表此前为空，工作日推算（workday.is_workday）退化为
「仅排除周末」，未跳过法定节假日、也未把调休上班日算作工作日，导致节点日期与
预计获批日期在假期附近产生偏差。

数据来源：国务院办公厅历年《关于部分节假日安排的通知》
- 2025：国办发明电〔2024〕17号（2024-11 发布）
- 2026：国办发明电〔2025〕7号（2025-11 发布）
- 2027：2026-11-05 发布

幂等：插入前按 (date, type) 查重，已存在则跳过。

【不可回滚】本迁移为数据种子型：upgrade 写入 2025-2027 节假日基础数据，
downgrade 保留为空操作并打印提示——按年份整体 DELETE 会误删后续人工维护/导入的节假日，
且业务上删除节假日没有意义。如需回退，请从备份恢复后人工处理。
"""

from collections.abc import Sequence
from datetime import date, timedelta

import sqlalchemy as sa

from alembic import op

revision: str = "0265_seed_2025_2027_holidays"
down_revision: str | None = "0264_quality_qc_item_standard_scope"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# (start, end, description) —— 放假日连续区间
_HOLIDAY_RANGES: list[tuple[str, str, str]] = [
    # 2025
    ("2025-01-01", "2025-01-01", "元旦"),
    ("2025-01-28", "2025-02-04", "春节"),
    ("2025-04-04", "2025-04-06", "清明节"),
    ("2025-05-01", "2025-05-05", "劳动节"),
    ("2025-05-31", "2025-06-02", "端午节"),
    ("2025-10-01", "2025-10-08", "国庆节、中秋节"),
    # 2026
    ("2026-01-01", "2026-01-03", "元旦"),
    ("2026-02-15", "2026-02-23", "春节"),
    ("2026-04-04", "2026-04-06", "清明节"),
    ("2026-05-01", "2026-05-05", "劳动节"),
    ("2026-06-19", "2026-06-21", "端午节"),
    ("2026-09-25", "2026-09-27", "中秋节"),
    ("2026-10-01", "2026-10-07", "国庆节"),
    # 2027
    ("2027-01-01", "2027-01-03", "元旦"),
    ("2027-02-05", "2027-02-13", "春节"),
    ("2027-04-03", "2027-04-05", "清明节"),
    ("2027-05-01", "2027-05-05", "劳动节"),
    ("2027-06-09", "2027-06-09", "端午节"),
    ("2027-09-15", "2027-09-15", "中秋节"),
    ("2027-10-01", "2027-10-07", "国庆节"),
]

# (date, description) —— 调休上班日（周末上班）
_MAKEUP_DAYS: list[tuple[str, str]] = [
    # 2025
    ("2025-01-26", "春节调休"),
    ("2025-02-08", "春节调休"),
    ("2025-04-27", "劳动节调休"),
    ("2025-09-28", "国庆节调休"),
    ("2025-10-11", "国庆节调休"),
    # 2026
    ("2026-01-04", "元旦调休"),
    ("2026-02-14", "春节调休"),
    ("2026-02-28", "春节调休"),
    ("2026-05-09", "劳动节调休"),
    ("2026-09-20", "国庆节调休"),
    ("2026-10-10", "国庆节调休"),
    # 2027
    ("2027-01-31", "春节调休"),
    ("2027-02-14", "春节调休"),
    ("2027-05-08", "劳动节调休"),
    ("2027-09-26", "国庆节调休"),
    ("2027-10-09", "国庆节调休"),
]


def _dates(start: str, end: str) -> list[date]:
    """展开 [start, end] 闭区间为日期列表。"""
    s = date.fromisoformat(start)
    e = date.fromisoformat(end)
    result: list[date] = []
    d = s
    while d <= e:
        result.append(d)
        d += timedelta(days=1)
    return result


def _rows() -> list[tuple[int, date, str, str]]:
    """展开为 (year, date, type, description) 行。"""
    rows: list[tuple[int, date, str, str]] = []
    for start, end, desc in _HOLIDAY_RANGES:
        for d in _dates(start, end):
            rows.append((d.year, d, "holiday", desc))
    for day, desc in _MAKEUP_DAYS:
        d = date.fromisoformat(day)
        rows.append((d.year, d, "makeup", desc))
    return rows


_INSERT = sa.text(
    "INSERT INTO registration.holidays (id, year, date, type, description) "
    "VALUES (gen_random_uuid(), :year, :date, :type, :description)"
)


def upgrade() -> None:
    conn = op.get_bind()
    existing = {
        (row.date, row.type)
        for row in conn.execute(sa.text("SELECT date, type FROM registration.holidays WHERE is_deleted = false")).all()
    }
    inserted = 0
    for year, day, holiday_type, desc in _rows():
        if (day, holiday_type) in existing:
            continue
        conn.execute(
            _INSERT,
            {"year": year, "date": day, "type": holiday_type, "description": desc},
        )
        inserted += 1
    if inserted:
        print(f"seeded {inserted} holiday rows (2025-2027)")


def downgrade() -> None:
    # 不可回滚：数据种子型迁移。
    # 历史实现按年份 DELETE FROM registration.holidays WHERE year IN (2025, 2026, 2027)，
    # 会连带删除后续人工维护/导入的节假日；改为显式空操作，仅打印提示。
    print("[0265] 本迁移为节假日种子数据，不支持自动回滚（downgrade 为空操作）")
