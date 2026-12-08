'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, DatePicker, Space, Tag } from 'antd'
import {
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  FileWordOutlined,
  PlusOutlined,
  SettingOutlined,
} from '@ant-design/icons'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import dayjs from 'dayjs'
import {
  getReports,
  deleteReport,
  submitReport,
  getReportStatistics,
  getTemplates,
} from '@/actions/material-report'
import {
  ReportListItem,
  reportStatusLabels,
  reportStatusColors,
} from '@/types/material-report'
import {
  DataTable,
  PageContainer,
  PageHeader,
  StatCard,
  StatRow,
  type DataTableColumn,
} from '@/components/ui'

const { RangePicker } = DatePicker

export default function MaterialReportPage() {
  const router = useRouter()
  const { message, modal } = useAppError()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [keywordInput, setKeywordInput] = useState('')
  const [filters, setFilters] = useState<{
    status?: string
    template_id?: string
    start_date?: string
    end_date?: string
    keyword?: string
  }>({})
  const queryClient = useQueryClient()

  const { data: queryResult, isLoading: loading, refetch } = useQuery({
    queryKey: ['material-reports', filters, page, pageSize],
    queryFn: async () => {
      const [result, stats, templateResult] = await Promise.all([
        getReports({ ...filters, page, page_size: pageSize }),
        getReportStatistics(),
        getTemplates({ page: 1, page_size: 100 }),
      ])
      return {
        items: ((result.data as Record<string, unknown>)?.items as ReportListItem[] | undefined) || [],
        total: ((result.data as Record<string, unknown>)?.total as number) || 0,
        statistics: stats.data || {
          total_count: 0,
          draft_count: 0,
          completed_count: 0,
          approved_count: 0,
        },
        templates: (templateResult.data?.items || []) as { id: string; template_name: string }[],
      }
    },
  })

  const data = queryResult?.items || []
  const total = queryResult?.total || 0
  const statistics = queryResult?.statistics || {
    total_count: 0,
    draft_count: 0,
    completed_count: 0,
    approved_count: 0,
  }
  const templates = queryResult?.templates || []

  const handleDeleteItems = (records: ReportListItem[], clearSelection: () => void) => {
    const drafts = records.filter((r) => r.status === 'draft')
    if (drafts.length === 0) {
      message.warning('仅草稿状态的报告单支持删除')
      return
    }
    modal.confirm({
      title: drafts.length === 1 ? '确认删除该草稿报告单？' : `确认批量删除 ${drafts.length} 份草稿报告单？`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        let ok = 0
        let fail = 0
        for (const item of drafts) {
          try {
            await deleteReport(item.id)
            ok++
          } catch {
            fail++
          }
        }
        if (fail === 0) message.success(`成功删除 ${ok} 份报告单`)
        else message.warning(`删除完成：${ok} 成功，${fail} 失败`)
        clearSelection()
        void queryClient.invalidateQueries({ queryKey: ['material-reports'] })
      },
    })
  }

  const handleSubmitItems = (records: ReportListItem[], clearSelection: () => void) => {
    const drafts = records.filter((r) => r.status === 'draft')
    if (drafts.length === 0) {
      message.warning('仅草稿状态的报告单支持提交')
      return
    }
    modal.confirm({
      title: drafts.length === 1 ? '确认提交该报告单？' : `确认批量提交 ${drafts.length} 份草稿报告单？`,
      okText: '确认提交',
      cancelText: '取消',
      onOk: async () => {
        let ok = 0
        let fail = 0
        for (const item of drafts) {
          try {
            await submitReport(item.id)
            ok++
          } catch {
            fail++
          }
        }
        if (fail === 0) message.success(`成功提交 ${ok} 份报告单`)
        else message.warning(`提交完成：${ok} 成功，${fail} 失败`)
        clearSelection()
        void queryClient.invalidateQueries({ queryKey: ['material-reports'] })
      },
    })
  }

  const columns: DataTableColumn<ReportListItem>[] = [
    {
      title: '报告单编号',
      dataIndex: 'report_no',
      key: 'report_no',
      width: 156,
      mono: true,
      render: (val: string, record: ReportListItem) => (
        <Link
          href={`/quality/material-report/${record.id}`}
          className="font-semibold text-[var(--brand-primary)] hover:underline"
        >
          {val}
        </Link>
      ),
    },
    {
      title: '模板名称',
      dataIndex: 'template_name',
      key: 'template_name',
      width: 160,
      ellipsis: true,
      columnFilter: {
        type: 'select',
        options: templates.map((t) => ({ label: t.template_name, value: t.id })),
        value: filters.template_id,
        onChange: (v) => {
          setFilters((prev) => ({ ...prev, template_id: v !== undefined ? String(v) : undefined }))
          setPage(1)
        },
      },
    },
    {
      title: '报告标题',
      dataIndex: 'report_title',
      key: 'report_title',
      width: 220,
      ellipsis: true,
    },
    {
      title: '报告日期',
      dataIndex: 'report_date',
      key: 'report_date',
      width: 120,
      mono: true,
      render: (date: string) => (date ? dayjs(date).format('YYYY-MM-DD') : '—'),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 108,
      filterLabel: (v) => reportStatusLabels[v] || v,
      columnFilter: {
        type: 'select',
        options: Object.entries(reportStatusLabels).map(([value, label]) => ({ label, value })),
        value: filters.status,
        onChange: (v) => {
          setFilters((prev) => ({ ...prev, status: v !== undefined ? String(v) : undefined }))
          setPage(1)
        },
      },
      render: (status: string) => (
        <Tag color={reportStatusColors[status]}>{reportStatusLabels[status] || status}</Tag>
      ),
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 168,
      mono: true,
      render: (time: string) => (time ? dayjs(time).format('YYYY-MM-DD HH:mm') : '—'),
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader
        title="原料报告单管理"
        actions={
          <Space>
            <Link href="/quality/material-report/template">
              <Button icon={<SettingOutlined />}>模板管理</Button>
            </Link>
            <Link href="/quality/material-report/create">
              <Button type="primary" icon={<PlusOutlined />}>
                新建报告单
              </Button>
            </Link>
          </Space>
        }
      />

      <StatRow columns={4}>
        <StatCard label="总报告单数" value={statistics.total_count} tone="brand" />
        <StatCard label="草稿" value={statistics.draft_count} tone="warning" />
        <StatCard label="已完成" value={statistics.completed_count} tone="success" />
        <StatCard label="已审批" value={statistics.approved_count} tone="default" />
      </StatRow>

      <DataTable<ReportListItem>
        tableId="quality-material-reports"
        columns={columns}
        dataSource={Array.isArray(data) ? data : []}
        rowKey="id"
        loading={loading}
        defaultDensity="small"
        columnFilterMode="manual"
        onRefresh={() => void refetch()}
        search={{
          value: keywordInput,
          onChange: (val) => {
            setKeywordInput(val)
            if (!val) {
              setFilters((prev) => ({ ...prev, keyword: undefined }))
              setPage(1)
            }
          },
          onSearch: (val) => {
            setFilters((prev) => ({ ...prev, keyword: val.trim() || undefined }))
            setPage(1)
          },
          placeholder: '搜索报告单编号 / 标题',
        }}
        extraFilters={
          <RangePicker
            placeholder={['开始日期', '结束日期']}
            value={
              filters.start_date && filters.end_date
                ? [dayjs(filters.start_date), dayjs(filters.end_date)]
                : null
            }
            onChange={(dates) => {
              setFilters((prev) => ({
                ...prev,
                start_date: dates?.[0]?.format('YYYY-MM-DD'),
                end_date: dates?.[1]?.format('YYYY-MM-DD'),
              }))
              setPage(1)
            }}
          />
        }
        onResetFilters={() => {
          setKeywordInput('')
          setFilters({})
          setPage(1)
        }}
        selectable
        renderSingleActions={(record, { clearSelection }) => (
          <>
            <Button
              size="small"
              type="primary"
              icon={<EyeOutlined />}
              onClick={() => router.push(`/quality/material-report/${record.id}`)}
            >
              查看
            </Button>
            <Button
              size="small"
              icon={<EditOutlined />}
              onClick={() => router.push(`/quality/material-report/${record.id}?edit=true`)}
            >
              编辑
            </Button>
            {record.status === 'draft' && (
              <>
                <Button
                  size="small"
                  icon={<FileWordOutlined />}
                  onClick={() => router.push(`/quality/material-report/${record.id}?generate=true`)}
                >
                  生成
                </Button>
                <Button
                  size="small"
                  icon={<CheckOutlined />}
                  onClick={() => handleSubmitItems([record], clearSelection)}
                >
                  提交
                </Button>
                <Button
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => handleDeleteItems([record], clearSelection)}
                >
                  删除
                </Button>
              </>
            )}
          </>
        )}
        renderBatchActions={(records, { clearSelection }) => {
          const draftCount = records.filter((r) => r.status === 'draft').length
          if (draftCount === 0) return null
          return (
            <>
              <Button
                size="small"
                type="primary"
                icon={<CheckOutlined />}
                onClick={() => handleSubmitItems(records, clearSelection)}
              >
                批量提交草稿 ({draftCount})
              </Button>
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                onClick={() => handleDeleteItems(records, clearSelection)}
              >
                批量删除草稿 ({draftCount})
              </Button>
            </>
          )
        }}
        pagination={{
          total,
          current: page,
          pageSize,
          showQuickJumper: true,
          onChange: (nextPage, nextPageSize) => {
            setPage(nextPage)
            setPageSize(nextPageSize)
          },
        }}
      />
    </PageContainer>
  )
}
