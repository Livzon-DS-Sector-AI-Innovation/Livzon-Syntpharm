'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Empty } from 'antd'
import { getLoginLogs } from '@/actions/identity'
import { UserLabel } from '@/components/common/UserAvatar'
import { DataTable, StatusBadge, type DataTableColumn, type FilterFieldConfig } from '@/components/ui'
import type { LoginLog } from '@/types/identity'

const LOGIN_TYPE_LABEL: Record<string, string> = {
  feishu_sso: '飞书登录',
  local: '账号密码',
}

const FILTERS: FilterFieldConfig[] = [
  {
    key: 'status',
    label: '状态',
    type: 'select',
    placeholder: '登录状态',
    width: 130,
    options: [
      { value: 'success', label: '成功' },
      { value: 'failed', label: '失败' },
    ],
  },
]

function parseBrowser(ua: string | null): string {
  if (!ua) return '—'
  if (ua.includes('Edge') || ua.includes('Edg/')) return 'Edge'
  if (ua.includes('Chrome')) return 'Chrome'
  if (ua.includes('Firefox')) return 'Firefox'
  if (ua.includes('Safari')) return 'Safari'
  return ua.substring(0, 30)
}

/**
 * 登录记录（已迁移至统一 DataTable，支持排序、筛选、列设置与密度切换）。
 */
export default function LoginLogsClient() {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [status, setStatus] = useState<string | undefined>()
  const [keyword, setKeyword] = useState('')

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['login-logs', { page, pageSize, status, keyword }],
    queryFn: () =>
      getLoginLogs({
        page,
        page_size: pageSize,
        status,
        keyword: keyword || undefined,
      }),
  })

  const columns: DataTableColumn<LoginLog>[] = [
    {
      title: '用户',
      dataIndex: 'user_name',
      key: 'user_name',
      width: 168,
      render: (_: unknown, record) => (
        <UserLabel name={record.user_name} src={record.avatar_url} avatarSize={24} />
      ),
    },
    {
      title: '登录方式',
      dataIndex: 'login_type',
      key: 'login_type',
      width: 120,
      filterable: true,
      render: (type: string) => LOGIN_TYPE_LABEL[type] || type,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (val: string) => (
        <StatusBadge tone={val === 'success' ? 'success' : 'error'}>
          {val === 'success' ? '成功' : '失败'}
        </StatusBadge>
      ),
    },
    {
      title: 'IP 地址',
      dataIndex: 'ip_address',
      key: 'ip_address',
      width: 140,
      mono: true,
      render: (text: string | null) => text || '—',
    },
    {
      title: '失败原因',
      dataIndex: 'error_message',
      key: 'error_message',
      ellipsis: true,
      render: (text: string | null) => text || '—',
    },
    {
      title: '浏览器',
      dataIndex: 'user_agent',
      key: 'user_agent',
      width: 120,
      render: (text: string | null) => parseBrowser(text),
    },
    {
      title: '登录时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 175,
      mono: true,
    },
  ]

  return (
    <DataTable<LoginLog>
      tableId="settings-login-logs"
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
        placeholder: '搜索账号或姓名',
      }}
      filters={FILTERS}
      filterValues={{ status }}
      onFilterChange={(key, value) => {
        if (key === 'status') {
          setStatus(value ? String(value) : undefined)
          setPage(1)
        }
      }}
      onResetFilters={() => {
        setStatus(undefined)
        setKeyword('')
        setPage(1)
      }}
      locale={{
        emptyText: (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={status || keyword ? '无匹配记录' : '暂无登录记录'}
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
