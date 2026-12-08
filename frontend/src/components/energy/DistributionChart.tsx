'use client'

import { useMemo, useState } from 'react'
import { Segmented, Skeleton } from 'antd'
import { Pie } from '@ant-design/charts'
import { useChartTheme } from '@/hooks/useChartTheme'
import { EmptyState, SectionCard } from '@/components/ui'
import { DistributionDataPoint, EnergyType } from '@/types/energy'

interface DistributionChartProps {
  data: DistributionDataPoint[]
  loading?: boolean
}

type Slice = DistributionDataPoint & { label: string }

const ENERGY_TABS: { value: EnergyType; label: string }[] = [
  { value: 'electricity', label: '电' },
  { value: 'water', label: '水' },
  { value: 'steam', label: '汽' },
  { value: 'natural_gas', label: '气' },
]

function alternateSort(arr: Slice[]): Slice[] {
  const sorted = [...arr].sort((a, b) => b.value - a.value)
  const result: Slice[] = []
  let left = 0
  let right = sorted.length - 1

  while (left <= right) {
    if (left === right) {
      result.push(sorted[left])
    } else {
      result.push(sorted[left])
      result.push(sorted[right])
    }
    left++
    right--
  }

  return result
}

export function DistributionChart({
  data,
  loading = false,
}: DistributionChartProps) {
  const chartTheme = useChartTheme()
  const [picked, setPicked] = useState<EnergyType | null>(null)

  const availableTabs = useMemo(
    () => ENERGY_TABS.filter((t) => data.some((d) => d.energyType === t.value)),
    [data],
  )
  const activeType =
    picked && availableTabs.some((t) => t.value === picked)
      ? picked
      : availableTabs[0]?.value

  const { total, unit, sortedData } = useMemo(() => {
    const rows = data.filter((d) => d.energyType === activeType)
    const countByName = new Map<string, number>()
    rows.forEach((d) => countByName.set(d.name, (countByName.get(d.name) ?? 0) + 1))

    const slices: Slice[] = rows.map((d) => ({
      ...d,
      label: (countByName.get(d.name) ?? 0) > 1 ? `${d.name}（${d.unit}）` : d.name,
    }))

    return {
      total: slices.reduce((sum, d) => sum + d.value, 0),
      unit: slices[0]?.unit ?? '',
      sortedData: alternateSort(slices),
    }
  }, [data, activeType])

  const config = {
    data: sortedData,
    angleField: 'value',
    colorField: 'label',
    radius: 0.68,
    innerRadius: 0.42,
    theme: chartTheme.isDark ? 'classicDark' : 'classic',
    scale: {
      color: {
        palette: chartTheme.palette,
      },
    },
    label: {
      text: (d: Slice) => {
        const pct = total > 0 ? ((d.value / total) * 100).toFixed(1) : '0'
        return `${d.label}: ${pct}%`
      },
      position: 'outside' as const,
      transform: [{ type: 'overlapDodgeY' }],
      style: { fill: chartTheme.subTextColor, fontSize: 11, fontWeight: 500 },
    },
    legend: false,
    tooltip: {
      title: 'label',
      items: [
        (d: Slice) => ({
          name: d.label,
          value: `${d.value.toFixed(2)} ${d.unit}`,
        }),
      ],
    },
    interaction: {
      elementHighlight: true,
    },
  }

  const meta = activeType
    ? `${ENERGY_TABS.find((t) => t.value === activeType)?.label ?? ''}${unit ? ` · 合计 ${total.toLocaleString()} ${unit}` : ''}`
    : undefined

  return (
    <SectionCard
      title="区域分布"
      meta={meta}
      extra={
        availableTabs.length > 1 ? (
          <Segmented
            size="small"
            value={activeType}
            onChange={(value) => setPicked(value as EnergyType)}
            options={availableTabs.map((t) => ({ label: t.label, value: t.value }))}
          />
        ) : undefined
      }
      className="h-full"
    >
      {loading ? (
        <Skeleton active paragraph={{ rows: 6 }} />
      ) : sortedData.length > 0 ? (
        <Pie {...config} height={290} autoFit />
      ) : (
        <EmptyState compact description="暂无分布数据" />
      )}
    </SectionCard>
  )
}
