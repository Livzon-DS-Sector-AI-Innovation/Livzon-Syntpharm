'use client'

import { Typography } from 'antd'
import { useQuery } from '@tanstack/react-query'
import { DataTable, SectionCard, type DataTableColumn } from '@/components/ui'
import type { components } from '@/types/generated/schema'
import { queryKeys } from '@/lib/query/keys'
import { fetchSalesAnalytics } from '@/lib/api/client/production'
import { CUSTOMER_TYPE, PRODUCT_STANDARD, productionStatusMeta } from '@/lib/production/status-map'

type Schemas = components['schemas']
type AccuracyRow = Schemas['PlanAccuracyRow']
type UtilizationRow = Schemas['CapacityUtilizationRow']

function formatKg(value: string | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function formatRate(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  return `${(Number(value) * 100).toFixed(2)}%`
}

export interface SalesAnalyticsPanelProps {
  planMonth: string
}

/** 产销分析卡：计划准确率 / 客户与业务员结构 / 产能利用率。 */
export function SalesAnalyticsPanel({ planMonth }: SalesAnalyticsPanelProps) {
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.salesAnalytics(planMonth),
    queryFn: () => fetchSalesAnalytics(planMonth),
    enabled: Boolean(planMonth),
  })

  const accuracyRows = data?.accuracy.rows ?? []
  const structure = data?.structure
  const utilizationRows = data?.utilization.rows ?? []

  const totalPlanned = accuracyRows.reduce((sum, row) => sum + Number(row.planned_qty_kg), 0)
  const totalActual = accuracyRows.reduce((sum, row) => sum + Number(row.actual_qty_kg), 0)
  const overallRate = totalPlanned > 0 ? totalActual / totalPlanned : null

  const accuracyColumns: DataTableColumn<AccuracyRow>[] = [
    {
      title: '品名 / 标准',
      key: 'product',
      render: (_, record) => (
        <span>
          {record.product_name}
          <Typography.Text type="secondary" className="ml-1 text-[length:var(--fs-caption)]">
            {productionStatusMeta(PRODUCT_STANDARD, record.standard).label}
          </Typography.Text>
        </span>
      ),
    },
    { title: '计划(KG)', dataIndex: 'planned_qty_kg', align: 'right', width: 100, render: (_, r) => formatKg(r.planned_qty_kg) },
    { title: '实际(KG)', dataIndex: 'actual_qty_kg', align: 'right', width: 100, render: (_, r) => formatKg(r.actual_qty_kg) },
    {
      title: '达成率',
      dataIndex: 'achievement_rate',
      align: 'right',
      width: 80,
      render: (_, r) => formatRate(r.achievement_rate),
    },
  ]

  const utilizationColumns: DataTableColumn<UtilizationRow>[] = [
    { title: '品名', dataIndex: 'product_name' },
    { title: '库存(KG)', dataIndex: 'closing_stock_kg', align: 'right', width: 90, render: (_, r) => formatKg(r.closing_stock_kg) },
    { title: '产能(KG)', dataIndex: 'capacity_qty_kg', align: 'right', width: 90, render: (_, r) => formatKg(r.capacity_qty_kg) },
    { title: '销量(KG)', dataIndex: 'sales_qty_kg', align: 'right', width: 90, render: (_, r) => formatKg(r.sales_qty_kg) },
    { title: '缺口(KG)', dataIndex: 'gap_qty_kg', align: 'right', width: 90, render: (_, r) => formatKg(r.gap_qty_kg) },
    { title: '利用率', dataIndex: 'utilization_rate', align: 'right', width: 80, render: (_, r) => formatRate(r.utilization_rate) },
  ]

  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
      <SectionCard
        title="计划准确率"
        meta={isLoading ? '加载中…' : `整体达成 ${formatRate(overallRate)}`}
        noPadding
      >
        <DataTable<AccuracyRow>
          tableId="production-sales-analytics-accuracy"
          rowKey={(record) => `${record.product_id}-${record.standard}`}
          loading={isLoading}
          columns={accuracyColumns}
          dataSource={accuracyRows}
          pagination={false}
          showTools={false}
          sortMode="server"
          columnFilterMode="manual"
          scroll={{ y: 200 }}
        />
      </SectionCard>
      <SectionCard title="客户 / 业务员结构" meta={`合计 ${formatKg(structure?.total_qty_kg)} KG`} noPadding>
        <div className="flex flex-col gap-2 p-3 text-[length:var(--fs-caption)]">
          <div>
            <div className="mb-1 font-medium text-[var(--text-secondary)]">按客户类型</div>
            <div className="flex flex-wrap gap-2">
              {(structure?.by_customer_type ?? []).map((row) => (
                <span key={row.customer_type} className="rounded bg-[var(--bg-canvas)] px-2 py-1">
                  {productionStatusMeta(CUSTOMER_TYPE, row.customer_type).label}：{formatKg(row.qty_kg)} KG（{formatRate(row.ratio)}）
                </span>
              ))}
              {(structure?.by_customer_type ?? []).length === 0 && <span className="text-[var(--text-tertiary)]">暂无数据</span>}
            </div>
          </div>
          <div>
            <div className="mb-1 font-medium text-[var(--text-secondary)]">按客户</div>
            {(structure?.by_customer ?? []).slice(0, 5).map((row) => (
              <div key={row.customer_id} className="flex justify-between">
                <span>{row.customer_name}</span>
                <span>
                  {formatKg(row.qty_kg)} KG（{formatRate(row.ratio)}）
                </span>
              </div>
            ))}
          </div>
          <div>
            <div className="mb-1 font-medium text-[var(--text-secondary)]">按业务员</div>
            {(structure?.by_salesperson ?? []).slice(0, 5).map((row) => (
              <div key={row.salesperson_id} className="flex justify-between">
                <span>{row.salesperson_name}</span>
                <span>
                  {formatKg(row.qty_kg)} KG（{formatRate(row.ratio)}）
                </span>
              </div>
            ))}
          </div>
        </div>
      </SectionCard>
      <SectionCard title="产能利用率" subtitle="产能取同月已批准/执行中生产计划量产下达量" noPadding>
        <DataTable<UtilizationRow>
          tableId="production-sales-analytics-utilization"
          rowKey="product_id"
          loading={isLoading}
          columns={utilizationColumns}
          dataSource={utilizationRows}
          pagination={false}
          showTools={false}
          sortMode="server"
          columnFilterMode="manual"
          scroll={{ y: 200 }}
        />
      </SectionCard>
    </div>
  )
}
