/**
 * 图表主题与选项合并（S2-B）。
 *
 * 规范：frontend/DESIGN.md §3.5（数据层色板）、§10.2（色板与样式）
 * 要点：
 * - 系列色只取 CHART_SERIES，不写数组字面量。
 * - 坐标轴/网格/图例/提示框统一走中性层，不自定义品牌色。
 * - 调用方显式传入的配置优先，本函数只补默认值，不覆盖业务设置。
 */

import type { EChartsOption } from 'echarts'
import { CHART_AUX, CHART_SERIES, FONT_FAMILY, FONT_SIZE, RADIUS, SHADOW } from '@/lib/design'

type AnyRecord = Record<string, unknown>

const AXIS_DEFAULTS: AnyRecord = {
  axisLine: { lineStyle: { color: CHART_AUX.axisLine } },
  axisTick: { lineStyle: { color: CHART_AUX.axisLine } },
  axisLabel: { color: CHART_AUX.axis, fontSize: FONT_SIZE.caption },
  splitLine: { lineStyle: { color: CHART_AUX.splitLine } },
  nameTextStyle: { color: CHART_AUX.axis, fontSize: FONT_SIZE.caption },
}

function mergeNested(defaults: AnyRecord, given: AnyRecord): AnyRecord {
  const merged: AnyRecord = { ...defaults, ...given }
  for (const key of Object.keys(defaults)) {
    const def = defaults[key]
    const val = given[key]
    if (def && typeof def === 'object' && !Array.isArray(def) && val && typeof val === 'object' && !Array.isArray(val)) {
      merged[key] = mergeNested(def as AnyRecord, val as AnyRecord)
    }
  }
  return merged
}

function mergeAxis(axis: unknown): unknown {
  if (Array.isArray(axis)) return axis.map((a) => mergeAxis(a))
  if (axis && typeof axis === 'object') {
    // 两层深合并：业务只给 formatter 时不能丢掉默认的 color / fontSize / lineStyle
    return mergeNested(AXIS_DEFAULTS, axis as AnyRecord)
  }
  return axis
}

/**
 * 给业务 option 补上图表主题默认值。
 * 只处理 ECharts 的"公共外观"键，series 内部结构原样保留。
 */
export function withChartTheme(option: EChartsOption): EChartsOption {
  const base: EChartsOption = {
    color: [...CHART_SERIES],
    textStyle: {
      fontFamily: FONT_FAMILY,
      fontSize: FONT_SIZE.caption,
      color: CHART_AUX.tooltipText,
    },
    animationDuration: 300,
    grid: { left: 8, right: 16, top: 28, bottom: 8, containLabel: true },
    tooltip: {
      backgroundColor: CHART_AUX.tooltipBg,
      borderColor: CHART_AUX.tooltipBorder,
      borderWidth: 1,
      textStyle: { color: CHART_AUX.tooltipText, fontSize: FONT_SIZE.caption },
      extraCssText: `box-shadow: ${SHADOW.hover}; border-radius: ${RADIUS.ctrl}px;`,
    },
    legend: {
      textStyle: { color: CHART_AUX.axis, fontSize: FONT_SIZE.caption },
      itemWidth: 10,
      itemHeight: 10,
      icon: 'roundRect',
    },
  }

  const merged: EChartsOption = {
    ...base,
    ...option,
    // 以下键需要浅合并（调用方只覆盖部分字段）
    tooltip: { ...(base.tooltip as AnyRecord), ...((option.tooltip as AnyRecord) ?? {}) } as EChartsOption['tooltip'],
    legend: { ...(base.legend as AnyRecord), ...((option.legend as AnyRecord) ?? {}) } as EChartsOption['legend'],
    grid: { ...(base.grid as AnyRecord), ...((option.grid as AnyRecord) ?? {}) } as EChartsOption['grid'],
    textStyle: {
      ...(base.textStyle as AnyRecord),
      ...((option.textStyle as AnyRecord) ?? {}),
    } as EChartsOption['textStyle'],
  }

  if (option.xAxis) merged.xAxis = mergeAxis(option.xAxis) as EChartsOption['xAxis']
  if (option.yAxis) merged.yAxis = mergeAxis(option.yAxis) as EChartsOption['yAxis']
  if (option.color === undefined) merged.color = base.color

  return merged
}

/** 单系列色（表格内色点、图例手绘等场景复用同一套色板）。 */
export function seriesColor(index: number): string {
  return CHART_SERIES[index % CHART_SERIES.length]
}