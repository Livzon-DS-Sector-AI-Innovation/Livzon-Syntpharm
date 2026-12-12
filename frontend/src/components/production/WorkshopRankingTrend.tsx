'use client'

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Segmented } from 'antd'
import type { EChartsOption } from 'echarts'
import { SectionCard } from '@/components/ui'
import { EChart, seriesColor } from '@/components/ui/charts'
import { getProductOutputs } from '@/actions/product-output'
import type { ProductOutput } from '@/types/product-output'

interface Props {
  year: number
}

const LINE_TYPES = ['solid', 'dashed', 'dotted'] as const

export default function WorkshopRankingTrend({ year }: Props) {
  const [trendType, setTrendType] = useState<string>('折线图')
  const queryClient = useQueryClient()

  const { data: queryData, isLoading: loading, error: queryError } = useQuery({
    queryKey: ['workshop-ranking', year],
    queryFn: async () => {
      const res = await getProductOutputs({
        start_date: `${year}-01-01`,
        end_date: `${year}-12-31`,
        page_size: 5000,
      })

      if (res.code !== 200) {
        throw new Error(res.message || '加载数据失败')
      }

      const records = res.data || []
      const workshopMap = new Map<string, { months: number[]; total: number; batches: number }>()

      for (const r of records as ProductOutput[]) {
        if (!workshopMap.has(r.workshop)) {
          workshopMap.set(r.workshop, { months: Array(12).fill(0), total: 0, batches: 0 })
        }
        const entry = workshopMap.get(r.workshop)!
        const monthIdx = parseInt(r.production_date.substring(5, 7), 10) - 1
        if (monthIdx >= 0 && monthIdx < 12) {
          entry.months[monthIdx] += r.weight
        }
        entry.total += r.weight
        entry.batches += 1
      }

      const sorted = Array.from(workshopMap.entries())
        .map(([workshop, data]) => ({ workshop, ...data }))
        .sort((a, b) => b.total - a.total)

      return sorted
    },
  })

  const ranking = useMemo(() => queryData || [], [queryData])
  const error = queryError?.message || null
  // 默认勾选权重前三的车间；用户一旦手动勾选（userVisibleSet 非 null）就以用户选择为准。
  // 用派生值代替「useEffect 里 setState」：避免多余一轮渲染，也不再依赖 ref 防抖。
  const [userVisibleSet, setUserVisibleSet] = useState<Set<string> | null>(null)
  const defaultVisibleSet = useMemo(
    () => new Set(ranking.slice(0, 3).map((w) => w.workshop)),
    [ranking],
  )
  const visibleSet = userVisibleSet ?? defaultVisibleSet

  const months = useMemo(
    () => Array.from({ length: 12 }, (_, i) => `${i + 1}月`),
    [],
  )

  const rankingOption: EChartsOption = useMemo(() => {
    const workshops = ranking.map((w) => w.workshop)
    const totals = ranking.map((w) => Math.round(w.total * 100) / 100)

    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: unknown) => {
          const p = Array.isArray(params) ? params[0] : params
          const item = ranking.find((w) => w.workshop === p.name)
          return `<strong>${p.name}</strong><br/>${p.marker} 总产量: ${p.value.toLocaleString()} kg<br/>批次: ${item?.batches || 0} 批`
        },
      },
      grid: { left: '3%', right: '12%', bottom: '3%', top: '3%', containLabel: true },
      xAxis: { type: 'value', name: 'kg' },
      yAxis: {
        type: 'category',
        data: workshops,
        inverse: true,
        axisLabel: { fontSize: 12 },
      },
      series: [
        {
          type: 'bar',
          data: totals.map((v, i) => ({
            value: v,
            itemStyle: { color: seriesColor(i) },
          })),
          barMaxWidth: 28,
          // 第二编码：直接标注数值，不依赖颜色区分
          label: {
            show: true,
            position: 'right',
            formatter: (p: { value?: unknown }) => `${Number(p.value).toLocaleString()} kg`,
            fontSize: 11,
          },
        },
      ],
    }
  }, [ranking])

  const trendOption: EChartsOption = useMemo(() => {
    const visible = ranking.filter((w) => visibleSet.has(w.workshop))
    const series = visible.map((w) => {
      const index = ranking.indexOf(w)
      return {
        name: w.workshop,
        type: trendType === '折线图' ? 'line' : 'bar',
        data: w.months.map((v) => Math.round(v * 100) / 100),
        smooth: true,
        // 第二编码：多车间按线型循环，折线图不靠颜色区分
        lineStyle: { width: 2, type: LINE_TYPES[index % LINE_TYPES.length] },
        itemStyle: { color: seriesColor(index) },
        symbolSize: 4,
      }
    })

    return {
      tooltip: {
        trigger: 'axis',
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [params]
          let result = `<strong>${items[0]?.axisValue}</strong><br/>`
          for (const item of items) {
            if (item.value != null) {
              result += `${item.marker} ${item.seriesName}: ${Number(item.value).toLocaleString()} kg<br/>`
            }
          }
          return result
        },
      },
      legend: { data: visible.map((w) => w.workshop), top: 0 },
      grid: { left: '3%', right: '4%', bottom: '15%', top: '12%', containLabel: true },
      xAxis: { type: 'category', data: months, boundaryGap: trendType !== '折线图' },
      yAxis: { type: 'value', name: 'kg' },
      dataZoom: [
        { type: 'inside', start: 0, end: 100 },
        { type: 'slider', start: 0, end: 100 },
      ],
      series,
    } as EChartsOption
  }, [ranking, visibleSet, months, trendType])

  const toggleWorkshop = (workshop: string) => {
    const next = new Set(visibleSet)
    if (next.has(workshop)) next.delete(workshop)
    else next.add(workshop)
    setUserVisibleSet(next)
  }

  if (error) {
    return (
      <SectionCard>
        <Alert
          message="加载失败"
          description={error}
          type="warning"
          showIcon
          action={
            <Button
              size="small"
              onClick={() => queryClient.invalidateQueries({ queryKey: ['workshop-ranking', year] })}
            >
              重试
            </Button>
          }
        />
      </SectionCard>
    )
  }

  const rankingHeight = Math.max(280, ranking.length * 42 + 80)

  return (
    <SectionCard>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h3 className="mb-0 text-base font-semibold">车间产量排名与趋势</h3>
          <span className="text-sm text-[var(--text-tertiary)]">{year}年各车间产量对比</span>
        </div>
      </div>

      <div className="flex flex-col gap-4 lg:flex-row">
        {/* Left: Ranking bar chart */}
        <div className="lg:w-1/2">
          <div className="mb-2 text-sm font-medium text-[var(--text-secondary)]">产量排名（从高到低）</div>
          <EChart
            ariaLabel={`${year}年各车间总产量排名，横向条形图，标注总产量与批次数`}
            option={rankingOption}
            height={rankingHeight}
            loading={loading}
            empty={!loading && ranking.length === 0}
            emptyText={`${year}年暂无产量数据`}
          />
        </div>

        {/* Right: Trend chart */}
        <div className="lg:w-1/2">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-[var(--text-secondary)]">产量趋势</span>
            <Segmented
              size="small"
              options={['折线图', '柱状图']}
              value={trendType}
              onChange={(v) => setTrendType(v as string)}
            />
          </div>
          <EChart
            ariaLabel={`${year}年各车间月度产量趋势，可按车间勾选对比`}
            option={trendOption}
            height={280}
            loading={loading}
            empty={!loading && ranking.length === 0}
            emptyText={`${year}年暂无产量数据`}
          />

          {/* Workshop checkboxes */}
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
            {ranking.map((w, i) => (
              <label key={w.workshop} className="flex cursor-pointer items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={visibleSet.has(w.workshop)}
                  onChange={() => toggleWorkshop(w.workshop)}
                  style={{ accentColor: seriesColor(i) }}
                />
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: seriesColor(i) }}
                />
                {w.workshop}
              </label>
            ))}
          </div>
        </div>
      </div>
    </SectionCard>
  )
}