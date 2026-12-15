'use client'

import { Table, Tag, type TableColumnsType } from 'antd'
import { useQuery } from '@tanstack/react-query'
import type { components } from '@/types/generated/schema'
import { UserLabel } from '@/components/common/UserAvatar'
import { queryKeys } from '@/lib/query/keys'
import {
  fetchOverdueSalesDeliveries,
  fetchPendingSalesDeliveries,
} from '@/lib/api/client/production'

type SalesSchemas = components['schemas']
type PendingItem = SalesSchemas['PendingDeliveryItem']
type OverdueItem = SalesSchemas['OverdueDeliveryItem']

function kg(value: string | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export interface SalesPendingPanelProps {
  planId: string
}

export function SalesPendingPanel({ planId }: SalesPendingPanelProps) {
  const { data: pending = [], isLoading: pendingLoading } = useQuery({
    queryKey: queryKeys.salesPendingDeliveries(planId),
    queryFn: () => fetchPendingSalesDeliveries(planId),
  })
  const { data: overdue = [], isLoading: overdueLoading } = useQuery({
    queryKey: queryKeys.salesOverdueDeliveries(planId),
    queryFn: () => fetchOverdueSalesDeliveries(planId),
  })

  const pendingColumns: TableColumnsType<PendingItem> = [
    { title: '计划月份', dataIndex: 'plan_month', width: 100 },
    { title: '品名', dataIndex: 'product_name', width: 140 },
    { title: '标准', dataIndex: 'standard', width: 140 },
    { title: '客户', dataIndex: 'customer_name', width: 160 },
    {
      title: '业务员',
      dataIndex: 'salesperson_name',
      width: 130,
      render: (_, record) => <UserLabel name={record.salesperson_name} />,
    },
    {
      title: '计划数量(KG)',
      dataIndex: 'planned_qty_kg',
      width: 130,
      align: 'right',
      render: (_, record) => kg(record.planned_qty_kg),
    },
    {
      title: '排定截止日（26 日）',
      dataIndex: 'deadline',
      width: 150,
      render: (_, record) => (
        <span>
          {record.deadline}
          {record.past_deadline ? (
            <Tag className="ml-1" color="warning">
              已过 26 日
            </Tag>
          ) : null}
        </span>
      ),
    },
    {
      title: '说明',
      key: 'note',
      width: 180,
      render: (_, record) => (
        <span className="text-[12px] text-[var(--text-secondary)]">
          {record.past_deadline ? '催办（不判逾期）' : '待排产'}
        </span>
      ),
    },
  ]

  const overdueColumns: TableColumnsType<OverdueItem> = [
    { title: '计划月份', dataIndex: 'plan_month', width: 100 },
    { title: '品名', dataIndex: 'product_name', width: 140 },
    { title: '标准', dataIndex: 'standard', width: 140 },
    { title: '客户', dataIndex: 'customer_name', width: 160 },
    {
      title: '业务员',
      dataIndex: 'salesperson_name',
      width: 130,
      render: (_, record) => <UserLabel name={record.salesperson_name} />,
    },
    {
      title: '计划数量(KG)',
      dataIndex: 'planned_qty_kg',
      width: 130,
      align: 'right',
      render: (_, record) => kg(record.planned_qty_kg),
    },
    {
      title: '已发(KG)',
      dataIndex: 'delivered_qty_kg',
      width: 120,
      align: 'right',
      render: (_, record) => kg(record.delivered_qty_kg),
    },
    {
      title: '剩余(KG)',
      dataIndex: 'remaining_qty_kg',
      width: 120,
      align: 'right',
      render: (_, record) => kg(record.remaining_qty_kg),
    },
    { title: '交期', dataIndex: 'delivery_date', width: 110 },
    {
      title: '逾期天数',
      dataIndex: 'overdue_days',
      width: 100,
      align: 'right',
      render: (_, record) => (
        <span className="font-medium text-[var(--sem-danger)]">{record.overdue_days} 天</span>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="mb-2 text-[14px] font-medium">
          待排产 / 26 日催办清单
          <span className="ml-2 text-[12px] font-normal text-[var(--text-tertiary)]">
            交期为空且计划月份 ≤ 当前月份；只催办，不判逾期
          </span>
        </div>
        <Table<PendingItem>
          rowKey="line_id"
          size="small"
          loading={pendingLoading}
          columns={pendingColumns}
          dataSource={pending}
          pagination={false}
          scroll={{ x: 1200 }}
        />
      </div>
      <div>
        <div className="mb-2 text-[14px] font-medium">
          逾期未发完清单
          <span className="ml-2 text-[12px] font-normal text-[var(--text-tertiary)]">
            仅已排产（交期早于今天）且未发完；交期为空不判逾期
          </span>
        </div>
        <Table<OverdueItem>
          rowKey="line_id"
          size="small"
          loading={overdueLoading}
          columns={overdueColumns}
          dataSource={overdue}
          pagination={false}
          scroll={{ x: 1200 }}
        />
      </div>
    </div>
  )
}
