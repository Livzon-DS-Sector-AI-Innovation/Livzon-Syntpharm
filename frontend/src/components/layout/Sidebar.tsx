'use client'

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent } from "react"
import { Button, Menu } from "antd"
import type { MenuProps } from "antd"
import { CloseOutlined, DoubleLeftOutlined, DoubleRightOutlined, EyeInvisibleOutlined, EyeOutlined, HomeOutlined } from "@ant-design/icons"
import { ModuleIcon } from "@/components/Icons"
import { reportExternalLink } from "@/lib/access-track"
import { REDIRECT_ONLY_MODULE_ROOTS } from "@/lib/menu/config"
import type { SubMenuItem } from "@/lib/menu-config"
import type { ResolvedModule } from "@/lib/menu/resolve"
import { filterSidebarChildren } from "@/lib/menu/sidebar-visibility"
import type { PermissionView } from "@/lib/permissions/modules"
import { useSidebarStore, useSidebarVisibility } from "@/stores/sidebar"
import { useThemeMode } from "@/stores/theme"
import type { WarehouseFeishuTable } from "@/types/warehouse"
import { BrandMark } from "./BrandMark"
import { MenuLockLabel } from "./MenuLockLabel"
import { useWarehouseMenuExtension, withWarehouseTables } from "./useWarehouseMenuExtension"

type MenuItem = Required<MenuProps>["items"][number]

const MODULE_KEY_PREFIX = "module:"

/** 悬浮滚动条几何（px）：轨道上下内缩、拇指最小高度，与 overlay 的 top-2 / bottom-2 对应 */
const SCROLL_TRACK_INSET = 8
const SCROLL_THUMB_MIN_HEIGHT = 24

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
      // 分类节点（有子页、自身无路由）：保持可折叠子菜单（手风琴），
      // 不改成分组标题——用户 2026-12-12 明确要求恢复原有折叠效果（DESIGN.md §8.8）。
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

function buildFullModuleChildren(
  mod: ResolvedModule,
  warehouseTables: WarehouseFeishuTable[],
): SubMenuItem[] {
  if (mod.noAccess || mod.children.length === 0) {
    return []
  }
  const baseChildren =
    mod.key === "warehouse" ? withWarehouseTables(mod.children, warehouseTables) : mod.children
  const childPaths = collectAllPaths(baseChildren)
  const needsOverviewEntry =
    Boolean(mod.path) &&
    !REDIRECT_ONLY_MODULE_ROOTS.has(mod.key) &&
    !childPaths.has(parseMenuPath(mod.path).pathname)
  return needsOverviewEntry
    ? [
        {
          key: `module-overview:${mod.key}`,
          label: `${mod.label.replace(/管理$/, "")}总览`,
          path: mod.path,
        },
        ...baseChildren,
      ]
    : baseChildren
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
  /** 桌面侧栏：在右缘渲染悬浮折叠把手（移动端抽屉不渲染） */
  collapsible?: boolean
}

export function Sidebar({
  onNavigate,
  forceExpanded = false,
  onClose,
  menus,
  externalLinks = {},
  collapsible = false,
}: SidebarProps) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const router = useRouter()
  const { collapsed: collapsedState, toggle: toggleCollapsed } = useSidebarStore()
  const { showAll, toggleShowAll } = useSidebarVisibility()
  const { resolved } = useThemeMode()
  const collapsed = collapsedState && !forceExpanded

  const scrollRef = useRef<HTMLDivElement>(null)
  const scrollThumbRef = useRef<HTMLDivElement>(null)
  /** 拇指拖拽的会话状态（pointerId 用于过滤多指/多设备事件） */
  const thumbDragRef = useRef<{ pointerId: number; startY: number; startScrollTop: number } | null>(null)

  /**
   * 同步悬浮滚动条拇指的尺寸与位置。
   * 只写 DOM 样式、不触发 React 重渲染，滚动过程中不会产生重排/闪动。
   */
  const syncScrollThumb = useCallback(() => {
    const el = scrollRef.current
    const thumb = scrollThumbRef.current
    if (!el || !thumb) return
    const { scrollTop, scrollHeight, clientHeight } = el
    // 轨道上下各留 8px（对应 overlay 的 top-2 / bottom-2）
    const trackHeight = clientHeight - SCROLL_TRACK_INSET * 2
    if (scrollHeight <= clientHeight + 1 || trackHeight <= 0) {
      thumb.style.display = "none"
      return
    }
    const thumbHeight = Math.max(SCROLL_THUMB_MIN_HEIGHT, (clientHeight / scrollHeight) * trackHeight)
    const maxOffset = Math.max(0, trackHeight - thumbHeight)
    const offset = (scrollTop / (scrollHeight - clientHeight)) * maxOffset
    thumb.style.display = "block"
    thumb.style.height = `${thumbHeight}px`
    thumb.style.transform = `translateY(${offset}px)`
  }, [])

  // 菜单展开/折叠、窗口尺寸变化都会改变可滚动高度，用 ResizeObserver 跟随
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    syncScrollThumb()
    const observer = new ResizeObserver(syncScrollThumb)
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    return () => observer.disconnect()
  }, [syncScrollThumb])

  /**
   * 拇指拖拽滚动：按下时记录起点，移动时按「拇指位移 → 内容位移」的比例换算，
   * 直接改 scrollTop（会触发 onScroll 复用 syncScrollThumb 刷新拇指位置）。
   */
  const handleThumbPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = scrollRef.current
    if (!el) return
    event.preventDefault()
    // 拖拽期间固定可命中：鼠标滑出侧栏时仍能收到 pointermove（配合下面的 capture）
    event.currentTarget.style.pointerEvents = "auto"
    event.currentTarget.setPointerCapture(event.pointerId)
    thumbDragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startScrollTop: el.scrollTop,
    }
  }

  const handleThumbPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = thumbDragRef.current
    const el = scrollRef.current
    if (!drag || !el || drag.pointerId !== event.pointerId) return
    const trackHeight = el.clientHeight - SCROLL_TRACK_INSET * 2
    const thumbHeight = Math.max(SCROLL_THUMB_MIN_HEIGHT, (el.clientHeight / el.scrollHeight) * trackHeight)
    const thumbRange = Math.max(1, trackHeight - thumbHeight)
    const scrollRange = Math.max(1, el.scrollHeight - el.clientHeight)
    el.scrollTop = drag.startScrollTop + ((event.clientY - drag.startY) * scrollRange) / thumbRange
  }

  const handleThumbPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = thumbDragRef.current
    if (!drag) return
    thumbDragRef.current = null
    if (event.currentTarget.hasPointerCapture(drag.pointerId)) {
      event.currentTarget.releasePointerCapture(drag.pointerId)
    }
    // 交还给样式控制（隐藏时不可命中，避免遮挡侧栏右缘的点击）
    event.currentTarget.style.pointerEvents = ""
  }

  const moduleKey = pathname.split("/")[1] || "home"
  const queryString = searchParams.toString()
  const query = useMemo(() => new URLSearchParams(queryString), [queryString])

  // 手风琴展开状态：初始仅在当前路由命中可见菜单项时展开所属模块及祖先节点（直访隐藏页时不自动展开）
  const [openKeys, setOpenKeys] = useState<string[]>(() => {
    const initialMod = menus.find((mod) => mod.key === moduleKey)
    if (!initialMod || initialMod.noAccess || initialMod.children.length === 0) return []
    const fullChildren = buildFullModuleChildren(initialMod, [])
    const visibleChildren = showAll
      ? fullChildren
      : filterSidebarChildren(initialMod.key, fullChildren)
    if (findSelectedKey(visibleChildren, pathname, query) === undefined) return []
    return [
      moduleNodeKey(initialMod.key),
      ...collectAncestorKeys(visibleChildren, pathname, query),
    ]
  })

  // 仓储模块的飞书表菜单项：进入仓储页或展开仓储菜单时加载（扩展点见 useWarehouseMenuExtension）
  const warehouseExpanded =
    moduleKey === "warehouse" || openKeys.includes(moduleNodeKey("warehouse"))
  const warehouseTables = useWarehouseMenuExtension(warehouseExpanded)

  /** 先组装完整子菜单（注入仓储飞书表，并为缺少根入口的模块补「模块总览」），再按显隐偏好过滤 */
  const fullEnrichedModules = useMemo(
    () => menus.map((mod) => ({ mod, children: buildFullModuleChildren(mod, warehouseTables) })),
    [menus, warehouseTables],
  )

  const enrichedModules = useMemo(() => {
    if (showAll) return fullEnrichedModules
    return fullEnrichedModules.map(({ mod, children }) => ({
      mod,
      children: filterSidebarChildren(mod.key, children),
    }))
  }, [fullEnrichedModules, showAll])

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
    return findSelectedKey(activeEntry.children, pathname, query)
  }, [activeEntry, pathname, query])

  // 路由切换或显隐偏好水合变化时同步展开当前模块与祖先子菜单（直访隐藏页时不自动展开）
  const [prevNavKey, setPrevNavKey] = useState<string>("")
  const navKey = `${pathname}|${queryString}|${warehouseTables.length}|${showAll ? 1 : 0}`
  if (navKey !== prevNavKey) {
    setPrevNavKey(navKey)
    if (
      activeEntry &&
      !activeEntry.mod.noAccess &&
      activeEntry.children.length > 0 &&
      findSelectedKey(activeEntry.children, pathname, query) !== undefined
    ) {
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
    <aside className="group/sidebar relative flex h-full w-full flex-col">
      {/* 移动端抽屉内保留简洁标题与关闭按钮；桌面端顶栏已展示品牌标 */}
      {forceExpanded && (
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-3">
          <div className="min-w-0">
            <BrandMark />
          </div>
          {onClose && (
            <Button type="text" onClick={onClose} title="关闭菜单" aria-label="关闭菜单" icon={<CloseOutlined />} />
          )}
        </div>
      )}

      {/* 全量模块树形导航菜单（支持手风琴与折叠态图标弹出） */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={syncScrollThumb}
          className="sidebar-scroll h-full overflow-y-auto overflow-x-hidden py-2"
        >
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

        {/* 悬浮滚动条：绝对定位覆盖在侧栏右缘，不占任何布局宽度；
            原生滚动条已隐掉，拇指只在鼠标靠近侧栏时淡入，避免出现/消失引起的抖动 */}
        <div
          aria-hidden
          className="pointer-events-none absolute top-2 right-0.5 bottom-2 w-1.5 opacity-0 transition-opacity duration-200 group-hover/sidebar:opacity-100"
        >
          {/* 拇指引子：6px 可见宽度，左右各扩 6px 热区便于抓取；touch-none 防止拖拽时触发页面滚动 */}
          <div
            ref={scrollThumbRef}
            onPointerDown={handleThumbPointerDown}
            onPointerMove={handleThumbPointerMove}
            onPointerUp={handleThumbPointerUp}
            onPointerCancel={handleThumbPointerUp}
            className="sidebar-scroll-thumb pointer-events-none absolute inset-x-0 top-0 hidden cursor-grab touch-none select-none group-hover/sidebar:pointer-events-auto after:absolute after:inset-y-0 after:-left-1.5 after:-right-1.5 after:content-[''] active:cursor-grabbing"
          />
        </div>
      </div>

      {/* 侧边栏底部：页面显隐切换（仅图标，不展示文字与悬浮提示） */}
      <div className="flex shrink-0 items-center justify-center border-t border-[var(--border-subtle)] py-2">
        <Button
          type="text"
          onClick={toggleShowAll}
          aria-label={showAll ? "隐藏未开放页面" : "显示全部页面"}
          aria-pressed={showAll}
          data-testid="sidebar-visibility-toggle"
          icon={showAll ? <EyeOutlined /> : <EyeInvisibleOutlined />}
          style={{ color: showAll ? "var(--brand-primary)" : "var(--text-tertiary)" }}
        />
      </div>

      {/* 桌面侧栏折叠把手：悬浮在「首页」菜单行右缘的圆钮，鼠标靠近侧栏时才浮现
          （top-7 = 容器 py-2 的 8px + 首页行高 40px 的一半，与菜单行垂直居中对齐） */}
      {collapsible && (
        <button
          type="button"
          onClick={toggleCollapsed}
          title={collapsed ? "展开侧边栏" : "收起侧边栏"}
          aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
          className="pointer-events-none absolute top-7 right-0 z-10 flex h-7 w-7 translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-tertiary)] opacity-0 shadow-sm transition-opacity duration-150 group-hover/sidebar:pointer-events-auto group-hover/sidebar:opacity-100 hover:text-[var(--brand-primary)] hover:shadow-md focus-visible:pointer-events-auto focus-visible:opacity-100"
        >
          {collapsed ? <DoubleRightOutlined /> : <DoubleLeftOutlined />}
        </button>
      )}
    </aside>
  )
}
