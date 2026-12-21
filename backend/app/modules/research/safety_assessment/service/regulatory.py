"""法规清单导入与批量检查。

原系统的做法（`regulatory_parser.py`）：4 个写死的上传按钮 + 按行正则抓 CAS，
把「CAS 前面那段文本」当名称；只增不删，导错了也看不出来。这里换成：

1. **任意清单名**：企业自有管控清单也能建；
2. **结构化导入**：CSV / JSON / XLSX，按表头识别列（不是按位置猜）；
3. **导入校验报告**：逐行给出通过/拒绝原因（行号 + 原因），不静默丢数据；
4. **覆盖策略可选**：同名清单「覆盖」或「另存为新版本」；
5. **软删除**：删错了能恢复，历史报告不受影响。

命中仍是实时按 CAS 查（`sa_regulatory_hits`），导入后立即对整个平台生效。
"""

from __future__ import annotations

import csv
import io
import json
import logging
import re
import uuid
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.modules.research.safety_assessment import repository as repo
from app.modules.research.safety_assessment.models import (
    SaMaterial,
    SaReaction,
    SaRegulatoryHit,
    SaRegulatoryList,
)

logger = logging.getLogger(__name__)

#: 单次导入上限：法规清单通常几百到几千条，超过多半是传错文件
MAX_ROWS = 20000
#: 导入报告的示例明细条数（不把上千条拒绝原因全塞给前端）
REPORT_SAMPLE = 50

#: CAS 号：2~7 位 - 2 位 - 1 位校验位；容错全角横线与全角数字
_CAS_PATTERN = re.compile(r"(\d{2,7})[-\uFF0D\u2013\u2014](\d{2})[-\uFF0D\u2013\u2014](\d)")

#: 表头列名识别（小写、去空格后匹配）
_COLUMN_ALIASES: dict[str, tuple[str, ...]] = {
    "cas": ("cas", "cas号", "casno", "casno.", "cas编码", "cas号码", "cas#"),
    "name": ("名称", "物质名称", "化学品名称", "中文名", "中文名称", "品名", "name", "chinese_name"),
    "category": ("类别", "分类", "类别名称", "category", "type", "备注"),
    "limit": ("限值", "阈值", "限量", "控制值", "limit", "limit_value"),
}


@dataclass
class RawRow:
    """文件里的一行原始数据（行号保留，便于回报错误位置）。"""

    row_no: int
    cas: str
    name: str
    category: str = ""
    limit: str = ""


@dataclass
class ImportReport:
    """导入结果：成功多少、拒绝多少、为什么拒绝。"""

    list_id: uuid.UUID | None = None
    list_name: str = ""
    mode: str = "overwrite"
    inserted: int = 0
    replaced: int = 0
    skipped: list[dict[str, Any]] = field(default_factory=list)

    def as_dict(self) -> dict[str, Any]:
        return {
            "list_id": str(self.list_id) if self.list_id else None,
            "list_name": self.list_name,
            "mode": self.mode,
            "inserted": self.inserted,
            "replaced": self.replaced,
            "skipped_total": len(self.skipped),
            "skipped": self.skipped[:REPORT_SAMPLE],
        }


def normalize_cas(value: str) -> str | None:
    """把各种写法归一成 `xx-xx-x`，并用校验位判断真假。

    PDF/Excel 里常见全角横线、空格、全角数字；「2026-10-2」这种日期也长得像 CAS，
    所以必须算校验位——否则法规命中里会混进一批假物质。
    """
    text = (value or "").strip()
    if not text:
        return None
    text = text.replace("－", "-").replace("—", "-").replace("–", "-").replace(" ", "")
    text = text.translate(str.maketrans("０１２３４５６７８９", "0123456789"))
    match = _CAS_PATTERN.search(text)
    if match is None:
        return None
    first, second, check = match.groups()
    total = 0
    for index, char in enumerate(reversed(f"{first}{second}"), start=1):
        total += int(char) * index
    if total % 10 != int(check):
        return None
    return f"{first}-{second}-{check}"


def _column_map(header: list[str]) -> dict[str, int]:
    """按表头关键词定位列；识别不到 CAS 列就报错（不按位置猜）。"""
    cleaned = [str(cell or "").strip().lower().replace(" ", "").replace("*", "") for cell in header]
    mapping: dict[str, int] = {}
    for key, aliases in _COLUMN_ALIASES.items():
        for index, cell in enumerate(cleaned):
            if cell in aliases:
                mapping[key] = index
                break
    if "cas" not in mapping and "name" not in mapping:
        raise AppException(
            status_code=400,
            message="表头里找不到 CAS 号列（或物质名称列），请下载模板后按模板填写",
        )
    return mapping


def _rows_from_matrix(matrix: list[list[Any]], start_line: int = 2) -> list[RawRow]:
    if not matrix:
        return []
    mapping = _column_map([str(cell or "") for cell in matrix[0]])
    rows: list[RawRow] = []
    for offset, line in enumerate(matrix[1:]):

        def cell(key: str) -> str:
            index = mapping.get(key)
            if index is None or index >= len(line):
                return ""
            return str(line[index] or "").strip()

        cas_text = cell("cas")
        name_text = cell("name")
        if not cas_text and not name_text:
            continue  # 空行
        rows.append(
            RawRow(
                row_no=start_line + offset,
                cas=cas_text,
                name=name_text,
                category=cell("category"),
                limit=cell("limit"),
            )
        )
    return rows


def parse_csv(content: bytes) -> list[RawRow]:
    text = content.decode("utf-8-sig", errors="replace")
    reader = list(csv.reader(io.StringIO(text)))
    if not reader:
        raise AppException(status_code=400, message="CSV 文件是空的")
    return _rows_from_matrix([list(row) for row in reader])


def parse_xlsx(content: bytes) -> list[RawRow]:
    try:
        from openpyxl import load_workbook
    except ImportError as error:  # pragma: no cover - 依赖已随 rdkit 镜像安装
        raise AppException(status_code=400, message="服务器未安装 Excel 解析依赖") from error

    workbook = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    sheet = workbook.active
    matrix = [[cell for cell in row] for row in sheet.iter_rows(values_only=True)]
    workbook.close()
    if not matrix:
        raise AppException(status_code=400, message="Excel 第一个工作表是空的")
    return _rows_from_matrix(matrix)


def parse_json(content: bytes) -> list[RawRow]:
    try:
        payload = json.loads(content.decode("utf-8-sig", errors="replace"))
    except json.JSONDecodeError as error:
        raise AppException(status_code=400, message=f"JSON 格式错误：{error}") from error

    if isinstance(payload, dict):
        entries = payload.get("entries") or payload.get("items") or []
    elif isinstance(payload, list):
        entries = payload
    else:
        raise AppException(status_code=400, message="JSON 顶层应为数组或含 entries 的对象")

    rows: list[RawRow] = []
    for index, item in enumerate(entries, start=1):
        if not isinstance(item, dict):
            continue
        rows.append(
            RawRow(
                row_no=index,
                cas=str(item.get("cas_number") or item.get("cas") or "").strip(),
                name=str(item.get("name") or item.get("chinese_name") or "").strip(),
                category=str(item.get("category") or item.get("note") or "").strip(),
                limit=str(item.get("limit_value") or item.get("limit") or "").strip(),
            )
        )
    return rows


def parse_upload(content: bytes, filename: str) -> list[RawRow]:
    lowered = (filename or "").lower()
    if lowered.endswith(".json"):
        return parse_json(content)
    if lowered.endswith((".xlsx", ".xlsm")):
        return parse_xlsx(content)
    if lowered.endswith(".csv") or lowered.endswith(".txt"):
        return parse_csv(content)
    raise AppException(
        status_code=400,
        message="仅支持 CSV / JSON / XLSX；PDF/DOCX 名录请先另存为 Excel",
    )


def validate_rows(rows: list[RawRow]) -> tuple[list[RawRow], list[dict[str, Any]]]:
    """逐行校验：CAS 合法且校验位正确、名称非空、文件内不重复。"""
    if len(rows) > MAX_ROWS:
        raise AppException(status_code=400, message=f"单次导入不能超过 {MAX_ROWS} 行，请拆分文件")

    valid: list[RawRow] = []
    skipped: list[dict[str, Any]] = []
    seen: dict[str, int] = {}

    for row in rows:
        cas = normalize_cas(row.cas)
        if cas is None:
            skipped.append({"row": row.row_no, "reason": f"CAS 号无效或校验位不符：{row.cas or '(空)'}"})
            continue
        if not row.name:
            skipped.append({"row": row.row_no, "reason": f"缺少物质名称（CAS {cas}）"})
            continue
        if cas in seen:
            skipped.append({"row": row.row_no, "reason": f"与第 {seen[cas]} 行重复（CAS {cas}）"})
            continue
        seen[cas] = row.row_no
        valid.append(RawRow(row_no=row.row_no, cas=cas, name=row.name, category=row.category, limit=row.limit))

    return valid, skipped


def _list_code(name: str) -> str:
    """清单编码：优先用拼音不现实，直接用短哈希保证唯一（code 有唯一约束）。"""
    slug = re.sub(r"[^0-9a-zA-Z]+", "-", name).strip("-").lower()[:30]
    digest = uuid.uuid5(uuid.NAMESPACE_URL, name).hex[:8]
    return f"custom-{slug}-{digest}" if slug else f"custom-{digest}"


async def import_list(
    db: AsyncSession,
    *,
    name: str,
    authority: str | None,
    version: str | None,
    content: bytes,
    filename: str,
    mode: str = "overwrite",
    description: str | None = None,
    user_id: uuid.UUID | None = None,
) -> ImportReport:
    """解析 + 校验 + 落库。整个过程一个事务，失败不留半份数据。"""
    list_name = (name or "").strip()
    if not list_name:
        raise AppException(status_code=400, message="请填写清单名称")

    rows = parse_upload(content, filename)
    if not rows:
        raise AppException(status_code=400, message="文件里没有可导入的数据行")
    valid, skipped = validate_rows(rows)
    if not valid:
        raise AppException(status_code=400, message="所有行都未通过校验，请检查 CAS 列与表头")

    report = ImportReport(list_name=list_name, mode=mode)
    existing = None
    for item in await repo.list_regulatory_lists(db, only_active=False):
        if item.name == list_name:
            existing = item
            break

    if existing is not None and mode == "new_version":
        suffix = (version or "新版").strip()
        list_name = f"{list_name}（{suffix}）"
        report.list_name = list_name
        existing = next(
            (item for item in await repo.list_regulatory_lists(db, only_active=False) if item.name == list_name),
            None,
        )

    if existing is not None:
        target = existing
        if mode == "overwrite":
            # 覆盖：先把旧条目软删，避免"只增不删"导致清单改版后命中永远偏多
            for hit in await repo.list_hits_by_list(db, target.id):
                hit.is_deleted = True
                report.replaced += 1
        if authority:
            target.authority = authority
        if version:
            target.version = version
        if description:
            target.description = description
        target.is_active = True
        target.updated_by = user_id
    else:
        target = SaRegulatoryList(
            code=_list_code(list_name),
            name=list_name,
            authority=authority,
            version=version,
            description=description,
            is_active=True,
            sort_order=100,
            source="upload",
            created_by=user_id,
            updated_by=user_id,
        )
        db.add(target)
        await db.flush()

    for row in valid:
        db.add(
            SaRegulatoryHit(
                list_id=target.id,
                cas_number=row.cas,
                material_name=row.name[:200],
                matched_item=row.name[:500],
                category=(row.category or None),
                limit_value=(row.limit or None),
                source="upload",
                raw_payload={"row": row.row_no},
                created_by=user_id,
                updated_by=user_id,
            )
        )
    report.inserted = len(valid)
    report.skipped = skipped
    report.list_id = target.id
    await db.flush()

    logger.info(
        "regulatory list imported",
        extra={
            "biz_module": "research",
            "list": list_name,
            "inserted": report.inserted,
            "skipped": len(skipped),
            "mode": mode,
        },
    )
    return report


async def list_with_counts(db: AsyncSession, only_active: bool = False) -> list[dict[str, Any]]:
    """清单列表 + 条目数（原系统前端也要这一列，避免逐条 count）。"""
    lists = list(await repo.list_regulatory_lists(db, only_active=only_active))
    if not lists:
        return []
    hit_count_rows = (
        await db.execute(
            select(SaRegulatoryHit.list_id, func.count())
            .where(SaRegulatoryHit.is_deleted.is_(False))
            .group_by(SaRegulatoryHit.list_id)
        )
    ).all()
    counts: dict[uuid.UUID, int] = {row[0]: row[1] for row in hit_count_rows}
    return [
        {
            "id": item.id,
            "code": item.code,
            "name": item.name,
            "authority": item.authority,
            "version": item.version,
            "description": item.description,
            "is_active": item.is_active,
            "sort_order": item.sort_order,
            "source": getattr(item, "source", "seed") or "seed",
            "entry_count": int(counts.get(item.id, 0)),
        }
        for item in lists
    ]


async def delete_list(db: AsyncSession, list_id: uuid.UUID, user_id: uuid.UUID | None = None) -> None:
    """软删除清单及其条目（历史报告已导出的内容不受影响）。"""
    target = await repo.get_regulatory_list(db, list_id)
    if target is None:
        raise AppException(status_code=404, message="法规清单不存在")
    target.is_deleted = True
    target.is_active = False
    target.updated_by = user_id
    for hit in await repo.list_hits_by_list(db, list_id):
        hit.is_deleted = True
        hit.updated_by = user_id
    await db.flush()


async def set_active(
    db: AsyncSession, list_id: uuid.UUID, active: bool, user_id: uuid.UUID | None = None
) -> dict[str, Any]:
    target = await repo.get_regulatory_list(db, list_id)
    if target is None:
        raise AppException(status_code=404, message="法规清单不存在")
    target.is_active = active
    target.updated_by = user_id
    await db.flush()
    return {"id": str(target.id), "is_active": target.is_active}


async def batch_check(db: AsyncSession, project_id: uuid.UUID | None = None) -> dict[str, Any]:
    """批量检查：反应 × 清单 的命中条数矩阵。

    原系统的 check-batch 只是"一次查一批 CAS"（解决限流），没有汇总视图。
    这里给的是跨反应/跨项目的总览：哪一步命中了哪个清单、命中几条，
    并附物料级明细，便于直接导出给评审。
    """
    if project_id is not None:
        reactions = list(await repo.list_reactions(db, project_id))
    else:
        reactions = list((await db.execute(select(SaReaction).where(SaReaction.is_deleted.is_(False)))).scalars())

    if not reactions:
        return {"reactions": [], "lists": [], "rows": [], "totals": {}}

    materials: dict[uuid.UUID, list[SaMaterial]] = {}
    all_cas: set[str] = set()
    for reaction in reactions:
        material_rows = list(await repo.list_materials(db, reaction.id))
        materials[reaction.id] = material_rows
        all_cas.update(m.cas_number.strip() for m in material_rows if m.cas_number)

    hits: list[SaRegulatoryHit] = []
    if all_cas:
        hits = list(
            (
                await db.execute(
                    select(SaRegulatoryHit).where(
                        SaRegulatoryHit.cas_number.in_(sorted(all_cas)),
                        SaRegulatoryHit.is_deleted.is_(False),
                    )
                )
            ).scalars()
        )

    lists = list(await repo.list_regulatory_lists(db, only_active=True))
    list_names = {item.id: item.name for item in lists}
    hits = [hit for hit in hits if hit.list_id in list_names]

    by_cas: dict[str, list[SaRegulatoryHit]] = {}
    for hit in hits:
        by_cas.setdefault(hit.cas_number, []).append(hit)

    rows: list[dict[str, Any]] = []
    totals: dict[str, int] = {str(list_id): 0 for list_id in list_names}
    for reaction in reactions:
        # 明细按「CAS + 清单」聚合：同一物质在物料表里可能录成两条（H2O2 / 双氧水），
        # 不合并就会出现「计数 3 种、明细 5 行」的错位观感
        detail_map: dict[tuple[str, str], dict[str, Any]] = {}
        matched_cas: dict[str, set[str]] = {}
        for material in materials.get(reaction.id, []):
            cas = (material.cas_number or "").strip()
            if not cas:
                continue
            for hit in by_cas.get(cas, []):
                list_id = str(hit.list_id)
                matched_cas.setdefault(list_id, set()).add(cas)
                key = (cas, list_id)
                entry = detail_map.get(key)
                if entry is None:
                    detail_map[key] = {
                        "materials": [material.name],
                        "cas": cas,
                        "list_id": list_id,
                        "list_name": list_names.get(hit.list_id, ""),
                        "item": hit.matched_item,
                        "category": hit.category,
                        "limit": hit.limit_value,
                    }
                else:
                    material_names: list[str] = entry["materials"]
                    if material.name not in material_names:
                        material_names.append(material.name)

        counts = {list_id: len(items) for list_id, items in matched_cas.items()}
        for list_id, value in counts.items():
            totals[list_id] = totals.get(list_id, 0) + value
        details = list(detail_map.values())
        rows.append(
            {
                "reaction_id": str(reaction.id),
                "step_no": reaction.step_no,
                "step_name": reaction.step_name,
                "counts": counts,
                # total=命中组合数（物质×清单）；cas_count=涉及的物质种类数
                "total": sum(counts.values()),
                "cas_count": len({item["cas"] for item in details}),
                "details": details,
            }
        )

    return {
        "lists": [{"id": str(item.id), "name": item.name} for item in lists],
        "rows": rows,
        "totals": totals,
    }


CSV_TEMPLATE = "\ufeffCAS号,物质名称,类别,限值\n67-56-1,甲醇,第三类易制毒化学品,-\n"
