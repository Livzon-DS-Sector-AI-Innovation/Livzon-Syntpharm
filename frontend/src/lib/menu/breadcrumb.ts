import type { SubMenuItem } from '@/lib/menu-config'
import type { ResolvedModule } from '@/lib/menu/resolve'

export interface BreadcrumbTrailItem {
  label: string
  href?: string
}

interface IndexedMenuNode {
  path: string
  trail: BreadcrumbTrailItem[]
}

/** 常见子路由静态段中文兜底映射 */
const SEGMENT_LABELS: Record<string, string> = {
  new: '新建',
  create: '新建',
  edit: '编辑',
  detail: '详情',
  settings: '模块配置',
  records: '记录',
  preview: '预览',
  template: '模板',
  templates: '模板',
  stats: '统计',
  ledger: '台账',
  list: '列表',
  'all-products': '全部产品',
  product: '产品',
  standards: '检验标准',
  prototype: '原型',
  profile: '个人中心',
  'change-password': '修改密码',
  audit: '操作日志',
  users: '用户管理',
  menus: '菜单管理',
  'login-logs': '登录记录',
  'access-records': '访问记录',
}

/** 非侧栏菜单顶级路由兜底 */
const STANDALONE_ROUTES: Record<string, BreadcrumbTrailItem[]> = {
  '/profile': [{ label: '个人中心' }],
}

function normalizePath(input: string): string {
  const [withoutQuery] = input.split('?')
  const [withoutHash] = withoutQuery.split('#')
  if (withoutHash.length > 1 && withoutHash.endsWith('/')) {
    return withoutHash.replace(/\/+$/, '')
  }
  return withoutHash || '/'
}

function isDynamicIdSegment(segment: string): boolean {
  // UUID、纯数字、或超长随机标识（>16字符且含数字）视为记录 ID
  if (/^[0-9]+$/.test(segment)) return true
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) return true
  if (/^[0-9a-f]{16,}$/i.test(segment)) return true
  return false
}

function buildMenuIndex(menus: ResolvedModule[]): IndexedMenuNode[] {
  const nodes: IndexedMenuNode[] = []

  const walk = (items: SubMenuItem[], trail: BreadcrumbTrailItem[]): void => {
    for (const item of items) {
      const trimmedPath = item.path.trim()
      const normalized = trimmedPath ? normalizePath(trimmedPath) : ''
      const nextItem: BreadcrumbTrailItem = normalized
        ? { label: item.label, href: normalized }
        : { label: item.label }
      const nextTrail = [...trail, nextItem]

      if (normalized) {
        nodes.push({ path: normalized, trail: nextTrail })
      }
      if (item.children?.length) {
        walk(item.children, nextTrail)
      }
    }
  }

  for (const mod of menus) {
    const modPath = normalizePath(mod.path)
    const modTrail: BreadcrumbTrailItem[] = [{ label: mod.label, href: modPath }]
    nodes.push({ path: modPath, trail: modTrail })
    walk(mod.children, modTrail)
  }

  return nodes
}

function formatFallbackSegment(rawSegment: string): string {
  const decoded = (() => {
    try {
      return decodeURIComponent(rawSegment)
    } catch {
      return rawSegment
    }
  })()

  if (SEGMENT_LABELS[decoded]) {
    return SEGMENT_LABELS[decoded]
  }
  if (isDynamicIdSegment(decoded)) {
    return '详情'
  }
  return decoded
}

/**
 * 根据当前路由与服务端已解析的菜单树推导全局面包屑。
 *
 * 规则：
 * - 首页（`/`、`/home`）返回空数组，不显示冗余面包屑；
 * - 优先精确匹配菜单项，其次取最长前缀匹配（同长度取层级更深者）；
 * - 命中模块自身与其子项同路径（如 `/energy`）时，去掉与模块重名的重复节点；
 * - 存在未登记在菜单中的剩余子路径（如 `/new`、`/[id]`）时，按常见段中文映射或动态 ID 规则自动补全。
 */
export function resolveBreadcrumbTrail(
  pathname: string,
  menus: ResolvedModule[],
): BreadcrumbTrailItem[] {
  if (!pathname) return []
  const target = normalizePath(pathname)

  if (target === '/' || target === '/home') {
    return []
  }

  const standalone = STANDALONE_ROUTES[target]
  if (standalone) {
    return [{ label: '首页', href: '/home' }, ...standalone]
  }

  const nodes = buildMenuIndex(menus)
  let best: IndexedMenuNode | null = null

  for (const node of nodes) {
    if (node.path === '/' || node.path === '/home') continue
    const matched = target === node.path || target.startsWith(`${node.path}/`)
    if (!matched) continue

    const isLonger = !best || node.path.length > best.path.length
    const isDeeperSamePath =
      best !== null && node.path.length === best.path.length && node.trail.length > best.trail.length

    if (isLonger || isDeeperSamePath) {
      best = node
    }
  }

  if (!best) {
    // 兜底：未命中菜单树时，仍基于路径段给出基本层级
    const segments = target.split('/').filter(Boolean)
    if (segments.length === 0) return []
    const items: BreadcrumbTrailItem[] = [{ label: '首页', href: '/home' }]
    segments.forEach((seg, idx) => {
      const href = '/' + segments.slice(0, idx + 1).join('/')
      items.push({ label: formatFallbackSegment(seg), href })
    })
    return items
  }

  const trail: BreadcrumbTrailItem[] = [{ label: '首页', href: '/home' }, ...best.trail]

  // 拼接菜单未覆盖的子路由段（如 /quality/deviation/new、/quality/deviation/[id]）
  if (target.length > best.path.length) {
    const rest = target.slice(best.path.length + 1)
    const restSegments = rest.split('/').filter(Boolean)
    let accPath = best.path
    restSegments.forEach((seg, idx) => {
      accPath = `${accPath}/${seg}`
      const isLast = idx === restSegments.length - 1
      const label = formatFallbackSegment(seg)
      // 避免连续两个「详情」（例如 /[workshop]/[productId] 都是动态段）
      const prevLabel = trail[trail.length - 1]?.label
      if (label === '详情' && prevLabel === '详情') {
        return
      }
      trail.push({
        label,
        href: isLast ? undefined : accPath,
      })
    })
  }

  // 去除相邻同名节点，并清除最后一项的链接
  const deduped: BreadcrumbTrailItem[] = []
  for (const item of trail) {
    if (deduped.length > 0 && deduped[deduped.length - 1].label === item.label) {
      continue
    }
    deduped.push({ ...item })
  }

  if (deduped.length > 0) {
    deduped[deduped.length - 1] = { label: deduped[deduped.length - 1].label }
  }

  return deduped
}
