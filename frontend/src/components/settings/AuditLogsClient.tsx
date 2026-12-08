'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Empty } from 'antd'
import { DownloadOutlined } from '@ant-design/icons'
import { getAuditLogs } from '@/actions/audit'
import type { AuditLogItem } from '@/types/audit'
import { auditDiffRows, auditDiffSummary } from '@/lib/auditFormat'
import { moduleMenus } from '@/lib/menu-config'
import { locateMenu } from '@/lib/menu/locate'
import { UserLabel } from '@/components/common/UserAvatar'
import { DataTable, StatusBadge, type DataTableColumn, type FilterFieldConfig } from '@/components/ui'

const ACTION_LABEL: Record<string, string> = {
  'user.create': '新建用户',
  'user.update': '修改用户',
  'user.delete': '删除用户',
  'user.reset_password': '重置密码',
  'user.bind_feishu': '绑定飞书',
  'user.unbind_feishu': '解绑飞书',
  'user.change_password': '修改密码',
  'role.create': '新建角色',
  'role.update': '修改角色',
  'role.delete': '删除角色',
  'grant.create': '新增授权',
  'grant.update': '修改授权',
  'grant.delete': '删除授权',
  'menu.config.save': '保存菜单配置',
}

const RESOURCE_LABEL: Record<string, string> = {
  user: '用户',
  role: '角色',
  grant: '授权',
  menu: '菜单',
}

const MODULE_OPTIONS = moduleMenus.map((mod) => ({ value: mod.path, label: mod.label }))

const AUDIT_FILTERS: FilterFieldConfig[] = [
  {
    key: 'pagePrefix',
    label: '模块',
    type: 'select',
    placeholder: '所属模块',
    width: 140,
    options: MODULE_OPTIONS,
  },
  {
    key: 'action',
    label: '动作',
    type: 'select',
    placeholder: '动作类型',
    width: 145,
    options: Object.entries(ACTION_LABEL).map(([value, label]) => ({ value, label })),
  },
  {
    key: 'resourceType',
    label: '对象',
    type: 'select',
    placeholder: '对象类型',
    width: 120,
    options: Object.entries(RESOURCE_LABEL).map(([value, label]) => ({ value, label })),
  },
]

function resolveSourceLabel(record: AuditLogItem): string | null {
  if (record.client_page_label) return record.client_page_label
  if (!record.client_route) return null
  return locateMenu(record.client_route)?.pageLabel ?? null
}

function SourceLine({ record }: { record: AuditLogItem }) {
  const label = resolveSourceLabel(record)
  const parts: string[] = []

  if (label) {
    parts.push(record.client_route ? `${label}（${record.client_route}）` : label)
  } else if (record.client_route) {
    parts.push(record.client_route)
  }
  if (record.method && record.path) {
    parts.push(`${record.method} ${record.path}`)
  } else if (record.path) {
    parts.push(record.path)
  }
  if (record.ip_address) parts.push(record.ip_address)

  return (
    <div className="mb-2 text-[12px] text-[var(--text-tertiary)]">
      来源：{parts.length ? parts.join(' · ') : '无记录'}
    </div>
  )
}

/**
 * 操作记录（统一 DataTable，支持排序、筛选、展开差异、导出 CSV）。
 */
export default function AuditLogsClient() {
  const { message } = useAppError()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [action, setAction] = useState<string | undefined>()
  const [resourceType, setResourceType] = useState<string | undefined>()
  const [keyword, setKeyword] = useState('')
  const [pagePrefix, setPagePrefix] = useState<string | undefined>()

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['audit-logs', { page, pageSize, action, resourceType, keyword, pagePrefix }],
    queryFn: () =>
      getAuditLogs({
        page,
        page_size: pageSize,
        action,
        resource_type: resourceType,
        keyword: keyword || undefined,
        page_prefix: pagePrefix,
      }),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })

  const handleExport = async () => {
    const params = new URLSearchParams()
    if (action) params.set('action', action)
    if (resourceType) params.set('resource_type', resourceType)
    if (keyword) params.set('keyword', keyword)
    if (pagePrefix) params.set('page_prefix', pagePrefix)
    const query = params.toString()
    const url = `/api/v1/audit/logs/export${query ? `?${query}` : ''}`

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
      link.download = `audit_logs_${stamp}.csv`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(link.href)
    } catch {
      message.error('导出失败，请稍后重试')
    }
  }

  const columns: DataTableColumn<AuditLogItem>[] = [
    {
      title: '操作者',
      dataIndex: 'user_name',
      key: 'user_name',
      width: 175,
      render: (text: string | null, record) => (
        <UserLabel name={text} src={record.avatar_url} secondary={record.username} />
      ),
    },
    {
      title: '动作',
      dataIndex: 'action',
      key: 'action',
      width: 125,
      render: (val: string) => ACTION_LABEL[val] || val,
    },
    {
      title: '对象',
      dataIndex: 'resource_type',
      key: 'resource',
      width: 96,
      render: (val: string | null) => (
        <StatusBadge tone="neutral" hideDot>
          {val ? RESOURCE_LABEL[val] || val : '—'}
        </StatusBadge>
      ),
    },
    {
      title: '所属模块',
      dataIndex: 'client_route',
      key: 'client_page',
      width: 190,
      render: (_: unknown, record) => {
        const label = resolveSourceLabel(record)
        const route = record.client_route
        if (!label && !route) {
          return <span className="text-[12px] text-[var(--text-tertiary)]">—</span>
        }
        return (
          <div className="leading-tight">
            <div className="truncate text-[13px]" title={label || route || ''}>
              {label || route}
            </div>
            {route ? (
              <div className="mono-code truncate text-[11px] text-[var(--text-tertiary)]" title={route}>
                {route}
              </div>
            ) : null}
          </div>
        )
      },
    },
    {
      title: '变更内容',
      key: 'summary',
      sortable: false,
      ellipsis: true,
      render: (_: unknown, record) => (
        <span className="text-[12px] text-[var(--text-secondary)]" title={auditDiffSummary(record, 99)}>
          {auditDiffSummary(record)}
        </span>
      ),
    },
    {
      title: '操作时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 175,
      mono: true,
      render: (text: string) => new Date(text).toLocaleString(),
    },
  ]

  return (
    <DataTable<AuditLogItem>
      tableId="settings-audit-logs"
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
      filters={AUDIT_FILTERS}
      filterValues={{ pagePrefix, action, resourceType }}
      onFilterChange={(key, value) => {
        const next = value ? String(value) : undefined
        if (key === 'pagePrefix') setPagePrefix(next)
        if (key === 'action') setAction(next)
        if (key === 'resourceType') setResourceType(next)
        setPage(1)
      }}
      onResetFilters={() => {
        setPagePrefix(undefined)
        setAction(undefined)
        setResourceType(undefined)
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
            description={action || resourceType || keyword || pagePrefix ? '无匹配记录' : '暂无操作记录'}
          />
        ),
      }}
      expandable={{
        expandedRowRender: (record: AuditLogItem) => {
          if (record.action === 'user.reset_password' || record.action === 'user.change_password') {
            return (
              <div>
                <SourceLine record={record} />
                <span className="text-[12px] text-[var(--text-secondary)]">口令已更新</span>
              </div>
            )
          }
          const rows = auditDiffRows(record)
          if (!rows.length) {
            return (
              <div>
                <SourceLine record={record} />
                <span className="text-[12px] text-[var(--text-secondary)]">无字段变更</span>
              </div>
            )
          }
          return (
            <div>
              <SourceLine record={record} />
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="text-left text-[var(--text-tertiary)]">
                    <th className="w-[200px] pb-1 font-medium">字段</th>
                    <th className="w-[38%] pb-1 font-medium">改前</th>
                    <th className="pb-1 font-medium">改后</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.field} className="border-t border-[var(--border-subtle)] align-top">
                      <td className="py-1.5 pr-3 text-[var(--text-primary)]">{row.label}</td>
                      <td className="py-1.5 pr-3 break-all text-[var(--text-secondary)]">{row.before}</td>
                      <td className="py-1.5 break-all text-[var(--text-primary)]">{row.after}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        },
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
