'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import {
  useMemo,
  useState } from 'react'
import {
  Button,
  Select,
  Tag,
} from 'antd'
import {
  DownloadOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import {
  DataTable,
  PageContainer,
  PageHeader,
  StatCard,
  StatRow,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui'
import {
  exportPurchaseOrdersExcel,
  fetchPurchaseOrders,
} from '@/lib/api/client/procurement'
import type {
  PurchaseOrderLineResponse,
  PurchaseRequestCategory,
} from '@/types/procurement'
import { PermissionGate } from '@/components/auth/PermissionGate'
import { PERM } from '@/lib/permissions/codes'
import {
  formatMoney,
  purchaseCategories,
  purchaseCategoryLabels,
} from './purchaseRequestConstants'

type PurchaseOrderClientProps = {
  initialLines: PurchaseOrderLineResponse[]
  initialTotal: number
  initialYear: number
  initialMonth: number
}

type CategoryFilter = PurchaseRequestCategory | 'all'

const DEFAULT_PAGE_SIZE = 20

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function PurchaseOrderClient({
  initialLines,
  initialTotal,
  initialYear,
  initialMonth,
}: PurchaseOrderClientProps) {
  const { message } = useAppError()
  const [category, setCategory] = useState<CategoryFilter>('all')
  const [year, setYear] = useState(initialYear)
  const [month, setMonth] = useState(initialMonth)
  const [records, setRecords] = useState(initialLines)
  const [total, setTotal] = useState(initialTotal)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)

  const selectedCategory =
    category === 'all' ? undefined : (category as PurchaseRequestCategory)
  const selectedCategoryLabel = selectedCategory
    ? purchaseCategoryLabels[selectedCategory]
    : '全部类别'

  const yearOptions = useMemo(() => {
    const currentYear = new Date().getFullYear()
    return Array.from({ length: 9 }, (_, index) => currentYear - 4 + index).map(
      (value) => ({ label: `${value}年`, value })
    )
  }, [])

  const totalAmount = useMemo(
    () =>
      records.reduce((sum, record) => sum + Number(record.total_amount ?? 0), 0),
    [records]
  )

  const loadRecords = async (nextPage = page) => {
    setLoading(true)
    try {
      const response = await fetchPurchaseOrders({
        category: selectedCategory,
        year,
        month,
        page: nextPage,
        page_size: DEFAULT_PAGE_SIZE,
      })
      setRecords(response.data ?? [])
      setTotal(Number(response.meta?.total ?? response.data?.length ?? 0))
      setPage(nextPage)
    } catch {
      message.error('采购订单汇总加载失败')
    } finally {
      setLoading(false)
    }
  }

  const handleSearch = () => {
    void loadRecords(1)
  }

  const handleExport = async () => {
    setExporting(true)
    try {
      const { blob, filename } = await exportPurchaseOrdersExcel({
        category: selectedCategory,
        year,
        month,
      })
      downloadBlob(blob, filename)
      message.success('Excel 已导出')
    } catch {
      message.error('Excel 导出失败')
    } finally {
      setExporting(false)
    }
  }

  const columns: DataTableColumn<PurchaseOrderLineResponse>[] = [
    {
      title: '申请日期',
      dataIndex: 'request_date',
      key: 'request_date',
      width: 120,
    },
    {
      title: '采购类别',
      dataIndex: 'category_label',
      key: 'category_label',
      width: 120,
      render: (value: string) => <Tag color="processing">{value}</Tag>,
    },
    {
      title: '申购部门',
      dataIndex: 'request_department',
      key: 'request_department',
      width: 150,
      ellipsis: true,
    },
    {
      title: '商品名称',
      dataIndex: 'product_name',
      key: 'product_name',
      width: 170,
      ellipsis: true,
    },
    {
      title: '规格',
      dataIndex: 'specification',
      key: 'specification',
      width: 130,
      ellipsis: true,
    },
    {
      title: '用途',
      dataIndex: 'purpose',
      key: 'purpose',
      width: 150,
      ellipsis: true,
    },
    {
      title: '材质',
      dataIndex: 'material',
      key: 'material',
      width: 110,
      ellipsis: true,
    },
    {
      title: '品牌',
      dataIndex: 'brand',
      key: 'brand',
      width: 110,
      ellipsis: true,
    },
    {
      title: '数量',
      dataIndex: 'quantity',
      key: 'quantity',
      width: 90,
    },
    {
      title: '单位',
      dataIndex: 'unit',
      key: 'unit',
      width: 80,
    },
    {
      title: '单价',
      dataIndex: 'unit_price',
      key: 'unit_price',
      width: 110,
      render: (value: string | number) => formatMoney(value),
    },
    {
      title: '金额',
      dataIndex: 'total_amount',
      key: 'total_amount',
      width: 110,
      render: (value: string | number) => formatMoney(value),
    },
    {
      title: '备注',
      dataIndex: 'remarks',
      key: 'remarks',
      width: 180,
      ellipsis: true,
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader
        title="采购订单月度汇总"
        breadcrumbs={[
          { label: '采购管理', href: '/procurement' },
          { label: '采购订单' },
        ]}
        badge={
          <StatusBadge tone="brand" hideDot>
            {selectedCategoryLabel} · {year}年{month}月
          </StatusBadge>
        }
        actions={
          <PermissionGate code={PERM.procurementPurchaseOrderExport}>
            <Button
              type="primary"
              icon={<DownloadOutlined />}
              loading={exporting}
              onClick={handleExport}
            >
              导出 Excel
            </Button>
          </PermissionGate>
        }
      />

      <StatRow columns={3}>
        <StatCard label="明细行数" value={total} tone="brand" />
        <StatCard label="当前页金额" value={formatMoney(totalAmount)} tone="default" />
        <StatCard label="统计周期" value={`${year}-${String(month).padStart(2, '0')}`} tone="default" />
      </StatRow>

      <DataTable<PurchaseOrderLineResponse>
        tableId="procurement-orders"
        columns={columns}
        dataSource={records}
        rowKey="item_id"
        loading={loading}
        columnFilterMode="manual"
        scroll={{ x: 1580 }}
        onRefresh={() => void loadRecords(page)}
        selectable
        extraFilters={
          <>
            <Select
              style={{ width: 160 }}
              value={category}
              options={[
                { label: '全部类别', value: 'all' },
                ...purchaseCategories.map((item) => ({
                  label: purchaseCategoryLabels[item],
                  value: item,
                })),
              ]}
              onChange={(value) => setCategory(value as CategoryFilter)}
            />
            <Select
              style={{ width: 108 }}
              value={year}
              options={yearOptions}
              onChange={setYear}
            />
            <Select
              style={{ width: 96 }}
              value={month}
              options={Array.from({ length: 12 }, (_, index) => ({
                label: `${index + 1}月`,
                value: index + 1,
              }))}
              onChange={setMonth}
            />
            <Button
              type="primary"
              icon={<SearchOutlined />}
              loading={loading}
              onClick={handleSearch}
            >
              查询
            </Button>
          </>
        }
        pagination={{
          current: page,
          pageSize: DEFAULT_PAGE_SIZE,
          total,
          showSizeChanger: false,
          onChange: (nextPage) => void loadRecords(nextPage),
        }}
        locale={{ emptyText: '暂无符合条件的采购申请明细' }}
      />
    </PageContainer>
  )
}
