'use client'

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
// 走 core 入口：主入口会 require 全量 echarts，使 echarts-setup 的按需注册失效
import ReactEChartsCore from 'echarts-for-react/lib/core'
import type { EChartsOption } from 'echarts'
import { Empty, Skeleton } from 'antd'
import { echarts } from './echarts-setup'
import { withChartTheme } from './chart-theme'

export interface EChartProps {
  /** 业务 option；公共外观（色板/网格/提示框/图例）由主题补齐，未传的字段才补默认值 */
  option: EChartsOption
  /** 无障碍描述：说明"看什么、看哪一维"。规范 §10.3 要求必填 */
  ariaLabel: string
  /** 图表高度，默认 280 */
  height?: number | string
  /** 加载态：占位骨架，不渲染空白坐标系 */
  loading?: boolean
  /** 空数据态：渲染统一空状态，不渲染空白坐标系 */
  empty?: boolean
  emptyText?: ReactNode
  renderer?: 'svg' | 'canvas'
  className?: string
  style?: CSSProperties
}

/**
 * 全站统一图表入口（S2-B）。
 *
 * 用法：
 *   <EChart ariaLabel="各车间产量趋势" option={option} height={320} loading={isLoading} empty={!rows.length} />
 *
 * 约束：
 * - 页面不直接 `import ReactECharts`，也不写系列色数组（规范 §12 第 7 条）。
 * - 必须有 `ariaLabel`；系列 ≥2 时业务侧要提供第二编码（线型/标记/数值标签）。
 * - 一期只做浅色，不写 `dark:` 分支。
 */
export function EChart({
  option,
  ariaLabel,
  height = 280,
  loading = false,
  empty = false,
  emptyText = '暂无数据',
  renderer = 'svg',
  className = '',
  style,
}: EChartProps) {
  const themedOption = useMemo(() => withChartTheme(option), [option])
  const boxHeight = typeof height === 'number' ? `${height}px` : height
  // 图表实例就绪前先盖骨架：echarts-for-react 首次 init 需要几帧到数秒，
  // 期间容器是空的，直接露白会被当成「图表坏了」（DESIGN §图表必须有空态与加载态）。
  const [ready, setReady] = useState(false)

  useEffect(() => {
    // 兜底：实例迟迟不回调时不让骨架长期遮挡
    const timer = setTimeout(() => setReady(true), 4000)
    return () => clearTimeout(timer)
  }, [])

  const placeholder = (node: ReactNode) => (
    <div
      className={`flex items-center justify-center ${className}`.trim()}
      style={{ height: boxHeight, ...style }}
    >
      {node}
    </div>
  )

  if (loading) {
    return placeholder(<Skeleton active title={false} paragraph={{ rows: 4, width: ['80%', '100%', '92%', '70%'] }} />)
  }

  if (empty) {
    return placeholder(<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />)
  }

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className={`relative ${className}`.trim()}
      style={{ height: boxHeight, ...style }}
    >
      <ReactEChartsCore
        echarts={echarts}
        option={themedOption}
        notMerge
        lazyUpdate
        onChartReady={() => setReady(true)}
        style={{ height: '100%', width: '100%' }}
        opts={{ renderer }}
      />
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-[var(--color-canvas)]">
          <Skeleton active title={false} paragraph={{ rows: 4, width: ['80%', '100%', '92%', '70%'] }} />
        </div>
      )}
    </div>
  )
}