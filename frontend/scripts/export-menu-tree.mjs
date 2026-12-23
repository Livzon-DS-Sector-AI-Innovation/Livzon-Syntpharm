#!/usr/bin/env node
/**
 * 生成后端权限目录树快照（菜单树为骨架，权限资源挂在对应菜单下）。
 *
 * 输入：
 *   frontend/src/lib/menu-config.ts              侧边栏菜单树（唯一菜单权威）
 *   frontend/src/lib/permissions/menu-permission-map.ts  菜单 ↔ 权限资源映射
 * 输出：
 *   backend/app/platform/permission/menu_tree_snapshot.json
 *
 * 校验（任一不满足直接非零退出，CI 拦截）：
 * - 映射里引用的菜单 key 必须存在；
 * - 每个叶子菜单必须已绑定权限资源，或在 MENU_NO_PERMISSION 里显式登记原因；
 * - 菜单 key 全局唯一（否则映射目标不明确）；
 * - MENU_NO_PERMISSION 里不允许登记不存在的菜单 key，也不允许与已绑定资源的菜单重叠。
 *
 * 用法：cd frontend && node --experimental-strip-types scripts/export-menu-tree.mjs
 */

import { writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { moduleMenus } from '../src/lib/menu-config.ts'
import { MENU_NO_PERMISSION, RESOURCE_TO_MENU } from '../src/lib/permissions/menu-permission-map.ts'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(SCRIPT_DIR, '../..')
const OUTPUT_PATH = resolve(REPO_ROOT, 'backend/app/platform/permission/menu_tree_snapshot.json')

/** 侧边栏模块 key → 后端权限模块码（系统管理模块用 platform 权限域） */
const MENU_MODULE_TO_PERM_MODULE = {
  settings: 'platform',
}

function permModuleOf(menuModuleKey) {
  return MENU_MODULE_TO_PERM_MODULE[menuModuleKey] ?? menuModuleKey
}

const errors = []

// 1. 菜单 key 全局唯一
const menuKeyOwners = new Map()
const menuKeyPermModule = new Map()
const menuModuleByPermModule = new Map()
for (const mod of moduleMenus) {
  const permModule = permModuleOf(mod.key)
  menuModuleByPermModule.set(permModule, { menuKey: mod.key, module: mod })
  const walk = (items, chain) => {
    for (const item of items) {
      if (menuKeyOwners.has(item.key)) {
        errors.push(`菜单 key 重复: ${item.key}（${menuKeyOwners.get(item.key)} 与 ${chain}）`)
      } else {
        menuKeyOwners.set(item.key, `${mod.label}/${chain}`)
        menuKeyPermModule.set(item.key, permModule)
      }
      if (item.children?.length) walk(item.children, `${chain}/${item.key}`)
    }
  }
  walk(mod.children, mod.key)
}

// 2. 汇总每个菜单绑定的权限资源
/** @type {Map<string, string[]>} */
const resourcesByMenuKey = new Map()
/** @type {Map<string, string[]>} */
const moduleResources = new Map()
/** @type {Map<string, string[]>} */
const otherResources = new Map()
const pushTo = (map, key, value) => {
  const list = map.get(key) ?? []
  list.push(value)
  map.set(key, list)
}

for (const [resourceKey, target] of Object.entries(RESOURCE_TO_MENU)) {
  const parts = resourceKey.split(':')
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    errors.push(`权限资源格式错误（应为 <module>:<resource>）: ${resourceKey}`)
    continue
  }
  const [permModule, resource] = parts
  if (!menuModuleByPermModule.has(permModule)) {
    errors.push(`权限资源 ${resourceKey} 所属模块 ${permModule} 没有对应菜单模块`)
    continue
  }
  if (target === '@module') {
    pushTo(moduleResources, permModule, resource)
  } else if (target === '@other') {
    pushTo(otherResources, permModule, resource)
  } else {
    if (!menuKeyOwners.has(target)) {
      errors.push(`权限资源 ${resourceKey} 指向不存在的菜单 key: ${target}`)
      continue
    }
    if (menuKeyPermModule.get(target) !== permModule) {
      errors.push(`权限资源 ${resourceKey} 指向了其他模块的菜单 key: ${target}`)
      continue
    }
    pushTo(resourcesByMenuKey, target, resource)
  }
}

// 3. 校验 MENU_NO_PERMISSION 的 key 存在且未绑定资源
for (const [menuKey, reason] of Object.entries(MENU_NO_PERMISSION)) {
  if (!menuKeyOwners.has(menuKey)) {
    errors.push(`MENU_NO_PERMISSION 登记了不存在的菜单 key: ${menuKey}`)
    continue
  }
  if (!reason?.trim()) {
    errors.push(`MENU_NO_PERMISSION 必须为 ${menuKey} 填写原因`)
  }
  if (resourcesByMenuKey.has(menuKey)) {
    errors.push(`菜单 ${menuKey} 已绑定权限资源，不应再登记到 MENU_NO_PERMISSION`)
  }
}

// 4. 递归转换菜单树，同时校验叶子菜单是否已归类
function serializeMenu(item) {
  const resources = [...(resourcesByMenuKey.get(item.key) ?? [])].sort()
  const children = (item.children ?? []).map(serializeMenu)
  const note = MENU_NO_PERMISSION[item.key] ?? null
  const isLeaf = children.length === 0
  if (isLeaf && resources.length === 0 && !note) {
    errors.push(
      `新增菜单「${item.label}」（key=${item.key}）未对齐权限树：` +
        '请在 menu-permission-map.ts 绑定权限资源，或加入 MENU_NO_PERMISSION 并写明原因',
    )
  }
  return {
    key: item.key,
    title: item.label,
    disabled: Boolean(item.disabled),
    note,
    resources,
    children,
  }
}

const modules = moduleMenus.map((mod) => {
  const permModule = permModuleOf(mod.key)
  return {
    module: permModule,
    menu_key: mod.key,
    title: mod.label,
    kind: permModule === 'platform' ? 'platform' : 'business',
    resources: [...(moduleResources.get(permModule) ?? [])].sort(),
    other_resources: [...(otherResources.get(permModule) ?? [])].sort(),
    menus: mod.children.map(serializeMenu),
  }
})

if (errors.length > 0) {
  console.error('菜单树快照生成失败：')
  for (const error of errors) console.error(`  - ${error}`)
  process.exit(1)
}

const snapshot = {
  version: 1,
  description: '由 frontend/scripts/export-menu-tree.mjs 自动生成，请勿手改；修改映射后重新运行脚本。',
  modules,
}

writeFileSync(OUTPUT_PATH, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8')
const menuCount = modules.reduce((total, mod) => total + mod.menus.length, 0)
const resourceCount = Object.keys(RESOURCE_TO_MENU).length
console.log(
  `菜单树快照已生成: ${OUTPUT_PATH}（${modules.length} 模块 / ${menuCount} 个顶层菜单 / ${resourceCount} 个权限资源）`,
)
