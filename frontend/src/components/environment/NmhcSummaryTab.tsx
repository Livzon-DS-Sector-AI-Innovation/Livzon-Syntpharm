'use client'

import { useMemo, useState } from 'react'
import { Select, Space, Table } from 'antd'
import type { EChartsOption } from 'echarts'
import { useQuery } from '@tanstack/react-query'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { SectionCard, StatusBadge } from '@/components/ui'
import { EChart } from '@/components/ui/charts/EChart'
import { fetchNmhcSummary } from '@/lib/api/client/environment'
import { queryKeys } from '@/lib/query/keys'
import type { EnvMonitoringRecordItem } from '@/types/environment'

export default function NmhcSummaryTab() {
  const [selectedYear, setSelectedYear] = useState<number | undefined>(undefined)
  const [selectedOutlet, setSelectedOutlet] = useState<string | undefined>(undefined)

  const query = useQuery({
    queryKey: queryKeys.envNmhcSummary(selectedYear, selectedOutlet),
    queryFn: () => fetchNmhcSummary(selectedYear, selectedOutlet),
  })

  const data = query.data
  const activeYear = selectedYear ?? data?.year
  const activeOutlet = selectedOutlet ?? data?.outlet_name ?? undefined

  const chartOption = useMemo<EChartsOption>(() => {
    const months = data?.months ?? []
    const xData = months.map((m) => `${m.month}月`)
    const yData = months.map((m) => (m.value === null || m.value === undefined ? null : m.value))
    return {
      tooltip: {
        trigger: 'axis',
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params]
          const first = list[0] as { dataIndex?: number } | undefined
          const idx = first?.dataIndex ?? -1
          const mp = months[idx]
          if (!mp) return ''
          if (mp.record_count === 0) return `${mp.month}月：无检测记录`
          const lines = [`${mp.month}月（月均值：${mp.value ?? '-'} ${data?.unit ?? ''}）`]
          if (mp.has_below_detection) lines.push('含低于检出限记录')
          for (const d of mp.details ?? []) {
            lines.push(`• ${d.test_date}：${d.raw_value ?? d.numeric_value ?? '-'} ${d.unit ?? ''}`)
          }
          return lines.join('<br/>')
        },
      },
      xAxis: { type: 'category', data: xData },
      yAxis: { type: 'value', name: data?.unit ?? 'mg/m³' },
      series: [
        {
          name: '非甲烷总烃',
          type: 'line',
          connectNulls: false,
          smooth: false,
          symbolSize: 8,
          data: yData,
        },
      ],
    }
  }, [data])

  const hasData = (data?.details?.length ?? 0) > 0

  if (query.isError) {
    return <DataUnavailable error={query.error} onRetry={() => query.refetch()} />
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="非甲烷总烃月度变化趋势"
        extra={
          <Space wrap>
            <Select
              className="w-48"
              placeholder="选择排放口"
              value={activeOutlet}
              onChange={(val) => setSelectedOutlet(val)}
              options={(data?.available_outlets ?? []).map((o) => ({ label: o, value: o }))}
            />
            <Select
              className="w-28"
              placeholder="年度"
              value={activeYear}
              onChange={(val) => setSelectedYear(val)}
              options={(data?.available_years ?? [new Date().getFullYear()]).map((y) => ({
                label: `${y} 年`,
                value: y,
              }))}
            />
          </Space>
        }
      >
        <p className="mb-3 text-xs text-[var(--text-secondary)]">
          仅统计已入账检测报告中的「非甲烷总烃」记录；无检测月份留空断开（不补 0）；同月多次检测曲线取月均值（低于检出限按检出限一半参与均值计算），下方明细完整列出。
        </p>
        <EChart
          ariaLabel="非甲烷总烃按月变化趋势"
          option={chartOption}
          height={320}
          loading={query.isLoading}
          empty={!hasData}
          emptyText="所选年度与排放口暂无已入账的非甲烷总烃记录"
        />
      </SectionCard>

      <SectionCard title="当期已入账明细">
        <Table<EnvMonitoringRecordItem>
          rowKey="id"
          size="small"
          loading={query.isLoading}
          dataSource={data?.details ?? []}
          pagination={{ pageSize: 12, hideOnSinglePage: true }}
          columns={[
            { title: '排放口', dataIndex: 'standard_outlet_name' },
            { title: '检测日期', dataIndex: 'test_date', width: 120 },
            { title: '月份', dataIndex: 'report_month', width: 80, render: (v) => (v ? `${v}月` : '-') },
            { title: '报告编号', dataIndex: 'report_no', render: (v) => v || '-' },
            {
              title: '检测结果',
              dataIndex: 'raw_value',
              render: (_v, row) => (
                <Space size={6}>
                  <span>{row.raw_value ?? row.numeric_value ?? '-'}</span>
                  {row.is_below_detection && <StatusBadge tone="info">未检出/低于检出限</StatusBadge>}
                </Space>
              ),
            },
            { title: '单位', dataIndex: 'unit', width: 90, render: (v) => v || '-' },
          ]}
        />
      </SectionCard>
    </div>
  )
}
