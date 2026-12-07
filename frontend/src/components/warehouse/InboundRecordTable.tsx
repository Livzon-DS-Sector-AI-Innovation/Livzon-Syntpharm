'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { Table, Tag, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'

import type { InboundRecord } from '@/types/warehouse'

const { Text } = Typography

interface InboundRecordTableProps {
  items: InboundRecord[]
  total: number
  page: number
  pageSize: number
}

const STATUS_META: Record<string, { color: string; label: string }> = {
  inbound: { color: 'success', label: '已入库' },
  void: { color: 'default', label: '已作废' },
}

function formatDate(value?: string | null): string {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleDateString('zh-CN')
}

const columns: ColumnsType<InboundRecord> = [
  {
    title: '厂内批号',
    dataIndex: 'internal_batch_no',
    key: 'internal_batch_no',
    width: 150,
    render: (value: string) => <Text code>{value}</Text>,
  },
  { title: '物料名称', dataIndex: 'material_name', key: 'material_name', width: 160 },
  { title: '规格', dataIndex: 'spec', key: 'spec', width: 120, render: (value) => value || '—' },
  { title: '供应商', dataIndex: 'supplier_name', key: 'supplier_name', width: 160, render: (value) => value || '—' },
  {
    title: '供应商批号',
    dataIndex: 'supplier_batch_no',
    key: 'supplier_batch_no',
    width: 140,
    render: (value) => value || '—',
  },
  {
    title: '数量',
    dataIndex: 'quantity',
    key: 'quantity',
    width: 120,
    align: 'right',
    render: (value: number | null, record) =>
      value === null || value === undefined ? '—' : `${value} ${record.unit ?? ''}`.trim(),
  },
  { title: '库位', dataIndex: 'warehouse_location', key: 'warehouse_location', width: 120, render: (value) => value || '—' },
  {
    title: '入库日期',
    dataIndex: 'inbound_date',
    key: 'inbound_date',
    width: 120,
    render: (value: string | null) => formatDate(value),
  },
  {
    title: '状态',
    dataIndex: 'status',
    key: 'status',
    width: 100,
    render: (value: string) => {
      const meta = STATUS_META[value] ?? { color: 'default', label: value }
      return <Tag color={meta.color}>{meta.label}</Tag>
    },
  },
]

export function InboundRecordTable({ items, total, page, pageSize }: InboundRecordTableProps) {
  const router = useRouter()
  const searchParams = useSearchParams()

  const changePage = (nextPage: number, nextPageSize: number) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('page', String(nextPage))
    params.set('page_size', String(nextPageSize))
    router.push(`/warehouse/inbound/raw-materials?${params.toString()}`)
  }

  return (
    <Table<InboundRecord>
      rowKey="id"
      size="middle"
      columns={columns}
      dataSource={items}
      scroll={{ x: 1320 }}
      locale={{ emptyText: '暂无入库记录，请先完成飞书多维表同步' }}
      pagination={{
        current: page,
        pageSize,
        total,
        showSizeChanger: true,
        showTotal: (count) => `共 ${count} 条`,
        onChange: changePage,
      }}
    />
  )
}