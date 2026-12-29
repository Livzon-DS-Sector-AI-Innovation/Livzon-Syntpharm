'use client'

import { useState } from 'react'
import { Button, DatePicker, Input, Select, Space, Table, Tabs } from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import { DownloadOutlined, UploadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import type { Dayjs } from 'dayjs'
import { batchConfirmMonitoringRecordsAction, voidMonitoringRecordAction } from '@/actions/environment'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { PageContainer, PageHeader, StatusBadge } from '@/components/ui'
import { useListRefresh } from '@/hooks/useListRefresh'
import { usePermission } from '@/hooks/usePermission'
import {
  fetchMonitoringFilterMeta,
  fetchMonitoringRecords,
  getMonitoringExportUrl,
} from '@/lib/api/client/environment'
import { PERM } from '@/lib/permissions/codes'
import { queryKeys } from '@/lib/query/keys'
import type { EnvMonitoringRecordItem } from '@/types/environment'
import BatchPdfUploadModal from './BatchPdfUploadModal'
import { RECORD_STATUS_META, VALUE_TYPE_LABEL, formatMissingFields } from './constants'
import NmhcSummaryTab from './NmhcSummaryTab'
import PdfReportReviewDrawer from './PdfReportReviewDrawer'
import VoidRecordModal from './VoidRecordModal'

const { RangePicker } = DatePicker

export default function GasLedgerClient() {
  const { message } = useAppError()
  const { can } = usePermission()
  const refresh = useListRefresh()

  const canUpload = can(PERM.envGasUpload)
  const canReview = can(PERM.envGasReview)
  const canVoid = can(PERM.envGasVoid)
  const canExport = can(PERM.envGasExport)

  const [activeTab, setActiveTab] = useState<'ledger' | 'pending' | 'nmhc'>('ledger')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [outletName, setOutletName] = useState<string | undefined>()
  const [itemName, setItemName] = useState<string | undefined>()
  const [year, setYear] = useState<number | undefined>()
  const [statusFilter, setStatusFilter] = useState<string | undefined>()
  const [keyword, setKeyword] = useState('')
  const [dateRange, setDateRange] = useState<[Dayjs | null, Dayjs | null] | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  const [uploadOpen, setUploadOpen] = useState(false)
  const [reviewRecord, setReviewRecord] = useState<EnvMonitoringRecordItem | null>(null)
  const [voidTarget, setVoidTarget] = useState<EnvMonitoringRecordItem | null>(null)
  const [batchConfirming, setBatchConfirming] = useState(false)

  const queryParams = {
    status: activeTab === 'pending' ? 'pending_review' : statusFilter,
    outlet_name: outletName,
    item_name: itemName,
    year,
    start_date: dateRange?.[0]?.format('YYYY-MM-DD'),
    end_date: dateRange?.[1]?.format('YYYY-MM-DD'),
    keyword: keyword.trim() || undefined,
    page,
    page_size: pageSize,
  }

  const listQuery = useQuery({
    queryKey: queryKeys.envGasRecords(activeTab, queryParams),
    queryFn: () => fetchMonitoringRecords('gas', queryParams),
    enabled: activeTab !== 'nmhc',
  })

  const metaQuery = useQuery({
    queryKey: queryKeys.envGasFilterMeta,
    queryFn: () => fetchMonitoringFilterMeta('gas'),
  })

  const invalidateAll = async () => {
    await refresh([
      queryKeys.envGasRecords(),
      queryKeys.envGasFilterMeta,
      queryKeys.envNmhcSummary(),
      queryKeys.envOverview,
      queryKeys.envMonitoringPlan(),
    ])
  }

  const handleBatchConfirm = async () => {
    if (selectedIds.length === 0) return
    setBatchConfirming(true)
    try {
      const res = (await batchConfirmMonitoringRecordsAction('gas', selectedIds)) as {
        data?: { confirmed_ids?: string[]; skipped_items?: { id: string; reason: string }[] }
      }
      const okCount = res?.data?.confirmed_ids?.length ?? 0
      const skipCount = res?.data?.skipped_items?.length ?? 0
      if (skipCount > 0) {
        message.warning(`已入账 ${okCount} 条，跳过 ${skipCount} 条（存在缺失项或重复记录）`)
      } else {
        message.success(`已确认入账 ${okCount} 条`)
      }
      setSelectedIds([])
      await invalidateAll()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '批量入账失败')
    } finally {
      setBatchConfirming(false)
    }
  }

  const handleVoid = async (reason: string) => {
    if (!voidTarget) return
    await voidMonitoringRecordAction('gas', voidTarget.id, reason)
    message.success('记录已作废')
    setVoidTarget(null)
    await invalidateAll()
  }

  const renderTable = (isPendingTab: boolean) => {
    if (listQuery.isError) {
      return <DataUnavailable error={listQuery.error} onRetry={() => listQuery.refetch()} />
    }
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Space wrap>
            <Input.Search
              allowClear
              className="w-52"
              placeholder="搜索排口/项目/报告编号"
              onSearch={(v) => {
                setKeyword(v)
                setPage(1)
              }}
            />
            <Select
              allowClear
              className="w-40"
              placeholder="排放口"
              value={outletName}
              onChange={(v) => {
                setOutletName(v)
                setPage(1)
              }}
              options={(metaQuery.data?.outlets ?? []).map((o) => ({ label: o, value: o }))}
            />
            <Select
              allowClear
              className="w-36"
              placeholder="检测项目"
              value={itemName}
              onChange={(v) => {
                setItemName(v)
                setPage(1)
              }}
              options={(metaQuery.data?.items ?? []).map((i) => ({ label: i, value: i }))}
            />
            <Select
              allowClear
              className="w-28"
              placeholder="年度"
              value={year}
              onChange={(v) => {
                setYear(v)
                setPage(1)
              }}
              options={(metaQuery.data?.years ?? []).map((y) => ({ label: `${y}年`, value: y }))}
            />
            {!isPendingTab && (
              <Select
                allowClear
                className="w-28"
                placeholder="状态"
                value={statusFilter}
                onChange={(v) => {
                  setStatusFilter(v)
                  setPage(1)
                }}
                options={[
                  { label: '已入账', value: 'confirmed' },
                  { label: '待核对', value: 'pending_review' },
                  { label: '已作废', value: 'voided' },
                ]}
              />
            )}
            <RangePicker
              value={dateRange}
              onChange={(val) => {
                setDateRange(val as [Dayjs | null, Dayjs | null] | null)
                setPage(1)
              }}
            />
          </Space>
          {isPendingTab && canReview && selectedIds.length > 0 && (
            <Button type="primary" loading={batchConfirming} onClick={handleBatchConfirm}>
              批量确认入账（{selectedIds.length}）
            </Button>
          )}
        </div>

        <Table<EnvMonitoringRecordItem>
          rowKey="id"
          size="middle"
          loading={listQuery.isLoading}
          dataSource={listQuery.data?.items ?? []}
          scroll={{ x: 1150 }}
          rowSelection={
            isPendingTab && canReview
              ? {
                  selectedRowKeys: selectedIds,
                  onChange: (keys) => setSelectedIds(keys.map(String)),
                }
              : undefined
          }
          pagination={{
            current: page,
            pageSize,
            total: listQuery.data?.total ?? 0,
            showSizeChanger: true,
            showTotal: (t) => `共 ${t} 条`,
            onChange: (p, ps) => {
              setPage(p)
              setPageSize(ps)
            },
          }}
          columns={[
            { title: '排放口', dataIndex: 'standard_outlet_name', width: 170 },
            { title: '检测日期', dataIndex: 'test_date', width: 110, render: (v) => v || '待补充' },
            { title: '报告编号', dataIndex: 'report_no', width: 140, render: (v) => v || '-' },
            { title: '检测项目', dataIndex: 'standard_item_name', width: 140 },
            {
              title: '检测数值',
              dataIndex: 'raw_value',
              width: 140,
              render: (_v, row) => (
                <Space size={4}>
                  <span>{row.raw_value ?? '待补充'}</span>
                  {row.is_below_detection && <StatusBadge tone="info">未检出</StatusBadge>}
                </Space>
              ),
            },
            { title: '单位', dataIndex: 'unit', width: 90, render: (v) => v || '-' },
            {
              title: '口径',
              dataIndex: 'value_type',
              width: 90,
              render: (v) => VALUE_TYPE_LABEL[String(v)] ?? String(v),
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 110,
              render: (v) => {
                const m = RECORD_STATUS_META[String(v)] ?? { label: String(v), tone: 'neutral' as const }
                return <StatusBadge tone={m.tone}>{m.label}</StatusBadge>
              },
            },
            {
              title: '提示/作废说明',
              width: 180,
              render: (_v, row) => {
                if (row.status === 'voided') {
                  return (
                    <span className="text-xs text-[var(--text-secondary)]">
                      {row.void_reason}（{row.voided_by_name}）
                    </span>
                  )
                }
                const miss = formatMissingFields(row.missing_fields)
                return miss ? <span className="text-xs text-[var(--status-danger)]">待补充：{miss}</span> : '-'
              },
            },
            {
              title: '操作',
              fixed: 'right',
              width: 140,
              render: (_v, row) => (
                <Space size={4}>
                  <Button type="link" size="small" onClick={() => setReviewRecord(row)}>
                    {canReview && row.status !== 'voided' ? '核对' : '查看'}
                  </Button>
                  {canVoid && row.status !== 'voided' && (
                    <Button type="link" size="small" danger onClick={() => setVoidTarget(row)}>
                      作废
                    </Button>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </div>
    )
  }

  return (
    <PageContainer variant="list">
      <PageHeader
        title="废气检测台账"
        subtitle="批量上传 PDF 检测报告自动识别，核对确认后正式入账；支持非甲烷总烃按排口月度汇总。"
        actions={
          <Space>
            {canExport && (
              <Button icon={<DownloadOutlined />} href={getMonitoringExportUrl('gas', queryParams)}>
                导出 Excel
              </Button>
            )}
            {canUpload && (
              <Button type="primary" icon={<UploadOutlined />} onClick={() => setUploadOpen(true)}>
                批量上传 PDF
              </Button>
            )}
          </Space>
        }
      />

      <Tabs
        activeKey={activeTab}
        onChange={(k) => {
          setActiveTab(k as 'ledger' | 'pending' | 'nmhc')
          setPage(1)
          setSelectedIds([])
        }}
        items={[
          { key: 'ledger', label: '检测台账', children: renderTable(false) },
          { key: 'pending', label: '待核对清单', children: renderTable(true) },
          { key: 'nmhc', label: '非甲烷总烃汇总', children: <NmhcSummaryTab /> },
        ]}
      />

      <BatchPdfUploadModal
        open={uploadOpen}
        reportType="gas"
        title="批量上传废气检测报告（PDF）"
        onClose={() => setUploadOpen(false)}
        onCompleted={async () => {
          setActiveTab('pending')
          await invalidateAll()
        }}
      />

      <PdfReportReviewDrawer
        open={Boolean(reviewRecord)}
        reportType="gas"
        record={reviewRecord}
        canReview={canReview}
        onClose={() => setReviewRecord(null)}
        onSaved={invalidateAll}
      />

      <VoidRecordModal
        open={Boolean(voidTarget)}
        title="作废废气检测记录"
        onCancel={() => setVoidTarget(null)}
        onConfirm={handleVoid}
      />
    </PageContainer>
  )
}
