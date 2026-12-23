'use client'

import { useState, type ComponentProps } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Col, DatePicker, Empty, Row, Select, Spin } from 'antd'
import { useParams } from 'next/navigation'
import {
  DataTable,
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
  StatRow,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui'
import { fetchAllProductOutputs } from '@/lib/production/product-output-stats'
import type { ProductOutputQueryParams } from '@/types/product-output'
import dayjs from 'dayjs'

const { RangePicker } = DatePicker

/** RangePicker 自身的取值类型：跟随 antd 内部引用的 dayjs 版本，避免与直接 import 的 dayjs 类型打架 */
type DateRangeValue = NonNullable<ComponentProps<typeof RangePicker>['value']>

interface WorkshopStats {
  workshop: string
  total_weight: number
  batch_count: number
  batch_nos: string[]
  monthly: { [key: string]: { weight: number; batches: number } }
  yearly: { [key: string]: { weight: number; batches: number } }
}

export default function ProductDetailPage() {
  const params = useParams()
  const productName = decodeURIComponent(params.productName as string)

  // 筛选状态
  const [filterType, setFilterType] = useState<'all' | 'date' | 'month' | 'year'>('all')
  const [dateRange, setDateRange] = useState<DateRangeValue | null>(null)
  const [selectedMonth, setSelectedMonth] = useState<dayjs.Dayjs | null>(null)
  const [selectedYear, setSelectedYear] = useState<number | null>(null)

  const { data: queryData, isLoading: loading } = useQuery({
    queryKey: ['product-output-stats', productName, filterType, dateRange, selectedMonth, selectedYear],
    queryFn: async () => {
      const queryParams: ProductOutputQueryParams = {
        product_name: productName,
      }

      if (filterType === 'date' && dateRange && dateRange[0] && dateRange[1]) {
        queryParams.start_date = dateRange[0].format('YYYY-MM-DD')
        queryParams.end_date = dateRange[1].format('YYYY-MM-DD')
      } else if (filterType === 'month' && selectedMonth) {
        queryParams.start_date = selectedMonth.startOf('month').format('YYYY-MM-DD')
        queryParams.end_date = selectedMonth.endOf('month').format('YYYY-MM-DD')
      } else if (filterType === 'year' && selectedYear) {
        queryParams.start_date = `${selectedYear}-01-01`
        queryParams.end_date = `${selectedYear}-12-31`
      }

      // 分页拉全量：单页 200 条会把「总产量 / 总批次 / 涉及车间」算小
      const records = await fetchAllProductOutputs(queryParams)

      if (records.length === 0) {
        return { workshopStats: [], totalWeight: 0, totalBatches: 0 }
      }

      {
        const workshopMap = new Map<string, WorkshopStats>()
        let totalW = 0
        let totalB = 0

        records.forEach((record) => {
          totalW += record.weight
          totalB += 1

          const dateStr = record.production_date || ''
          const year = dateStr.substring(0, 4)
          const month = dateStr.substring(0, 7)

          if (!workshopMap.has(record.workshop)) {
            workshopMap.set(record.workshop, {
              workshop: record.workshop,
              total_weight: 0,
              batch_count: 0,
              batch_nos: [],
              monthly: {},
              yearly: {},
            })
          }

          const stats = workshopMap.get(record.workshop)!
          stats.total_weight += record.weight
          stats.batch_count += 1
          if (record.batch_no && !stats.batch_nos.includes(record.batch_no)) {
            stats.batch_nos.push(record.batch_no)
          }

          if (month) {
            if (!stats.monthly[month]) stats.monthly[month] = { weight: 0, batches: 0 }
            stats.monthly[month].weight += record.weight
            stats.monthly[month].batches += 1
          }
          if (year) {
            if (!stats.yearly[year]) stats.yearly[year] = { weight: 0, batches: 0 }
            stats.yearly[year].weight += record.weight
            stats.yearly[year].batches += 1
          }
        })

        return {
          workshopStats: Array.from(workshopMap.values()),
          totalWeight: totalW,
          totalBatches: totalB,
        }
      }
    },
  })

  const workshopStats = queryData?.workshopStats || []
  const totalWeight = queryData?.totalWeight || 0
  const totalBatches = queryData?.totalBatches || 0

  const columns: DataTableColumn<WorkshopStats>[] = [
    {
      title: '车间',
      dataIndex: 'workshop',
      key: 'workshop',
      render: (text: string) => <StatusBadge tone="neutral">{text}</StatusBadge>,
    },
    {
      title: '总产量 (kg)',
      dataIndex: 'total_weight',
      key: 'total_weight',
      render: (text: number) => (
        <span className="font-semibold tabular-nums">{text.toFixed(2)}</span>
      ),
    },
    {
      title: '总批次',
      dataIndex: 'batch_count',
      key: 'batch_count',
      render: (text: number) => <span className="tabular-nums">{text} 批</span>,
    },
    {
      title: '每月产量',
      key: 'monthly',
      render: (_: unknown, record: WorkshopStats) => (
        <div>
          {Object.entries(record.monthly)
            .sort(([a], [b]) => b.localeCompare(a))
            .map(([month, data]) => (
              <div key={month} className="text-sm">
                <span className="mr-1 font-mono tabular-nums text-[var(--text-secondary)]">{month}</span>
                <span className="mr-1 font-medium tabular-nums">{data.weight.toFixed(2)} kg</span>
                <span className="mx-1 text-[var(--text-tertiary)]">/</span>
                <span className="text-[var(--text-secondary)]">{data.batches} 批</span>
              </div>
            ))}
        </div>
      ),
    },
    {
      title: '每年产量',
      key: 'yearly',
      render: (_: unknown, record: WorkshopStats) => (
        <div>
          {Object.entries(record.yearly)
            .sort(([a], [b]) => b.localeCompare(a))
            .map(([year, data]) => (
              <div key={year} className="text-sm">
                <span className="mr-1 font-mono tabular-nums text-[var(--text-secondary)]">{year}年</span>
                <span className="mr-1 font-medium tabular-nums">{data.weight.toFixed(2)} kg</span>
                <span className="mx-1 text-[var(--text-tertiary)]">/</span>
                <span className="text-[var(--text-secondary)]">{data.batches} 批</span>
              </div>
            ))}
        </div>
      ),
    },
    {
      title: '批号列表',
      dataIndex: 'batch_nos',
      key: 'batch_nos',
      render: (batchNos: string[]) => (
        <div className="flex flex-wrap gap-1 font-mono text-xs tabular-nums">
          {batchNos.map((batchNo) => (
            <span key={batchNo} className="text-[var(--text-secondary)]">
              {batchNo}
            </span>
          ))}
        </div>
      ),
    },
  ]

  return (
    <PageContainer variant="detail">
      <PageHeader
        title={`${productName} - 生产详情`}
        subtitle="该产品在各车间的生产情况"
        breadcrumbs={[
          { label: '产品管理', href: '/production/product-output' },
          { label: '全部产品', href: '/production/product-output/all-products' },
          { label: productName },
        ]}
      />

      {/* 筛选控件 */}
      <SectionCard title="筛选">
        <Row gutter={[16, 16]} align="middle">
          <Col>
            <span className="font-medium">筛选方式：</span>
          </Col>
          <Col>
            <Select
              value={filterType}
              onChange={(value) => {
                setFilterType(value)
                setDateRange(null)
                setSelectedMonth(null)
                setSelectedYear(null)
              }}
              style={{ width: 120 }}
              options={[
                { value: 'all', label: '全部' },
                { value: 'date', label: '按日期范围' },
                { value: 'month', label: '按月份' },
                { value: 'year', label: '按年份' },
              ]}
            />
          </Col>
          {filterType === 'date' && (
            <Col>
              <RangePicker value={dateRange} onChange={(dates) => setDateRange(dates)} />
            </Col>
          )}
          {filterType === 'month' && (
            <Col>
              <DatePicker
                picker="month"
                value={selectedMonth}
                onChange={(date) => setSelectedMonth(date)}
                placeholder="选择月份"
              />
            </Col>
          )}
          {filterType === 'year' && (
            <Col>
              <Select
                value={selectedYear}
                onChange={(value) => setSelectedYear(value)}
                placeholder="选择年份"
                style={{ width: 120 }}
                options={Array.from({ length: 10 }, (_, i) => 2020 + i).map((year) => ({
                  value: year,
                  label: `${year}年`,
                }))}
              />
            </Col>
          )}
        </Row>
      </SectionCard>

      <StatRow columns={3}>
        <StatCard label="总产量" value={totalWeight.toFixed(2)} suffix="kg" tone="brand" />
        <StatCard label="总批次" value={totalBatches} suffix="批" />
        <StatCard label="涉及车间" value={workshopStats.length} suffix="个" />
      </StatRow>

      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <Spin size="large" />
        </div>
      ) : workshopStats.length === 0 ? (
        <Empty description="暂无生产数据" />
      ) : (
        <SectionCard title="各车间生产情况">
          <DataTable<WorkshopStats>
            tableId="production-product-detail"
            columns={columns}
            dataSource={workshopStats}
            rowKey="workshop"
            pagination={false}
            showTools={false}
            sortMode="server"
            columnFilterMode="manual"
          />
        </SectionCard>
      )}
    </PageContainer>
  )
}