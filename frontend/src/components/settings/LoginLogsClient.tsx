'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Empty } from 'antd'
import { getLoginLogs } from '@/actions/identity'
import { UserLabel } from '@/components/common/UserAvatar'
import { DataTable, StatusBadge, type DataTableColumn } from '@/components/ui'
import type { LoginLog } from '@/types/identity'
import { LOGIN_STATUS } from './statusMeta'

const LOGIN_TYPE_LABEL: Record<string, string> = {
  feishu_sso: '飞书登录',
  local: '账号密码',
}

const STATUS_OPTIONS = [
  { value: 'success', label: '成功' },
  { value: 'failed', label: '失败' },
]

/**
 * 登录记录（用户登录历史）。
 *
 * 数据源：`identity.login_logs`（接口 `GET /api/v1/identity/login-logs`，权限 `platform:audit:read`）。
 * 页面级守卫在 `app/(dashboard)/settings/login-logs/page.tsx`（RSC）。
 */
export default function LoginLogsClient() {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [status, setStatus] = useState<string | undefined>()
  const [keyword, setKeyword] = useState('')

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['login-logs', { page, pageSize, status, keyword }],
    queryFn: async () => {
      const result = await getLoginLogs({ page, page_size: pageSize, status, keyword: keyword || undefined })
      return result
    },
  })

  const columns: DataTableColumn<LoginLog>[] = [
    {
      title: '用户',
      dataIndex: 'user_name',
      key: 'user_name',
      width: 160,
      render: (_: unknown, record: LoginLog) => (
        <UserLabel name={record.user_name} src={record.avatar_url} avatarSize={24} />
      ),
    },
    {
      title: '登录方式',
      dataIndex: 'login_type',
      key: 'login_type',
      width: 120,
      render: (type: string) => LOGIN_TYPE_LABEL[type] || type,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: string) => {
        const meta = LOGIN_STATUS[status as keyof typeof LOGIN_STATUS]
        return <StatusBadge tone={meta?.tone ?? 'neutral'}>{meta?.label ?? status}</StatusBadge>
      },
    },
    {
      title: 'IP 地址',
      dataIndex: 'ip_address',
      key: 'ip_address',
      width: 140,
      mono: true,
      render: (text: string | null) => text || '-',
    },
    {
      title: '失败原因',
      dataIndex: 'error_message',
      key: 'error_message',
      ellipsis: true,
      render: (text: string | null) => text || '-',
    },
    {
      title: '浏览器',
      dataIndex: 'user_agent',
      key: 'user_agent',
      width: 200,
      ellipsis: true,
      render: (text: string | null) => {
        if (!text) return '-'
        if (text.includes('Chrome')) return 'Chrome'
        if (text.includes('Firefox')) return 'Firefox'
        if (text.includes('Safari')) return 'Safari'
        if (text.includes('Edge')) return 'Edge'
        return text.substring(0, 30)
      },
    },
    {
      title: '登录时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 180,
      mono: true,
    },
  ]

  return (
    <DataTable<LoginLog>
      tableId="settings-login-logs"
      serverSide
      rowKey="id"
      columns={columns}
      dataSource={data?.items || []}
      loading={isLoading}
      error={error}
      onRefresh={() => void refetch()}
      search={{
        value: keyword,
        onChange: setKeyword,
        onSearch: () => setPage(1),
        placeholder: '搜索账号',
      }}
      filters={[{ key: 'status', label: '登录状态', type: 'select', options: STATUS_OPTIONS }]}
      filterValues={{ status }}
      onFilterChange={(key, value) => {
        if (key === 'status') {
          setStatus(value as string | undefined)
          setPage(1)
        }
      }}
      onResetFilters={() => {
        setStatus(undefined)
        setKeyword('')
        setPage(1)
      }}
      locale={{
        emptyText:
          status || keyword ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有符合筛选条件的登录记录" />
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有登录记录" />
          ),
      }}
      pagination={{
        current: page,
        pageSize,
        total: data?.total || 0,
        onChange: (nextPage, nextPageSize) => {
          setPage(nextPageSize === pageSize ? nextPage : 1)
          setPageSize(nextPageSize)
        },
      }}
    />
  )
}