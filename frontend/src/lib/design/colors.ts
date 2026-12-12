/**
 * 颜色令牌（单一来源）。
 *
 * 规范：frontend/DESIGN.md §3.3–§3.6
 * 生成方式：OKLCH 感知均匀空间派生 + WCAG 对比度校验，脚本与验证结果见
 *   `logs/design-system-s2-20261211/`（generate-palette.mjs / palette.json / 验证报告）。
 *
 * 三层互不越界：brand（强调）/ semantic（状态）/ chart（数据）。
 * 业务代码禁止写 hex，只引用这里的常量或 globals.css 里的同名 CSS 变量。
 */

/** 品牌层：主色 #0E7490（A6 青蓝），派生角色由 OKLCH 生成。 */
export const BRAND = {
  /** 主按钮填充、选中态、链接、强调图标、导航当前项指示条 */
  primary: '#0E7490',
  /** 主按钮 hover：L +0.04，保证白字仍达 4.53:1 */
  hover: '#23809C',
  /** 按下态：L −0.06 */
  active: '#00627B',
  /** 深压层级、图表柱深端 */
  deep: '#004D61',
  /** 表格行选中底、浅色强调块 */
  tint: '#E8F8FE',
  /** 选中行 hover */
  tintHover: '#D5F0FA',
  /** 强调块描边 */
  border: '#B7DAE8',
  /** 强调块描边 hover */
  borderHover: '#97C4D6',
  /** 页头渐变起点 */
  headerTint: '#E2F5FC',
  /** 页头渐变浅端 */
  gradEnd: '#F3FCFF',
  /** 焦点环（对白 3.4:1） */
  ring: '#4B91A9',
  /** 光晕（半透明主色，仅主操作区） */
  glow: 'rgba(14, 116, 144, 0.16)',
  /** 主色面上的文字 */
  onPrimary: '#FFFFFF',
} as const

/** 语义层：五组固定色，不随品牌色变化。 */
export const SEMANTIC = {
  success: { base: '#18764B', bg: '#E8F5ED', border: '#579673' },
  warning: { base: '#935609', bg: '#FFF1DD', border: '#B2804F' },
  error: { base: '#B42318', bg: '#FDE8E8', border: '#CF675A' },
  info: { base: '#245FC9', bg: '#E7EFFF', border: '#5B89DA' },
  /** 停用/作废/草稿 */
  neutral: { base: '#526477', bg: '#EDF0F3', border: '#7E8C9B' },
} as const

export type SemanticTone = keyof typeof SEMANTIC

/** 中性层：冷中性，与品牌同色域。 */
export const NEUTRAL = {
  /** 页面画布 */
  canvas: '#F3F5F7',
  /** 面板/卡片/表格 */
  surface: '#FFFFFF',
  /** 表头、次级区块底 */
  surfaceSubtle: '#F4F7F9',
  /** hover 填充 */
  fill: '#E9EEF0',
  /** 面板/卡片/表格边框 */
  border: '#DFE7EB',
  /** 分割线 */
  borderSubtle: '#E3E8EA',
  /** 标题与主要正文（白底 12.73 / 画布 11.68） */
  textPrimary: '#223447',
  /** 次要文字（正文级，画布可用）：画布 4.83 / 白 5.28 */
  textSecondary: '#5A6F77',
  /**
   * 次要文字（仅白卡/白底内可用）：白 4.81，但画布底仅 4.41 不达 AA。
   * 规范禁止把它用于画布背景上的普通文字，需要在画布直排时用 `textSecondary`。
   */
  textSecondaryOnSurface: '#627486',
  /** 三级文字与占位符：画布 4.56 / 白 4.98 */
  textTertiary: '#647277',
  /** 仅禁用态（disabled 文本不做 AA 要求）：白 3.04 / 画布 2.79 */
  textQuaternary: '#84979F',
} as const

/**
 * 数据层：图表 8 主 + 2 备用。
 *
 * 硬约束（已在生成脚本中验证）：
 * - 距品牌色最小感知距离 0.114，距任一语义色最小 0.10（不复用品牌/状态色）
 * - 相邻槽位 OKLab 距离 ≥0.205；绿色盲 ≥0.081、红色盲 ≥0.181（模拟后仍可分）
 * - 对白底对比度 ≥3:1（最低 3.06）
 * - 槽 9/10 为灰阶，仅在系列数 >8 时启用
 */
export const CHART_SERIES = [
  '#547ECD', // 1 蓝紫
  '#CA7E31', // 2 琥珀
  '#835BAE', // 3 紫
  '#00976D', // 4 翡翠
  '#D46565', // 5 砖红
  '#539FA3', // 6 浅青
  '#A85A99', // 7 品红
  '#A2933B', // 8 黄绿
  '#3E4348', // 9 深灰（备用）
  '#8D9195', // 10 浅灰（备用）
] as const

/** 图表辅助色：坐标轴/网格/提示框统一走中性层。 */
export const CHART_AUX = {
  axis: NEUTRAL.textTertiary,
  axisLine: NEUTRAL.border,
  splitLine: NEUTRAL.borderSubtle,
  tooltipBg: '#FFFFFF',
  tooltipBorder: NEUTRAL.border,
  tooltipText: NEUTRAL.textPrimary,
  /** 无数据时的占位柱色 */
  placeholder: NEUTRAL.fill,
} as const

/** 取图表色，超出 10 个系列时循环，但仍应优先拆图或合并小项。 */
export function chartColorAt(index: number): string {
  return CHART_SERIES[index % CHART_SERIES.length]
}

/**
 * 身份层（Identity）：姓名头像的兜底底色。
 *
 * 规范：frontend/DESIGN.md §3.9
 * 生成方式：OKLCH 冷色域（青 → 蓝 → 靛 → 蓝紫 → 紫 → 紫红）派生，
 *   脚本与完整校验数据见 `logs/avatar-palette-20261212/`（search_avatar_palette.py / final.json）。
 *
 * 硬约束（脚本已验证）：
 * - 白字于底色对比度 4.62–5.65（DESIGN.md §4.3 普通文字门槛 4.5）
 * - 相邻槽 OKLab 距离 ≥0.061；距品牌主色 ≥0.066；距任一语义色 ≥0.060
 * - 只取冷色域，不引入红 / 绿 / 黄等状态色相，避免头像被读成状态徽标
 * - 不随主题翻转：同一姓名在亮/暗模式下同色，认人线索不漂移
 *
 * 消费方：`components/common/UserAvatar.tsx` 经 CSS 变量
 * `--avatar-bg-1..6` / `--avatar-fg-1..6` 读取（镜像文件 `avatar.css`）。
 */
export const AVATAR_SERIES = [
  '#218279', // 1 青
  '#3179b7', // 2 蓝
  '#4e63ae', // 3 靛
  '#756aba', // 4 蓝紫
  '#83559e', // 5 紫
  '#a15a94', // 6 紫红
] as const

/** 头像首字前景色：6 槽对白字均 ≥4.6，统一白字（不随主题翻转）。 */
export const AVATAR_ON = '#FFFFFF'

/**
 * 登录页专属品牌资产。
 *
 * 需求文档《UI 重设计》指定：朱砂 `#E14D2A` 只出现在登录页品牌画布，
 * 不参与业务语义（不替代任何 SEMANTIC 角色）。
 * 其余登录页颜色与标量一律取 BRAND / NEUTRAL / tokens，不得另开色值；
 * 飞书图标为官方品牌资产（`public/brand/feishu-app-icon.png`），不改色。
 *
 * 对比度实测（白底）：朱砂 3.96，**不达文字 4.5:1**，
 * 因此只允许做图形（≥3:1）：细线、图标，禁止当文字色。
 * CSS 侧由 `.io-login-vermilion-rule` / `.io-login-card::before` 读
 * `--login-vermilion`，该变量由 `FeishuLoginPanel` 从本常量注入。
 */
export const LOGIN_BRAND = {
  /** slogan 上方细线、徽标盾牌图标 */
  vermilion: '#E14D2A',
} as const

/**
 * 旧 Token → 新 Token 映射（清理期参考，S3 之后可删）。
 *
 * 旧值来自 `lib/antd-theme.ts`（Notion 紫，仅设备模块生效）与散落字面量；
 * 新值一律指向本文件常量。批量替换时按此表走，不要逐页判断。
 */
export const LEGACY_COLOR_MAP: Record<string, string> = {
  // 品牌层
  '#5645d4': BRAND.primary, // Notion 紫主色（旧 antd-theme colorPrimary）
  '#4534b3': BRAND.active, // colorPrimaryActive
  '#6b5ddb': BRAND.hover, // colorPrimaryHover
  '#ede9f8': BRAND.tint, // colorPrimaryBg
  '#d6cef3': BRAND.tintHover, // colorPrimaryBgHover
  '#b8adeb': BRAND.border, // colorPrimaryBorder
  '#9a8de2': BRAND.borderHover, // colorPrimaryBorderHover
  '#0075de': BRAND.primary, // Notion link blue → 链接统一走主色
  // 文字
  '#1a1a1a': NEUTRAL.textPrimary,
  '#5d5b54': NEUTRAL.textSecondary,
  '#787671': NEUTRAL.textTertiary,
  '#a4a097': NEUTRAL.textQuaternary,
  '#1f2937': NEUTRAL.textPrimary, // Tailwind gray-800，第五套灰
  // 表面与边框
  '#ffffff': NEUTRAL.surface,
  '#f6f5f4': NEUTRAL.canvas,
  '#f0eeec': NEUTRAL.canvas,
  '#e5e3df': NEUTRAL.border,
  '#ede9e4': NEUTRAL.borderSubtle,
  // 语义色（旧 Notion 语义值 → 新语义色）
  '#1aae39': SEMANTIC.success.base,
  '#dd5b00': SEMANTIC.warning.base,
  '#e03131': SEMANTIC.error.base,
  '#e6f7e6': SEMANTIC.success.bg,
  '#fff7e6': SEMANTIC.warning.bg,
  '#fff1f0': SEMANTIC.error.bg,
  // 中立/停用
  '#526477': SEMANTIC.neutral.base,
  '#edf0f3': SEMANTIC.neutral.bg,
  // 偏差详情页收口新增（2026-12-12）：一批自建色板，语义依据见 DESIGN.md §3.4
  '#2f6fed': SEMANTIC.info.base, // 草稿/进行中
  '#2f4b8f': SEMANTIC.info.base, // 草稿条文字
  '#eff4ff': SEMANTIC.info.bg,
  '#c7d7fb': SEMANTIC.info.border,
  '#c0392b': SEMANTIC.error.base, // 退回理由
  '#d46b08': SEMANTIC.warning.base, // 前置条件未满足
  '#ebe8fb': BRAND.tint, // 待办标签底
  '#f6f4fe': BRAND.tint, // 待办区块头底
  '#eeecfb': BRAND.border, // 进度条轨道 / 流程浅底
  '#fff': NEUTRAL.surface,
  '#faf9f7': NEUTRAL.surfaceSubtle,
  '#fafaf9': NEUTRAL.surfaceSubtle,
  '#f1efec': NEUTRAL.fill,
  '#c9c5bd': NEUTRAL.border,
  '#d9d6d1': NEUTRAL.border,
  '#e08a17': SEMANTIC.warning.base, // 批注连接线
  '#f0c48a': SEMANTIC.warning.border, // 待处理批注描边
  '#fffbe6': SEMANTIC.warning.bg, // 待处理批注底
  '#8c6d1f': SEMANTIC.warning.base,
  '#eaf7ec': SEMANTIC.success.bg, // 已解决批注底
  '#237804': SEMANTIC.success.base,
  '#a8071a': SEMANTIC.error.base, // 对比基准值
  '#1f6feb': SEMANTIC.info.base, // 选中态文字
  '#f3f7ff': SEMANTIC.info.bg, // 选中态底
}