'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Empty, Tag } from 'antd'
import { DownloadOutlined } from '@ant-design/icons'
import { useAppError } from '@/components/common/AppErrorProvider'
import { getAuditLogs } from '@/actions/audit'
import type { AuditLogItem } from '@/types/audit'
import { auditDiffRows, auditDiffSummary } from '@/lib/auditFormat'
import { moduleMenus } from '@/lib/menu-config'
import { locateMenu } from '@/lib/menu/locate'
import { UserLabel } from '@/components/common/UserAvatar'
import { DataTable, type DataTableColumn } from '@/components/ui'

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

/** 板块筛选选项：取菜单配置的模块级 path（与后端 page_prefix 前缀匹配口径一致） */
const MODULE_OPTIONS = moduleMenus.map((mod) => ({ value: mod.path, label: mod.label }))
const ACTION_OPTIONS = Object.entries(ACTION_LABEL).map(([value, label]) => ({ value, label }))
const RESOURCE_OPTIONS = Object.entries(RESOURCE_LABEL).map(([value, label]) => ({ value, label }))

/** 来源名称：优先用写入时的名称快照（记录当时所见），缺失时按路由实时解析 */
function resolveSourceLabel(record: AuditLogItem): string | null {
  if (record.client_page_label) return record.client_page_label
  if (!record.client_route) return null
  return locateMenu(record.client_route)?.pageLabel ?? null
}

/** 行展开区顶部的来源行：模块/功能栏（路径）· 接口 · IP */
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

  if (!parts.length) {
    return <div className="mb-2 text-[length:var(--fs-caption)] text-[var(--color-steel)]">来源：无记录（历史数据或系统内部操作）</div>
  }
  return <div className="mb-2 text-[length:var(--fs-caption)] text-[var(--color-steel)]">来源：{parts.join(' · ')}</div>
}

/**
 * 操作记录（谁、何时、对什么资源做了什么、改前/改后值）。
 *
 * 数据源：`audit.logs`（接口 `GET /api/v1/audit/logs`，权限 `platform:audit:read`）。
 * 页面级守卫在 `app/(dashboard)/settings/audit/page.tsx`（RSC）。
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
    queryFn: async () => {
      const result = await getAuditLogs({
        page,
        page_size: pageSize,
        action,
        resource_type: resourceType,
        keyword: keyword || undefined,
        page_prefix: pagePrefix,
      })
      return result
    },
    // 审计类列表进入即最新：全局默认 staleTime 5 分钟会让刚发生的操作看似"没记录"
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
      width: 180,
      // 头像由后端 join identity.users 带出（avatar_url），无头像时回退首字
      render: (text: string | null, record: AuditLogItem) => (
        <UserLabel name={text} src={record.avatar_url} secondary={record.username} />
      ),
    },
    {
      title: '动作',
      dataIndex: 'action',
      key: 'action',
      width: 130,
      render: (record_action: string) => ACTION_LABEL[record_action] || record_action,
    },
    {
      title: '对象',
      key: 'resource',
      width: 110,
      render: (_: unknown, record: AuditLogItem) => (
        <Tag>{record.resource_type ? RESOURCE_LABEL[record.resource_type] || record.resource_type : '-'}</Tag>
      ),
    },
    {
      title: '所属模块 / 功能栏',
      key: 'client_page',
      width: 200,
      render: (_: unknown, record: AuditLogItem) => {
        const label = resolveSourceLabel(record)
        const route = record.client_route
        if (!label && !route) {
          return <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">—</span>
        }
        return (
          <div className="leading-tight">
            <div className="truncate text-[length:var(--fs-body)]" title={label || route || ''}>
              {label || route}
            </div>
            {route ? (
              <div className="truncate text-[length:var(--fs-caption)] text-[var(--color-steel)]" title={route}>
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
      ellipsis: true,
      render: (_: unknown, record: AuditLogItem) => (
        <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]" title={auditDiffSummary(record, 99)}>
          {auditDiffSummary(record)}
        </span>
      ),
    },
    {
      title: '操作时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 180,
      mono: true,
      render: (text: string) => new Date(text).toLocaleString(),
    },
  ]

  return (
    <DataTable<AuditLogItem>
      tableId="settings-audit-logs"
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
        placeholder: '搜索操作者姓名 / 账号',
      }}
      filters={[
        { key: 'pagePrefix', label: '所属模块', type: 'select', options: MODULE_OPTIONS },
        { key: 'action', label: '动作类型', type: 'select', options: ACTION_OPTIONS },
        { key: 'resourceType', label: '对象类型', type: 'select', options: RESOURCE_OPTIONS },
      ]}
      filterValues={{ pagePrefix, action, resourceType }}
      onFilterChange={(key, value) => {
        if (key === 'pagePrefix') setPagePrefix(value as string | undefined)
        if (key === 'action') setAction(value as string | undefined)
        if (key === 'resourceType') setResourceType(value as string | undefined)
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
        emptyText:
          action || resourceType || keyword || pagePrefix ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有符合筛选条件的记录，试试放宽条件" />
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有操作记录" />
          ),
      }}
      expandable={{
        expandedRowRender: (record: AuditLogItem) => {
          if (record.action === 'user.reset_password' || record.action === 'user.change_password') {
            return (
              <div>
                <SourceLine record={record} />
                <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">口令已更新（内容不展示）</span>
              </div>
            )
          }
          const rows = auditDiffRows(record)
          if (!rows.length) {
            return (
              <div>
                <SourceLine record={record} />
                <span className="text-[length:var(--fs-caption)] text-[var(--color-steel)]">无字段变更</span>
              </div>
            )
          }
          return (
            <div>
              <SourceLine record={record} />
              <table className="w-full text-[length:var(--fs-caption)]">
                <thead>
                  <tr className="text-left text-[var(--color-steel)]">
                    <th className="w-[200px] pb-1 font-normal">字段</th>
                    <th className="w-[38%] pb-1 font-normal">改前</th>
                    <th className="pb-1 font-normal">改后</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.field} className="border-t border-[var(--color-hairline)] align-top">
                      <td className="py-1.5 pr-3">{row.label}</td>
                      <td className="py-1.5 pr-3 break-all text-[var(--color-steel)]">{row.before}</td>
                      <td className="py-1.5 break-all">{row.after}</td>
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
        onChange: (nextPage, nextPageSize) => {
          setPage(nextPageSize === pageSize ? nextPage : 1)
          setPageSize(nextPageSize)
        },
      }}
    />
  )
}