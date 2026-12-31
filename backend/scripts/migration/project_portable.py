"""安全评估项目数据搬运（导出 / 导入），用于本地与 UAT 之间对齐同一个项目。

设计要点（为什么这样做）：

1. **项目级导出**：只搬一个项目相关的数据；法规清单（全局共享）与导出报告（可重新生成）不搬。
2. **按表拓扑顺序复制**：先父后子，靠 `id_map` 把旧 UUID 换成目标环境的新 UUID，
   避免"ID 不同导致关联断掉"这类最难排查的问题。
3. **去重口径**：反应按「步骤号」、物料与危害档案按「CAS 号」、SDS 按「CAS + 文件名」判断已存在，
   重复导入不会产生重复数据。
4. **文件保留原对象键**：文件在对象存储里按 `safety-assessment/...` 路径存放，
   目标环境已存在即跳过写入（幂等），避免同一份 SDS 被存多份。
5. **跳过审计字段**：`created_at` / `updated_at` / `created_by` / `updated_by` 由目标环境重设，
   不把来源环境的时间与操作人带过去。
6. **评估历史整组重建**：`sa_assessment_runs` / `sa_assessment_findings` 每次导入先清掉该步骤的旧记录再写入，
   否则重复导入会把历史越堆越多。

用法见同目录的 `export_project.py` / `import_project.py`。
"""

from __future__ import annotations

import json
import uuid
import zipfile
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.modules.research.models import RdProject
from app.modules.research.safety_assessment.models import (
    SaAssessmentFinding,
    SaAssessmentRun,
    SaFeedingRisk,
    SaHazopDeviation,
    SaHazopJob,
    SaHazopNode,
    SaMaterial,
    SaMaterialHazard,
    SaReaction,
    SaSdsFile,
    SaThermalStudy,
    SaWasteStream,
)
from app.modules.research.safety_assessment.service import files as file_service

__all__ = ["BUNDLE_FORMAT", "Bundle", "collect_project", "import_bundle", "read_bundle", "write_bundle"]

#: 包格式版本：结构变化时递增，导入端据此拒绝不认识的包
BUNDLE_FORMAT = 1

#: 复制时跳过的列（由目标环境重新生成）
_SKIP_FIELDS = frozenset({"id", "created_at", "updated_at", "created_by", "updated_by", "is_deleted"})

#: 作用域：决定"哪些行属于这个项目"
_SCOPE_PROJECT = "project"
_SCOPE_REACTION = "reaction"
_SCOPE_RUN = "run"
_SCOPE_NODE = "node"
_SCOPE_CAS = "cas"

#: 父级字段名：既用于查重（保证记录落在正确父级下），也用于整组重建时清空
_PARENT_FIELD = {
    _SCOPE_PROJECT: "project_id",
    _SCOPE_REACTION: "reaction_id",
    _SCOPE_RUN: "run_id",
    _SCOPE_NODE: "node_id",
}


@dataclass(frozen=True)
class TableSpec:
    """一张待搬运的表。"""

    name: str
    model: type[Any]
    scope: str
    #: merge 模式下的去重键（空表示"按父级整组重建"）
    dedupe: tuple[str, ...] = ()
    #: 需要搬文件的列（值为对象键）
    file_fields: tuple[str, ...] = ()
    #: merge 模式下是否先清掉父级下的旧记录再写入
    rebuild: bool = False


#: 复制顺序即导入顺序：父表在前，外键才能解析到新 ID
TABLES: tuple[TableSpec, ...] = (
    TableSpec(
        "sa_reactions",
        SaReaction,
        _SCOPE_PROJECT,
        dedupe=("step_no",),
        file_fields=("equation_object_key", "process_object_key"),
    ),
    TableSpec("sa_materials", SaMaterial, _SCOPE_REACTION, dedupe=("cas_number",)),
    TableSpec("sa_material_hazards", SaMaterialHazard, _SCOPE_CAS, dedupe=("cas_number",)),
    TableSpec("sa_sds_files", SaSdsFile, _SCOPE_CAS, dedupe=("cas_number", "file_name"), file_fields=("object_key",)),
    TableSpec("sa_thermal_studies", SaThermalStudy, _SCOPE_REACTION, file_fields=("object_key",)),
    TableSpec("sa_assessment_runs", SaAssessmentRun, _SCOPE_REACTION, rebuild=True),
    TableSpec("sa_assessment_findings", SaAssessmentFinding, _SCOPE_RUN),
    TableSpec("sa_feeding_risks", SaFeedingRisk, _SCOPE_REACTION, rebuild=True),
    # 三废挂在评估运行下（没有 reaction_id），所以按 run 范围处理
    TableSpec("sa_waste_streams", SaWasteStream, _SCOPE_RUN, rebuild=True),
    TableSpec("sa_hazop_nodes", SaHazopNode, _SCOPE_REACTION, rebuild=True),
    TableSpec("sa_hazop_jobs", SaHazopJob, _SCOPE_REACTION, rebuild=True),
    TableSpec("sa_hazop_deviations", SaHazopDeviation, _SCOPE_NODE, rebuild=True),
)


@dataclass
class Bundle:
    """一个项目包（内存形态）。"""

    payload: dict[str, Any]
    files: dict[str, bytes] = field(default_factory=dict)


# ---------------------------------------------------------------- 导出


async def collect_project(db: AsyncSession, project_id: uuid.UUID) -> Bundle:
    """读取一个项目的全部关联数据与文件，组成待打包的 Bundle。"""
    project = await db.get(RdProject, project_id)
    if project is None or project.is_deleted:
        raise AppException(status_code=404, message="项目不存在或已删除")

    reactions = list(
        (
            await db.execute(
                select(SaReaction).where(SaReaction.project_id == project_id, SaReaction.is_deleted.is_(False))
            )
        )
        .scalars()
        .all()
    )
    reaction_ids = [row.id for row in reactions]
    cas_list = await _project_cas_list(db, project_id)

    rows_by_table: dict[str, list[dict[str, Any]]] = {
        "sa_reactions": [_row_to_dict(SaReaction, row) for row in reactions]
    }
    files: dict[str, bytes] = {}

    for reaction in reactions:
        for field_name in ("equation_object_key", "process_object_key"):
            key = getattr(reaction, field_name, None)
            if key and key not in files:
                loaded = await _try_load(key)
                if loaded is not None:
                    files[key] = loaded

    run_ids: list[uuid.UUID] = []
    for spec in TABLES:
        if spec.name == "sa_reactions":
            continue
        rows = await _select_rows(db, spec, reaction_ids, cas_list, run_ids)
        payload_rows = [_row_to_dict(spec.model, row) for row in rows]
        rows_by_table[spec.name] = payload_rows
        if spec.name == "sa_assessment_runs":
            run_ids = [uuid.UUID(str(row["id"])) for row in payload_rows]
        for built in payload_rows:
            for field_name in spec.file_fields:
                key = built.get(field_name)
                if key and key not in files:
                    loaded = await _try_load(key)
                    if loaded is not None:
                        files[key] = loaded

    payload: dict[str, Any] = {
        "format": BUNDLE_FORMAT,
        "exported_at": datetime.now(UTC).isoformat(),
        "project": _row_to_dict(RdProject, project),
        "reaction_ids": [str(rid) for rid in reaction_ids],
        "cas_numbers": cas_list,
        "counts": {name: len(rows) for name, rows in rows_by_table.items()},
        "file_keys": sorted(files),
        "tables": rows_by_table,
    }
    return Bundle(payload=payload, files=files)


async def _select_rows(
    db: AsyncSession,
    spec: TableSpec,
    reaction_ids: list[uuid.UUID],
    cas_list: list[str],
    run_ids: list[uuid.UUID],
) -> list[Any]:
    """按作用域挑出属于该项目的行。"""
    model = spec.model
    if spec.scope == _SCOPE_CAS and not cas_list:
        return []
    if spec.scope in {_SCOPE_REACTION, _SCOPE_RUN, _SCOPE_NODE} and not reaction_ids:
        return []

    stmt = select(model)
    if spec.scope == _SCOPE_REACTION:
        stmt = stmt.where(model.reaction_id.in_(reaction_ids))
    elif spec.scope == _SCOPE_RUN:
        stmt = stmt.where(model.run_id.in_(run_ids))
    elif spec.scope == _SCOPE_NODE:
        node_ids = (
            (await db.execute(select(SaHazopNode.id).where(SaHazopNode.reaction_id.in_(reaction_ids)))).scalars().all()
        )
        if not node_ids:
            return []
        stmt = stmt.where(model.node_id.in_(node_ids))
    elif spec.scope == _SCOPE_CAS:
        stmt = stmt.where(model.cas_number.in_(cas_list))
    if hasattr(model, "is_deleted"):
        stmt = stmt.where(model.is_deleted.is_(False))
    return list((await db.execute(stmt)).scalars().all())


async def _project_cas_list(db: AsyncSession, project_id: uuid.UUID) -> list[str]:
    rows = (
        (
            await db.execute(
                select(SaMaterial.cas_number)
                .join(SaReaction, SaMaterial.reaction_id == SaReaction.id)
                .where(
                    SaReaction.project_id == project_id,
                    SaReaction.is_deleted.is_(False),
                    SaMaterial.is_deleted.is_(False),
                    SaMaterial.cas_number.is_not(None),
                )
                .distinct()
            )
        )
        .scalars()
        .all()
    )
    return sorted({(cas or "").strip() for cas in rows} - {""})


def write_bundle(bundle: Bundle, out_path: Path) -> None:
    """把 Bundle 写成 zip：manifest.json + data.json + files/。"""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    manifest = {
        "format": bundle.payload["format"],
        "exported_at": bundle.payload["exported_at"],
        "project_name": bundle.payload["project"].get("name"),
        "project_id": bundle.payload["project"].get("id"),
        "counts": bundle.payload["counts"],
        "files": len(bundle.files),
    }
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=1))
        zf.writestr("data.json", json.dumps(bundle.payload, ensure_ascii=False, default=str))
        for key, data in bundle.files.items():
            zf.writestr(f"files/{key}", data)


def read_bundle(path: Path) -> Bundle:
    """读取 zip 包，校验格式版本。"""
    with zipfile.ZipFile(path) as zf:
        payload = json.loads(zf.read("data.json").decode("utf-8"))
        if payload.get("format") != BUNDLE_FORMAT:
            raise AppException(status_code=400, message=f"不支持的包格式：{payload.get('format')}")
        files = {name.removeprefix("files/"): zf.read(name) for name in zf.namelist() if name.startswith("files/")}
    return Bundle(payload=payload, files=files)


# ---------------------------------------------------------------- 导入


async def import_bundle(
    db: AsyncSession,
    bundle: Bundle,
    *,
    mode: str = "merge",
    project_name: str | None = None,
) -> dict[str, Any]:
    """把包写入当前环境。

    Args:
        mode: ``merge`` 复用同名项目（推荐，可重复执行）；``create`` 强制新建项目副本。
        project_name: 覆盖目标项目名，用于在一个库里建副本做对照。

    Returns:
        统计信息：各表新建/跳过行数、文件写入数。
    """
    if mode not in {"merge", "create"}:
        raise AppException(status_code=400, message="mode 只能是 merge 或 create")

    stats: dict[str, Any] = {"mode": mode, "tables": {}, "files_written": 0, "files_skipped": 0}
    target_project = await _resolve_project(db, bundle.payload["project"], mode, project_name)
    stats["project_id"] = str(target_project.id)
    stats["project_name"] = target_project.name

    id_map: dict[uuid.UUID, uuid.UUID] = {uuid.UUID(str(bundle.payload["project"]["id"])): target_project.id}
    stats["files_written"], stats["files_skipped"] = await _write_files(bundle.files)

    for spec in TABLES:
        rows = bundle.payload["tables"].get(spec.name) or []
        created, skipped = await _apply_table(db, spec, rows, id_map, mode)
        stats["tables"][spec.name] = {"created": created, "skipped": skipped}

    return stats


async def _resolve_project(
    db: AsyncSession,
    data: dict[str, Any],
    mode: str,
    project_name: str | None,
) -> RdProject:
    """找到或创建目标项目。merge 复用同名项目，create 一律新建。"""
    name = project_name or str(data.get("name") or "导入项目")
    if mode == "merge":
        existing = (
            (await db.execute(select(RdProject).where(RdProject.name == name, RdProject.is_deleted.is_(False))))
            .scalars()
            .first()
        )
        if existing is not None:
            return existing

    payload = _copy_columns(RdProject, data, id_map={})
    payload["name"] = name
    project = RdProject(**payload)
    db.add(project)
    await db.flush()
    return project


async def _apply_table(
    db: AsyncSession,
    spec: TableSpec,
    rows: list[dict[str, Any]],
    id_map: dict[uuid.UUID, uuid.UUID],
    mode: str,
) -> tuple[int, int]:
    """写入一张表；返回（新建数, 跳过数）。"""
    created = skipped = 0
    if mode == "merge" and spec.rebuild:
        await _rebuild_children(db, spec, rows, id_map)
    for data in rows:
        # 全局共享表（危害档案、SDS）在 create 模式下也要查重：
        # 它们的唯一约束是全库的，重复插入会直接报错。
        existing = await _find_existing(db, spec, data, id_map) if spec.dedupe else None
        if existing is not None:
            id_map[uuid.UUID(str(data["id"]))] = existing.id
            if getattr(existing, "is_deleted", False):
                # 唯一约束是全表唯一（含软删行）：只能复用这一行，把它复活并刷新字段
                for key, value in _copy_columns(spec.model, data, id_map).items():
                    setattr(existing, key, value)
                existing.is_deleted = False
            skipped += 1
            continue
        row = spec.model(**_copy_columns(spec.model, data, id_map))
        db.add(row)
        await db.flush()
        id_map[uuid.UUID(str(data["id"]))] = row.id
        created += 1
    return created, skipped


async def _find_existing(
    db: AsyncSession,
    spec: TableSpec,
    data: dict[str, Any],
    id_map: dict[uuid.UUID, uuid.UUID],
) -> Any | None:
    """按去重键找目标环境里已存在的行（含软删行，避免撞唯一约束）。"""
    model = spec.model
    conditions: list[Any] = [getattr(model, field) == data.get(field) for field in spec.dedupe]
    parent_field = _PARENT_FIELD.get(spec.scope)
    if parent_field:
        old_parent = _as_uuid(data.get(parent_field))
        new_parent = id_map.get(old_parent) if old_parent else None
        if new_parent is None:
            return None
        conditions.append(getattr(model, parent_field) == new_parent)
    return (await db.execute(select(model).where(*conditions))).scalars().first()


async def _rebuild_children(
    db: AsyncSession,
    spec: TableSpec,
    rows: list[dict[str, Any]],
    id_map: dict[uuid.UUID, uuid.UUID],
) -> None:
    """清掉父级在本项目下的旧子记录，保证重复导入不堆叠。"""
    parent_field = _PARENT_FIELD.get(spec.scope)
    if not parent_field or not rows:
        return
    old_ids = {_as_uuid(row.get(parent_field)) for row in rows} - {None}
    new_ids = [id_map[old_id] for old_id in old_ids if old_id in id_map]
    if not new_ids:
        return
    model = spec.model
    if model is SaAssessmentRun:
        # findings 依赖 run：先删子、再删父，避免悬空外键
        run_ids = (
            (await db.execute(select(SaAssessmentRun.id).where(SaAssessmentRun.reaction_id.in_(new_ids))))
            .scalars()
            .all()
        )
        if run_ids:
            # findings / 投料风险 / 三废都挂 run 下：必须先删子表再删运行记录，否则外键违规
            await db.execute(delete(SaAssessmentFinding).where(SaAssessmentFinding.run_id.in_(run_ids)))
            await db.execute(delete(SaFeedingRisk).where(SaFeedingRisk.run_id.in_(run_ids)))
            await db.execute(delete(SaWasteStream).where(SaWasteStream.run_id.in_(run_ids)))
    await db.execute(delete(model).where(getattr(model, parent_field).in_(new_ids)))


def _copy_columns(model: type[Any], data: dict[str, Any], id_map: dict[uuid.UUID, uuid.UUID]) -> dict[str, Any]:
    """把一行 JSON 还原成可插入的字段字典：跳过审计列、替换外键、按列类型转换。"""
    payload: dict[str, Any] = {}
    for column in model.__table__.columns:
        name = column.name
        if name in _SKIP_FIELDS:
            continue
        value = data.get(name)
        if value is not None and column.foreign_keys:
            old_id = _as_uuid(value)
            if old_id is not None and old_id in id_map:
                value = id_map[old_id]
            elif column.nullable:
                # 父记录不在本包里（跨项目共享数据）→ 断开，而不是留一个悬空外键
                value = None
        payload[name] = _coerce(value, column.type)
    return payload


def _row_to_dict(model: type[Any], row: Any) -> dict[str, Any]:
    """ORM 行转可 JSON 化的字典。"""
    out: dict[str, Any] = {}
    for column in model.__table__.columns:
        value = getattr(row, column.name, None)
        if isinstance(value, uuid.UUID):
            out[column.name] = str(value)
        elif isinstance(value, datetime):
            out[column.name] = value.isoformat()
        else:
            out[column.name] = value
    return out


def _as_uuid(value: Any) -> uuid.UUID | None:
    if isinstance(value, uuid.UUID):
        return value
    try:
        return uuid.UUID(str(value))
    except (ValueError, AttributeError, TypeError):
        return None


def _coerce(value: Any, column_type: Any) -> Any:
    """按列类型把 JSON 值还原成 Python 值。"""
    if value is None:
        return None
    type_name = type(column_type).__name__.lower()
    if "uuid" in type_name:
        return _as_uuid(value)
    if "datetime" in type_name and isinstance(value, str):
        try:
            return datetime.fromisoformat(value)
        except ValueError:
            return value
    return value


async def _write_files(files: dict[str, bytes]) -> tuple[int, int]:
    """把包内文件写进目标存储；已存在的跳过（幂等）。"""
    written = skipped = 0
    for key, data in files.items():
        if await _try_load(key) is not None:
            skipped += 1
            continue
        await file_service.store_object(key, data, _guess_content_type(key))
        written += 1
    return written, skipped


async def _try_load(key: str) -> bytes | None:
    try:
        data, _ = await file_service.load_object(key)
    except AppException:
        return None
    return data


def _guess_content_type(key: str) -> str:
    suffix = Path(key).suffix.lower()
    return {
        ".pdf": "application/pdf",
        ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ".doc": "application/msword",
        ".cdxml": "text/xml",
        ".int": "text/plain",
        ".png": "image/png",
    }.get(suffix, "application/octet-stream")
