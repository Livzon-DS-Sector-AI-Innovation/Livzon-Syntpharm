import { theme as antdThemeModule, type ThemeConfig } from 'antd'
import { getThemeTokens, type ResolvedTheme } from '@/lib/theme-tokens'

/**
 * 智合 · IntelliOne Ant Design 6 动态主题配置工厂
 *
 * 规则：
 * - 「丽珠蓝 + 丽珠红」红蓝品牌体系（丽珠蓝主交互：亮 #0D6EC8 / 暗 #3B9BF5；丽珠红品牌点缀：亮 #D92D3A / 暗 #F25C68）
 * - 联动 defaultAlgorithm / darkAlgorithm，实现所有浮层、表格、表单、日期选择器原生暗色支持
 * - 圆角收紧至干练现代比例（面板 10px / 控件 6px / 小标签 6px），常规控件高度 36px
 */
export function createAntdTheme(resolved: ResolvedTheme = 'light'): ThemeConfig {
  const isDark = resolved === 'dark'
  const t = getThemeTokens(resolved)

  return {
    algorithm: isDark ? antdThemeModule.darkAlgorithm : antdThemeModule.defaultAlgorithm,
    token: {
      // 丽珠蓝品牌主色
      colorPrimary: t.brand.primary,
      colorPrimaryBg: t.brand.tint,
      colorPrimaryBgHover: t.brand.tintHover,
      colorPrimaryBorder: t.brand.borderTint,
      colorPrimaryBorderHover: t.brand.hover,
      colorPrimaryHover: t.brand.hover,
      colorPrimaryActive: t.brand.active,
      colorPrimaryText: t.brand.primary,
      colorPrimaryTextHover: t.brand.hover,
      colorPrimaryTextActive: t.brand.active,

      colorLink: t.brand.primary,
      colorLinkHover: t.brand.hover,
      colorLinkActive: t.brand.active,

      // WCAG 2.2 AA 语义色
      colorSuccess: t.semantic.success,
      colorSuccessBg: t.semantic.successBg,
      colorSuccessBorder: t.semantic.successBorder,

      colorWarning: t.semantic.warning,
      colorWarningBg: t.semantic.warningBg,
      colorWarningBorder: t.semantic.warningBorder,

      colorError: t.semantic.error,
      colorErrorBg: t.semantic.errorBg,
      colorErrorBorder: t.semantic.errorBorder,

      colorInfo: t.semantic.info,
      colorInfoBg: t.semantic.infoBg,
      colorInfoBorder: t.semantic.infoBorder,

      // 文字与表面层级
      colorText: t.surface.textPrimary,
      colorTextSecondary: t.surface.textSecondary,
      colorTextTertiary: t.surface.textTertiary,
      colorTextQuaternary: t.surface.textDisabled,
      colorTextDisabled: t.surface.textDisabled,

      colorBgContainer: t.surface.surface,
      colorBgElevated: t.surface.elevated,
      colorBgLayout: t.surface.canvas,
      colorFillTertiary: t.surface.subtle,
      colorFillQuaternary: t.surface.hover,
      colorBgSpotlight: t.surface.spotlight,

      // 细腻边框体系
      colorBorder: t.surface.borderControl,
      colorBorderSecondary: t.surface.border,

      // 字体与排版
      fontFamily:
        "'Inter', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', system-ui, -apple-system, sans-serif",
      fontFamilyCode: "ui-monospace, 'SF Mono', 'Cascadia Mono', Menlo, Consolas, monospace",
      fontSize: 14,
      fontSizeLG: 15,
      fontSizeSM: 12,
      fontSizeXL: 18,
      lineHeight: 1.55,
      lineHeightLG: 1.5,
      lineHeightSM: 1.45,

      // 干练现代圆角阶
      borderRadius: 6,
      borderRadiusLG: 10,
      borderRadiusSM: 5,
      borderRadiusXS: 4,

      // 舒适紧凑控件高度
      controlHeight: 36,
      controlHeightLG: 42,
      controlHeightSM: 30,

      // 克制柔影
      boxShadow: isDark
        ? '0 4px 16px rgba(0, 0, 0, 0.36)'
        : '0 2px 8px rgba(15, 23, 42, 0.05)',
      boxShadowSecondary: isDark
        ? '0 12px 32px rgba(0, 0, 0, 0.55)'
        : '0 10px 28px rgba(15, 23, 42, 0.11)',
    },
    components: {
      Button: {
        borderRadius: 6,
        controlHeight: 36,
        controlHeightLG: 42,
        controlHeightSM: 30,
        paddingContentHorizontal: 14,
        fontWeight: 500,
        primaryShadow: isDark ? 'none' : `0 1px 3px ${t.brand.glow}`,
        defaultBg: t.surface.surface,
        defaultBorderColor: t.surface.borderControl,
        defaultColor: t.surface.textPrimary,
        defaultHoverBorderColor: t.brand.primary,
        defaultHoverColor: t.brand.primary,
        defaultHoverBg: t.brand.tint,
      },
      Input: {
        borderRadius: 6,
        controlHeight: 36,
        controlHeightSM: 30,
        colorBgContainer: t.surface.surface,
        hoverBorderColor: t.surface.borderControlHover,
        activeBorderColor: t.brand.primary,
        activeShadow: `0 0 0 3px ${t.brand.ring}`,
      },
      InputNumber: {
        borderRadius: 6,
        controlHeight: 36,
        controlHeightSM: 30,
        colorBgContainer: t.surface.surface,
        hoverBorderColor: t.surface.borderControlHover,
        activeBorderColor: t.brand.primary,
        activeShadow: `0 0 0 3px ${t.brand.ring}`,
      },
      Select: {
        borderRadius: 6,
        controlHeight: 36,
        controlHeightSM: 30,
        colorBgContainer: t.surface.surface,
        colorBgElevated: t.surface.elevated,
        hoverBorderColor: t.surface.borderControlHover,
        activeBorderColor: t.brand.primary,
        activeOutlineColor: t.brand.ring,
        optionSelectedBg: t.brand.tint,
        optionSelectedColor: t.brand.primary,
        optionSelectedFontWeight: 600,
        optionActiveBg: t.surface.hover,
        optionHeight: 34,
      },
      DatePicker: {
        borderRadius: 6,
        controlHeight: 36,
        controlHeightSM: 30,
        colorBgContainer: t.surface.surface,
        colorBgElevated: t.surface.elevated,
        hoverBorderColor: t.surface.borderControlHover,
        activeBorderColor: t.brand.primary,
        activeShadow: `0 0 0 3px ${t.brand.ring}`,
        cellActiveWithRangeBg: t.brand.tint,
      },
      Table: {
        borderRadius: 8,
        headerBg: isDark ? '#142033' : '#F0F5FC',
        headerColor: t.surface.textSecondary,
        headerSortActiveBg: t.brand.tint,
        headerSortHoverBg: t.surface.hover,
        bodySortBg: isDark ? 'rgba(59, 155, 245, 0.04)' : '#F8FAFC',
        rowHoverBg: isDark ? '#162133' : '#F5F9FF',
        rowSelectedBg: t.brand.tint,
        rowSelectedHoverBg: t.brand.tintHover,
        borderColor: t.surface.borderSubtle,
        cellPaddingBlock: 10,
        cellPaddingInline: 14,
        headerBorderRadius: 0,
        colorBgContainer: t.surface.surface,
      },
      Card: {
        borderRadiusLG: 10,
        paddingLG: 20,
        headerFontSize: 15,
        colorBgContainer: t.surface.surface,
        colorBorderSecondary: t.surface.border,
      },
      Modal: {
        borderRadiusLG: 10,
        titleFontSize: 16,
        contentBg: t.surface.elevated,
        headerBg: t.surface.elevated,
        footerBg: t.surface.elevated,
      },
      Drawer: {
        colorBgElevated: t.surface.elevated,
      },
      Tabs: {
        itemColor: t.surface.textSecondary,
        itemSelectedColor: t.brand.primary,
        itemHoverColor: t.surface.textPrimary,
        inkBarColor: t.brand.crimson,
      },
      Menu: {
        itemBg: 'transparent',
        subMenuItemBg: 'transparent',
        itemColor: t.surface.textSecondary,
        itemHoverBg: t.surface.hover,
        itemHoverColor: t.surface.textPrimary,
        itemSelectedBg: t.brand.tint,
        itemSelectedColor: t.brand.primary,
        itemActiveBg: t.brand.tint,
        itemBorderRadius: 6,
        itemHeight: 36,
        itemMarginInline: 8,
      },
      Tag: {
        borderRadiusSM: 5,
      },
      Tree: {
        borderRadius: 6,
        nodeSelectedBg: t.brand.tint,
        nodeSelectedColor: t.brand.primary,
        nodeHoverBg: t.surface.hover,
        titleHeight: 30,
        colorBgContainer: 'transparent',
      },
      Segmented: {
        trackBg: t.surface.subtle,
        itemSelectedBg: t.surface.surface,
        itemColor: t.surface.textSecondary,
        itemSelectedColor: t.surface.textPrimary,
        borderRadius: 6,
        borderRadiusSM: 5,
      },
      Tooltip: {
        colorBgSpotlight: isDark ? '#1E293B' : '#0F172A',
        colorTextLightSolid: '#F8FAFC',
        borderRadius: 6,
      },
      Popover: {
        colorBgElevated: t.surface.elevated,
        borderRadiusLG: 10,
      },
      Dropdown: {
        colorBgElevated: t.surface.elevated,
        borderRadiusLG: 8,
      },
      Pagination: {
        borderRadius: 6,
        itemActiveBg: t.brand.tint,
      },
      Statistic: {
        titleFontSize: 12,
        contentFontSize: 24,
      },
      Descriptions: {
        labelBg: t.surface.subtle,
        labelColor: t.surface.textSecondary,
        contentColor: t.surface.textPrimary,
      },
      Alert: {
        borderRadiusLG: 8,
      },
      Badge: {
        indicatorHeight: 18,
        indicatorHeightSM: 14,
        dotSize: 7,
        colorError: t.brand.crimson,
      },
      Switch: {
        colorPrimary: t.brand.primary,
        colorPrimaryHover: t.brand.hover,
      },
    },
  }
}

/** 默认亮色主题配置，保持向后兼容 */
export const antdTheme: ThemeConfig = createAntdTheme('light')
