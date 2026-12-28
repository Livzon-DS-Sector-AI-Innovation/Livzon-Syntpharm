'use client'

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Col, Row, Spin, theme } from 'antd'
import { ArrowUpOutlined, ArrowDownOutlined, DownloadOutlined } from '@ant-design/icons'
import type { EChartsOption } from 'echarts'
import { useAppError } from '@/components/common/AppErrorProvider'
import {
  DataTable,
  EmptyState,
  SectionCard,
  StatCard,
  StatRow,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui'
import { EChart } from '@/components/ui/charts'
import type { MonthlyTrend, WorkshopRanking } from '@/types/product-output'
import {
  downloadProductOutputExport,
  fetchAnnualReview,
  submitAnnualReviewExport,
} from '@/actions/product-output'
import { fetchProductOutputExportJobState } from '@/lib/api/client/product-output'
import { formatError } from '@/lib/errors'
import { queryKeys } from '@/lib/query/keys'
import { saveBlob } from '@/lib/utils/download'
import type { TopProduct } from '@/types/product-output'

interface Props {
  year: number
}

export default function AnnualReviewTab({ year }: Props) {
  const { message } = useAppError()
  const { token } = theme.useToken()
  const [exporting, setExporting] = useState(false)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  const { data, isLoading: loading, error: queryError } = useQuery({
    queryKey: queryKeys.annualReview(year),
    queryFn: () => fetchAnnualReview(year),
  })

  const error = queryError?.message || null

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const jobId = await submitAnnualReviewExport(year)
      const deadline = Date.now() + 180_000
      while (mountedRef.current) {
        const state = await fetchProductOutputExportJobState(jobId)
        if (!mountedRef.current) return
        if (state.status === 'done') {
          const { blob, filename } = await downloadProductOutputExport(jobId)
          if (!mountedRef.current) return
          saveBlob(blob, filename)
          message.success('导出成功')
          return
        }
        if (state.status === 'failed') {
          throw new Error(state.error || '年度回顾导出失败')
        }
        if (Date.now() > deadline) {
          throw new Error('导出任务超时，请稍后重试')
        }
        await new Promise((resolve) => setTimeout(resolve, 1500))
      }
    } catch (err) {
      if (mountedRef.current) {
        message.error(formatError(err, '导出失败'))
      }
    } finally {
      if (mountedRef.current) {
        setExporting(false)
      }
    }
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spin size="large" />
      </div>
    )
  }

  if (error) {
    return <Alert title={error} type="error" showIcon />
  }

  if (!data) {
    return <EmptyState description="暂无数据" />
  }

  const { overview, monthly_trend, workshop_ranking, top_products } = data || {}
  const safeOverview = overview || { total_weight: 0, previous_year_weight: 0, weight_yoy: 0, total_batches: 0, previous_year_batches: 0, batch_yoy: 0, active_workshops: 0, active_products: 0 }
  const safeWorkshopRanking = workshop_ranking || []
  const safeTopProducts = top_products || []
  const hasTrend = (monthly_trend || []).length > 0

  /** 同比：箭头 + 百分比，颜色只表达语义（增长=success / 下降=error） */
  const renderYoy = (value: number) => (
    <span
      className={`ml-2 text-xs font-normal ${
        value >= 0 ? 'text-[var(--ant-color-success)]' : 'text-[var(--ant-color-error)]'
      }`}
    >
      {value >= 0 ? <ArrowUpOutlined /> : <ArrowDownOutlined />} {Math.abs(value)}%
    </span>
  )

  // 月度趋势图配置（两系列用线型区分：当年实线、去年虚线）
  const trendOption: EChartsOption = {
    tooltip: {
      trigger: 'axis',
      formatter: (params: unknown) => {
        const list = (Array.isArray(params) ? params : [params]) as Array<{
          name: string
          value: number
          marker: string
          seriesName: string
        }>
        if (list.length === 0) return ''
        let html = `<strong>${list[0].name}月</strong><br/>`
        list.forEach((p) => {
          html += `${p.marker} ${p.seriesName}: ${p.value.toLocaleString()} kg<br/>`
        })
        return html
      },
    },
    legend: {
      data: [`${year}年`, `${year - 1}年`],
      bottom: 0,
    },
    grid: { left: 60, right: 20, top: 20, bottom: 40 },
    xAxis: {
      type: 'category',
      data: (monthly_trend || []).map((m: MonthlyTrend) => `${m.month}月`),
    },
    yAxis: {
      type: 'value',
      name: 'kg',
    },
    series: [
      {
        name: `${year}年`,
        type: 'line',
        data: (monthly_trend || []).map((m: MonthlyTrend) => m.current_year_weight),
        smooth: true,
      },
      {
        name: `${year - 1}年`,
        type: 'line',
        data: (monthly_trend || []).map((m: MonthlyTrend) => m.previous_year_weight),
        smooth: true,
        lineStyle: { type: 'dashed' },
      },
    ],
  }

  // 车间排名图配置
  const rankingOption: EChartsOption = {
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params: unknown) => {
        const list = (Array.isArray(params) ? params : [params]) as Array<{ name: string; value: number }>
        const p = list[0]
        if (!p) return ''
        const item = (workshop_ranking || []).find((w: WorkshopRanking) => w.workshop === p.name)
        return `<strong>${p.name}</strong><br/>产量: ${p.value.toLocaleString()} kg<br/>批次: ${item?.batch_count || 0}`
      },
    },
    grid: { left: 100, right: 60, top: 10, bottom: 20 },
    xAxis: {
      type: 'value',
      name: 'kg',
    },
    yAxis: {
      type: 'category',
      data: (workshop_ranking || []).map((w: WorkshopRanking) => w.workshop).reverse(),
    },
    series: [
      {
        type: 'bar',
        data: (workshop_ranking || []).map((w: WorkshopRanking) => w.total_weight).reverse(),
        // 第二编码：直接标注数值，不依赖颜色
        label: {
          show: true,
          position: 'right',
          formatter: (params: { value?: unknown }) => `${Number(params.value).toLocaleString()} kg`,
        },
      },
    ],
  }

  // TOP产品饼图配置
  const pieOption: EChartsOption = {
    tooltip: {
      trigger: 'item',
      formatter: '{b}: {c} kg ({d}%)',
    },
    legend: {
      orient: 'vertical',
      right: 10,
      top: 'center',
      textStyle: { fontSize: 12 },
    },
    series: [
      {
        name: '产量分布',
        type: 'pie',
        radius: ['40%', '70%'],
        avoidLabelOverlap: true,
        itemStyle: {
          borderRadius: 6,
          borderColor: token.colorBgContainer,
          borderWidth: 2,
        },
        label: {
          show: true,
          formatter: '{b}\n{c} kg ({d}%)',
          fontSize: 11,
        },
        emphasis: {
          label: { show: true, fontSize: 14, fontWeight: 'bold' },
        },
        data: (top_products || []).map((p: TopProduct) => ({
          name: `${p.product_name}(${p.workshop})`,
          value: p.total_weight,
        })),
      },
    ],
  }

  // TOP产品表格列
  const topProductColumns: DataTableColumn<TopProduct>[] = [
    {
      title: '排名',
      dataIndex: 'rank',
      key: 'rank',
      width: 80,
      render: (rank: number) =>
        rank <= 3 ? (
          <StatusBadge tone="brand">{rank}</StatusBadge>
        ) : (
          <span className="tabular-nums">{rank}</span>
        ),
    },
    {
      title: '产品名称',
      dataIndex: 'product_name',
      key: 'product_name',
    },
    {
      title: '车间',
      dataIndex: 'workshop',
      key: 'workshop',
      width: 120,
    },
    {
      title: '总产量(kg)',
      dataIndex: 'total_weight',
      key: 'total_weight',
      sorter: (a: TopProduct, b: TopProduct) => a.total_weight - b.total_weight,
      render: (val: number) => val.toLocaleString(),
    },
    {
      title: '批次数',
      dataIndex: 'batch_count',
      key: 'batch_count',
      width: 100,
    },
    {
      title: '平均批次重量(kg)',
      dataIndex: 'avg_weight',
      key: 'avg_weight',
      width: 150,
      render: (val: number) => val.toFixed(1),
    },
  ]

  return (
    <div className="space-y-4">
      {/* 年度概览卡片 */}
      <StatRow columns={4}>
        <StatCard
          label="年度总产量"
          tone="brand"
          value={
            <>
              {safeOverview.total_weight.toLocaleString()}
              <span className="ml-1 text-sm text-[var(--text-tertiary)]">kg</span>
              {renderYoy(safeOverview.weight_yoy)}
            </>
          }
        />
        <StatCard
          label="年度总批次"
          tone="success"
          value={
            <>
              {safeOverview.total_batches}
              {renderYoy(safeOverview.batch_yoy)}
            </>
          }
        />
        <StatCard label="活跃车间" value={safeOverview.active_workshops} suffix="个" tone="warning" />
        <StatCard label="活跃产品" value={safeOverview.active_products} suffix="个" tone="brand" />
      </StatRow>

      {/* 月度趋势图 */}
      <SectionCard
        title="月度产量趋势"
        extra={
          <Button icon={<DownloadOutlined />} onClick={handleExport} loading={exporting} disabled={exporting}>
            导出Excel
          </Button>
        }
      >
        <EChart
          ariaLabel={`${year}年与${year - 1}年逐月产量趋势对比，当年实线、去年虚线`}
          option={trendOption}
          height={350}
          empty={!hasTrend}
          emptyText={`${year}年暂无月度产量数据`}
        />
      </SectionCard>

      {/* 车间排名图 */}
      {safeWorkshopRanking.length > 0 && (
        <SectionCard title="车间年度产量排名">
          <EChart
            ariaLabel={`${year}年各车间年度总产量排名，条形图并标注产量`}
            option={rankingOption}
            height={Math.max(280, safeWorkshopRanking.length * 42 + 60)}
          />
        </SectionCard>
      )}

      {/* TOP产品饼图 + 表格 */}
      {safeTopProducts.length > 0 && (
        <SectionCard title={`年度 TOP ${safeTopProducts.length} 产品产量分布`}>
          <Row gutter={24}>
            <Col xs={24} md={12}>
              <EChart
                ariaLabel={`${year}年产量前 ${safeTopProducts.length} 名产品的产量占比，环形图标注产量与百分比`}
                option={pieOption}
                height={380}
              />
            </Col>
            <Col xs={24} md={12}>
              <DataTable<TopProduct>
                tableId="production-annual-top-products"
                columns={topProductColumns}
                dataSource={safeTopProducts}
                rowKey="rank"
                pagination={false}
                showTools={false}
              />
            </Col>
          </Row>
        </SectionCard>
      )}

      {safeWorkshopRanking.length === 0 && safeTopProducts.length === 0 && (
        <EmptyState description={`${year}年暂无生产数据`} />
      )}
    </div>
  )
}