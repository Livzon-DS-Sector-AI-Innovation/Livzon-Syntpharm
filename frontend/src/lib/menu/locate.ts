import { moduleMenus, type SubMenuItem } from '@/lib/menu-config'

/**
 * 按页面路由定位「模块 / 功能栏」层级。
 *
 * 用途：给操作记录标注来源页面。纯函数，只依赖 `lib/menu-config.ts` 的静态结构，
 * 不读数据库菜单配置、不判权限 —— 采集侧要的是**可离线的名称快照**，
 * 展示侧若要跟随管理员改名，仍以菜单配置实时解析为准。
 *
 * 规则：
 * - 模块自身 path 与其子项 path 可能重复（如 `/energy`），同长度时取层级更深的；
 * - 纯分组（path 为空）不参与匹配，但会保留在层级路径里（用户侧边栏能看到该分组）；
 * - 未命中返回 null，调用方按「无来源」处理，不抛错。
 */
export interface MenuLocation {
  /** 所属模块 path，如 `/settings` */
  modulePath: string
  /** 所属模块名，如 `系统管理` */
  moduleLabel: string
  /** 完整层级名，如 `系统管理 / 用户管理` */
  pageLabel: string
  /** 逐层名称，如 `['系统管理', '用户管理']` */
  trail: string[]
}

interface MenuLeaf {
  path: string
  modulePath: string
  trail: string[]
}

function normalizePath(input: string): string {
  const [withoutQuery] = input.split('?')
  const [withoutHash] = withoutQuery.split('#')
  if (withoutHash.length > 1 && withoutHash.endsWith('/')) {
    return withoutHash.replace(/\/+$/, '')
  }
  return withoutHash || '/'
}

function buildLeaves(): MenuLeaf[] {
  const leaves: MenuLeaf[] = []

  const walk = (items: SubMenuItem[], trail: string[], modulePath: string): void => {
    for (const item of items) {
      const hasPath = Boolean(item.path.trim())
      const nextTrail = hasPath ? [...trail, item.label] : trail
      if (hasPath) {
        leaves.push({ path: normalizePath(item.path), modulePath, trail: nextTrail })
      }
      if (item.children?.length) {
        walk(item.children, nextTrail, modulePath)
      }
    }
  }

  for (const mod of moduleMenus) {
    const modulePath = normalizePath(mod.path)
    leaves.push({ path: modulePath, modulePath, trail: [mod.label] })
    walk(mod.children, [mod.label], modulePath)
  }

  return leaves
}

const leaves: MenuLeaf[] = buildLeaves()

export function locateMenu(pathname: string): MenuLocation | null {
  if (!pathname) return null
  const target = normalizePath(pathname)

  let best: MenuLeaf | null = null
  for (const leaf of leaves) {
    const matched = target === leaf.path || target.startsWith(`${leaf.path}/`)
    if (!matched) continue
    const longer = !best || leaf.path.length > best.path.length
    // 同一路径既是模块又是子项时，取层级更深（名称更具体）的那个
    const deeper = best !== null && leaf.path.length === best.path.length && leaf.trail.length > best.trail.length
    if (longer || deeper) best = leaf
  }

  if (!best) return null
  return {
    modulePath: best.modulePath,
    moduleLabel: best.trail[0],
    pageLabel: best.trail.join(' / '),
    trail: best.trail,
  }
}