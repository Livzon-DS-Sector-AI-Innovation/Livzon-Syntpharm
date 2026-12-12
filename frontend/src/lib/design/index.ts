/**
 * Design System 统一出口（单一来源）。
 *
 * 规范：frontend/DESIGN.md
 * - 颜色：BRAND / SEMANTIC / NEUTRAL / CHART_SERIES
 * - 标量：SPACE / RADIUS / SHADOW / FONT_SIZE / FONT_FAMILY
 * - 状态：defineStatusMap / resolveStatusMeta / COMMON_STATUS
 * - antd：buildAntdThemeToken（只允许 Providers 使用）
 */

export { BRAND, SEMANTIC, NEUTRAL, CHART_SERIES, CHART_AUX, LEGACY_COLOR_MAP, chartColorAt } from './colors'
export type { SemanticTone } from './colors'

export { SPACE, RADIUS, SHADOW, FONT_SIZE, FONT_FAMILY, FONT_FAMILY_CODE, CONTROL_HEIGHT, TOKEN_CSS_VARS } from './tokens'
export type { SpaceToken } from './tokens'

export {
  COMMON_STATUS,
  defineStatusMap,
  resolveStatusMeta,
  type StatusMap,
  type StatusMeta,
  type StatusTone,
} from './status'

export { buildAntdThemeToken } from './antd-theme'