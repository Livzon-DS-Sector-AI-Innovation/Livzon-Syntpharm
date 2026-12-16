'use client'

import { Button, Empty, Typography } from 'antd'
import { DataTable, StatusBadge, type DataTableColumn } from '@/components/ui'
import type { components } from '@/types/generated/schema'
import { SALES_BLANK_STATUS, PRODUCT_STANDARD, productionStatusMeta } from '@/lib/production/status-map'

type SalesSchemas = components['schemas']
type SummaryRow = SalesSchemas['SalesSummaryRow']

function formatKg(value: string | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export interface SalesSummaryTableProps {
  summary: SalesSchemas['SalesSummaryResponse'] | undefined
  loading?: boolean
  canEdit: boolean
  onEdit: (row: SummaryRow) => void
}

export function SalesSummaryTable({ summary, loading, canEdit, onEdit }: SalesSummaryTableProps) {
  const columns: DataTableColumn<SummaryRow>[] = [
    {
      title: '标准',
      dataIndex: 'standard',
      width: 140,
      fixed: 'left',
      render: (_, record) => (
        <span className="inline-flex items-center gap-1">
          {productionStatusMeta(PRODUCT_STANDARD, record.standard).label}
          {record.blank_status && (
            <StatusBadge tone="neutral">
              {productionStatusMeta(SALES_BLANK_STATUS, record.blank_status).label}
            </StatusBadge>
          )}
        </span>
      ),
    },
    {
      title: '明细合计(KG)',
      dataIndex: 'detail_qty_kg',
      width: 130,
      align: 'right',
      render: (_, record) => formatKg(record.detail_qty_kg),
    },
    {
      title: '销量(KG)',
      dataIndex: 'sales_qty_kg',
      width: 130,
      align: 'right',
      render: (_, record) => (
        <span className={record.diff_red ? 'font-medium text-[var(--sem-danger)]' : ''}>
          {formatKg(record.sales_qty_kg)}
        </span>
      ),
    },
    {
      title: '内供关联方(KG)',
      dataIndex: 'internal_related_qty_kg',
      width: 140,
      align: 'right',
      render: (_, record) => formatKg(record.internal_related_qty_kg),
    },
    {
      title: '对外销量(KG)',
      dataIndex: 'external_qty_kg',
      width: 130,
      align: 'right',
      render: (_, record) => formatKg(record.external_qty_kg),
    },
    {
      title: '已定(KG)',
      dataIndex: 'confirmed_qty_kg',
      width: 120,
      align: 'right',
      render: (_, record) => formatKg(record.confirmed_qty_kg),
    },
    {
      title: '待定(KG)',
      dataIndex: 'pending_qty_kg',
      width: 120,
      align: 'right',
      render: (_, record) => formatKg(record.pending_qty_kg),
    },
    {
      title: '结账库存(KG)',
      dataIndex: 'closing_stock_kg',
      width: 130,
      align: 'right',
      render: (_, record) => formatKg(record.closing_stock_kg),
    },
    {
      title: '本月产能(KG)',
      dataIndex: 'capacity_qty_kg',
      width: 130,
      align: 'right',
      render: (_, record) => formatKg(record.capacity_qty_kg),
    },
    {
      title: '可供销售(KG)',
      dataIndex: 'available_qty_kg',
      width: 130,
      align: 'right',
      render: (_, record) => formatKg(record.available_qty_kg),
    },
    {
      title: '缺口(KG)',
      dataIndex: 'gap_qty_kg',
      width: 120,
      align: 'right',
      render: (_, record) => (
        <span className={Number(record.gap_qty_kg) > 0 ? 'font-medium text-[var(--sem-danger)]' : ''}>
          {formatKg(record.gap_qty_kg)}
        </span>
      ),
    },
    {
      title: '已发(KG)',
      dataIndex: 'delivered_qty_kg',
      width: 120,
      align: 'right',
      render: (_, record) => formatKg(record.delivered_qty_kg),
    },
    {
      title: '已开票(KG)',
      dataIndex: 'invoiced_qty_kg',
      width: 120,
      align: 'right',
      render: (_, record) => formatKg(record.invoiced_qty_kg),
    },
    {
      title: '已发货未开票(KG)',
      dataIndex: 'shipped_not_invoiced_kg',
      width: 150,
      align: 'right',
      render: (_, record) => formatKg(record.shipped_not_invoiced_kg),
    },
    {
      title: '上月入库(KG)',
      dataIndex: 'last_month_inbound_kg',
      width: 130,
      align: 'right',
      render: (_, record) => formatKg(record.last_month_inbound_kg),
    },
    {
      title: '差异说明 / 标记',
      key: 'diff',
      width: 220,
      render: (_, record) => (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap gap-1">
            {record.backfill_suspected && <StatusBadge tone="error">疑似倒填</StatusBadge>}
            {record.diff_red && <StatusBadge tone="error">差异标红</StatusBadge>}
            {record.requires_diff_note && <StatusBadge tone="warning">需填说明</StatusBadge>}
          </div>
          <Typography.Text type="secondary" className="text-[length:var(--fs-caption)]">
            {record.diff_note || '—'}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: '行备注',
      dataIndex: 'row_remark',
      width: 160,
      render: (_, record) => record.row_remark || '—',
    },
    {
      title: '操作',
      key: 'action',
      width: 80,
      fixed: 'right',
      render: (_, record) =>
        canEdit ? (
          <Button type="link" size="small" onClick={() => onEdit(record)}>
            编辑
          </Button>
        ) : null,
    },
  ]

  if (!summary || summary.groups.length === 0) {
    return <Empty description="暂无汇总数据" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="flex flex-col gap-3">
      {summary.groups.map((group) => (
        <div key={group.product_name} className="rounded-[var(--radius-panel)] border border-[var(--color-hairline)]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[var(--color-hairline)] bg-[var(--bg-surface)] px-4 py-2">
            <span className="font-medium">{group.product_name}</span>
            <Typography.Text type="secondary">产品汇总</Typography.Text>
            <span>销量 {formatKg(group.sales_qty_kg)} KG</span>
            <span>内供关联方 {formatKg(group.internal_related_qty_kg)} KG</span>
            <span>对外 {formatKg(group.external_qty_kg)} KG</span>
            <span>可供 {formatKg(group.available_qty_kg)} KG</span>
            <span>缺口 {formatKg(group.gap_qty_kg)} KG</span>
          </div>
          <DataTable<SummaryRow>
            tableId="production-sales-summary"
            rowKey="id"
            loading={loading}
            columns={columns}
            dataSource={group.rows}
            pagination={false}
            showTools={false}
            sortMode="server"
            columnFilterMode="manual"
            scroll={{ x: 2300 }}
            rowClassName={(record) =>
              record.backfill_suspected || record.diff_red
                ? 'bg-[var(--sem-danger-bg)]'
                : record.requires_diff_note
                  ? 'bg-[var(--sem-warning-bg)]'
                  : ''
            }
          />
        </div>
      ))}
    </div>
  )
}
