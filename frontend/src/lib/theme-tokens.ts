/**
 * 智合 · IntelliOne 全站视觉令牌单一事实源
 *
 * 原则：
 * - 「丽珠蓝 + 丽珠红」双色品牌体系（蓝主红辅，75/25 黄金克制比例）
 * - 原生双模式（Light / Dark / System），均满足 WCAG 2.2 AA 对比度
 * - 同步驱动 CSS 自定义属性（globals.css）、Tailwind v4 与 Ant Design 6 ThemeConfig
 */

export type ThemeMode = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'intellione-theme-mode'
export const DEFAULT_THEME_MODE: ThemeMode = 'system'

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'system' || value === 'light' || value === 'dark'
}

export interface BrandPaletteTokens {
  primary: string
  hover: string
  active: string
  deep: string
  tint: string
  tintHover: string
  borderTint: string
  ring: string
  glow: string
  onPrimary: string
  crimson: string
  crimsonHover: string
  crimsonActive: string
  crimsonDeep: string
  crimsonTint: string
  crimsonTintHover: string
  crimsonBorderTint: string
  crimsonGlow: string
  dualGradient: string
}

export interface SurfaceTokens {
  canvas: string
  surface: string
  sidebar: string
  elevated: string
  subtle: string
  hover: string
  border: string
  borderSubtle: string
  borderControl: string
  borderControlHover: string
  textPrimary: string
  textSecondary: string
  textTertiary: string
  textDisabled: string
  spotlight: string
}

export interface SemanticTokens {
  success: string
  successBg: string
  successBorder: string
  warning: string
  warningBg: string
  warningBorder: string
  error: string
  errorBg: string
  errorBorder: string
  info: string
  infoBg: string
  infoBorder: string
  neutral: string
  neutralBg: string
  neutralBorder: string
}

export interface ThemeTokenSet {
  brand: BrandPaletteTokens
  surface: SurfaceTokens
  semantic: SemanticTokens
  themeColor: string
}

export const LIGHT_TOKENS: ThemeTokenSet = {
  brand: {
    primary: '#0D6EC8',
    hover: '#0A59A5',
    active: '#084785',
    deep: '#063566',
    tint: '#EAF4FD',
    tintHover: '#D8ECFB',
    borderTint: 'rgba(13, 110, 200, 0.24)',
    ring: 'rgba(13, 110, 200, 0.22)',
    glow: 'rgba(13, 110, 200, 0.20)',
    onPrimary: '#FFFFFF',
    crimson: '#D92D3A',
    crimsonHover: '#BE222E',
    crimsonActive: '#9F1B26',
    crimsonDeep: '#84151F',
    crimsonTint: '#FEF1F2',
    crimsonTintHover: '#FDE2E4',
    crimsonBorderTint: 'rgba(217, 45, 58, 0.24)',
    crimsonGlow: 'rgba(217, 45, 58, 0.22)',
    dualGradient: 'linear-gradient(90deg, #0D6EC8 0%, #2C57B8 58%, #D92D3A 100%)',
  },
  surface: {
    canvas: '#F4F6F9',
    surface: '#FFFFFF',
    sidebar: '#FAFBFD',
    elevated: '#FFFFFF',
    subtle: '#F6F8FB',
    hover: '#EFF3F8',
    border: 'rgba(15, 23, 42, 0.068)',
    borderSubtle: 'rgba(15, 23, 42, 0.042)',
    borderControl: '#D0D8E4',
    borderControlHover: '#94A3B8',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    textTertiary: '#64748B',
    textDisabled: '#94A3B8',
    spotlight: '#0F172A',
  },
  semantic: {
    success: '#15803D',
    successBg: '#ECFDF3',
    successBorder: '#BBF7D0',
    warning: '#B45309',
    warningBg: '#FFFBEB',
    warningBorder: '#FDE68A',
    error: '#DC2626',
    errorBg: '#FEF2F2',
    errorBorder: '#FECACA',
    info: '#0D6EC8',
    infoBg: '#EAF4FD',
    infoBorder: '#BFDBFE',
    neutral: '#475569',
    neutralBg: '#F1F5F9',
    neutralBorder: '#E2E8F0',
  },
  themeColor: '#0D6EC8',
}

export const DARK_TOKENS: ThemeTokenSet = {
  brand: {
    primary: '#3B9BF5',
    hover: '#5EB0F8',
    active: '#1E84E5',
    deep: '#7FC2FA',
    tint: 'rgba(59, 155, 245, 0.14)',
    tintHover: 'rgba(59, 155, 245, 0.22)',
    borderTint: 'rgba(59, 155, 245, 0.32)',
    ring: 'rgba(59, 155, 245, 0.30)',
    glow: 'rgba(59, 155, 245, 0.26)',
    onPrimary: '#FFFFFF',
    crimson: '#F25C68',
    crimsonHover: '#F67C86',
    crimsonActive: '#DF3D4B',
    crimsonDeep: '#FCA5AD',
    crimsonTint: 'rgba(242, 92, 104, 0.14)',
    crimsonTintHover: 'rgba(242, 92, 104, 0.22)',
    crimsonBorderTint: 'rgba(242, 92, 104, 0.32)',
    crimsonGlow: 'rgba(242, 92, 104, 0.28)',
    dualGradient: 'linear-gradient(90deg, #3B9BF5 0%, #6E76E5 56%, #F25C68 100%)',
  },
  surface: {
    canvas: '#0B111A',
    surface: '#121B29',
    sidebar: '#0E1522',
    elevated: '#182436',
    subtle: '#162030',
    hover: '#1C293D',
    border: 'rgba(148, 163, 184, 0.12)',
    borderSubtle: 'rgba(148, 163, 184, 0.07)',
    borderControl: '#2C3D54',
    borderControlHover: '#425978',
    textPrimary: '#E6EDF5',
    textSecondary: '#94A3B8',
    textTertiary: '#64748B',
    textDisabled: '#475569',
    spotlight: '#1E293B',
  },
  semantic: {
    success: '#34D399',
    successBg: 'rgba(52, 211, 153, 0.13)',
    successBorder: 'rgba(52, 211, 153, 0.30)',
    warning: '#FBBF24',
    warningBg: 'rgba(251, 191, 36, 0.13)',
    warningBorder: 'rgba(251, 191, 36, 0.30)',
    error: '#F87171',
    errorBg: 'rgba(248, 113, 113, 0.14)',
    errorBorder: 'rgba(248, 113, 113, 0.32)',
    info: '#3B9BF5',
    infoBg: 'rgba(59, 155, 245, 0.14)',
    infoBorder: 'rgba(59, 155, 245, 0.32)',
    neutral: '#94A3B8',
    neutralBg: 'rgba(148, 163, 184, 0.12)',
    neutralBorder: 'rgba(148, 163, 184, 0.24)',
  },
  themeColor: '#0B111A',
}

export function getThemeTokens(resolved: ResolvedTheme): ThemeTokenSet {
  return resolved === 'dark' ? DARK_TOKENS : LIGHT_TOKENS
}

/**
 * 将解析后的主题同步到 documentElement，保障 CSS 变量、Tailwind dark: 与浏览器原生控件同步。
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
    meta.content = isDark ? DARK_TOKENS.themeColor : LIGHT_TOKENS.themeColor
  }
}

/**
 * 生成注入 <head> 的首帧防闪烁同步脚本（Zero-FOUC）。
 * 浏览器绘制第一帧前即完成 data-theme 与 .dark 类切换，彻底杜绝闪白/闪黑。
 */
export function buildThemeBootstrapScript(): string {
  return `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)};var m=localStorage.getItem(k)||'system';if(m!=='light'&&m!=='dark'&&m!=='system')m='system';var d=m==='dark'||(m==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=d?'dark':'light';var el=document.documentElement;el.dataset.theme=r;el.classList.toggle('dark',d);el.style.colorScheme=r;}catch(e){}})();`
}
