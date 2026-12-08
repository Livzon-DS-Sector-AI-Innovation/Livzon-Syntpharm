'use client'

import { useMemo, useState } from 'react'
import { Progress } from 'antd'
import {
  DataTable,
  StatCard,
  StatRow,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui'
import type { ProductInventory } from '@/types/warehouse'

interface ProductTableProps {
  initialItems: ProductInventory[]
}

function formatNumber(value: number | null | undefined): string {
  return Number(value || 0).toLocaleString('zh-CN', {
    maximumFractionDigits: 2,
  })
}

export function ProductTable({ initialItems }: ProductTableProps) {
  const [search, setSearch] = useState('')

  const filteredData = useMemo(() => {
    if (!search.trim()) return initialItems
    const keyword = search.trim().toLowerCase()
    return initialItems.filter((item) =>
      item.name.toLowerCase().includes(keyword),
    )
  }, [initialItems, search])

  const stats = useMemo(() => {
    const totalQualified = filteredData.reduce(
      (sum, item) => sum + Number(item.qualified_quantity || 0),
      0,
    )
    const totalRemaining = filteredData.reduce(
      (sum, item) => sum + Number(item.remaining_quantity || 0),
      0,
    )
    return {
      totalProducts: filteredData.length,
      totalQualified,
      totalRemaining,
    }
  }, [filteredData])

  const columns: DataTableColumn<ProductInventory>[] = [
    {
      title: '产品名称',
      dataIndex: 'name',
      key: 'name',
      width: 200,
      fixed: 'left',
      render: (text: string) => (
        <span className="font-medium text-[var(--text-primary)]">{text}</span>
      ),
    },
    { title: '规格', dataIndex: 'spec', key: 'spec', width: 150 },
    {
      title: '单位',
      dataIndex: 'unit',
      key: 'unit',
      width: 85,
      filterable: true,
      render: (value?: string | null) =>
        value ? <StatusBadge tone="neutral" hideDot>{value}</StatusBadge> : '—',
    },
    {
      title: '订单量',
      dataIndex: 'order_quantity',
      key: 'order_quantity',
      width: 115,
      align: 'right',
      mono: true,
      render: formatNumber,
    },
    {
      title: '待检',
      dataIndex: 'pending_quantity',
      key: 'pending_quantity',
      width: 105,
      align: 'right',
      mono: true,
      render: formatNumber,
    },
    {
      title: '合格数量',
      dataIndex: 'qualified_quantity',
      key: 'qualified_quantity',
      width: 115,
      align: 'right',
      mono: true,
      render: formatNumber,
    },
    {
      title: '小计',
      dataIndex: 'subtotal_quantity',
      key: 'subtotal_quantity',
      width: 115,
      align: 'right',
      mono: true,
      render: formatNumber,
    },
    {
      title: '剩余量',
      dataIndex: 'remaining_quantity',
      key: 'remaining_quantity',
      width: 115,
      align: 'right',
      mono: true,
      render: formatNumber,
    },
    {
      title: '完成率',
      key: 'rate',
      width: 160,
      sorter: (a, b) => {
        const ra = a.order_quantity ? Number(a.qualified_quantity || 0) / Number(a.order_quantity) : 0
        const rb = b.order_quantity ? Number(b.qualified_quantity || 0) / Number(b.order_quantity) : 0
        return ra - rb
      },
      render: (_, record) => {
        if (!record.order_quantity) return '—'
        const rate = Math.min(
          100,
          Math.round(
            (Number(record.qualified_quantity || 0) /
              Number(record.order_quantity || 1)) *
              100,
          ),
        )
        const color =
          rate >= 80
            ? 'var(--sem-success)'
            : rate >= 50
              ? 'var(--sem-warning)'
              : 'var(--sem-error)'
        return <Progress percent={rate} size="small" strokeColor={color} />
      },
    },
  ]

  return (
    <div className="space-y-4">
      <StatRow columns={3}>
        <StatCard label="产品品种" value={stats.totalProducts} suffix="种" tone="brand" />
        <StatCard label="合格总量" value={formatNumber(stats.totalQualified)} tone="success" />
        <StatCard label="剩余量" value={formatNumber(stats.totalRemaining)} tone="default" />
      </StatRow>

      <DataTable<ProductInventory>
        tableId="warehouse-products"
        columns={columns}
        dataSource={filteredData}
        rowKey="id"
        defaultDensity="small"
        scroll={{ x: 1160 }}
        selectable
        search={{
          value: search,
          onChange: setSearch,
          placeholder: '搜索产品名称',
        }}
        onResetFilters={() => setSearch('')}
        pagination={{ pageSize: 20 }}
      />
    </div>
  )
}
