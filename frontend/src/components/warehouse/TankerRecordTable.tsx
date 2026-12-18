'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { Drawer, Table, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'

import { EmptyState } from '@/components/ui'
import { UserLabel } from '@/components/common/UserAvatar'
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

function formatQuantity(value?: number | null): string {
  return value === null || value === undefined ? '—' : `${value} kg`
}

function textOrDash(value?: string | null): string {
  return value || '—'
}

/** 列顺序对齐飞书「槽车溶剂」多维表：批号 → 物料 → 规格 → 数量 → 供应商 → 供应商批号 → 生产商 → 日期 → 操作人 */
export function TankerRecordTable({ items, total, page, pageSize }: TankerRecordTableProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [selected, setSelected] = useState<TankerInboundRecord | null>(null)

  const columns: ColumnsType<TankerInboundRecord> = [
    {
      title: '批号',
      dataIndex: 'internal_batch_no',
      key: 'internal_batch_no',
      width: 140,
      render: (value: string) => <Text code>{value}</Text>,
    },
    { title: '物料名称', dataIndex: 'material_name', key: 'material_name', width: 150 },
    { title: '规格', dataIndex: 'spec', key: 'spec', width: 120, render: textOrDash },
    { title: '数量（kg）', dataIndex: 'quantity', key: 'quantity', width: 120, render: formatQuantity },
    {
      title: '供应商',
      dataIndex: 'supplier_name',
      key: 'supplier_name',
      width: 200,
      ellipsis: true,
      render: textOrDash,
    },
    { title: '供应商批号', dataIndex: 'supplier_batch_no', key: 'supplier_batch_no', width: 140, render: textOrDash },
    {
      title: '生产商',
      dataIndex: 'producer_name',
      key: 'producer_name',
      width: 200,
      ellipsis: true,
      render: textOrDash,
    },
    {
      title: '生产日期',
      dataIndex: 'production_date',
      key: 'production_date',
      width: 110,
      render: (value: string | null) => formatDate(value),
    },
    {
      title: '有效期至',
      dataIndex: 'expiry_date',
      key: 'expiry_date',
      width: 110,
      render: (value: string | null) => formatDate(value),
    },
    {
      title: '复验期至',
      dataIndex: 'retest_date',
      key: 'retest_date',
      width: 110,
      render: (value: string | null) => formatDate(value),
    },
    {
      title: '入库日期',
      dataIndex: 'inbound_date',
      key: 'inbound_date',
      width: 110,
      render: (value: string | null) => formatDate(value),
    },
    {
      title: '操作人',
      dataIndex: 'operator_name',
      key: 'operator_name',
      width: 100,
      render: (value: string | null) => <UserLabel name={value} />,
    },
    {
      title: '操作',
      key: 'action',
      width: 80,
      fixed: 'right',
      render: (_, record) => (
        <button
          type="button"
          className="cursor-pointer text-[length:var(--fs-body)] text-[var(--color-primary)] hover:underline"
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
      <section className="rounded-xl border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
        <Table<TankerInboundRecord>
          rowKey="id"
          size="middle"
          columns={columns}
          dataSource={items}
          scroll={{ x: 1680 }}
          styles={{
            header: { cell: { textAlign: 'center', whiteSpace: 'nowrap' } },
            body: { cell: { textAlign: 'center' } },
          }}
          locale={{
            emptyText: <EmptyState compact description="暂无槽车溶剂入库记录" />,
          }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            pageSizeOptions: ['10', '20', '50', '100'],
            showQuickJumper: true,
            showTotal: (count) => `共 ${count} 条`,
            onChange: changePage,
          }}
        />
      </section>
      <Drawer
        title="槽车溶剂入库详情"
        open={selected !== null}
        onClose={() => setSelected(null)}
      >
        {selected ? (
          <div className="space-y-2 text-[length:var(--fs-body)] text-[var(--color-charcoal)]">
            <Paragraph>
              <Text strong>批号：</Text>
              {selected.internal_batch_no}
            </Paragraph>
            <Paragraph>
              <Text strong>物料名称：</Text>
              {selected.material_name}
            </Paragraph>
            <Paragraph>
              <Text strong>规格：</Text>
              {textOrDash(selected.spec)}
            </Paragraph>
            <Paragraph>
              <Text strong>数量：</Text>
              {formatQuantity(selected.quantity)}
            </Paragraph>
            <Paragraph>
              <Text strong>供应商：</Text>
              {textOrDash(selected.supplier_name)}
            </Paragraph>
            <Paragraph>
              <Text strong>供应商批号：</Text>
              {textOrDash(selected.supplier_batch_no)}
            </Paragraph>
            <Paragraph>
              <Text strong>生产商：</Text>
              {textOrDash(selected.producer_name)}
            </Paragraph>
            <Paragraph>
              <Text strong>生产日期：</Text>
              {formatDate(selected.production_date)}
            </Paragraph>
            <Paragraph>
              <Text strong>有效期至：</Text>
              {formatDate(selected.expiry_date)}
            </Paragraph>
            <Paragraph>
              <Text strong>复验期至：</Text>
              {formatDate(selected.retest_date)}
            </Paragraph>
            <Paragraph>
              <Text strong>入库日期：</Text>
              {formatDate(selected.inbound_date)}
            </Paragraph>
            <Paragraph>
              <Text strong>操作人：</Text>
              <UserLabel name={selected.operator_name} />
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