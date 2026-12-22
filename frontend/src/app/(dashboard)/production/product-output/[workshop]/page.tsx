'use client'

import { useState } from 'react'
import {
  Card,
  Row,
  Col,
  Typography,
  Spin,
  Empty,
  Button,
  Modal,
  Form,
  Input,
  Select,
  DatePicker,
} from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useRouter, useParams } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import { getProductsByWorkshop, createWorkshopProduct, deleteProduct } from '@/actions/product'
import { getSummary, getBatchCount } from '@/actions/product-output'
import { unwrapResponse } from '@/lib/api/envelope'
import type { WorkshopProduct } from '@/types/workshop-product'
import dayjs from 'dayjs'

const { RangePicker } = DatePicker
const { Text } = Typography

const MONTHS = Array.from({ length: 12 }, (_, i) => ({
  label: `${i + 1}月`,
  value: i + 1,
}))

const YEARS = Array.from({ length: 5 }, (_, i) => ({
  label: `${dayjs().year() - 2 + i}年`,
  value: dayjs().year() - 2 + i,
}))

interface ProductSummary {
  daily: number
  monthly: number
  yearly: number
  dailyBatches: number
  monthlyBatches: number
  yearlyBatches: number
}

type ViewMode = 'day' | 'month' | 'year' | 'range'

export default function WorkshopProductsPage() {
  const router = useRouter()
  const params = useParams()
  const workshop = decodeURIComponent(params.workshop as string)
  const { message, modal } = useAppError()

  const queryClient = useQueryClient()
  const [viewMode, setViewMode] = useState<ViewMode>('month')
  const [selectedDate, setSelectedDate] = useState(dayjs())
  const [selectedMonth, setSelectedMonth] = useState(dayjs().month() + 1)
  const [selectedYear, setSelectedYear] = useState(dayjs().year())
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs | null, dayjs.Dayjs | null]>([dayjs().startOf('month'), dayjs()])
  const [modalVisible, setModalVisible] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [form] = Form.useForm()

  const { data: products = [], isLoading: loading } = useQuery({
    queryKey: ['workshop-products', workshop],
    queryFn: async () => {
      const response = await getProductsByWorkshop(workshop) as { code: number; data: unknown }
      if (response.code === 200) {
        return (response.data || []) as WorkshopProduct[]
      }
      return []
    },
  })

  const { data: summaries = {} } = useQuery({
    queryKey: ['product-summaries', workshop, products.map(p => p.id), viewMode, selectedDate?.format('YYYY-MM-DD'), selectedMonth, selectedYear, dateRange?.[0]?.format('YYYY-MM-DD'), dateRange?.[1]?.format('YYYY-MM-DD')],
    queryFn: async () => {
      if (products.length === 0) return {}
      const newSummaries: Record<string, ProductSummary> = {}

      const promises = products.map(async (product) => {
        let dailyRes, monthlyRes, yearlyRes
        let dailyBatchRes, monthlyBatchRes, yearlyBatchRes

        if (viewMode === 'day') {
          const targetDate = selectedDate.format('YYYY-MM-DD')
          const monthStr = selectedDate.format('YYYY-MM')
          const year = selectedDate.year()
          ;[dailyRes, monthlyRes, yearlyRes] = await Promise.all([
            getSummary({ target_date: targetDate, product_id: product.id }),
            getSummary({ month: monthStr, product_id: product.id }),
            getSummary({ year, product_id: product.id }),
          ])
          ;[dailyBatchRes, monthlyBatchRes, yearlyBatchRes] = await Promise.all([
            getBatchCount({ target_date: targetDate, product_id: product.id }),
            getBatchCount({ month: monthStr, product_id: product.id }),
            getBatchCount({ year, product_id: product.id }),
          ])
        } else if (viewMode === 'month') {
          const monthStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`
          const year = selectedYear
          monthlyRes = await getSummary({ month: monthStr, product_id: product.id })
          yearlyRes = await getSummary({ year, product_id: product.id })
          monthlyBatchRes = await getBatchCount({ month: monthStr, product_id: product.id })
          yearlyBatchRes = await getBatchCount({ year, product_id: product.id })
        } else if (viewMode === 'year') {
          yearlyRes = await getSummary({ year: selectedYear, product_id: product.id })
          yearlyBatchRes = await getBatchCount({ year: selectedYear, product_id: product.id })
        } else if (viewMode === 'range' && dateRange[0] && dateRange[1]) {
          const startDate = dateRange[0].format('YYYY-MM-DD')
          const endDate = dateRange[1].format('YYYY-MM-DD')
          monthlyRes = await getSummary({ start_date: startDate, end_date: endDate, product_id: product.id })
          monthlyBatchRes = await getBatchCount({ start_date: startDate, end_date: endDate, product_id: product.id })
        }

        type BatchCountItem = { product_id: string; batch_count: number }
        type BatchCountPayload = BatchCountItem[] | { batch_counts?: BatchCountItem[] } | null
        const extractBatchCount = (res: {
          code: number
          data?: BatchCountPayload
        }) => {
          const data = unwrapResponse<BatchCountPayload>(res)
          const list = Array.isArray(data) ? data : (data?.batch_counts ?? [])
          const item = list.find((d) => String(d.product_id) === String(product.id))
          return item?.batch_count || 0
        }

        newSummaries[product.id] = {
          daily: dailyRes ? unwrapResponse<{ grand_total?: number } | null>(dailyRes)?.grand_total || 0 : 0,
          monthly: monthlyRes ? unwrapResponse<{ grand_total?: number } | null>(monthlyRes)?.grand_total || 0 : 0,
          yearly: yearlyRes ? unwrapResponse<{ grand_total?: number } | null>(yearlyRes)?.grand_total || 0 : 0,
          dailyBatches: dailyBatchRes ? extractBatchCount(dailyBatchRes) : 0,
          monthlyBatches: monthlyBatchRes ? extractBatchCount(monthlyBatchRes) : 0,
          yearlyBatches: yearlyBatchRes ? extractBatchCount(yearlyBatchRes) : 0,
        }
      })

      await Promise.all(promises)
      return newSummaries
    },
    enabled: products.length > 0,
  })

  const handleAddProduct = async () => {
    try {
      const values = await form.validateFields()
      setSubmitting(true)
      const response = await createWorkshopProduct({
        workshop,
        name: values.name,
        description: values.description,
      })
      if (response.code === 200) {
        message.success('产品创建成功')
        setModalVisible(false)
        form.resetFields()
        queryClient.invalidateQueries({ queryKey: ['workshop-products'] })
      } else {
        message.error((response.message as string) || '创建失败')
      }
    } catch (err) {
      // 表单校验失败时 antd 已在字段下方提示，不能再报「创建失败」
      const isFieldError = !!err && typeof err === 'object' && 'errorFields' in err
      if (!isFieldError) message.error('创建失败')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeleteProduct = (product: WorkshopProduct) => {
    modal.confirm({
      title: '确认删除',
      content: `确定要删除产品"${product.name}"吗？`,
      onOk: async () => {
        try {
          const response = await deleteProduct(product.id) as { code: number; message: string }
          if (response.code === 200) {
            message.success('删除成功')
            queryClient.invalidateQueries({ queryKey: ['workshop-products'] })
          } else {
            message.error((response.message as string) || '删除失败')
          }
        } catch {
          message.error('删除失败')
        }
      },
    })
  }

  const handleProductClick = (product: WorkshopProduct) => {
    router.push(`/production/product-output/${encodeURIComponent(workshop)}/${product.id}`)
  }

  const renderDateSelector = () => {
    if (viewMode === 'day') {
      return (
        <DatePicker
          value={selectedDate}
          onChange={(date) => date && setSelectedDate(date)}
          style={{ width: 150 }}
        />
      )
    } else if (viewMode === 'month') {
      return (
        <div className="flex items-center gap-2">
          <Select
            value={selectedYear}
            onChange={setSelectedYear}
            options={YEARS}
            style={{ width: 100 }}
          />
          <Select
            value={selectedMonth}
            onChange={setSelectedMonth}
            options={MONTHS}
            style={{ width: 100 }}
          />
        </div>
      )
    } else if (viewMode === 'year') {
      return (
        <Select
          value={selectedYear}
          onChange={setSelectedYear}
          options={YEARS}
          style={{ width: 120 }}
        />
      )
    } else {
      return (
        <RangePicker
          value={dateRange}
          onChange={(dates) => setDateRange(dates as [dayjs.Dayjs | null, dayjs.Dayjs | null])}
          style={{ width: 250 }}
        />
      )
    }
  }

  /** 单个时间维度的产量/批次：数值走主文本色，单位与批次走次要色，不再用装饰性分类色 */
  const renderMetric = (label: string, weight: number, batches: number, span: number) => (
    <Col span={span} className="text-center">
      <div className="text-xs text-[var(--text-tertiary)]">{label}</div>
      <div className="text-base font-semibold text-[var(--text-primary)]">
        {weight} <span className="text-xs font-normal text-[var(--text-tertiary)]">kg</span>
      </div>
      <div className="text-xs text-[var(--text-tertiary)]">{batches} 批</div>
    </Col>
  )

  const renderStats = (s: ProductSummary) => {
    if (viewMode === 'range') {
      const startLabel = dateRange[0] ? dateRange[0].format('MM-DD') : ''
      const endLabel = dateRange[1] ? dateRange[1].format('MM-DD') : ''
      return (
        <Row gutter={8}>
          {renderMetric(`${startLabel} ~ ${endLabel}`, s.monthly, s.monthlyBatches, 24)}
        </Row>
      )
    }
    if (viewMode === 'day') {
      return (
        <Row gutter={8}>
          {renderMetric('今日', s.daily, s.dailyBatches, 8)}
          {renderMetric('本月', s.monthly, s.monthlyBatches, 8)}
          {renderMetric('本年', s.yearly, s.yearlyBatches, 8)}
        </Row>
      )
    } else if (viewMode === 'month') {
      return (
        <Row gutter={8}>
          {renderMetric(`${selectedMonth}月`, s.monthly, s.monthlyBatches, 12)}
          {renderMetric('本年', s.yearly, s.yearlyBatches, 12)}
        </Row>
      )
    } else {
      return (
        <Row gutter={8}>
          {renderMetric(`${selectedYear}年`, s.yearly, s.yearlyBatches, 24)}
        </Row>
      )
    }
  }

  return (
    <PageContainer variant="detail">
      <PageHeader
        title={`${workshop} - 产品列表`}
        subtitle="选择产品查看产量记录"
        breadcrumbs={[
          { label: '产品管理', href: '/production/product-output' },
          { label: workshop },
        ]}
        actions={
          <>
            <Select
              value={viewMode}
              onChange={setViewMode}
              options={[
                { label: '按日', value: 'day' },
                { label: '按月', value: 'month' },
                { label: '按年', value: 'year' },
                { label: '自定义', value: 'range' },
              ]}
              style={{ width: 100 }}
            />
            {renderDateSelector()}
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalVisible(true)}>
              新增产品
            </Button>
          </>
        }
      />

      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <Spin size="large" />
        </div>
      ) : products.length === 0 ? (
        <Empty description="暂无产品，请点击新增产品" />
      ) : (
        <Row gutter={[16, 16]}>
          {products.map((product) => {
            const s = summaries[product.id] || { daily: 0, monthly: 0, yearly: 0, dailyBatches: 0, monthlyBatches: 0, yearlyBatches: 0 }
            return (
              <Col key={product.id} xs={24} sm={12} md={8} lg={6}>
                <Card
                  hoverable
                  onClick={() => handleProductClick(product)}
                  className="h-full"
                  actions={[
                    <Button
                      key="delete"
                      type="link"
                      danger
                      onClick={(e) => {
                        e.stopPropagation()
                        handleDeleteProduct(product)
                      }}
                    >
                      删除
                    </Button>,
                  ]}
                >
                  <Card.Meta
                    title={
                      <Text strong className="text-[length:var(--fs-title)]">
                        {product.name}
                      </Text>
                    }
                    description={product.description || '暂无描述'}
                  />
                  <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
                    {renderStats(s)}
                  </div>
                </Card>
              </Col>
            )
          })}
        </Row>
      )}

      <Modal
        title="新增产品"
        open={modalVisible}
        onOk={handleAddProduct}
        onCancel={() => {
          setModalVisible(false)
          form.resetFields()
        }}
        confirmLoading={submitting}
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="name"
            label="产品名称"
            rules={[{ required: true, message: '请输入产品名称' }]}
          >
            <Input placeholder="例如：7-ACP" />
          </Form.Item>
          <Form.Item name="description" label="产品描述">
            <Input.TextArea rows={3} placeholder="可选" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  )
}