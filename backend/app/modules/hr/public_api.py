"""HR module public API for cross-module consumption."""

from typing import Any
from uuid import UUID

from sqlalchemy import Select, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.hr.models import EmployeeProfile, HrDepartment
from app.modules.hr.people_domain import staff_status_label
from app.modules.hr.repository import EmployeeRepository

# Valid filter keys accepted by EmployeeRepository.list_employees / _apply_filters
_VALID_FILTER_KEYS = {
    "department",
    "status",
    "keyword",
    "team",
    "position",
    "job_category",
    "level",
    "gender",
    "education",
    "political_status",
    "marital_status",
    "status_category",
    "age_min",
    "age_max",
    "birth_year_min",
    "birth_year_max",
    "hire_date_after",
    "hire_date_before",
    "factory_entry_date_after",
    "factory_entry_date_before",
    "work_start_date_after",
    "work_start_date_before",
}


def _normalize_filters(filters: dict[str, Any]) -> dict[str, Any]:
    """Normalize raw filter dict for EmployeeRepository queries.

    - Maps ``name`` → ``keyword`` (LLM planners often emit ``name``).
    - Drops any keys not recognised by the repository.
    """
    normalized: dict[str, Any] = {}
    for key, value in filters.items():
        if key == "name" and value:
            normalized["keyword"] = value
        elif key in _VALID_FILTER_KEYS and value is not None:
            normalized[key] = value
    return normalized


def _employee_to_dict(emp: Any) -> dict[str, str | None]:
    """Convert an Employee ORM object to a lightweight dict for AI context."""
    return {
        "name": emp.name,
        "employee_number": emp.employee_number,
        "department": emp.department,
        "team": emp.team,
        "position": emp.position,
        "status": emp.status,
        "hire_date": str(emp.hire_date) if emp.hire_date else None,
        "gender": emp.gender,
        "education": emp.education,
        "age": str(emp.age) if emp.age is not None else None,
    }


async def list_employees_by_department(
    session: AsyncSession, department: str
) -> tuple[list[dict[str, str | None]], int]:
    """List employees by department name."""
    repo = EmployeeRepository(session)
    employees, total = await repo.list_employees(department=department, page=1, page_size=200)
    data = [_employee_to_dict(e) for e in employees]
    return data, total


async def query_employees(
    session: AsyncSession,
    *,
    filters: dict[str, Any],
    page: int = 1,
    page_size: int = 200,
) -> tuple[list[dict[str, str | None]], int]:
    """Flexible employee query for AI context injection.

    Args:
        filters: Dict of filter conditions (e.g. {"department": "生产部", "status": "在职"})
        page: Page number (1-based)
        page_size: Items per page

    Returns:
        Tuple of (employee dicts list, total count)
    """
    repo = EmployeeRepository(session)
    normalized = _normalize_filters(filters)
    employees, total = await repo.list_employees(**normalized, page=page, page_size=page_size)
    data = [_employee_to_dict(e) for e in employees]
    return data, total


async def count_employees(
    session: AsyncSession,
    *,
    filters: dict[str, Any],
) -> int:
    """Count employees matching flexible criteria."""
    repo = EmployeeRepository(session)
    normalized = _normalize_filters(filters)
    _, total = await repo.list_employees(**normalized, page=1, page_size=1)
    return total


async def search_employees_by_name(session: AsyncSession, name: str) -> list[dict[str, str | None]]:
    """Search employees by name keyword.

    Returns a lightweight list of employee facts for AI context injection.
    """
    repo = EmployeeRepository(session)
    employees, _ = await repo.list_employees(keyword=name, page=1, page_size=10)
    return [_employee_to_dict(e) for e in employees]


async def search_employees_fuzzy(session: AsyncSession, name: str) -> list[dict[str, str | None]]:
    """Fuzzy search: when exact match returns empty, search by each Chinese character.

    Returns employees whose name contains any character from the query name.
    """
    repo = EmployeeRepository(session)
    seen_ids: set[str] = set()
    results: list[dict[str, str | None]] = []

    for char in name:
        # Only search Chinese characters
        if "一" <= char <= "鿿":
            employees, _ = await repo.list_employees(keyword=char, page=1, page_size=10)
            for e in employees:
                uid = str(e.id)
                if uid not in seen_ids:
                    seen_ids.add(uid)
                    results.append(_employee_to_dict(e))
    return results


async def group_count_employees(
    session: AsyncSession,
    *,
    group_by: str,
    filters: dict[str, Any],
) -> list[dict[str, Any]]:
    """Group employees by a field and count occurrences.

    Args:
        group_by: Field name to group by (e.g. "education", "department")
        filters: Filter conditions

    Returns:
        List of {"value": field_value, "count": int} sorted by count descending.
    """
    repo = EmployeeRepository(session)
    normalized = _normalize_filters(filters)
    return await repo.group_count(group_by, **normalized)  # type: ignore[no-any-return]


async def get_distinct_employee_values(
    session: AsyncSession,
    *,
    field: str,
    filters: dict[str, Any],
) -> list[str]:
    """Get distinct non-null values for a field.

    Args:
        field: Field name (e.g. "department", "education")
        filters: Filter conditions

    Returns:
        List of distinct values.
    """
    repo = EmployeeRepository(session)
    normalized = _normalize_filters(filters)
    return await repo.get_distinct_values(field, **normalized)  # type: ignore[no-any-return]


async def get_department_by_name(session: AsyncSession, name: str) -> HrDepartment | None:
    """Get a department by its exact name.

    Args:
        session: Database session
        name: Exact department name to search for

    Returns:
        HrDepartment if found, None otherwise
    """
    from app.modules.hr.repository import DepartmentRepository

    repo = DepartmentRepository(session)
    result = await repo.get_by_name(name)
    return result if result is None or isinstance(result, HrDepartment) else None


async def list_all_departments(session: AsyncSession) -> list[HrDepartment]:
    """List all non-deleted departments.

    Args:
        session: Database session

    Returns:
        List of all HrDepartment objects
    """
    from app.modules.hr.repository import DepartmentRepository

    repo = DepartmentRepository(session)
    departments, _ = await repo.list_departments(page=1, page_size=10000)
    return departments


async def list_pickable_department_names(session: AsyncSession) -> set[str]:
    """Return names of departments that pickers may offer.

     Same filter as the public directory tree (``list_directory_departments``):
     neither soft-deleted nor removed from Feishu / out of sync scope. Keeping one
    口径 avoids "backend accepts a name the org tree cannot show" drift.
    """
    result = await session.execute(
        select(HrDepartment.name).where(
            HrDepartment.is_deleted.is_(False),
            HrDepartment.status_is_deleted.is_(False),
        )
    )
    return {name for name in result.scalars().all() if name}


def _profile_payload(profile: EmployeeProfile) -> dict[str, Any]:
    """Serialize the fields other modules need to display a person.

    #219 起，其他模块（如 identity 用户管理页）的人员展示字段以本函数为唯一来源。
    ``is_current`` / ``staff_status`` 供「是否在职」判断：这两个字段不落
    ``identity.users``，只在展示时实时读取，避免两处口径漂移。
    """
    return {
        "id": str(profile.id),
        "open_id": profile.open_id,
        "name": profile.name,
        "employee_no": profile.employee_no,
        "mobile": profile.mobile,
        "email": profile.email,
        "department_names": list(profile.department_names or []),
        "department_path": [
            {"id": str(entry.get("id", "")), "name": str(entry.get("name", ""))}
            for entry in (profile.department_path or [])
            if isinstance(entry, dict)
        ],
        "job_title_name": profile.job_title_name,
        "avatar_url": profile.avatar_240 or profile.avatar_72 or profile.avatar_640 or profile.avatar_origin or "",
        "is_current": bool(profile.is_current),
        "staff_status": profile.staff_status,
        "staff_status_label": staff_status_label(profile.staff_status),
    }


async def list_directory_departments(session: AsyncSession) -> list[dict[str, Any]]:
    """Return the visible department tree keyed by ``hr.departments.id``.

    Cross-module callers must not import ``hr.models`` themselves; this is the
    read seam introduced by #219.
    """
    from app.modules.hr.directory_service import list_department_tree

    return await list_department_tree(session)


async def list_current_profiles(
    session: AsyncSession,
    *,
    keyword: str | None = None,
    department_id: str | None = None,
    offset: int = 0,
    limit: int = 50,
) -> tuple[list[dict[str, Any]], int]:
    """Return current employees (``is_current=True``) with a department filter."""
    from app.modules.hr.directory_service import list_people

    return await list_people(
        session,
        keyword=keyword,
        department_id=department_id,
        offset=offset,
        limit=limit,
    )


async def get_profile_by_id(session: AsyncSession, profile_id: UUID) -> dict[str, Any] | None:
    """Return a single employee profile by its HR UUID.

    Used by pre-login permission grants: a role is granted to a person who may
    never have logged in yet, so the account row is materialised from here.
    """
    result = await session.execute(
        select(EmployeeProfile).where(
            EmployeeProfile.id == profile_id,
            EmployeeProfile.is_deleted.is_(False),
        )
    )
    profile = result.scalar_one_or_none()
    return _profile_payload(profile) if profile is not None else None


async def get_profile_by_open_id(session: AsyncSession, open_id: str) -> dict[str, Any] | None:
    """Return the current profile of a Feishu open id, or ``None``.

    Used by the identity module to assemble display fields for an account row
    without reaching into HR tables.
    """
    result = await session.execute(
        select(EmployeeProfile).where(
            EmployeeProfile.open_id == open_id,
            EmployeeProfile.is_deleted.is_(False),
            EmployeeProfile.is_current.is_(True),
        )
    )
    profile = result.scalar_one_or_none()
    return _profile_payload(profile) if profile is not None else None


async def find_profiles_by_name(session: AsyncSession, name: str) -> list[dict[str, Any]]:
    """Return current profiles whose name matches exactly (同名多人时返回全部）."""
    if not name or not name.strip():
        return []
    result = await session.execute(
        select(EmployeeProfile).where(
            EmployeeProfile.name == name.strip(),
            EmployeeProfile.is_deleted.is_(False),
            EmployeeProfile.is_current.is_(True),
        )
    )
    return [_profile_payload(profile) for profile in result.scalars().all()]


async def find_profile_by_feishu_id(session: AsyncSession, feishu_id: str) -> dict[str, Any] | None:
    """Look a current profile up by Feishu open id (the only synced identity key)."""
    if not feishu_id:
        return None
    return await get_profile_by_open_id(session, feishu_id.strip())


async def find_profile_by_email(session: AsyncSession, email: str) -> dict[str, Any] | None:
    """Look a current profile up by email / enterprise email."""
    if not email or not email.strip():
        return None
    value = email.strip()
    result = await session.execute(
        select(EmployeeProfile).where(
            or_(EmployeeProfile.email == value, EmployeeProfile.enterprise_email == value),
            EmployeeProfile.is_deleted.is_(False),
            EmployeeProfile.is_current.is_(True),
        )
    )
    profile = result.scalars().first()
    return _profile_payload(profile) if profile is not None else None


def _department_row(row: HrDepartment) -> dict[str, Any]:
    """Serialize the department fields leadership resolution needs."""
    return {
        "id": str(row.id),
        "name": row.name,
        "code": row.code or "",
        "feishu_department_id": row.feishu_department_id or "",
        "parent_feishu_department_id": row.parent_feishu_department_id or "",
        "leader_ids": list(row.leader_ids or []),
        "level": row.level,
        "order": row.order or 0,
    }


async def find_department_row_by_name(session: AsyncSession, name: str) -> dict[str, Any] | None:
    """Resolve a department by name: exact match first, then suffix/contains.

    Safety notifications resolve the responsible leader from a free-text
    department name, so the lookup mirrors the legacy behaviour (exact →
    ends-with → contains, first hit wins).
    """
    if not name or not name.strip():
        return None
    value = name.strip()
    base = select(HrDepartment).where(
        HrDepartment.is_deleted.is_(False),
        HrDepartment.status_is_deleted.is_(False),
    )
    exact = (await session.execute(base.where(HrDepartment.name == value))).scalars().first()
    if exact is not None:
        return _department_row(exact)
    fuzzy = (
        (
            await session.execute(
                base.where(or_(HrDepartment.name.ilike(f"%{value}"), HrDepartment.name.ilike(f"%{value}%"))).order_by(
                    HrDepartment.order, HrDepartment.name
                )
            )
        )
        .scalars()
        .all()
    )
    return _department_row(fuzzy[0]) if fuzzy else None


async def list_department_rows(session: AsyncSession) -> list[dict[str, Any]]:
    """Return every visible department with leader names and member counts.

    Used by safety's org-chart / leader resolution after ``identity.departments``
    was retired (#219). Leader ids are Feishu open ids.
    """
    from app.modules.hr.org_repository import resolve_leader_names

    result = await session.execute(
        select(HrDepartment)
        .where(
            HrDepartment.is_deleted.is_(False),
            HrDepartment.status_is_deleted.is_(False),
        )
        .order_by(HrDepartment.order, HrDepartment.name)
    )
    rows = list(result.scalars().all())
    leader_ids = {leader_id for row in rows for leader_id in (row.leader_ids or []) if leader_id}
    leader_names = await resolve_leader_names(session, leader_ids)
    return [
        {
            **_department_row(row),
            "member_count": row.recursive_members_count or 0,
            "leader_names": [
                leader_names.get(leader_id, leader_id) for leader_id in (row.leader_ids or []) if leader_id
            ],
        }
        for row in rows
    ]


async def get_department_row_by_feishu_id(session: AsyncSession, feishu_department_id: str) -> dict[str, Any] | None:
    """Look a visible department up by its Feishu department id."""
    if not feishu_department_id:
        return None
    result = await session.execute(
        select(HrDepartment).where(
            HrDepartment.feishu_department_id == feishu_department_id,
            HrDepartment.is_deleted.is_(False),
            HrDepartment.status_is_deleted.is_(False),
        )
    )
    row = result.scalars().first()
    return _department_row(row) if row is not None else None


def in_service_profile_open_id_select() -> Select[tuple[str]]:
    """HR 在册档案的 ``open_id`` 子查询，供跨模块按「人是否还在册」过滤。

    典型用途：选人下拉（``identity/users/lookup``）只列在册人员，离职/调出
    的历史档案（``is_current=false``）不参与任何选人。

    返回的是子查询而不是结果集：调用方把它嵌进 ``IN (...)``，让过滤与分页、
    计数发生在同一条 SQL 里，不需要先把上千个 open_id 拉到应用层再比对。
    """
    return select(EmployeeProfile.open_id).where(
        EmployeeProfile.is_deleted.is_(False),
        EmployeeProfile.is_current.is_(True),
    )


async def get_profiles_by_open_ids(
    session: AsyncSession,
    open_ids: list[str],
    *,
    include_inactive: bool = False,
) -> dict[str, dict[str, Any]]:
    """Batch variant of :func:`get_profile_by_open_id` to avoid N+1 queries.

    ``include_inactive=True`` 时把已移出目录（``is_current=false``）的历史行也取回：
    用户管理页需要据此区分「在职」与「已离职/调出」，而选人下拉只要在册人员。
    同一 open_id 存在多行时优先返回在册行（``is_current`` 降序 + setdefault）。
    """
    ids = [open_id for open_id in open_ids if open_id]
    if not ids:
        return {}
    conditions = [
        EmployeeProfile.open_id.in_(ids),
        EmployeeProfile.is_deleted.is_(False),
    ]
    if not include_inactive:
        conditions.append(EmployeeProfile.is_current.is_(True))
    result = await session.execute(
        select(EmployeeProfile).where(*conditions).order_by(EmployeeProfile.is_current.desc())
    )
    payloads: dict[str, dict[str, Any]] = {}
    for profile in result.scalars().all():
        payloads.setdefault(profile.open_id, _profile_payload(profile))
    return payloads


async def search_profile_open_ids(session: AsyncSession, keyword: str, *, limit: int = 500) -> list[str]:
    """Return HR ``open_id`` values matching a keyword (name / employee no / mobile).

    用户管理列表的姓名、工号、手机号展示值来自 HR 档案，搜索必须同口径，
    否则会出现「列表显示 HR 新姓名却搜不到」。命中量级为百级，``limit``
    只作极端输入的兜底，不做分页。
    """
    text = (keyword or "").strip()
    if not text:
        return []
    escaped = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    pattern = f"%{escaped}%"
    result = await session.execute(
        select(EmployeeProfile.open_id)
        .where(
            EmployeeProfile.is_deleted.is_(False),
            EmployeeProfile.is_current.is_(True),
            or_(
                EmployeeProfile.name.ilike(pattern, escape="\\"),
                EmployeeProfile.employee_no.ilike(pattern, escape="\\"),
                EmployeeProfile.mobile.ilike(pattern, escape="\\"),
            ),
        )
        .limit(limit)
    )
    return [row[0] for row in result.all() if row[0]]


async def get_user_department_scope(
    session: AsyncSession,
    *,
    feishu_open_id: str,
) -> dict[str, Any]:
    """按飞书 open_id 查询在册员工所属部门及其全部下级子部门范围（只读）.

    返回 ``{has_active_profile, hr_department_ids, feishu_department_ids, department_names}``，
    供业务模块做「仅可编辑本班组及下级」fail-closed 数据范围校验。
    """
    if not feishu_open_id:
        return {
            "has_active_profile": False,
            "hr_department_ids": set(),
            "feishu_department_ids": set(),
            "department_names": set(),
        }

    profile_res = await session.execute(
        select(EmployeeProfile).where(
            EmployeeProfile.open_id == feishu_open_id,
            EmployeeProfile.is_deleted.is_(False),
            EmployeeProfile.is_current.is_(True),
        )
    )
    profile = profile_res.scalars().first()
    if profile is None:
        return {
            "has_active_profile": False,
            "hr_department_ids": set(),
            "feishu_department_ids": set(),
            "department_names": set(),
        }

    seed_feishu_ids: list[str] = [d for d in (profile.department_ids or []) if isinstance(d, str) and d]
    dept_names: set[str] = {n.strip() for n in (profile.department_names or []) if isinstance(n, str) and n.strip()}
    if not seed_feishu_ids:
        return {
            "has_active_profile": True,
            "hr_department_ids": set(),
            "feishu_department_ids": set(),
            "department_names": dept_names,
        }

    dept_res = await session.execute(
        select(HrDepartment).where(
            HrDepartment.is_deleted.is_(False),
            HrDepartment.status_is_deleted.is_(False),
        )
    )
    all_depts = list(dept_res.scalars().all())
    by_feishu_id: dict[str, HrDepartment] = {}
    children_map: dict[str, list[HrDepartment]] = {}
    for dept in all_depts:
        if dept.feishu_department_id:
            by_feishu_id[dept.feishu_department_id] = dept
        if dept.parent_feishu_department_id:
            children_map.setdefault(dept.parent_feishu_department_id, []).append(dept)

    hr_ids: set[UUID] = set()
    feishu_ids: set[str] = set()
    queue: list[str] = list(seed_feishu_ids)
    while queue:
        fid = queue.pop(0)
        if fid in feishu_ids:
            continue
        feishu_ids.add(fid)
        matched_dept = by_feishu_id.get(fid)
        if matched_dept is not None:
            hr_ids.add(matched_dept.id)
            if matched_dept.name and matched_dept.name.strip():
                dept_names.add(matched_dept.name.strip())
        for child in children_map.get(fid, ()):
            if child.feishu_department_id and child.feishu_department_id not in feishu_ids:
                queue.append(child.feishu_department_id)

    return {
        "has_active_profile": True,
        "hr_department_ids": hr_ids,
        "feishu_department_ids": feishu_ids,
        "department_names": dept_names,
    }


async def list_visible_department_options(session: AsyncSession) -> list[dict[str, Any]]:
    """返回活跃部门列表（id/name/feishu_department_id/parent_feishu_department_id），供跨模块名称→ID 匹配."""
    result = await session.execute(
        select(HrDepartment)
        .where(
            HrDepartment.is_deleted.is_(False),
            HrDepartment.status_is_deleted.is_(False),
        )
        .order_by(HrDepartment.order, HrDepartment.name)
    )
    return [
        {
            "id": row.id,
            "name": row.name,
            "feishu_department_id": row.feishu_department_id,
            "parent_feishu_department_id": row.parent_feishu_department_id,
        }
        for row in result.scalars().all()
    ]


def _build_department_children_map(all_depts: list[HrDepartment]) -> dict[str, list[HrDepartment]]:
    children_map: dict[str, list[HrDepartment]] = {}
    for dept in all_depts:
        parent_fid = (dept.parent_feishu_department_id or "").strip()
        if parent_fid:
            children_map.setdefault(parent_fid, []).append(dept)
    return children_map


def _collect_subtree_ids_for_root(
    root: HrDepartment,
    children_map: dict[str, list[HrDepartment]],
) -> set[UUID]:
    root_fid = (root.feishu_department_id or "").strip()
    if not root_fid:
        return {root.id}

    result_ids: set[UUID] = {root.id}
    visited: set[str] = {root_fid}
    queue: list[str] = [root_fid]
    while queue:
        fid = queue.pop(0)
        for child in children_map.get(fid, ()):
            result_ids.add(child.id)
            child_fid = (child.feishu_department_id or "").strip()
            if child_fid and child_fid not in visited:
                visited.add(child_fid)
                queue.append(child_fid)
    return result_ids


async def build_department_subtree_map(session: AsyncSession) -> dict[UUID, set[UUID]]:
    """单次查询构建全部活跃部门到「自身及全部后代部门 UUID 集合」的映射（防空飞书 ID 误展开与环路）."""
    dept_res = await session.execute(
        select(HrDepartment).where(
            HrDepartment.is_deleted.is_(False),
            HrDepartment.status_is_deleted.is_(False),
        )
    )
    all_depts = list(dept_res.scalars().all())
    children_map = _build_department_children_map(all_depts)
    return {dept.id: _collect_subtree_ids_for_root(dept, children_map) for dept in all_depts}


async def expand_department_subtree_ids(session: AsyncSession, department_id: UUID) -> set[UUID]:
    """按部门 UUID 展开自身及全部下级子部门 UUID 集合（防空值误展开与环路，保底包含自身）."""
    dept_res = await session.execute(
        select(HrDepartment).where(
            HrDepartment.is_deleted.is_(False),
            HrDepartment.status_is_deleted.is_(False),
        )
    )
    all_depts = list(dept_res.scalars().all())
    root = next((d for d in all_depts if d.id == department_id), None)
    if root is None:
        return {department_id}
    children_map = _build_department_children_map(all_depts)
    return _collect_subtree_ids_for_root(root, children_map)
