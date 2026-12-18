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
type DeliveryRow = Schemas['DeliveryAchievementRow']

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
  const delivery = data?.delivery

  const totalPlanned = accuracyRows.reduce((sum, row) => sum + Number(row.planned_qty_kg), 0)
  const totalActual = accuracyRows.reduce((sum, row) => sum + Number(row.actual_qty_kg), 0)
  const overallRate = totalPlanned > 0 ? totalActual / totalPlanned : null

  const accuracyColumns: DataTableColumn<AccuracyRow>[] = [
    {
      title: '品名 / 标准',
      key: 'product',
      width: 200,
      render: (_, record) => (
        <span>
          {record.product_name}
          <Typography.Text type="secondary" className="ml-1 text-[length:var(--fs-caption)]">
            {productionStatusMeta(PRODUCT_STANDARD, record.standard).label}
          </Typography.Text>
        </span>
      ),
    },
    {
      title: '计划(KG)',
      dataIndex: 'planned_qty_kg',
      width: 100,
      className: 'tabular-nums',
      render: (_, r) => formatKg(r.planned_qty_kg),
    },
    {
      title: '实际(KG)',
      dataIndex: 'actual_qty_kg',
      width: 100,
      className: 'tabular-nums',
      render: (_, r) => formatKg(r.actual_qty_kg),
    },
    {
      title: '达成率',
      dataIndex: 'achievement_rate',
      width: 80,
      className: 'tabular-nums',
      render: (_, r) => formatRate(r.achievement_rate),
    },
  ]

  const utilizationColumns: DataTableColumn<UtilizationRow>[] = [
    { title: '品名', dataIndex: 'product_name' },
    {
      title: '库存(KG)',
      dataIndex: 'closing_stock_kg',
      width: 90,
      className: 'tabular-nums',
      render: (_, r) => formatKg(r.closing_stock_kg),
    },
    {
      title: '产能(KG)',
      dataIndex: 'capacity_qty_kg',
      width: 90,
      className: 'tabular-nums',
      render: (_, r) => formatKg(r.capacity_qty_kg),
    },
    {
      title: '销量(KG)',
      dataIndex: 'sales_qty_kg',
      width: 90,
      className: 'tabular-nums',
      render: (_, r) => formatKg(r.sales_qty_kg),
    },
    {
      title: '缺口(KG)',
      dataIndex: 'gap_qty_kg',
      width: 90,
      className: 'tabular-nums',
      render: (_, r) => formatKg(r.gap_qty_kg),
    },
    {
      title: '利用率',
      dataIndex: 'utilization_rate',
      width: 80,
      className: 'tabular-nums',
      render: (_, r) => formatRate(r.utilization_rate),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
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
        <div className="flex flex-col gap-4 px-6 py-6 text-[length:var(--fs-body)]">
          <div>
            <div className="mb-2 font-semibold text-[var(--text-secondary)]">按客户类型</div>
            <div className="flex flex-wrap gap-2">
              {(structure?.by_customer_type ?? []).map((row) => (
                <span
                  key={row.customer_type}
                  className="rounded-lg bg-[var(--color-surface-soft)] px-2.5 py-1 tabular-nums"
                >
                  {productionStatusMeta(CUSTOMER_TYPE, row.customer_type).label}：{formatKg(row.qty_kg)} KG（{formatRate(row.ratio)}）
                </span>
              ))}
              {(structure?.by_customer_type ?? []).length === 0 && (
                <span className="text-[var(--text-tertiary)]">暂无数据</span>
              )}
            </div>
          </div>
          <div className="border-t border-[var(--color-hairline)] pt-4">
            <div className="mb-2 font-semibold text-[var(--text-secondary)]">按客户</div>
            <div className="flex flex-col gap-1.5">
              {(structure?.by_customer ?? []).slice(0, 5).map((row) => (
                <div key={row.customer_id} className="flex items-baseline justify-between gap-4">
                  <span>{row.customer_name}</span>
                  <span className="tabular-nums">
                    {formatKg(row.qty_kg)} KG（{formatRate(row.ratio)}）
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="border-t border-[var(--color-hairline)] pt-4">
            <div className="mb-2 font-semibold text-[var(--text-secondary)]">按业务员</div>
            <div className="flex flex-col gap-1.5">
              {(structure?.by_salesperson ?? []).slice(0, 5).map((row) => (
                <div key={row.salesperson_id} className="flex items-baseline justify-between gap-4">
                  <span>{row.salesperson_name}</span>
                  <span className="tabular-nums">
                    {formatKg(row.qty_kg)} KG（{formatRate(row.ratio)}）
                  </span>
                </div>
              ))}
            </div>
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
      <SectionCard
        title="交期达成率"
        subtitle="只统计已排定交期的明细行；待排产行单列、不进分母；改期次数按原因统计（首排不计）"
        meta={isLoading ? '加载中…' : `达成率 ${formatRate(delivery?.achievement_rate)}`}
        noPadding
      >
        <div className="flex flex-col gap-4 px-6 py-6 text-[length:var(--fs-body)]">
          <div className="flex flex-wrap gap-2">
            <span className="rounded-lg bg-[var(--color-surface-soft)] px-2.5 py-1 tabular-nums">
              已排定：{delivery?.scheduled_lines ?? 0} 行
            </span>
            <span className="rounded-lg bg-[var(--color-surface-soft)] px-2.5 py-1 tabular-nums">
              按期发完：{delivery?.fulfilled_lines ?? 0} 行
            </span>
            <span className="rounded-lg bg-[var(--color-surface-soft)] px-2.5 py-1 tabular-nums">
              逾期未发完：{delivery?.overdue_lines ?? 0} 行
            </span>
            <span className="rounded-lg bg-[var(--color-surface-soft)] px-2.5 py-1 tabular-nums">
              待排产（不计分母）：{delivery?.pending_schedule_lines ?? 0} 行
            </span>
            <span className="rounded-lg bg-[var(--color-surface-soft)] px-2.5 py-1 tabular-nums">
              改期：{delivery?.change_count ?? 0} 次
            </span>
          </div>
          {(delivery?.change_reasons ?? []).length > 0 && (
            <div className="flex flex-col gap-1.5">
              <div className="font-semibold text-[var(--text-secondary)]">改期原因分布</div>
              {(delivery?.change_reasons ?? []).map((row) => (
                <div key={row.reason} className="flex items-baseline justify-between gap-4">
                  <span>{row.reason}</span>
                  <span className="tabular-nums">{row.count} 次</span>
                </div>
              ))}
            </div>
          )}
          {(delivery?.rows ?? []).length > 0 && (
            <DataTable<DeliveryRow>
              tableId="production-sales-analytics-delivery"
              rowKey="plan_id"
              loading={isLoading}
              pagination={false}
              showTools={false}
              sortMode="server"
              columnFilterMode="manual"
              columns={[
                { title: '计划编号', dataIndex: 'plan_no', width: 200 },
                { title: '已排定', dataIndex: 'scheduled_lines', width: 90 },
                { title: '按期发完', dataIndex: 'fulfilled_lines', width: 90 },
                { title: '逾期', dataIndex: 'overdue_lines', width: 80 },
                { title: '待排产', dataIndex: 'pending_schedule_lines', width: 90 },
                {
                  title: '达成率',
                  dataIndex: 'achievement_rate',
                  width: 90,
                  className: 'tabular-nums',
                  render: (_, r) => formatRate(r.achievement_rate),
                },
              ]}
              dataSource={delivery?.rows ?? []}
            />
          )}
        </div>
      </SectionCard>
    </div>
  )
}
