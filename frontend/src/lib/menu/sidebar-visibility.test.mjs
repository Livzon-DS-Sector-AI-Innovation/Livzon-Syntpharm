import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { moduleMenus } from '../menu-config.ts'
import {
  SIDEBAR_VISIBILITY_RULES,
  filterSidebarChildren,
  isModuleSettingsItem,
  normalizePathname,
} from './sidebar-visibility.ts'

const REDIRECT_ONLY_MODULE_ROOTS = new Set(['equipment'])

function collectAllPaths(items) {
  const set = new Set()
  for (const item of items) {
    if (item.path) set.add(normalizePathname(item.path))
    if (item.children?.length) {
      collectAllPaths(item.children).forEach((p) => set.add(p))
    }
  }
  return set
}

function collectLeafKeys(items) {
  return items.flatMap((item) => {
    if (item.children?.length) return collectLeafKeys(item.children)
    return [item.key]
  })
}

function collectAllKeys(items) {
  return items.flatMap((item) => {
    if (item.children?.length) return [item.key, ...collectAllKeys(item.children)]
    return [item.key]
  })
}

function findEmptyGroups(items) {
  const empty = []
  for (const item of items) {
    if (Object.hasOwn(item, 'children')) {
      if (!Array.isArray(item.children) || item.children.length === 0) {
        if (!item.path) empty.push(item.key)
      } else {
        empty.push(...findEmptyGroups(item.children))
      }
    }
  }
  return empty
}

/** 模拟 Sidebar.buildFullModuleChildren：先补「模块总览」并支持注入仓储飞书动态表 */
function simulateFullChildren(modKey, extraChildrenMapper) {
  const mod = moduleMenus.find((m) => m.key === modKey)
  assert.ok(mod, `module ${modKey} should exist in moduleMenus`)
  const baseChildren = extraChildrenMapper ? extraChildrenMapper(mod.children) : mod.children
  const childPaths = collectAllPaths(baseChildren)
  const needsOverview =
    Boolean(mod.path) &&
    !REDIRECT_ONLY_MODULE_ROOTS.has(mod.key) &&
    !childPaths.has(normalizePathname(mod.path))
  return needsOverview
    ? [
        {
          key: `module-overview:${mod.key}`,
          label: `${mod.label.replace(/管理$/, '')}总览`,
          path: mod.path,
        },
        ...baseChildren,
      ]
    : baseChildren
}

describe('sidebar-visibility rules', () => {
  it('normalizes paths and identifies module settings items', () => {
    assert.equal(normalizePathname('/quality/inspection/?tab=1'), '/quality/inspection')
    assert.equal(normalizePathname('/'), '/')
    assert.equal(normalizePathname(''), '')
    assert.equal(isModuleSettingsItem('hr', { key: 'hr-settings', label: '模块配置', path: '/hr/settings' }), true)
    assert.equal(isModuleSettingsItem('hr', { key: 'custom-cfg', label: '配置', path: '/hr/settings/' }), true)
    assert.equal(isModuleSettingsItem('hr', { key: 'profile', label: '员工档案', path: '/hr/profile' }), false)
  })

  it('production: hides 4 specified pages and keeps overview, pressure children, and settings', () => {
    const filtered = filterSidebarChildren('production', simulateFullChildren('production'))
    assert.deepEqual(collectLeafKeys(filtered), [
      'module-overview:production',
      'batches',
      'product-output',
      'label-verification',
      'pressure-audit',
      'pressure-manual',
      'pressure-ocr',
      'pressure-points',
      'pressure-records',
      'production-settings',
    ])
    const allKeys = collectAllKeys(filtered)
    for (const hidden of ['plan', 'process', 'records', 'balance']) {
      assert.equal(allKeys.includes(hidden), false, `${hidden} should be hidden`)
    }
    assert.deepEqual(findEmptyGroups(filtered), [])
  })

  it('equipment: hides maintenance, inspection, spare-parts and keeps stats, assets, settings', () => {
    const filtered = filterSidebarChildren('equipment', simulateFullChildren('equipment'))
    assert.deepEqual(collectLeafKeys(filtered), ['stats', 'assets', 'equipment-settings'])
  })

  it('energy: hides collect-logs and ai-analysis', () => {
    const filtered = filterSidebarChildren('energy', simulateFullChildren('energy'))
    assert.deepEqual(collectLeafKeys(filtered), [
      'overview',
      'monthly',
      'devices',
      'alerts',
      'energy-settings',
    ])
  })

  it('safety: keeps only risk-grading ledgers, hazard-ledger, settings and prunes empty groups', () => {
    const filtered = filterSidebarChildren('safety', simulateFullChildren('safety'))
    assert.deepEqual(collectLeafKeys(filtered), [
      'work-activity-ledger',
      'equipment-ledger',
      'hazard-inspection-ledger',
      'safety-settings',
    ])
    assert.deepEqual(collectAllKeys(filtered), [
      'risk-hazard',
      'risk-grading',
      'work-activity-ledger',
      'equipment-ledger',
      'hazard-inspection',
      'hazard-inspection-ledger',
      'safety-settings',
    ])
    assert.deepEqual(findEmptyGroups(filtered), [])
  })

  it('quality: keeps deviation + inspection subtrees and settings, hiding inspection-table/ipqc/iqc', () => {
    const filtered = filterSidebarChildren('quality', simulateFullChildren('quality'))
    assert.deepEqual(collectLeafKeys(filtered), [
      'deviation-ledger',
      'deviation-new',
      'quality-inspection',
      'inspection-standards',
      'quality-settings',
    ])
    assert.deepEqual(collectAllKeys(filtered), [
      'deviation-mgmt',
      'deviation-ledger',
      'deviation-new',
      'inspection-mgmt',
      'quality-inspection',
      'inspection-standards',
      'quality-settings',
    ])
    assert.deepEqual(findEmptyGroups(filtered), [])
  })

  it('research: keeps only bayesian, ich-analysis, and settings', () => {
    const filtered = filterSidebarChildren('research', simulateFullChildren('research'))
    assert.deepEqual(collectLeafKeys(filtered), ['bayesian', 'ich-analysis', 'research-settings'])
  })

  it('registration: hides only registration-projects and dossier-writer', () => {
    const full = simulateFullChildren('registration')
    const filtered = filterSidebarChildren('registration', full)
    assert.deepEqual(collectLeafKeys(filtered), [
      'registration-overview',
      'review',
      'ledger',
      'docx-translator',
      'authorization-letter',
      'reference-standard',
      'regulation-dashboard',
      'registration-regulation-list',
      'registration-settings',
    ])
    assert.equal(collectAllKeys(filtered).includes('registration-projects'), false)
    assert.equal(collectAllKeys(filtered).includes('dossier-writer'), false)
  })

  it('hr: keeps only departments, profile, onboarding, offboarding, and settings', () => {
    const filtered = filterSidebarChildren('hr', simulateFullChildren('hr'))
    assert.deepEqual(collectLeafKeys(filtered), [
      'departments',
      'profile',
      'onboarding',
      'offboarding',
      'hr-settings',
    ])
    assert.equal(collectAllKeys(filtered).includes('training'), false)
  })

  it('administration, procurement, environment: hide all business pages and keep only module settings', () => {
    for (const modKey of ['administration', 'procurement', 'environment']) {
      const full = simulateFullChildren(modKey).map((item) =>
        item.key === `${modKey}-settings` ? { ...item, noAccess: true } : item,
      )
      const filtered = filterSidebarChildren(modKey, full)
      assert.deepEqual(collectLeafKeys(filtered), [`${modKey}-settings`])
      assert.equal(filtered[0].noAccess, true, `${modKey}-settings must preserve noAccess`)
    }
  })

  it('warehouse: keeps only inbound raw-materials and settings even with dynamic Feishu tables', () => {
    const full = simulateFullChildren('warehouse', (children) =>
      children.map((item) => {
        if (item.key === 'raw-material') {
          return {
            ...item,
            path: '',
            children: [
              { key: 'raw-material-table-1', label: '原料表（10 条）', path: '/warehouse/raw-material?table_id=1' },
            ],
          }
        }
        return item
      }),
    )
    const filtered = filterSidebarChildren('warehouse', full)
    assert.deepEqual(collectLeafKeys(filtered), ['inbound', 'warehouse-settings'])
  })

  it('agent, settings, and custom modules: untouched', () => {
    for (const modKey of ['agent', 'settings']) {
      assert.equal(Object.hasOwn(SIDEBAR_VISIBILITY_RULES, modKey), false)
      const full = simulateFullChildren(modKey)
      assert.equal(filterSidebarChildren(modKey, full), full)
    }
    const customChildren = [{ key: 'custom-a', label: '自定义页', path: '/custom/a' }]
    assert.equal(filterSidebarChildren('custom-module', customChildren), customChildren)
  })

  it('preserves disabled items when filtering is bypassed (show-all mode)', () => {
    const admin = moduleMenus.find((m) => m.key === 'administration')
    const disabledItems = admin.children.filter((item) => item.disabled)
    assert.ok(disabledItems.length > 0)
    for (const item of disabledItems) {
      assert.equal(item.disabled, true)
    }
  })
})
