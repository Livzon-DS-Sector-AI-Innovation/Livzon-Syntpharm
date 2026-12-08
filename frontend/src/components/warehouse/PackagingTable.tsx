'use client'

import { useMemo, useState } from 'react'
import {
  DataTable,
  StatCard,
  StatRow,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui'
import type { PackagingMaterial } from '@/types/warehouse'

interface PackagingTableProps {
  initialItems: PackagingMaterial[]
}

function formatNumber(value: number | null | undefined): string {
  return Number(value || 0).toLocaleString('zh-CN', {
    maximumFractionDigits: 2,
  })
}

export function PackagingTable({ initialItems }: PackagingTableProps) {
  const [search, setSearch] = useState('')
  const [productFilter, setProductFilter] = useState<string | undefined>()

  const productLines = useMemo(() => {
    const values = new Set(
      initialItems.map((item) => item.product_line).filter((v): v is string => Boolean(v)),
    )
    return Array.from(values).sort()
  }, [initialItems])

  const filteredData = useMemo(() => {
    let data = initialItems.filter(
      (item) =>
        Number(item.available || 0) > 0 ||
        Number(item.safety || 0) > 0 ||
        Number(item.this_month_use || 0) > 0,
    )

    if (search.trim()) {
      const keyword = search.trim().toLowerCase()
      data = data.filter(
        (item) =>
          item.name.toLowerCase().includes(keyword) ||
          item.code.toLowerCase().includes(keyword),
      )
    }

    if (productFilter) {
      data = data.filter((item) => item.product_line === productFilter)
    }

    return data
  }, [initialItems, productFilter, search])

  const stats = useMemo(() => {
    const warningCount = filteredData.filter((item) =>
      item.warning?.includes('不足'),
    ).length
    return { total: filteredData.length, warningCount }
  }, [filteredData])

  const columns: DataTableColumn<PackagingMaterial>[] = [
    {
      title: '编码',
      dataIndex: 'code',
      key: 'code',
      width: 120,
      fixed: 'left',
      mono: true,
    },
    {
      title: '名称',
      dataIndex: 'name',
      key: 'name',
      width: 185,
      fixed: 'left',
      render: (text: string) => (
        <span className="font-medium text-[var(--text-primary)]">{text}</span>
      ),
    },
    { title: '规格', dataIndex: 'spec', key: 'spec', width: 140 },
    { title: '批次', dataIndex: 'batch', key: 'batch', width: 120, mono: true },
    {
      title: '产品线',
      dataIndex: 'product_line',
      key: 'product_line',
      width: 110,
      filterable: true,
      render: (value?: string | null) =>
        value ? <StatusBadge tone="neutral" hideDot>{value}</StatusBadge> : '—',
    },
    {
      title: '可用库存',
      dataIndex: 'available',
      key: 'available',
      width: 115,
      align: 'right',
      mono: true,
      render: formatNumber,
    },
    {
      title: '安全库存',
      dataIndex: 'safety',
      key: 'safety',
      width: 115,
      align: 'right',
      mono: true,
      render: formatNumber,
    },
    {
      title: '本月用量',
      dataIndex: 'this_month_use',
      key: 'this_month_use',
      width: 115,
      align: 'right',
      mono: true,
      render: formatNumber,
    },
    {
      title: '今日结存',
      dataIndex: 'today_balance',
      key: 'today_balance',
      width: 115,
      align: 'right',
      mono: true,
      render: formatNumber,
    },
    {
      title: '预警',
      dataIndex: 'warning',
      key: 'warning',
      width: 140,
      filterable: true,
      render: (value?: string | null) => {
        if (!value) return <StatusBadge tone="success">正常</StatusBadge>
        if (value.includes('严重')) return <StatusBadge tone="error">{value}</StatusBadge>
        if (value.includes('不足')) return <StatusBadge tone="warning">{value}</StatusBadge>
        return <StatusBadge tone="neutral">{value}</StatusBadge>
      },
    },
  ]

  return (
    <div className="space-y-4">
      <StatRow columns={2}>
        <StatCard label="包材品种" value={stats.total} suffix="种" tone="brand" />
        <StatCard
          label="库存不足"
          value={stats.warningCount}
          suffix="种"
          tone={stats.warningCount > 0 ? 'warning' : 'default'}
        />
      </StatRow>

      <DataTable<PackagingMaterial>
        tableId="warehouse-packaging"
        columns={columns}
        dataSource={filteredData}
        rowKey="id"
        defaultDensity="small"
        scroll={{ x: 1250 }}
        selectable
        search={{
          value: search,
          onChange: setSearch,
          placeholder: '搜索名称 / 编码',
        }}
        filters={[
          {
            key: 'product_line',
            label: '产品线',
            type: 'select',
            placeholder: '产品线',
            width: 145,
            options: productLines.map((value) => ({ label: value, value })),
          },
        ]}
        filterValues={{ product_line: productFilter }}
        onFilterChange={(key, value) => {
          if (key === 'product_line') setProductFilter(value ? String(value) : undefined)
        }}
        onResetFilters={() => {
          setSearch('')
          setProductFilter(undefined)
        }}
        pagination={{ pageSize: 20 }}
      />
    </div>
  )
}
