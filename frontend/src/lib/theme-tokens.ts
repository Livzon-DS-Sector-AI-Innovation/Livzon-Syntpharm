/**
 * 全站外观三态（浅色 / 深色 / 跟随系统）基础设施。
 *
 * 视觉由 `lib/design`（品牌/语义/中性令牌）+ Ant Design 算法输出，
 * 本文件只负责「模式解析」与「首帧防闪」，不维护任何颜色令牌。
 *
 * 一期策略（frontend/DESIGN.md §11）：`LIGHT_ONLY = true`，
 * 解析结果强制为 light；三态基建、历史偏好与 ThemeSwitcher 组件全部保留，
 * 二期满足深色准入条件后把该开关置 false 即恢复三态，无需改其他文件。
 */

import { BRAND } from './design/colors'

export type ThemeMode = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'intellione-theme-mode'
export const DEFAULT_THEME_MODE: ThemeMode = 'system'

/** 一期只保证浅色：不删除历史偏好，只是解析时不再采用深色结果。 */
export const LIGHT_ONLY = true

/** 浏览器地址栏配色：品牌主色 / 深色画布 */
const THEME_COLOR_LIGHT = BRAND.primary
// 深色一期不启用，仅作为浏览器地址栏占位；取品牌深压色而不是手写 hex
const THEME_COLOR_DARK = BRAND.deep

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'system' || value === 'light' || value === 'dark'
}

/**
 * 解析最终外观：一期恒为 light（LIGHT_ONLY），二期恢复三态时按偏好 + 系统设置解析。
 * @param mode 用户偏好（可能是历史遗留的 dark / system）
 * @param systemDark 系统是否偏好深色
 */
export function resolveThemeMode(mode: ThemeMode, systemDark: boolean): ResolvedTheme {
  if (LIGHT_ONLY) return 'light'
  if (mode === 'dark') return 'dark'
  if (mode === 'light') return 'light'
  return systemDark ? 'dark' : 'light'
}

/**
 * 将解析后的主题同步到 documentElement，保障 data-theme 与浏览器原生控件一致。
 */
export function applyThemeToDocument(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const isDark = resolved === 'dark'
  root.dataset.theme = resolved
  root.classList.toggle('dark', isDark)
  root.style.colorScheme = resolved

  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta) {
    meta.content = isDark ? THEME_COLOR_DARK : THEME_COLOR_LIGHT
  }
}

/**
 * 生成注入 <head> 的首帧防闪烁同步脚本（Zero-FOUC）。
 *
 * 仍然读取 localStorage（保留用户历史偏好，不删除），但一期直接写 light，
 * 避免"系统深色 → 首帧深色 → hydration 后跳浅色"的闪烁。
 */
export function buildThemeBootstrapScript(): string {
  const resolve = LIGHT_ONLY
    ? "'light'"
    : "(m==='dark'||(m==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches))?'dark':'light'"
  return `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)};var m=localStorage.getItem(k)||'system';if(m!=='light'&&m!=='dark'&&m!=='system')m='system';var r=${resolve};var el=document.documentElement;el.dataset.theme=r;el.classList.toggle('dark',r==='dark');el.style.colorScheme=r;}catch(e){}})();`
}