'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { Drawer, Table, Tag, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useState } from 'react'

import type { TankerInboundRecord } from '@/types/warehouse'

const { Text, Paragraph } = Typography

interface TankerRecordTableProps {
  items: TankerInboundRecord[]
  total: number
  page: number
  pageSize: number
}

function formatDate(value?: string | null): string {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleDateString('zh-CN')
}

function formatWeight(value?: number | null): string {
  return value === null || value === undefined ? '—' : `${value} kg`
}

export function TankerRecordTable({ items, total, page, pageSize }: TankerRecordTableProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [selected, setSelected] = useState<TankerInboundRecord | null>(null)

  const columns: ColumnsType<TankerInboundRecord> = [
    {
      title: '厂内批号',
      dataIndex: 'internal_batch_no',
      key: 'internal_batch_no',
      width: 150,
      render: (value: string) => <Text code>{value}</Text>,
    },
    { title: '物料名称', dataIndex: 'material_name', key: 'material_name', width: 150 },
    { title: '车牌号', dataIndex: 'vehicle_no', key: 'vehicle_no', width: 120, render: (value) => value || '—' },
    { title: '罐号', dataIndex: 'tank_no', key: 'tank_no', width: 120, render: (value) => value || '—' },
    { title: '毛重', dataIndex: 'gross_weight', key: 'gross_weight', width: 120, align: 'right', render: formatWeight },
    { title: '皮重', dataIndex: 'tare_weight', key: 'tare_weight', width: 120, align: 'right', render: formatWeight },
    { title: '净重', dataIndex: 'net_weight', key: 'net_weight', width: 120, align: 'right', render: formatWeight },
    {
      title: '命中规则',
      dataIndex: 'matched_rule_name',
      key: 'matched_rule_name',
      width: 140,
      render: (value: string | null) => (value ? <Tag color="purple">{value}</Tag> : '—'),
    },
    {
      title: '入库日期',
      dataIndex: 'inbound_date',
      key: 'inbound_date',
      width: 120,
      render: (value: string | null) => formatDate(value),
    },
    {
      title: '操作',
      key: 'action',
      width: 90,
      render: (_, record) => (
        <button
          type="button"
          className="cursor-pointer text-[13px] text-[var(--color-primary)] hover:underline"
          onClick={() => setSelected(record)}
        >
          详情
        </button>
      ),
    },
  ]

  const changePage = (nextPage: number, nextPageSize: number) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('page', String(nextPage))
    params.set('page_size', String(nextPageSize))
    router.push(`/warehouse/inbound/tankers?${params.toString()}`)
  }

  return (
    <>
      <Table<TankerInboundRecord>
        rowKey="id"
        size="middle"
        columns={columns}
        dataSource={items}
        scroll={{ x: 1320 }}
        locale={{ emptyText: '暂无槽车入库记录；命中槽车规则的物料只在本表呈现' }}
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: true,
          showTotal: (count) => `共 ${count} 条`,
          onChange: changePage,
        }}
      />
      <Drawer
        title="槽车入库详情"
        width={420}
        open={selected !== null}
        onClose={() => setSelected(null)}
      >
        {selected ? (
          <div className="space-y-2 text-[13px] text-[var(--color-charcoal)]">
            <Paragraph>
              <Text strong>厂内批号：</Text>
              {selected.internal_batch_no}
            </Paragraph>
            <Paragraph>
              <Text strong>物料名称：</Text>
              {selected.material_name}
            </Paragraph>
            <Paragraph>
              <Text strong>供应商：</Text>
              {selected.supplier_name || '—'}
            </Paragraph>
            <Paragraph>
              <Text strong>供应商批号：</Text>
              {selected.supplier_batch_no || '—'}
            </Paragraph>
            <Paragraph>
              <Text strong>车牌 / 罐号：</Text>
              {selected.vehicle_no || '—'} / {selected.tank_no || '—'}
            </Paragraph>
            <Paragraph>
              <Text strong>毛重 / 皮重 / 净重：</Text>
              {formatWeight(selected.gross_weight)} / {formatWeight(selected.tare_weight)} /{' '}
              {formatWeight(selected.net_weight)}
            </Paragraph>
            <Paragraph>
              <Text strong>命中规则：</Text>
              {selected.matched_rule_name || '—'}
            </Paragraph>
            <Paragraph>
              <Text strong>最近同步：</Text>
              {selected.last_synced_at
                ? new Date(selected.last_synced_at).toLocaleString('zh-CN')
                : '—'}
            </Paragraph>
          </div>
        ) : null}
      </Drawer>
    </>
  )
}