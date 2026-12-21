/**
 * 标量令牌（单一来源）。
 *
 * 规范：frontend/DESIGN.md §3.7
 * 约束：
 * - 只能在这里出现数值字面量，业务代码引用本文件或对应的 CSS 变量。
 * - 与 globals.css 的 `--space-*` / `--radius-*` / `--shadow-*` / `--fs-*` 一一对应，
 *   改这里必须同步改 globals.css（见 TOKEN_CSS_VARS），否则 TS 与 CSS 会分叉。
 */

/** 间距阶梯：4 的倍数，不新增 6/10/14/18 这类非阶梯值。 */
export const SPACE = {
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
} as const

export type SpaceToken = keyof typeof SPACE

/** 圆角四档：小件 4 / 控件 6 / 面板 8 / 圆形。 */
export const RADIUS = {
  sm: 4,
  ctrl: 6,
  panel: 8,
  full: 9999,
} as const

/** 阴影三档：静止面板 / 可交互 hover / 浮层。 */
export const SHADOW = {
  panel: '0 1px 2px 0 rgba(15, 23, 32, 0.04)',
  hover: '0 4px 12px 0 rgba(15, 23, 32, 0.08)',
  float: '0 8px 24px 0 rgba(15, 23, 32, 0.12)',
} as const

/** 后台字号 5 档 + KPI 数值档。display 档仅登录页品牌画布使用。 */
export const FONT_SIZE = {
  page: 24,
  dialog: 20,
  section: 16,
  body: 14,
  caption: 12,
  metric: 24,
} as const

/** 字体栈：与 globals.css 的 body 保持一致，同时注入 antd fontFamily。 */
export const FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"

export const FONT_FAMILY_CODE =
  "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace"

/** 控件高度：一期沿用 antd 默认（32），不自定义。 */
export const CONTROL_HEIGHT = 32

/**
 * 需要在 globals.css 中新增声明的 CSS 变量（值与上表同源）。
 *
 * 只列**当前不存在**、必须新增的项：
 * - `--space-*`：此前没有间距令牌，全部靠字面量。
 * - `--chart-*`：见 colors.ts 的 CHART_SERIES。
 *
 * `--radius-*` / `--fs-*` / `--shadow-*` 已存在于 globals.css 且指向 `--ant-*`，
 * 由 ConfigProvider 运行时输出，**不在此重复**（重复会造成双写与漂移）。
 */
export const TOKEN_CSS_VARS: Record<string, string> = {
  '--space-1': `${SPACE[1]}px`,
  '--space-2': `${SPACE[2]}px`,
  '--space-3': `${SPACE[3]}px`,
  '--space-4': `${SPACE[4]}px`,
  '--space-5': `${SPACE[5]}px`,
  '--space-6': `${SPACE[6]}px`,
  '--space-8': `${SPACE[8]}px`,
  '--space-10': `${SPACE[10]}px`,
}