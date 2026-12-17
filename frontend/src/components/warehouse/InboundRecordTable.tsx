'use client'

import { useCallback, useMemo } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Table } from 'antd'

import { EmptyState } from '@/components/ui'

import type { InboundRecord } from '@/types/warehouse'
import { ALL_COLUMNS } from './inboundColumns'
import { useInboundVisibleColumns } from './InboundColumnSetting'

interface InboundRecordTableProps {
  items: InboundRecord[]
  total: number
  page: number
  pageSize: number
}

export function InboundRecordTable({ items, total, page, pageSize }: InboundRecordTableProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { visibleKeys } = useInboundVisibleColumns()

  const columns = useMemo(
    () => ALL_COLUMNS.filter((column) => visibleKeys.includes(String(column.key))),
    [visibleKeys],
  )
  const scrollX = useMemo(
    () => columns.reduce((sum, column) => sum + Number(column.width ?? 120), 0),
    [columns],
  )

  const changePage = useCallback(
    (nextPage: number, nextPageSize: number) => {
      const params = new URLSearchParams(searchParams.toString())
      params.set('page', String(nextPage))
      params.set('page_size', String(nextPageSize))
      router.push(`/warehouse/inbound/raw-materials?${params.toString()}`)
    },
    [router, searchParams],
  )

  return (
    <section className="rounded-xl border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-4">
      <Table<InboundRecord>
        rowKey="id"
        size="middle"
        columns={columns}
        dataSource={items}
        scroll={{ x: scrollX }}
        styles={{
          header: { cell: { textAlign: 'center', whiteSpace: 'nowrap' } },
          body: {
            cell: {
              textAlign: 'center',
              verticalAlign: 'middle',
              // 固定两行文字高度：2 × 18.2px 行高 + 上下 4px 内边距 + 1px 边框 = 46px，短文本也占满，行高整齐
              height: 46,
            },
          },
        }}
        locale={{
          emptyText: <EmptyState compact description="暂无入库记录，请先完成飞书多维表同步" />,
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
  )
}