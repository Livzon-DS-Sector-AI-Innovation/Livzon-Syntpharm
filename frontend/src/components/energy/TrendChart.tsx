'use client'

import { Skeleton } from 'antd'
import { Line } from '@ant-design/charts'
import { useChartTheme } from '@/hooks/useChartTheme'
import { SectionCard } from '@/components/ui'
import { TrendDataPoint } from '@/types/energy'

interface TrendChartProps {
  data: TrendDataPoint[]
  loading?: boolean
}

export function TrendChart({ data, loading = false }: TrendChartProps) {
  const chartTheme = useChartTheme()

  const config = {
    data,
    xField: 'time',
    yField: 'value',
    colorField: 'type',
    shapeField: 'smooth',
    theme: chartTheme.isDark ? 'classicDark' : 'classic',
    scale: {
      y: { domainMin: 0 },
      color: { range: chartTheme.palette },
    },
    axis: {
      y: {
        title: {
          text: '消耗量',
          style: { fill: chartTheme.subTextColor, fontSize: 12 },
        },
        labelFill: chartTheme.subTextColor,
        labelFontSize: 11,
        gridStroke: chartTheme.splitLineColor,
      },
      x: {
        labelFill: chartTheme.subTextColor,
        labelFontSize: 11,
        lineStroke: chartTheme.axisLineColor,
      },
    },
    style: {
      view: { fill: 'transparent' },
    },
    legend: {
      color: {
        position: 'top' as const,
        itemLabelFill: chartTheme.subTextColor,
        itemLabelFontSize: 12,
      },
    },
    interaction: {
      tooltip: { marker: false },
    },
    point: {
      shapeField: 'circle',
      sizeField: 2,
    },
  }

  return (
    <SectionCard title="能耗趋势" className="h-full">
      {loading ? <Skeleton active paragraph={{ rows: 6 }} /> : <Line {...config} height={290} />}
    </SectionCard>
  )
}
