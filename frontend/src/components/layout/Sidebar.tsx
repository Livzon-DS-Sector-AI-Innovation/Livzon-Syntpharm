'use client'

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useMemo, useState } from "react"
import { Button, Menu } from "antd"
import type { MenuProps } from "antd"
import { CloseOutlined, HomeOutlined } from "@ant-design/icons"
import { ModuleIcon } from "@/components/Icons"
import { reportExternalLink } from "@/lib/access-track"
import { REDIRECT_ONLY_MODULE_ROOTS } from "@/lib/menu/config"
import type { SubMenuItem } from "@/lib/menu-config"
import type { ResolvedModule } from "@/lib/menu/resolve"
import type { PermissionView } from "@/lib/permissions/modules"
import { useSidebarStore } from "@/stores/sidebar"
import { useThemeMode } from "@/stores/theme"
import { BrandMark } from "./BrandMark"
import { MenuLockLabel } from "./MenuLockLabel"
import { useWarehouseMenuExtension, withWarehouseTables } from "./useWarehouseMenuExtension"

type MenuItem = Required<MenuProps>["items"][number]

const MODULE_KEY_PREFIX = "module:"

function moduleNodeKey(modKey: string): string {
  return `${MODULE_KEY_PREFIX}${modKey}`
}

function parseMenuPath(path: string): { pathname: string; query: URLSearchParams } {
  const [pathname, queryString = ""] = path.split("?")
  return { pathname, query: new URLSearchParams(queryString) }
}

function queryContains(current: URLSearchParams, expected: URLSearchParams): boolean {
  for (const [key, value] of expected.entries()) {
    if (current.get(key) !== value) return false
  }
  return true
}

function matchesMenuPath(itemPath: string, pathname: string, query: URLSearchParams): boolean {
  const parsed = parseMenuPath(itemPath)
  if (parsed.query.size > 0) {
    return pathname === parsed.pathname && queryContains(query, parsed.query)
  }
  return pathname === parsed.pathname || pathname.startsWith(parsed.pathname + "/")
}

function collectAllPaths(items: SubMenuItem[]): Set<string> {
  const set = new Set<string>()
  for (const item of items) {
    if (item.path) set.add(parseMenuPath(item.path).pathname)
    if (item.children?.length) {
      collectAllPaths(item.children).forEach((p) => set.add(p))
    }
  }
  return set
}

function collectSubMenuKeys(items: SubMenuItem[]): Set<string> {
  const set = new Set<string>()
  for (const item of items) {
    if (item.children?.length) {
      set.add(item.key)
      collectSubMenuKeys(item.children).forEach((k) => set.add(k))
    }
  }
  return set
}

function buildKeyPathMap(items: SubMenuItem[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const item of items) {
    if (item.children && item.children.length > 0) {
      const childMap = buildKeyPathMap(item.children)
      childMap.forEach((v, k) => map.set(k, v))
    } else if (item.path) {
      map.set(item.key, item.path)
    }
  }
  return map
}

/**
 * 菜单标签：
 * - `noAccess`（无权限）→ 灰显 + 锁图标，**仍可点击**（点击后由模块 layout 守卫渲染无权限页）
 * - `disabled`（未开发）→ 由 Antd Menu 的 disabled 处理，灰显且不可点
 */
function renderMenuLabel(label: string, noAccess?: boolean) {
  if (!noAccess) return label
  return (
    <span className="opacity-55">
      <MenuLockLabel label={label} />
    </span>
  )
}

function buildSubMenuItems(
  items: SubMenuItem[],
  onNavigateToPath: (path: string) => void,
): MenuItem[] {
  return items.map((item): MenuItem => {
    const label = renderMenuLabel(item.label, item.noAccess)
    if (item.children && item.children.length > 0) {
      const children = buildSubMenuItems(item.children, onNavigateToPath)
      const parentPath = item.path
      if (parentPath) {
        return {
          key: item.key,
          label,
          children,
          onTitleClick: () => onNavigateToPath(parentPath),
        }
      }
      return {
        key: item.key,
        label,
        children,
      }
    }
    const leaf: MenuItem = { key: item.key, label }
    if (item.disabled) {
      leaf.disabled = true
    }
    return leaf
  })
}

function collectLeaves(items: SubMenuItem[]): SubMenuItem[] {
  return items.flatMap((item) => {
    if (item.children && item.children.length > 0) {
      return collectLeaves(item.children)
    }
    if (item.disabled || !item.path) return []
    return [item]
  })
}

function collectParentsWithPath(items: SubMenuItem[]): SubMenuItem[] {
  return items.flatMap((item) => {
    if (item.children && item.children.length > 0) {
      const self = item.path && !item.disabled ? [item] : []
      return [...self, ...collectParentsWithPath(item.children)]
    }
    return []
  })
}

function findSelectedKey(
  items: SubMenuItem[],
  pathname: string,
  query: URLSearchParams,
): string | undefined {
  const leaves = collectLeaves(items)
  const sorted = [...leaves].sort((a, b) => b.path.length - a.path.length)
  const match = sorted.find((item) => matchesMenuPath(item.path, pathname, query))
  if (match) return match.key
  const parent = collectParentsWithPath(items).find(
    (item) => parseMenuPath(item.path).pathname === pathname,
  )
  return parent?.key
}

function containsPath(
  items: SubMenuItem[],
  pathname: string,
  query: URLSearchParams,
): boolean {
  for (const item of items) {
    if (item.children && item.children.length > 0) {
      if (containsPath(item.children, pathname, query)) return true
    } else if (!item.disabled && item.path && matchesMenuPath(item.path, pathname, query)) {
      return true
    }
  }
  return false
}

function collectAncestorKeys(
  items: SubMenuItem[],
  pathname: string,
  query: URLSearchParams,
): string[] {
  for (const item of items) {
    if (item.children && item.children.length > 0) {
      if (containsPath(item.children, pathname, query)) {
        return [item.key, ...collectAncestorKeys(item.children, pathname, query)]
      }
      if (item.path && parseMenuPath(item.path).pathname === pathname) {
        return [item.key]
      }
    }
  }
  return []
}

interface SidebarProps {
  onNavigate?: () => void
  /** 移动端抽屉内使用：强制展开，忽略桌面折叠状态 */
  forceExpanded?: boolean
  /** 移动端抽屉关闭回调（forceExpanded 模式下展示关闭按钮） */
  onClose?: () => void
  permissionView: PermissionView
  /** 由 AppShell 统一解析的菜单树（桌面侧栏与移动抽屉共用） */
  menus: ResolvedModule[]
  /** 菜单 key → 外部系统地址：命中时点击在新标签页打开，未配置时走原有本地路由 */
  externalLinks?: Record<string, string>
}

export function Sidebar({
  onNavigate,
  forceExpanded = false,
  onClose,
  menus,
  externalLinks = {},
}: SidebarProps) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const router = useRouter()
  const { collapsed: collapsedState } = useSidebarStore()
  const { resolved } = useThemeMode()
  const collapsed = collapsedState && !forceExpanded

  const moduleKey = pathname.split("/")[1] || "home"
  const queryString = searchParams.toString()
  const query = useMemo(() => new URLSearchParams(queryString), [queryString])

  // 手风琴展开状态：初始自动展开当前路由所属模块及祖先节点
  const [openKeys, setOpenKeys] = useState<string[]>(() => {
    const initialMod = menus.find((mod) => mod.key === moduleKey)
    if (!initialMod || initialMod.noAccess || initialMod.children.length === 0) return []
    return [
      moduleNodeKey(initialMod.key),
      ...collectAncestorKeys(initialMod.children, pathname, query),
    ]
  })

  // 仓储模块的飞书表菜单项：进入仓储页或展开仓储菜单时加载（扩展点见 useWarehouseMenuExtension）
  const warehouseExpanded =
    moduleKey === "warehouse" || openKeys.includes(moduleNodeKey("warehouse"))
  const warehouseTables = useWarehouseMenuExtension(warehouseExpanded)

  /** 为每个模块组装最终子菜单（注入仓储飞书表，并为缺少根入口的模块补「模块总览」） */
  const enrichedModules = useMemo(() => {
    return menus.map((mod) => {
      if (mod.noAccess || mod.children.length === 0) {
        return { mod, children: [] as SubMenuItem[] }
      }
      const baseChildren =
        mod.key === "warehouse" ? withWarehouseTables(mod.children, warehouseTables) : mod.children
      const childPaths = collectAllPaths(baseChildren)
      const needsOverviewEntry =
        Boolean(mod.path) &&
        !REDIRECT_ONLY_MODULE_ROOTS.has(mod.key) &&
        !childPaths.has(parseMenuPath(mod.path).pathname)
      const children: SubMenuItem[] = needsOverviewEntry
        ? [
            {
              key: `module-overview:${mod.key}`,
              label: `${mod.label.replace(/管理$/, "")}总览`,
              path: mod.path,
            },
            ...baseChildren,
          ]
        : baseChildren
      return { mod, children }
    })
  }, [menus, warehouseTables])

  const { keyPathMap, moduleScopeMap } = useMemo(() => {
    const pathMap = new Map<string, string>([["home", "/home"]])
    const scopeMap = new Map<string, Set<string>>()

    for (const { mod, children } of enrichedModules) {
      const topKey = moduleNodeKey(mod.key)
      if (mod.noAccess || children.length === 0) {
        if (mod.path) pathMap.set(topKey, mod.path)
      } else {
        const subMap = buildKeyPathMap(children)
        subMap.forEach((v, k) => pathMap.set(k, v))
        scopeMap.set(topKey, collectSubMenuKeys(children))
      }
    }
    return { keyPathMap: pathMap, moduleScopeMap: scopeMap }
  }, [enrichedModules])

  const navigateToPath = (path: string) => {
    router.push(path)
    onNavigate?.()
  }

  const menuItems: MenuItem[] = [
    {
      key: "home",
      label: "首页",
      icon: <HomeOutlined />,
    },
    ...enrichedModules.map(({ mod, children }): MenuItem => {
      const topKey = moduleNodeKey(mod.key)
      const icon = <ModuleIcon name={mod.icon} className="w-4 h-4" />
      const label = renderMenuLabel(mod.label, mod.noAccess)

      if (mod.noAccess || children.length === 0) {
        return { key: topKey, label, icon }
      }
      return {
        key: topKey,
        label,
        icon,
        children: buildSubMenuItems(children, navigateToPath),
      }
    }),
  ]

  // 当前路由选中项计算
  const activeEntry = enrichedModules.find(({ mod }) => mod.key === moduleKey)
  const selectedKey = useMemo(() => {
    if (pathname === "/home" || pathname.startsWith("/home/")) return "home"
    if (pathname === "/profile" || pathname.startsWith("/profile/")) return undefined
    if (!activeEntry) return undefined
    if (activeEntry.mod.noAccess || activeEntry.children.length === 0) {
      return moduleNodeKey(activeEntry.mod.key)
    }
    const matched = findSelectedKey(activeEntry.children, pathname, query)
    return matched ?? moduleNodeKey(activeEntry.mod.key)
  }, [activeEntry, pathname, query])

  // 路由切换时同步展开当前模块与祖先子菜单（渲染期同步，遵循 React Compiler 规范）
  const [prevNavKey, setPrevNavKey] = useState<string>("")
  const navKey = `${pathname}|${queryString}|${warehouseTables.length}`
  if (navKey !== prevNavKey) {
    setPrevNavKey(navKey)
    if (activeEntry && !activeEntry.mod.noAccess && activeEntry.children.length > 0) {
      const topKey = moduleNodeKey(activeEntry.mod.key)
      const ancestors = collectAncestorKeys(activeEntry.children, pathname, query)
      const nextKeys = [topKey, ...ancestors]
      setOpenKeys((current) => {
        const scope = moduleScopeMap.get(topKey) ?? new Set<string>()
        const retained = current.filter((k) => k === topKey || scope.has(k))
        return Array.from(new Set([...retained, ...nextKeys]))
      })
    }
  }

  // 一级模块手风琴展开：展开新的一级模块时收起其他一级模块，保留模块内多级展开
  const handleOpenChange = (keys: string[]) => {
    const latestOpenKey = keys.find((k) => !openKeys.includes(k))
    if (latestOpenKey && latestOpenKey.startsWith(MODULE_KEY_PREFIX)) {
      const scope = moduleScopeMap.get(latestOpenKey) ?? new Set<string>()
      setOpenKeys(keys.filter((k) => k === latestOpenKey || scope.has(k)))
      return
    }
    setOpenKeys(keys)
  }

  const handleClick: MenuProps["onClick"] = ({ key }) => {
    const externalUrl = externalLinks[key]
    if (externalUrl) {
      reportExternalLink(externalUrl)
      window.open(externalUrl, "_blank", "noopener,noreferrer")
      onNavigate?.()
      return
    }
    const path = keyPathMap.get(key)
    if (path) {
      navigateToPath(path)
    }
  }

  return (
    <aside className="flex h-full w-full flex-col">
      {/* 移动端抽屉内保留简洁标题与关闭按钮；桌面端顶栏已展示品牌标 */}
      {forceExpanded && (
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-3">
          <div className="min-w-0">
            <BrandMark showCorpOnMobile />
          </div>
          {onClose && (
            <Button type="text" onClick={onClose} title="关闭菜单" aria-label="关闭菜单" icon={<CloseOutlined />} />
          )}
        </div>
      )}

      {/* 全量模块树形导航菜单（支持手风琴与折叠态图标弹出） */}
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-2">
        <Menu
          mode="inline"
          theme={resolved === "dark" ? "dark" : "light"}
          inlineCollapsed={collapsed}
          selectedKeys={selectedKey ? [selectedKey] : []}
          {...(!collapsed ? { openKeys, onOpenChange: handleOpenChange } : {})}
          items={menuItems}
          onClick={handleClick}
          style={{ borderInlineEnd: "none", background: "transparent", width: "100%" }}
        />
      </div>
    </aside>
  )
}
