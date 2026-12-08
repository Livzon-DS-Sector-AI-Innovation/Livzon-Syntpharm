'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Empty } from 'antd'
import { DownloadOutlined } from '@ant-design/icons'
import { getAccessRecords } from '@/actions/access-records'
import { ACCESS_PAGE_VIEW_EVENT } from '@/lib/access-track'
import type { AccessEventType, AccessRecordItem, AccessTimeRange } from '@/types/access-record'
import { locateMenu } from '@/lib/menu/locate'
import { moduleMenus } from '@/lib/menu-config'
import { UserLabel } from '@/components/common/UserAvatar'
import {
  DataTable,
  StatusBadge,
  type DataTableColumn,
  type FilterFieldConfig,
  type StatusTone,
} from '@/components/ui'

const EVENT_LABEL: Record<AccessEventType, string> = {
  page_view: '页面访问',
  download: '数据导出',
  denied: '拒绝访问',
  external_link: '外部跳转',
}

const EVENT_TONE: Record<AccessEventType, StatusTone> = {
  page_view: 'neutral',
  download: 'warning',
  denied: 'error',
  external_link: 'brand',
}

const TIME_RANGE_OPTIONS: { value: AccessTimeRange; label: string }[] = [
  { value: 'all', label: '全部时间' },
  { value: 'today', label: '今天' },
  { value: '7d', label: '近 7 天' },
  { value: '30d', label: '近 30 天' },
]

const MODULE_OPTIONS = moduleMenus.map((mod) => ({ value: mod.path, label: mod.label }))

const ACCESS_FILTERS: FilterFieldConfig[] = [
  {
    key: 'eventType',
    label: '事件',
    type: 'select',
    placeholder: '事件类型',
    width: 130,
    options: Object.entries(EVENT_LABEL).map(([value, label]) => ({ value, label })),
  },
  {
    key: 'modulePath',
    label: '模块',
    type: 'select',
    placeholder: '所属模块',
    width: 140,
    options: MODULE_OPTIONS,
  },
  {
    key: 'timeRange',
    label: '时间',
    type: 'select',
    placeholder: '时间范围',
    width: 120,
    options: TIME_RANGE_OPTIONS,
  },
]

function timeRangeToParams(range: AccessTimeRange): { start_time?: string; end_time?: string } {
  if (range === 'all') return {}
  const now = new Date()
  const end = now.toISOString()
  if (range === 'today') {
    const start = new Date(now)
    start.setHours(0, 0, 0, 0)
    return { start_time: start.toISOString(), end_time: end }
  }
  const days = range === '7d' ? 7 : 30
  const start = new Date(now.getTime() - days * 24 * 60 * 60 * 1000)
  return { start_time: start.toISOString(), end_time: end }
}

function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—'
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds} 秒`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest > 0 ? `${minutes} 分 ${rest} 秒` : `${minutes} 分`
}

function renderTarget(record: AccessRecordItem): string {
  if (record.event_type === 'download') return record.target || record.api_path || '—'
  if (record.event_type === 'external_link') return record.target || '—'
  if (record.event_type === 'denied') return record.api_path || record.target || '—'
  return '—'
}

/**
 * 访问记录（统一 DataTable，支持排序、筛选、导出）。
 */
export default function AccessRecordsClient() {
  const { message } = useAppError()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [eventType, setEventType] = useState<AccessEventType | undefined>()
  const [modulePath, setModulePath] = useState<string | undefined>()
  const [timeRange, setTimeRange] = useState<AccessTimeRange>('7d')
  const [keyword, setKeyword] = useState('')

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['access-records', { page, pageSize, eventType, modulePath, timeRange, keyword }],
    queryFn: () =>
      getAccessRecords({
        page,
        page_size: pageSize,
        event_type: eventType,
        page_prefix: modulePath,
        keyword: keyword || undefined,
        ...timeRangeToParams(timeRange),
      }),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })

  useEffect(() => {
    const handleRecorded = () => {
      void refetch()
    }
    window.addEventListener(ACCESS_PAGE_VIEW_EVENT, handleRecorded)
    return () => window.removeEventListener(ACCESS_PAGE_VIEW_EVENT, handleRecorded)
  }, [refetch])

  const buildExportQuery = (): string => {
    const params = new URLSearchParams()
    if (eventType) params.set('event_type', eventType)
    if (modulePath) params.set('page_prefix', modulePath)
    if (keyword) params.set('keyword', keyword)
    const range = timeRangeToParams(timeRange)
    if (range.start_time) params.set('start_time', range.start_time)
    if (range.end_time) params.set('end_time', range.end_time)
    return params.toString()
  }

  const handleExport = async () => {
    const query = buildExportQuery()
    const url = `/api/v1/audit/access-events/export${query ? `?${query}` : ''}`

    try {
      const res = await fetch(url)
      if (!res.ok) {
        message.error('导出失败，请确认拥有查看权限')
        return
      }
      const blob = await res.blob()
      const now = new Date()
      const stamp = [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, '0'),
        String(now.getDate()).padStart(2, '0'),
      ].join('')
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `access_events_${stamp}.csv`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(link.href)
    } catch {
      message.error('导出失败，请稍后重试')
    }
  }

  const columns: DataTableColumn<AccessRecordItem>[] = [
    {
      title: '时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 175,
      mono: true,
      render: (text: string) => new Date(text).toLocaleString(),
    },
    {
      title: '操作者',
      dataIndex: 'user_name',
      key: 'user_name',
      width: 170,
      render: (text: string | null, record) => (
        <UserLabel name={text} src={record.avatar_url} secondary={record.username} />
      ),
    },
    {
      title: '类型',
      dataIndex: 'event_type',
      key: 'event_type',
      width: 105,
      render: (value: AccessEventType) => (
        <StatusBadge tone={EVENT_TONE[value] ?? 'neutral'}>
          {EVENT_LABEL[value] || value}
        </StatusBadge>
      ),
    },
    {
      title: '所属模块',
      dataIndex: 'client_route',
      key: 'page',
      width: 210,
      render: (_: unknown, record) => {
        const label = record.page_label || (record.client_route ? locateMenu(record.client_route)?.pageLabel : null)
        if (!label && !record.client_route) {
          return <span className="text-[12px] text-[var(--text-tertiary)]">—</span>
        }
        return (
          <div className="leading-tight">
            <div className="truncate text-[13px]" title={label || record.client_route || ''}>
              {label || record.client_route}
            </div>
            {record.client_route ? (
              <div className="mono-code truncate text-[11px] text-[var(--text-tertiary)]" title={record.client_route}>
                {record.client_route}
              </div>
            ) : null}
          </div>
        )
      },
    },
    {
      title: '目标',
      dataIndex: 'target',
      key: 'target',
      ellipsis: true,
      render: (_: unknown, record) => (
        <span className="text-[12px] text-[var(--text-secondary)]" title={renderTarget(record)}>
          {renderTarget(record)}
        </span>
      ),
    },
    {
      title: '停留',
      dataIndex: 'duration_ms',
      key: 'duration_ms',
      width: 110,
      align: 'right',
      mono: true,
      render: (value: number | null) => (
        <span className="text-[12px] text-[var(--text-secondary)]">{formatDuration(value)}</span>
      ),
    },
    {
      title: 'IP',
      dataIndex: 'ip_address',
      key: 'ip_address',
      width: 130,
      mono: true,
      render: (value: string | null) => <span className="text-[12px]">{value || '—'}</span>,
    },
  ]

  return (
    <DataTable<AccessRecordItem>
      tableId="settings-access-records"
      rowKey="id"
      columns={columns}
      dataSource={data?.items || []}
      loading={isLoading}
      columnFilterMode="manual"
      error={error}
      onRefresh={() => void refetch()}
      search={{
        value: keyword,
        onChange: (val) => {
          setKeyword(val)
          setPage(1)
        },
        placeholder: '搜索操作者姓名 / 账号',
      }}
      filters={ACCESS_FILTERS}
      filterValues={{ eventType, modulePath, timeRange }}
      onFilterChange={(key, value) => {
        if (key === 'eventType') setEventType((value as AccessEventType) || undefined)
        if (key === 'modulePath') setModulePath(value ? String(value) : undefined)
        if (key === 'timeRange') setTimeRange((value as AccessTimeRange) || 'all')
        setPage(1)
      }}
      onResetFilters={() => {
        setEventType(undefined)
        setModulePath(undefined)
        setTimeRange('7d')
        setKeyword('')
        setPage(1)
      }}
      toolbarExtra={
        <Button icon={<DownloadOutlined />} onClick={handleExport}>
          导出 CSV
        </Button>
      }
      locale={{
        emptyText: (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={eventType || modulePath || keyword || timeRange !== 'all' ? '无匹配记录' : '暂无访问记录'}
          />
        ),
      }}
      pagination={{
        current: page,
        pageSize,
        total: data?.total || 0,
        onChange: (p, ps) => {
          setPage(p)
          setPageSize(ps)
        },
      }}
    />
  )
}
