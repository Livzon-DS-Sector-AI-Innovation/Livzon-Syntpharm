/**
 * 全站外观三态（浅色 / 深色 / 跟随系统）基础设施。
 *
 * 视觉一律由 Ant Design 6 默认主题（defaultAlgorithm / darkAlgorithm）输出，
 * 本文件不再维护任何颜色、字号、圆角或阴影令牌。
 */

export type ThemeMode = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'intellione-theme-mode'
export const DEFAULT_THEME_MODE: ThemeMode = 'system'

/** 浏览器地址栏配色：antd 默认主色 / 深色画布 */
const THEME_COLOR_LIGHT = '#1677ff'
const THEME_COLOR_DARK = '#000000'

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'system' || value === 'light' || value === 'dark'
}

/**
 * 将解析后的主题同步到 documentElement，保障 data-theme、Tailwind dark: 与浏览器原生控件同步。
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
 * 浏览器绘制第一帧前即完成 data-theme 与 .dark 类切换，彻底杜绝闪白/闪黑。
 */
export function buildThemeBootstrapScript(): string {
  return `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)};var m=localStorage.getItem(k)||'system';if(m!=='light'&&m!=='dark'&&m!=='system')m='system';var d=m==='dark'||(m==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=d?'dark':'light';var el=document.documentElement;el.dataset.theme=r;el.classList.toggle('dark',d);el.style.colorScheme=r;}catch(e){}})();`
}