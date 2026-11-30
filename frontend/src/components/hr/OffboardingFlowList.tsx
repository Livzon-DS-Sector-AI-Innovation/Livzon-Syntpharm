'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Alert, App, Badge, Button, Input, Select, Space, Table, Tag, Tooltip } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { ReloadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'

import { fetchOffboardingFlows } from '@/lib/api/client/hr'
import { isOffboardingMockEnabled, mockFlowList } from '@/lib/hr/offboardingMock'
import { PermissionGate } from '@/components/auth/PermissionGate'
import { PERM } from '@/lib/permissions/codes'
import type { OffboardingFlowSummary } from '@/types/hr'

interface Props {
  initialItems: OffboardingFlowSummary[]
  initialTotal: number
}

const STATUS_OPTIONS = [
  { value: 'approving', label: '审批中' },
  { value: 'rejected', label: '已驳回' },
  { value: 'handover_pending', label: '待交接' },
  { value: 'clearance_in_progress', label: '清退中' },
  { value: 'closing', label: '待办结' },
  { value: 'closed', label: '已办结' },
  { value: 'withdrawn', label: '已撤回' },
  { value: 'archived', label: '已归档' },
]

function formatElapsed(hours?: number | null): string {
  if (hours === null || hours === undefined) return '—'
  if (hours < 24) return `${hours.toFixed(1)} 小时`
  return `${(hours / 24).toFixed(1)} 天`
}

type BadgeStatus = 'success' | 'processing' | 'error' | 'default' | 'warning'

function statusColor(status: string): BadgeStatus {
  switch (status) {
    case 'approving':
      return 'processing'
    case 'rejected':
      return 'error'
    case 'withdrawn':
      return 'default'
    case 'closed':
    case 'archived':
      return 'success'
    case 'closing':
      return 'warning'
    case 'handover_pending':
    case 'clearance_in_progress':
      return 'warning'
    default:
      return 'default'
  }
}

export default function OffboardingFlowList({ initialItems, initialTotal }: Props) {
  const router = useRouter()
  const { message } = App.useApp()
  const mockEnabled = isOffboardingMockEnabled()
  const [keyword, setKeyword] = useState('')
  const [department, setDepartment] = useState('')
  const [status, setStatus] = useState<string | undefined>(undefined)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const initialData = useMemo(() => {
    if (keyword || department || status || page !== 1 || pageSize !== 20) return undefined
    if (!initialItems.length && !initialTotal) return undefined
    return { items: initialItems, total: initialTotal }
  }, [keyword, department, status, page, pageSize, initialItems, initialTotal])

  const { data, isFetching } = useQuery({
    queryKey: ['hr-offboarding-flows', { keyword, department, status, page, pageSize, mockEnabled }],
    queryFn: () => {
      const params = {
        keyword: keyword || undefined,
        department: department || undefined,
        status,
        page,
        page_size: pageSize,
      }
      if (mockEnabled) return mockFlowList(params)
      return fetchOffboardingFlows(params)
    },
    initialData,
    staleTime: 0,
    refetchInterval: 60_000,
  })

  const items = data?.items ?? []
  const latestSyncedAt = items.reduce<string | null>((latest, item) => {
    if (!item.last_synced_at) return latest
    return !latest || item.last_synced_at > latest ? item.last_synced_at : latest
  }, null)
  const syncErrorCount = items.filter((item) => item.sync_error).length

  const columns: ColumnsType<OffboardingFlowSummary> = [
    { title: '流程号', dataIndex: 'flow_no', width: 130 },
    {
      title: '姓名 / 部门',
      key: 'person',
      width: 180,
      render: (_, row) => (
        <div>
          <div>{row.name}</div>
          <div className="text-xs text-gray-500">
            {row.department_level1}
            {row.department_level2 ? ` / ${row.department_level2}` : ''}
          </div>
        </div>
      ),
    },
    { title: '离职类别', dataIndex: 'leave_category', width: 100 },
    {
      title: '当前节点',
      key: 'node',
      width: 170,
      render: (_, row) => (
        <Space size={4}>
          <span>{row.current_node_name ?? '—'}</span>
          {row.is_stuck ? <Tag color="red">卡点</Tag> : null}
          {row.is_overdue && !row.is_stuck ? <Tag color="orange">超时</Tag> : null}
        </Space>
      ),
    },
    {
      title: '进入时间',
      dataIndex: 'current_node_entered_at',
      width: 160,
      render: (value: string | null) => (value ? new Date(value).toLocaleString('zh-CN') : '—'),
    },
    {
      title: '停留时长',
      dataIndex: 'elapsed_hours',
      width: 100,
      render: (value: number | null) => formatElapsed(value),
    },
    {
      title: '下一责任人',
      dataIndex: 'next_owner_names',
      width: 140,
      render: (value: string[] | null) => (value && value.length ? value.join('、') : '—'),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (value: string, row) => <Badge status={statusColor(value)} text={row.status_label} />,
    },
    {
      title: '提示',
      key: 'warnings',
      width: 90,
      render: (_, row) => (
        <Space size={4}>
          {row.missing_fields && row.missing_fields.length > 0 ? (
            <Tooltip title={`缺少：${row.missing_fields.join('、')}`}>
              <Tag color="orange">缺字段</Tag>
            </Tooltip>
          ) : null}
          {row.sync_error ? (
            <Tooltip title={row.sync_error}>
              <Tag color="red">同步异常</Tag>
            </Tooltip>
          ) : null}
        </Space>
      ),
    },
  ]

  return (
    <div className="space-y-3">
      <Alert
        type="info"
        showIcon
        message="审批节点与签字责任以飞书为准，平台只读同步；清退、离职证明与台账回写在本平台办理。"
      />
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2">
        <Space wrap size={16} className="text-xs text-gray-600">
          <span>最近同步：{latestSyncedAt ? new Date(latestSyncedAt).toLocaleString('zh-CN') : '—'}</span>
          <span>当前页同步异常：{syncErrorCount} 条</span>
          {mockEnabled ? <Tag color="orange">演示数据</Tag> : null}
        </Space>
        <PermissionGate code={PERM.offboardingManage}>
          <Button
            size="small"
            icon={<ReloadOutlined />}
            onClick={() => message.info('全量同步接口接入后可用；当前可在流程详情页单条刷新。')}
          >
            同步飞书全部流程
          </Button>
        </PermissionGate>
      </div>
      <Space wrap>
        <Input.Search
          allowClear
          placeholder="姓名 / 流程号 / 部门 / 岗位"
          style={{ width: 260 }}
          onSearch={(value) => {
            setKeyword(value.trim())
            setPage(1)
          }}
        />
        <Input
          allowClear
          placeholder="部门筛选"
          style={{ width: 180 }}
          onChange={(event) => {
            setDepartment(event.target.value.trim())
            setPage(1)
          }}
        />
        <Select
          allowClear
          placeholder="状态"
          style={{ width: 160 }}
          options={STATUS_OPTIONS}
          onChange={(value) => {
            setStatus(value)
            setPage(1)
          }}
        />
      </Space>
      <Table<OffboardingFlowSummary>
        rowKey="id"
        size="middle"
        loading={isFetching}
        columns={columns}
        dataSource={items}
        scroll={{ x: 1280 }}
        pagination={{
          current: page,
          pageSize,
          total: data?.total ?? 0,
          showSizeChanger: true,
          onChange: (nextPage, nextSize) => {
            setPage(nextPage)
            setPageSize(nextSize)
          },
        }}
        onRow={(row) => ({
          style: { cursor: 'pointer' },
          onClick: () => router.push(`/hr/offboarding/flows/${row.id}`),
        })}
      />
    </div>
  )
}