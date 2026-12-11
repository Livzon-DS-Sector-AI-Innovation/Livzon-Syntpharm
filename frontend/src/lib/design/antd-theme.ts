/**
 * Ant Design 主题配置（唯一入参来源）。
 *
 * 规范：frontend/DESIGN.md §2（职责边界）、§3.8（单一来源）
 * 约束：
 * - 全站只有 `components/Providers.tsx` 一处 ConfigProvider，其 theme 来自本文件。
 * - 禁止模块级 ConfigProvider；需要局部差异时走 `components` 的最小覆盖并注明原因。
 * - 本文件只做「颜色/圆角/字体」的 token 映射，不写 `.ant-*` 选择器。
 *
 * 浅色为一期唯一保证的形态（DESIGN.md §11）；深色只保留品牌主色，
 * 其余交给 darkAlgorithm 派生，不能保证可读（二期准入条件见 §11.2）。
 */

import type { ThemeConfig } from 'antd'
import { BRAND, NEUTRAL, SEMANTIC } from './colors'
import { FONT_FAMILY, FONT_FAMILY_CODE, FONT_SIZE, RADIUS } from './tokens'

type AliasToken = NonNullable<ThemeConfig['token']>

/** 品牌色映射：浅/深两态共用（主色不随算法翻转）。 */
const BRAND_TOKEN: AliasToken = {
  colorPrimary: BRAND.primary,
  colorPrimaryHover: BRAND.hover,
  colorPrimaryActive: BRAND.active,
  colorPrimaryBg: BRAND.tint,
  colorPrimaryBgHover: BRAND.tintHover,
  colorPrimaryBorder: BRAND.border,
  colorPrimaryBorderHover: BRAND.borderHover,
  colorPrimaryText: BRAND.primary,
  colorPrimaryTextHover: BRAND.hover,
  colorPrimaryTextActive: BRAND.active,
  colorLink: BRAND.primary,
  colorLinkHover: BRAND.hover,
  colorLinkActive: BRAND.active,
}

/** 语义色映射：五组固定值，与品牌色解耦。 */
const SEMANTIC_TOKEN: AliasToken = {
  colorSuccess: SEMANTIC.success.base,
  colorSuccessBg: SEMANTIC.success.bg,
  colorSuccessBorder: SEMANTIC.success.border,
  colorWarning: SEMANTIC.warning.base,
  colorWarningBg: SEMANTIC.warning.bg,
  colorWarningBorder: SEMANTIC.warning.border,
  colorError: SEMANTIC.error.base,
  colorErrorBg: SEMANTIC.error.bg,
  colorErrorBorder: SEMANTIC.error.border,
  colorInfo: SEMANTIC.info.base,
  colorInfoBg: SEMANTIC.info.bg,
  colorInfoBorder: SEMANTIC.info.border,
}

/** 字体与圆角：两态共用；字号档位不覆盖 antd 默认阶梯（heading 1–5 保持 38/30/24/20/16）。 */
const TYPOGRAPHY_TOKEN: AliasToken = {
  fontFamily: FONT_FAMILY,
  fontFamilyCode: FONT_FAMILY_CODE,
  fontSize: FONT_SIZE.body,
  fontSizeSM: FONT_SIZE.caption,
  fontSizeLG: FONT_SIZE.section,
  fontSizeXL: FONT_SIZE.dialog,
  borderRadius: RADIUS.ctrl,
  borderRadiusLG: RADIUS.panel,
  borderRadiusSM: RADIUS.sm,
  borderRadiusXS: RADIUS.sm,
}

/** 浅色专属：中性层落值。深色不设，交给 darkAlgorithm，避免硬编码浅色背景把深色压成白底。 */
const LIGHT_NEUTRAL_TOKEN: AliasToken = {
  colorText: NEUTRAL.textPrimary,
  colorTextSecondary: NEUTRAL.textSecondary,
  colorTextTertiary: NEUTRAL.textTertiary,
  // 占位符是"文字"，必须达 4.5:1；antd 默认取 quaternary（3:1 级），这里改绑三级文字
  colorTextPlaceholder: NEUTRAL.textTertiary,
  // quaternary 仅用于禁用态（豁免 AA）
  colorTextQuaternary: NEUTRAL.textQuaternary,
  colorIcon: NEUTRAL.textSecondary,
  colorBgLayout: NEUTRAL.canvas,
  colorBgContainer: NEUTRAL.surface,
  colorBgElevated: NEUTRAL.surface,
  colorBgSpotlight: NEUTRAL.textPrimary,
  colorBorder: NEUTRAL.border,
  colorBorderSecondary: NEUTRAL.borderSubtle,
  colorFillSecondary: NEUTRAL.fill,
  colorFillTertiary: NEUTRAL.surfaceSubtle,
  colorFillQuaternary: NEUTRAL.surfaceSubtle,
}

/**
 * 按当前解析后的外观模式生成 antd token。
 * @param resolved 'light' | 'dark'
 */
export function buildAntdThemeToken(resolved: 'light' | 'dark'): AliasToken {
  if (resolved === 'dark') {
    return { ...BRAND_TOKEN, ...TYPOGRAPHY_TOKEN }
  }
  return { ...BRAND_TOKEN, ...SEMANTIC_TOKEN, ...TYPOGRAPHY_TOKEN, ...LIGHT_NEUTRAL_TOKEN }
}