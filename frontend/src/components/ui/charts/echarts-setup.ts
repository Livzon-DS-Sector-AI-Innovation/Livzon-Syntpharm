/**
 * ECharts 统一注册（S2-B）。
 *
 * 规范：frontend/DESIGN.md §10.1 —— 全站唯一图表库是 echarts，
 * 图表必须经 `components/ui/charts` 调用，页面不直接实例化 echart。
 *
 * 用 `echarts/core` 按需注册而不是 `import * as echarts from 'echarts'`：
 * 后者会把全部图表类型打进主包。新增图表类型时，在下面两处补一行，否则运行时空白。
 *
 * 存量 7 个 echarts 页面（quality/research/registration/production）仍各自
 * `import ReactECharts from 'echarts-for-react'`，未纳入本次改造，因此这里漏注册
 * 不会影响它们；但**新代码必须走本入口**。
 */

import * as echarts from 'echarts/core'
import {
  BarChart,
  BoxplotChart,
  FunnelChart,
  GaugeChart,
  HeatmapChart,
  LineChart,
  PieChart,
  RadarChart,
  ScatterChart,
  SunburstChart,
  TreemapChart,
} from 'echarts/charts'
import {
  AriaComponent,
  CalendarComponent,
  DataZoomComponent,
  DatasetComponent,
  GraphicComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  MarkPointComponent,
  PolarComponent,
  TitleComponent,
  ToolboxComponent,
  TooltipComponent,
  TransformComponent,
  VisualMapComponent,
} from 'echarts/components'
import { LabelLayout, UniversalTransition } from 'echarts/features'
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers'

echarts.use([
  BarChart,
  BoxplotChart,
  FunnelChart,
  GaugeChart,
  HeatmapChart,
  LineChart,
  PieChart,
  RadarChart,
  ScatterChart,
  SunburstChart,
  TreemapChart,
  AriaComponent,
  CalendarComponent,
  DataZoomComponent,
  DatasetComponent,
  GraphicComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  MarkPointComponent,
  PolarComponent,
  TitleComponent,
  ToolboxComponent,
  TooltipComponent,
  TransformComponent,
  VisualMapComponent,
  LabelLayout,
  UniversalTransition,
  CanvasRenderer,
  SVGRenderer,
])

export { echarts }

/** 已注册的图表类型（供文档与自检使用，不做运行时判断）。 */
export const REGISTERED_CHARTS = [
  'bar',
  'boxplot',
  'funnel',
  'gauge',
  'heatmap',
  'line',
  'pie',
  'radar',
  'scatter',
  'sunburst',
  'treemap',
] as const