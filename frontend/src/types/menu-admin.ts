/**
 * 菜单栏管理（L1 显隐 / L2 权重 / L3 权限绑定 / L4 自定义菜单项）类型。
 *
 * 字段结构以 `@/types/generated/schema` 为唯一来源（后端
 * `app/platform/system/menu_schemas.py`）；配置存在 `core.module_settings`
 * （module=menu, key=CONFIG），未配置时前端按代码默认渲染。
 *
 * 生成类型把 `items` / `custom` 标为可选（后端默认返回空对象/空数组），
 * 本文件在边界处显式收窄为必填，避免每个调用点各自 `?? {}`。
 */

import type { components } from '@/types/generated/schema'

export type MenuItemOverride = components['schemas']['MenuItemOverride']
export type CustomMenuItem = components['schemas']['CustomMenuItem']

type GeneratedMenuConfig = components['schemas']['MenuConfigData']

export type MenuConfigData = Omit<GeneratedMenuConfig, 'items' | 'custom' | 'hide_enabled'> & {
  items: Record<string, MenuItemOverride>
  custom: CustomMenuItem[]
  hide_enabled: boolean
}

export const EMPTY_MENU_CONFIG: MenuConfigData = { items: {}, custom: [], hide_enabled: true }
