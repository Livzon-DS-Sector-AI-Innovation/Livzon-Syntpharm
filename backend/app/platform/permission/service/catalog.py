"""权限目录树构建（角色管理界面渲染用）。

树结构：权限模块 → 菜单（与侧边栏菜单树对齐，可嵌套）→ 权限码（叶子）。
菜单骨架来自 `menu_tree_snapshot.json`（由前端 `menu-config.ts` +
`menu-permission-map.ts` 生成），权限码仍来自 registry 的 `ALL_PERMISSIONS`。

对齐约定：
- 权限模块码沿用 registry（系统管理域为 `platform`，其余与业务模块码一致）；
- 菜单标题、层级、顺序与侧边栏一致；
- 未归入任何菜单的资源归到该模块的「其他权限」分组，保证每个权限码恰好出现一次；
- 快照由 CI `menu-tree` + `check_permissions` 双重校验，避免与菜单树漂移。
"""

import json
from collections import Counter
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.platform.permission.registry import (
    ALL_PERMISSIONS,
    API_BINDINGS,
    PERMISSIONS_BY_CODE,
    PLATFORM_DOMAIN_LABEL,
    PermissionDef,
)
from app.platform.permission.service.description import build_permission_summary
from app.shared.module_registry import BUSINESS_MODULES

_SNAPSHOT_PATH = Path(__file__).resolve().parents[1] / "menu_tree_snapshot.json"
_OTHER_RESOURCES_KEY = "__other__"
_OTHER_RESOURCES_TITLE = "其他权限"


def _permission_node(definition: PermissionDef, binding_counts: Counter[str]) -> dict[str, Any]:
    return {
        "key": f"perm:{definition.code}",
        "title": definition.name,
        "type": "permission",
        "code": definition.code,
        "kind": None,
        "status": "active",
        # 手写说明优先；未手写时用模板生成的中文说明兜底（保证每个叶子都有中文解释）
        "description": definition.description or build_permission_summary(definition),
        "binding_count": binding_counts.get(definition.code, 0),
        "disabled": False,
        "children": [],
    }


def build_api_binding_items(code: str) -> list[dict[str, Any]]:
    """单个权限码绑定的接口清单（方法 + 路由模板），供权限树按需展开。

    纯注册表数据、不查库：角色管理员通常没有 `platform:api-binding:read`，
    因此不能复用 `/api-bindings`（那条走 DB 镜像表且口径更严）。
    同一路由的不同方法相邻排列，便于阅读。
    """
    if code not in PERMISSIONS_BY_CODE:
        return []
    bindings = [binding for binding in API_BINDINGS if binding.permission_code == code]
    bindings.sort(key=lambda binding: (binding.route_template, binding.method))
    return [
        {
            "method": binding.method,
            "route_template": binding.route_template,
            "scope_required": binding.scope_required,
        }
        for binding in bindings
    ]


@lru_cache(maxsize=1)
def _load_snapshot() -> dict[str, Any]:
    """读取菜单树快照（模块 → 菜单 → 权限资源）。"""
    with _SNAPSHOT_PATH.open(encoding="utf-8") as file:
        data: dict[str, Any] = json.load(file)
    return data


def _group_permissions() -> dict[str, dict[str, list[PermissionDef]]]:
    """按模块 → 资源分组，保持 registry 中的声明顺序。"""
    grouped: dict[str, dict[str, list[PermissionDef]]] = {}
    for definition in ALL_PERMISSIONS:
        grouped.setdefault(definition.module, {}).setdefault(definition.resource, []).append(definition)
    return grouped


def _take_resource_leaves(
    resource: str,
    definitions_by_resource: dict[str, list[PermissionDef]],
    used_resources: set[str],
    binding_counts: Counter[str],
) -> list[dict[str, Any]]:
    """取出某个资源的权限叶子；同一资源只允许挂在一个菜单下。"""
    if resource in used_resources:
        return []
    used_resources.add(resource)
    definitions = definitions_by_resource.get(resource, [])
    return [_permission_node(definition, binding_counts) for definition in definitions]


def _menu_node(
    module_code: str,
    menu: dict[str, Any],
    definitions_by_resource: dict[str, list[PermissionDef]],
    used_resources: set[str],
    binding_counts: Counter[str],
) -> dict[str, Any]:
    """把快照里的一个菜单节点转换为权限树节点（菜单分组 + 权限叶子 + 子菜单）。"""
    menu_key = str(menu["key"])
    children: list[dict[str, Any]] = []
    for resource in menu.get("resources") or []:
        children.extend(_take_resource_leaves(str(resource), definitions_by_resource, used_resources, binding_counts))
    for child in menu.get("children") or []:
        children.append(_menu_node(module_code, child, definitions_by_resource, used_resources, binding_counts))

    note = menu.get("note")
    is_empty_leaf = not children
    # 没有独立权限码的菜单（快照里登记了 note）置灰展示，提示管理员该菜单不单独授权
    disabled = bool(menu.get("disabled")) or (is_empty_leaf and bool(note))
    return {
        "key": f"menu:{module_code}:{menu_key}",
        "title": str(menu["title"]),
        "type": "menu",
        "code": menu_key,
        "kind": None,
        "status": None,
        "description": str(note) if note else None,
        "binding_count": 0,
        "disabled": disabled,
        "children": children,
    }


def _other_resources_node(
    module_code: str,
    resources: list[str],
    definitions_by_resource: dict[str, list[PermissionDef]],
    used_resources: set[str],
    binding_counts: Counter[str],
) -> dict[str, Any] | None:
    """未归入具体菜单的权限资源统一放到「其他权限」分组。"""
    children: list[dict[str, Any]] = []
    for resource in resources:
        children.extend(_take_resource_leaves(resource, definitions_by_resource, used_resources, binding_counts))
    if not children:
        return None
    return {
        "key": f"menu:{module_code}:{_OTHER_RESOURCES_KEY}",
        "title": _OTHER_RESOURCES_TITLE,
        "type": "menu",
        "code": _OTHER_RESOURCES_KEY,
        "kind": None,
        "status": None,
        "description": "未归入具体菜单的权限码",
        "binding_count": 0,
        "disabled": False,
        "children": children,
    }


def _module_node(
    module_code: str,
    title: str,
    kind: str,
    module_resources: list[str],
    menus: list[dict[str, Any]],
    other_resources: list[str],
    definitions_by_resource: dict[str, list[PermissionDef]],
    used_resources: set[str],
    binding_counts: Counter[str],
) -> dict[str, Any]:
    children: list[dict[str, Any]] = []
    for resource in module_resources:
        children.extend(_take_resource_leaves(resource, definitions_by_resource, used_resources, binding_counts))
    for menu in menus:
        children.append(_menu_node(module_code, menu, definitions_by_resource, used_resources, binding_counts))
    other_node = _other_resources_node(
        module_code, other_resources, definitions_by_resource, used_resources, binding_counts
    )
    if other_node is not None:
        children.append(other_node)
    return {
        "key": f"module:{module_code}",
        "title": title,
        "type": "module",
        "code": module_code,
        "kind": kind,
        "status": None,
        "description": None,
        "binding_count": 0,
        "disabled": False,
        "children": children,
    }


def count_permission_leaves(tree: list[dict[str, Any]]) -> int:
    """统计树里的权限叶子数（`total_permissions` 用）。

    树被裁剪（如模块负责人只拿本模块）后，总数要跟着裁剪结果走，
    不能继续返回全量注册表条数。
    """
    total = 0
    for node in tree:
        if node.get("type") == "permission":
            total += 1
        total += count_permission_leaves(node.get("children") or [])
    return total


def build_permission_tree() -> tuple[list[dict[str, Any]], int]:
    """构建权限目录树（模块 → 菜单 → 权限码）。

    返回 (tree, total_permissions)。模块顺序与侧边栏菜单一致（平台域在系统管理位置）。
    快照未覆盖的模块/资源会兜底进模块下的「其他权限」，避免权限码在树中丢失。
    """
    grouped = _group_permissions()
    binding_counts: Counter[str] = Counter(binding.permission_code for binding in API_BINDINGS)
    snapshot = _load_snapshot()

    tree: list[dict[str, Any]] = []
    covered_modules: set[str] = set()

    for module_entry in snapshot.get("modules", []):
        module_code = str(module_entry["module"])
        covered_modules.add(module_code)
        definitions_by_resource = grouped.get(module_code, {})
        used_resources: set[str] = set()
        other_resources = [str(resource) for resource in module_entry.get("other_resources") or []]
        # 快照漏掉的资源（如新增资源尚未重新生成快照）兜底并入「其他权限」
        listed = set(other_resources)
        for resource in definitions_by_resource:
            if resource not in listed:
                other_resources.append(resource)
        tree.append(
            _module_node(
                module_code,
                str(module_entry["title"]),
                str(module_entry.get("kind") or "business"),
                [str(resource) for resource in module_entry.get("resources") or []],
                list(module_entry.get("menus") or []),
                other_resources,
                definitions_by_resource,
                used_resources,
                binding_counts,
            )
        )

    # 快照缺失的模块（例如新增模块未更新快照）：兜底展示全部权限，不丢码
    fallback_names = {module.code: module.name for module in BUSINESS_MODULES}
    for module_code, definitions_by_resource in grouped.items():
        if module_code in covered_modules:
            continue
        is_platform = module_code == "platform"
        title = PLATFORM_DOMAIN_LABEL if is_platform else fallback_names.get(module_code, module_code)
        tree.append(
            _module_node(
                module_code,
                title,
                "platform" if is_platform else "business",
                [],
                [],
                list(definitions_by_resource),
                definitions_by_resource,
                set(),
                binding_counts,
            )
        )

    return tree, len(ALL_PERMISSIONS)
