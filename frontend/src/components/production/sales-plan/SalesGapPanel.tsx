'use client'

import { useState } from 'react'
import { Button, Typography } from 'antd'
import { useQuery } from '@tanstack/react-query'
import { DataTable, SectionCard, StatusBadge, type DataTableColumn } from '@/components/ui'
import type { components } from '@/types/generated/schema'
import { queryKeys } from '@/lib/query/keys'
import { fetchSalesGaps } from '@/lib/api/client/production'
import { formatDateTime } from '@/lib/production/plan-format'
import { SALES_GAP_STATUS, productionStatusMeta } from '@/lib/production/status-map'
import { pushSalesGap } from '@/actions/production'

type GapItem = components['schemas']['SalesGapItemResponse']

function formatKg(value: string | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export interface SalesGapPanelProps {
  planId: string
  canPush: boolean
  onChanged: () => void | Promise<void>
  onError: (message: string) => void
}

/** 缺口清单 Tab：缺口自动生成，人工只可推送，消除后自动 resolved。 */
export function SalesGapPanel({ planId, canPush, onChanged, onError }: SalesGapPanelProps) {
  const [pushingId, setPushingId] = useState<string | null>(null)

  const { data: gaps = [], isLoading } = useQuery({
    queryKey: queryKeys.salesGaps(planId),
    queryFn: () => fetchSalesGaps(planId),
  })

  const handlePush = async (gap: GapItem) => {
    setPushingId(gap.id)
    try {
      const response = await pushSalesGap(planId, gap.id)
      if (response.code === 200) {
        await onChanged()
      } else {
        onError(response.message || '推送失败')
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : '推送失败')
    } finally {
      setPushingId(null)
    }
  }

  const columns: DataTableColumn<GapItem>[] = [
    {
      title: '品名 / 标准',
      key: 'product',
      width: 200,
      fixed: 'left',
      render: (_, record) => (
        <div>
          <div className="font-medium">{record.product_name}</div>
          <Typography.Text type="secondary" className="text-[length:var(--fs-caption)]">
            {record.standard}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: '缺口(KG)',
      dataIndex: 'gap_qty_kg',
      width: 130,
      align: 'right',
      render: (_, record) => (
        <span className={Number(record.gap_qty_kg) > 0 ? 'font-medium text-[var(--sem-danger)]' : ''}>
          {formatKg(record.gap_qty_kg)}
        </span>
      ),
    },
    {
      title: '受损客户',
      key: 'affected',
      width: 280,
      render: (_, record) => {
        const affected = record.affected_customers ?? []
        return affected.length === 0 ? (
          <Typography.Text type="secondary">—</Typography.Text>
        ) : (
          <div className="flex flex-col gap-0.5">
            {affected.map((customer) => (
              <span key={customer.customer_id}>
                {customer.customer_name}：{formatKg(customer.external_qty_kg)} KG
              </span>
            ))}
          </div>
        )
      },
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (_, record) => {
        const meta = productionStatusMeta(SALES_GAP_STATUS, record.status)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '推送时间',
      dataIndex: 'pushed_at',
      width: 160,
      render: (_, record) => (record.pushed_at ? formatDateTime(record.pushed_at) : '—'),
    },
    {
      title: '消除时间',
      dataIndex: 'resolved_at',
      width: 160,
      render: (_, record) => (record.resolved_at ? formatDateTime(record.resolved_at) : '—'),
    },
    {
      title: '操作',
      key: 'action',
      width: 90,
      fixed: 'right',
      render: (_, record) =>
        canPush && record.status === 'open' ? (
          <Button
            type="link"
            size="small"
            loading={pushingId === record.id}
            onClick={() => void handlePush(record)}
          >
            推送
          </Button>
        ) : null,
    },
  ]

  return (
    <SectionCard
      title="缺口清单"
      subtitle="缺口按汇总自动生成；推送后进入生产侧校验提示，缺口消除后自动变为「已消除」，不可人工改写状态。"
      noPadding
    >
      <DataTable<GapItem>
        tableId="production-sales-gaps"
        rowKey="id"
        loading={isLoading}
        columns={columns}
        dataSource={gaps}
        pagination={false}
        showTools={false}
        sortMode="server"
        columnFilterMode="manual"
        scroll={{ x: 1150 }}
      />
    </SectionCard>
  )
}
