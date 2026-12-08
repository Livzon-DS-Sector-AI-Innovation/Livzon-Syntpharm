'use client'

import { useMemo } from 'react'
import { useThemeMode } from '@/stores/theme'
import { getThemeTokens } from '@/lib/theme-tokens'

export interface ChartThemeConfig {
  isDark: boolean
  /** 丽珠蓝 + 丽珠红主导的数据可视化调色序列 */
  palette: string[]
  textColor: string
  subTextColor: string
  axisLineColor: string
  splitLineColor: string
  tooltipBg: string
  tooltipBorder: string
  tooltipText: string
  areaStart: string
  areaEnd: string
}

/**
 * 全站图表（ECharts / AntV）暗色联动 Hook。
 * 随亮/暗模式自动返回坐标轴、网格线、Tooltip 与丽珠蓝红系配色。
 */
export function useChartTheme(): ChartThemeConfig {
  const { resolved, isDark } = useThemeMode()

  return useMemo(() => {
    const t = getThemeTokens(resolved)
    return {
      isDark,
      palette: isDark
        ? ['#3B9BF5', '#F25C68', '#34D399', '#FBBF24', '#A78BFA', '#22D3EE', '#F97316', '#94A3B8']
        : ['#0D6EC8', '#D92D3A', '#15803D', '#D97706', '#6366F1', '#0891B2', '#EA580C', '#64748B'],
      textColor: t.surface.textPrimary,
      subTextColor: t.surface.textSecondary,
      axisLineColor: t.surface.border,
      splitLineColor: isDark ? 'rgba(148, 163, 184, 0.12)' : '#EDF2F7',
      tooltipBg: t.surface.elevated,
      tooltipBorder: t.surface.border,
      tooltipText: t.surface.textPrimary,
      areaStart: isDark ? 'rgba(59, 155, 245, 0.28)' : 'rgba(13, 110, 200, 0.20)',
      areaEnd: isDark ? 'rgba(59, 155, 245, 0.02)' : 'rgba(13, 110, 200, 0.01)',
    }
  }, [resolved, isDark])
}
