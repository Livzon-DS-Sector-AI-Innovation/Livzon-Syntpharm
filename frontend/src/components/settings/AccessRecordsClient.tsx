'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import {
  useEffect,
  useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Button,
  Empty,
  Input,
  Result,
  Select,
  Table,
  Tag,
} from 'antd'
import { DownloadOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { getAccessRecords } from '@/actions/access-records'
import { ACCESS_PAGE_VIEW_EVENT } from '@/lib/access-track'
import type { AccessEventType, AccessRecordItem, AccessTimeRange } from '@/types/access-record'
import { locateMenu } from '@/lib/menu/locate'
import { moduleMenus } from '@/lib/menu-config'
import { UserLabel } from '@/components/common/UserAvatar'
import { SettingsListCard } from './SettingsListCard'

const EVENT_LABEL: Record<AccessEventType, string> = {
  page_view: '页面访问',
  download: '数据导出',
  denied: '拒绝访问',
  external_link: '外部跳转',
}

/** 数据导出用琥珀色强调（涉及数据外带），拒绝访问用红色，外部跳转用蓝色 */
const EVENT_COLOR: Record<AccessEventType, string> = {
  page_view: 'default',
  download: 'orange',
  denied: 'red',
  external_link: 'blue',
}

const TIME_RANGE_OPTIONS: { value: AccessTimeRange; label: string }[] = [
  { value: 'all', label: '全部时间' },
  { value: 'today', label: '今天' },
  { value: '7d', label: '近 7 天' },
  { value: '30d', label: '近 30 天' },
]

const MODULE_OPTIONS = moduleMenus.map((mod) => ({ value: mod.path, label: mod.label }))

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

/** 目标列：下载显示文件名、外部跳转显示地址、拒绝访问显示被拒接口 */
function renderTarget(record: AccessRecordItem): string {
  if (record.event_type === 'download') return record.target || record.api_path || '—'
  if (record.event_type === 'external_link') return record.target || '—'
  if (record.event_type === 'denied') return record.api_path || record.target || '—'
  return '—'
}

/**
 * 访问记录（谁在何时访问了哪个页面的哪个功能栏、导出了什么、哪些访问被拒绝）。
 *
 * 数据源：`audit.access_events`（接口 `GET /api/v1/audit/access-events`，权限 `platform:audit:read`）。
 * 页面级守卫在 `app/(dashboard)/settings/access-records/page.tsx`（RSC）。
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
        // 时间范围在每次请求时现算：用渲染时快照会让 end_time 冻结，
        // 刚发生的记录会落在区间之外（表现为刷新也看不到最新一条）。
        ...timeRangeToParams(timeRange),
      }),
    // 全局默认 staleTime 是 5 分钟且关闭了窗口聚焦刷新，而访问记录是「越新越有价值」的审计数据：
    // 每次进入页面都必须重新拉取，否则会看到 5 分钟前的旧列表（表现为"点了刷新才出现新记录"）。
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })

  // 进入本页自身也会产生一条 page_view，但它由 PageViewTracker 异步上报，
  // 可能晚于上面的首次查询；上报成功后立即补拉一次，保证首屏就能看到刚进入的记录。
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
        message.error('导出失败，请确认账号拥有「操作记录查看」权限')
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

  if (error) {
    return (
      <Result
        status="403"
        title="访问记录加载失败"
        subTitle={
          error instanceof Error && error.message
            ? error.message
            : '请确认账号拥有「操作记录查看」权限，或稍后重试。'
        }
      />
    )
  }

  const columns = [
    {
      title: '时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 175,
      render: (text: string) => new Date(text).toLocaleString(),
    },
    {
      title: '操作者',
      dataIndex: 'user_name',
      key: 'user_name',
      width: 170,
      render: (text: string | null, record: AccessRecordItem) => (
        <UserLabel name={text} src={record.avatar_url} secondary={record.username} />
      ),
    },
    {
      title: '类型',
      dataIndex: 'event_type',
      key: 'event_type',
      width: 100,
      render: (value: AccessEventType) => (
        <Tag color={EVENT_COLOR[value] || 'default'}>{EVENT_LABEL[value] || value}</Tag>
      ),
    },
    {
      title: '所属模块 / 功能栏',
      key: 'page',
      width: 210,
      render: (_: unknown, record: AccessRecordItem) => {
        const label = record.page_label || (record.client_route ? locateMenu(record.client_route)?.pageLabel : null)
        if (!label && !record.client_route) {
          return <span className="text-[12px] text-[var(--color-steel)]">—</span>
        }
        return (
          <div className="leading-tight">
            <div className="truncate text-[13px]" title={label || record.client_route || ''}>
              {label || record.client_route}
            </div>
            {record.client_route ? (
              <div className="truncate text-[11px] text-[var(--color-steel)]" title={record.client_route}>
                {record.client_route}
              </div>
            ) : null}
          </div>
        )
      },
    },
    {
      title: '目标',
      key: 'target',
      ellipsis: true,
      render: (_: unknown, record: AccessRecordItem) => (
        <span className="text-[12px] text-[var(--color-steel)]" title={renderTarget(record)}>
          {renderTarget(record)}
        </span>
      ),
    },
    {
      title: '停留',
      dataIndex: 'duration_ms',
      key: 'duration_ms',
      width: 110,
      align: 'right' as const,
      render: (value: number | null) => (
        <span className="text-[12px] text-[var(--color-steel)]">{formatDuration(value)}</span>
      ),
    },
    {
      title: 'IP',
      dataIndex: 'ip_address',
      key: 'ip_address',
      width: 130,
      render: (value: string | null) => <span className="text-[12px]">{value || '—'}</span>,
    },
  ]

  return (
    <SettingsListCard
      toolbar={
        <>
          <div className="w-full sm:w-[140px]">
            <Select
              placeholder="事件类型"
              allowClear
              style={{ width: '100%' }}
              value={eventType}
              onChange={(v) => {
                setEventType(v)
                setPage(1)
              }}
              options={Object.entries(EVENT_LABEL).map(([value, label]) => ({ value, label }))}
            />
          </div>
          <div className="w-full sm:w-[150px]">
            <Select
              placeholder="所属模块"
              allowClear
              style={{ width: '100%' }}
              value={modulePath}
              onChange={(v) => {
                setModulePath(v)
                setPage(1)
              }}
              options={MODULE_OPTIONS}
            />
          </div>
          <div className="w-full sm:w-[130px]">
            <Select
              style={{ width: '100%' }}
              value={timeRange}
              onChange={(v) => {
                setTimeRange(v)
                setPage(1)
              }}
              options={TIME_RANGE_OPTIONS}
            />
          </div>
          <div className="w-full sm:w-[200px]">
            <Input
              placeholder="搜索操作者姓名 / 账号"
              prefix={<SearchOutlined />}
              style={{ width: '100%' }}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onPressEnter={() => setPage(1)}
              allowClear
            />
          </div>
          <Button icon={<ReloadOutlined />} onClick={() => refetch()} className="shrink-0">
            刷新
          </Button>
          <Button icon={<DownloadOutlined />} onClick={handleExport} className="shrink-0">
            导出 CSV
          </Button>
        </>
      }
    >
      <Table
        rowKey="id"
        columns={columns}
        dataSource={data?.items || []}
        loading={isLoading}
        scroll={{ x: 'max-content' }}
        locale={{
          emptyText:
            eventType || modulePath || keyword || timeRange !== 'all' ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有符合筛选条件的记录，试试放宽条件" />
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有访问记录" />
            ),
        }}
        pagination={{
          current: page,
          pageSize,
          total: data?.total || 0,
          showSizeChanger: true,
          showTotal: (t) => `共 ${t} 条`,
          onChange: (p, ps) => {
            setPage(p)
            setPageSize(ps)
          },
        }}
      />
    </SettingsListCard>
  )
}