'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, DatePicker, Input, Modal, Space } from 'antd'
import type { TableProps } from 'antd'
import { CheckCircleOutlined, SearchOutlined, UndoOutlined } from '@ant-design/icons'
import { useParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { PageContainer, PageHeader } from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import {
  getProductOutputs,
  deleteProductOutput,
  batchDeleteProductOutputs,
  getSummary,
  importFromBitable,
  fetchUndoImport,
  submitProductOutputExport,
  downloadProductOutputExport,
} from '@/actions/product-output'
import { getProduct } from '@/actions/product'
import { unwrapPaginated, unwrapResponse } from '@/lib/api/envelope'
import { usePollingJob } from '@/hooks/usePollingJob'
import { useListRefresh } from '@/hooks/useListRefresh'
import { queryKeys } from '@/lib/query/keys'
import {
  fetchImportFromBitableJobState,
  fetchProductOutputExportJobState,
} from '@/lib/api/client/product-output'
import type { components } from '@/types/generated/schema'
import type { ProductOutput, ProductOutputQueryParams } from '@/types/product-output'
import type { Product } from '@/types/product'
import {
  ProductOutputImportModal,
  ProductOutputKpiCards,
  ProductOutputRecordModal,
  ProductOutputTable,
  ProductOutputToolbar,
} from '@/components/production'
import dayjs from 'dayjs'

const { RangePicker } = DatePicker

type S = components['schemas']

function downloadBlob(blob: Blob, filename: string): void {
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.URL.revokeObjectURL(url)
}

export default function ProductOutputRecordsPage() {
  const params = useParams()
  const workshop = decodeURIComponent(params.workshop as string)
  const productId = params.productId as string
  const { message } = useAppError()

  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [searchText, setSearchText] = useState('')
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs | null, dayjs.Dayjs | null] | null>(null)
  // 排序初值与列头箭头一致（B5 · D8）：首屏请求即 production_date desc
  const [sortInfo, setSortInfo] = useState<{ field: string; order: 'asc' | 'desc' } | null>(
    { field: 'production_date', order: 'desc' },
  )

  const [modalVisible, setModalVisible] = useState(false)
  const [editingRecord, setEditingRecord] = useState<ProductOutput | null>(null)
  const [importModalVisible, setImportModalVisible] = useState(false)
  const [lastBatchId, setLastBatchId] = useState<string | null>(null)
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([])

  // 飞书多维表格导入弹窗为历史死代码（无入口可打开），按 D11 保留原样，B7 登记删除建议
  const [bitableModalVisible, setBitableModalVisible] = useState(false)
  const [bitableUrl, setBitableUrl] = useState('')

  // 导出 / 飞书导入改为异步任务（轮询状态）
  const [exportJobId, setExportJobId] = useState<string | null>(null)
  const [exportStartedAt, setExportStartedAt] = useState<number | null>(null)
  const [importJobId, setImportJobId] = useState<string | null>(null)
  const [importStartedAt, setImportStartedAt] = useState<number | null>(null)
  const downloadAttemptedRef = useRef(false)

  const { data: product = null } = useQuery({
    queryKey: ['product', productId],
    queryFn: async () => {
      try {
        return unwrapResponse<Product>(await getProduct(productId))
      } catch {
        message.error('加载产品信息失败')
        return null
      }
    },
  })

  const { data: recordsData, isLoading: loading } = useQuery({
    queryKey: ['product-outputs', { page, pageSize, productId, sortInfo, searchText, dateRange: dateRange ? [dateRange[0]?.toISOString(), dateRange[1]?.toISOString()] : null }],
    queryFn: async () => {
      const params: ProductOutputQueryParams = {
        page,
        page_size: pageSize,
        product_id: productId,
      }
      if (sortInfo) {
        params.sort_by = sortInfo.field
        params.sort_order = sortInfo.order
      }
      if (searchText) params.batch_no = searchText
      if (dateRange?.[0]) params.start_date = dateRange[0].format('YYYY-MM-DD')
      if (dateRange?.[1]) params.end_date = dateRange[1].format('YYYY-MM-DD')

      return unwrapPaginated<ProductOutput>(await getProductOutputs(params))
    },
  })

  const records = recordsData?.items ?? []
  const total = recordsData?.total || 0

  const { data: summary = { daily: 0, monthly: 0, yearly: 0 } } = useQuery({
    queryKey: ['product-output-summary', productId],
    queryFn: async () => {
      try {
        const today = dayjs().format('YYYY-MM-DD')
        const month = dayjs().format('YYYY-MM')
        const year = dayjs().year()

        const [dailyRes, monthlyRes, yearlyRes] = await Promise.all([
          getSummary({ target_date: today, product_id: productId }),
          getSummary({ month, product_id: productId }),
          getSummary({ year, product_id: productId }),
        ])

        const totalOf = (res: Awaited<ReturnType<typeof getSummary>>) =>
          unwrapResponse<S['SummaryResponse'] | null>(res)?.grand_total || 0

        return {
          daily: totalOf(dailyRes),
          monthly: totalOf(monthlyRes),
          yearly: totalOf(yearlyRes),
        }
      } catch {
        return { daily: 0, monthly: 0, yearly: 0 }
      }
    },
  })

  const refresh = useListRefresh()
  const refreshList = useCallback(() => {
    void refresh([queryKeys.productOutputs(), queryKeys.productOutputSummary()])
  }, [refresh])

  const exportJob = usePollingJob<Record<string, unknown>>({
    jobId: exportJobId,
    startedAt: exportStartedAt,
    queryKey: queryKeys.productOutputExportJob(exportJobId),
    fetchJob: fetchProductOutputExportJobState,
  })

  const importJob = usePollingJob<S['ImportResponse']>({
    jobId: importJobId,
    startedAt: importStartedAt,
    queryKey: queryKeys.productOutputImportJob(importJobId),
    fetchJob: fetchImportFromBitableJobState,
  })

  useEffect(() => {
    if (!exportJobId) return
    const finish = () => {
      setExportJobId(null)
      setExportStartedAt(null)
    }
    if (exportJob.phase === 'done') {
      if (downloadAttemptedRef.current) return
      downloadAttemptedRef.current = true
      const jobId = exportJobId
      finish()
      void (async () => {
        try {
          const { blob, filename } = await downloadProductOutputExport(jobId)
          downloadBlob(blob, filename)
          message.success('导出成功')
        } catch (err) {
          message.error(formatError(err, '导出失败'))
        }
      })()
    } else if (exportJob.phase === 'failed') {
      finish()
      message.error(exportJob.errorMessage || '导出失败')
    } else if (exportJob.phase === 'timeout') {
      finish()
      message.warning('导出任务执行超时，请稍后重试')
    } else if (exportJob.phase === 'unavailable') {
      finish()
      message.warning('查不到导出任务状态（服务可能已重启），请重试')
    }
  }, [exportJobId, exportJob.phase, exportJob.errorMessage, message])

  useEffect(() => {
    if (!importJobId) return
    const finish = () => {
      setImportJobId(null)
      setImportStartedAt(null)
    }
    const closeBitableModal = () => {
      setBitableModalVisible(false)
      setBitableUrl('')
    }
    if (importJob.phase === 'done') {
      finish()
      const result = importJob.result
      message.success(
        result ? `导入完成：新增 ${result.imported} 条，跳过 ${result.skipped} 条` : '从飞书导入成功',
      )
      closeBitableModal()
      refreshList()
    } else if (importJob.phase === 'failed') {
      finish()
      message.error(importJob.errorMessage || '从飞书导入失败')
    } else if (importJob.phase === 'timeout') {
      finish()
      message.warning('导入任务执行超时，请稍后重试')
    } else if (importJob.phase === 'unavailable') {
      finish()
      message.warning('查不到导入任务状态（服务可能已重启），请重试')
    }
  }, [importJobId, importJob.phase, importJob.result, importJob.errorMessage, message, refreshList])

  const handleSearch = () => {
    setPage(1)
    void refresh([queryKeys.productOutputs()])
  }

  const handleAdd = () => {
    setEditingRecord(null)
    setModalVisible(true)
  }

  const handleEdit = (record: ProductOutput) => {
    setEditingRecord(record)
    setModalVisible(true)
  }

  const handleDelete = (id: string) => {
    Modal.confirm({
      title: '确认删除',
      content: '确定要删除这条记录吗？',
      onOk: async () => {
        try {
          const response = await deleteProductOutput(id)
          if (response.code === 200) {
            message.success('删除成功')
            refreshList()
          } else {
            message.error(formatError({ message: response.message }, '删除失败'))
          }
        } catch (err) {
          message.error(formatError(err, '删除失败'))
        }
      },
    })
  }

  const handleUndoImport = async () => {
    if (!lastBatchId) {
      message.warning('没有可撤销的导入记录')
      return
    }
    Modal.confirm({
      title: '确认撤销',
      content: `确定要撤销批次 ${lastBatchId} 的导入记录吗？`,
      okText: '撤销',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        try {
          const response = await fetchUndoImport(lastBatchId)
          if (response.code === 200) {
            message.success(response.message || '撤销成功')
            setLastBatchId(null)
            refreshList()
          } else {
            message.error(formatError({ message: response.message }, '撤销失败'))
          }
        } catch (err) {
          message.error(formatError(err, '撤销失败'))
        }
      },
    })
  }

  const handleBatchDelete = async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('请选择要删除的记录')
      return
    }
    Modal.confirm({
      title: '确认删除',
      content: `确定要删除选中的 ${selectedRowKeys.length} 条记录吗？`,
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        try {
          const response = await batchDeleteProductOutputs(selectedRowKeys.map(String))
          if (response.code === 200) {
            message.success(response.message || '批量删除成功')
            setSelectedRowKeys([])
            refreshList()
          } else {
            message.error(formatError({ message: response.message }, '批量删除失败'))
          }
        } catch (err) {
          message.error(formatError(err, '批量删除失败'))
        }
      },
    })
  }

  const handleExport = async () => {
    const payload: S['ProductOutputExportRequest'] = { product_id: productId }
    if (searchText) payload.batch_no = searchText
    if (dateRange?.[0]) payload.start_date = dateRange[0].format('YYYY-MM-DD')
    if (dateRange?.[1]) payload.end_date = dateRange[1].format('YYYY-MM-DD')
    try {
      downloadAttemptedRef.current = false
      const jobId = await submitProductOutputExport(payload)
      setExportStartedAt(Date.now())
      setExportJobId(jobId)
      message.info('已提交导出任务，完成后会自动下载')
    } catch (err) {
      message.error(formatError(err, '导出失败'))
    }
  }

  const handleTableChange: NonNullable<TableProps<ProductOutput>['onChange']> = (
    _pagination,
    _filters,
    sorter,
    extra,
  ) => {
    // 仅排序变化才更新排序并回第一页；翻页由 onPageChange 处理，避免被这里重置回第 1 页
    if (extra.action !== 'sort') return
    const s = Array.isArray(sorter) ? sorter[0] : sorter
    if (s && s.order) {
      const fieldMap: Record<string, string> = {
        batch_no: 'batch_no',
        production_date: 'production_date',
        end_date: 'end_date',
        weight: 'weight',
      }
      const field = fieldMap[String(s.field)]
      if (field) {
        setSortInfo({ field, order: s.order === 'ascend' ? 'asc' : 'desc' })
        setPage(1)
      }
    } else {
      setSortInfo(null)
      setPage(1)
    }
  }

  const handleImportFromBitable = async () => {
    let appToken = ''
    let tableId = ''

    try {
      const url = new URL(bitableUrl)
      const pathParts = url.pathname.split('/')
      const baseIndex = pathParts.indexOf('base')
      if (baseIndex >= 0 && pathParts[baseIndex + 1]) {
        appToken = pathParts[baseIndex + 1]
      }
      const tableParam = url.searchParams.get('table')
      if (tableParam) {
        tableId = tableParam
      }
      if (!appToken || !tableId) {
        const parts = bitableUrl.trim().split(/[\s,]+/)
        if (parts.length >= 2) {
          appToken = parts[0]
          tableId = parts[1]
        }
      }
    } catch {
      const parts = bitableUrl.trim().split(/[\s,]+/)
      if (parts.length >= 2) {
        appToken = parts[0]
        tableId = parts[1]
      }
    }

    if (!appToken) {
      message.error('请输入有效的飞书多维表格链接或 app_token')
      return
    }

    try {
      const jobId = await importFromBitable(appToken, tableId)
      setImportStartedAt(Date.now())
      setImportJobId(jobId)
    } catch (err) {
      message.error(formatError(err, '从飞书导入失败'))
    }
  }

  return (
    <PageContainer variant="list">
      <PageHeader
        title={`${product?.name ?? ''} - 产量记录`}
        subtitle={workshop}
        breadcrumbs={[
          { label: '产品管理', href: '/production/product-output' },
          { label: workshop, href: `/production/product-output/${encodeURIComponent(workshop)}` },
          { label: product?.name ?? '' },
        ]}
      />

      <ProductOutputKpiCards daily={summary.daily} monthly={summary.monthly} yearly={summary.yearly} />

      {lastBatchId && (
        <Alert
          type="success"
          closable
          onClose={() => setLastBatchId(null)}
          message={
            <div className="flex items-center justify-between">
              <div>
                <CheckCircleOutlined className="mr-2 text-[var(--ant-color-success)]" />
                <span className="font-medium">导入成功</span>
                <span className="ml-4 text-[var(--text-secondary)]">批次 ID: {lastBatchId}</span>
              </div>
              <Space>
                <Button size="small" danger icon={<UndoOutlined />} onClick={handleUndoImport}>
                  撤销本次导入
                </Button>
                <Button size="small" type="text" onClick={() => setLastBatchId(null)}>
                  关闭
                </Button>
              </Space>
            </div>
          }
        />
      )}

      <ProductOutputTable
        records={records}
        loading={loading}
        selectedRowKeys={selectedRowKeys}
        onSelectedRowKeysChange={setSelectedRowKeys}
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={(nextPage, nextPageSize) => {
          setPage(nextPage)
          setPageSize(nextPageSize)
        }}
        onChange={handleTableChange}
        onEdit={handleEdit}
        onDelete={handleDelete}
        search={{
          value: searchText,
          onChange: setSearchText,
          onSearch: handleSearch,
          placeholder: '搜索批号',
        }}
        extraFilters={
          <Space wrap>
            <RangePicker
              value={dateRange}
              onChange={(dates) =>
                setDateRange(dates as [dayjs.Dayjs | null, dayjs.Dayjs | null] | null)
              }
            />
            <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>
              查询
            </Button>
          </Space>
        }
        toolbarExtra={
          <ProductOutputToolbar
            onAdd={handleAdd}
            onOpenImport={() => setImportModalVisible(true)}
            onExport={handleExport}
            onUndoImport={handleUndoImport}
            undoImportDisabled={!lastBatchId}
            productId={productId}
            onSynced={refreshList}
            selectedCount={selectedRowKeys.length}
            onBatchDelete={handleBatchDelete}
          />
        }
      />

      <ProductOutputRecordModal
        open={modalVisible}
        editingRecord={editingRecord}
        productId={productId}
        workshop={workshop}
        productName={product?.name || ''}
        onCancel={() => setModalVisible(false)}
        onSuccess={() => {
          setModalVisible(false)
          refreshList()
        }}
      />

      <ProductOutputImportModal
        open={importModalVisible}
        workshop={workshop}
        productName={product?.name || ''}
        onCancel={() => setImportModalVisible(false)}
        onImported={(batchId) => setLastBatchId(batchId || null)}
        onSuccess={refreshList}
      />

      {/* 从飞书导入弹窗（历史死代码，D11 保留） */}
      <Modal
        title="从飞书多维表格导入"
        open={bitableModalVisible}
        onCancel={() => {
          setBitableModalVisible(false)
          setBitableUrl('')
        }}
        onOk={async () => {
          await handleImportFromBitable()
        }}
        confirmLoading={importJobId !== null}
        okText="导入"
        cancelText="取消"
      >
        <div className="space-y-4">
          <div className="rounded bg-[var(--brand-tint)] p-4">
            <span className="font-semibold">使用说明：</span>
            <ul className="mt-2 list-inside list-disc text-sm text-[var(--text-secondary)]">
              <li>打开飞书多维表格，复制浏览器地址栏的链接</li>
              <li>链接格式：https://xxx.feishu.cn/base/xxxxx?table=yyyyy</li>
              <li>也可以直接输入 app_token 和 table_id，用空格或逗号分隔</li>
            </ul>
          </div>
          <Input
            placeholder="请粘贴飞书多维表格链接，或输入 app_token 和 table_id"
            value={bitableUrl}
            onChange={(e) => setBitableUrl(e.target.value)}
            allowClear
          />
        </div>
      </Modal>
    </PageContainer>
  )
}