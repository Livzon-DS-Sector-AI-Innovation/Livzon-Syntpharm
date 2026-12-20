import type { SubMenuItem } from '@/lib/menu-config'

/**
 * 侧边栏非功能页面显隐规则（纯函数，无 React / DOM / 运行时依赖）。
 *
 * 维护规则：
 * - 后续某个隐藏页面完成开发并上线后，需同步更新下方 `SIDEBAR_VISIBILITY_RULES`：
 *   - `mode: 'hide'` 模块：从 `paths` 中移除该页面路径，默认「隐藏」模式下即恢复可见；
 *   - `mode: 'allow'` 模块：将该页面路径加入 `paths`（全部页面均上线后直接删除该模块条目）；
 * - 各模块「模块配置」页面（`${moduleKey}-settings` 或 `/${moduleKey}/settings`）始终豁免，
 *   仍完全由既有用户权限与菜单管理配置决定显隐。
 */
export type ModuleVisibilityRule =
  | {
      /** 仅隐藏指定路径（含其下子路径），其余页面保持显示 */
      mode: 'hide'
      paths: readonly string[]
    }
  | {
      /** 除指定路径（含其下子路径）外全部隐藏；空数组表示隐藏全部业务页面 */
      mode: 'allow'
      paths: readonly string[]
    }

export const SIDEBAR_VISIBILITY_RULES: Readonly<Record<string, ModuleVisibilityRule>> = {
  production: {
    mode: 'hide',
    paths: [
      '/production/plan',
      '/production/process',
      '/production/records',
      '/production/balance',
    ],
  },
  equipment: {
    mode: 'hide',
    paths: [
      '/equipment/maintenance',
      '/equipment/inspection',
      '/equipment/spare-parts',
    ],
  },
  energy: {
    mode: 'hide',
    paths: ['/energy/collect-logs', '/energy/ai-analysis'],
  },
  safety: {
    mode: 'allow',
    paths: [
      '/safety/risk-grading/work-activity-ledger',
      '/safety/risk-grading/equipment-ledger',
      '/safety/hazard-ledger',
    ],
  },
  quality: {
    mode: 'allow',
    paths: ['/quality/deviation', '/quality/inspection'],
  },
  research: {
    mode: 'allow',
    paths: ['/research/bayesian', '/research/ich-analysis'],
  },
  registration: {
    mode: 'hide',
    paths: ['/registration/projects', '/registration/dossier-writer'],
  },
  hr: {
    mode: 'allow',
    paths: [
      '/hr/departments',
      '/hr/profile',
      '/hr/onboarding',
      '/hr/offboarding',
    ],
  },
  administration: {
    mode: 'allow',
    paths: [],
  },
  procurement: {
    mode: 'allow',
    paths: [],
  },
  environment: {
    mode: 'allow',
    paths: [],
  },
  warehouse: {
    mode: 'allow',
    paths: ['/warehouse/inbound/raw-materials'],
  },
}

/** 规范化路径：去除 query、首尾空白与非根末尾斜杠 */
export function normalizePathname(path: string): string {
  const raw = (path.split('?')[0] ?? '').trim()
  if (!raw) return ''
  if (raw === '/') return '/'
  return raw.replace(/\/+$/, '')
}

/** 判断菜单项是否为所属模块的「模块配置」入口（始终豁免于侧栏隐藏规则） */
export function isModuleSettingsItem(moduleKey: string, item: SubMenuItem): boolean {
  return (
    item.key === `${moduleKey}-settings` ||
    normalizePathname(item.path) === `/${moduleKey}/settings`
  )
}

function matchesRulePath(itemPath: string, rulePaths: readonly string[]): boolean {
  const pathname = normalizePathname(itemPath)
  if (!pathname) return false
  return rulePaths.some((rulePath) => {
    const base = normalizePathname(rulePath)
    if (!base) return false
    return pathname === base || pathname.startsWith(`${base}/`)
  })
}

function isOwnPathVisible(itemPath: string, rule: ModuleVisibilityRule): boolean {
  if (rule.mode === 'hide') {
    return !matchesRulePath(itemPath, rule.paths)
  }
  return matchesRulePath(itemPath, rule.paths)
}

function filterItems(
  moduleKey: string,
  items: SubMenuItem[],
  rule: ModuleVisibilityRule,
): SubMenuItem[] {
  const result: SubMenuItem[] = []

  for (const item of items) {
    if (isModuleSettingsItem(moduleKey, item)) {
      result.push(item)
      continue
    }

    if (item.children && item.children.length > 0) {
      const nextChildren = filterItems(moduleKey, item.children, rule)
      if (nextChildren.length > 0) {
        result.push({ ...item, children: nextChildren })
      } else if (item.path && isOwnPathVisible(item.path, rule)) {
        result.push({ ...item, children: undefined })
      }
      continue
    }

    if (isOwnPathVisible(item.path, rule)) {
      result.push(item)
    }
  }

  return result
}

/**
 * 按模块显隐规则递归过滤侧边栏子菜单（隐藏模式使用）。
 * - 未配置规则的模块原样返回；
 * - 「模块配置」始终豁免；
 * - 有可见子项的父分组保留，无可见子项的分组自动剪枝，不产生空分组。
 */
export function filterSidebarChildren(
  moduleKey: string,
  children: SubMenuItem[],
): SubMenuItem[] {
  const rule = SIDEBAR_VISIBILITY_RULES[moduleKey]
  if (!rule) return children
  return filterItems(moduleKey, children, rule)
}
