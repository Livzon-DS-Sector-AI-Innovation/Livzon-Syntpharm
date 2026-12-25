'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Button, Input, Space, Typography } from 'antd'
import { EyeOutlined, SyncOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'

import { DataUnavailable } from '@/components/common/DataUnavailable'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { UserLabel } from '@/components/common/UserAvatar'
import {
  DataTable,
  PageContainer,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
  type FilterFieldConfig,
} from '@/components/ui'
import { triggerOffboardingSyncAction } from '@/actions/hr'
import { useListRefresh } from '@/hooks/useListRefresh'
import { useOffboardingAccess } from '@/hooks/useOffboardingAccess'
import { usePollingJob } from '@/hooks/usePollingJob'
import { useUrlFilterState } from '@/hooks/useUrlFilterState'
import { fetchOffboardingFlows, fetchOffboardingJob } from '@/lib/api/client/hr'
import { getStatusMeta, OFFBOARDING_FLOW_STATUS } from '@/lib/hr/offboarding-status'
import { queryKeys } from '@/lib/query/keys'
import type { OffboardingFlowSummary } from '@/types/hr'
import OffboardingTabs from './OffboardingTabs'

interface OffboardingFlowListClientProps {
  initialItems: OffboardingFlowSummary[]
  initialTotal: number
}

const STATUS_OPTIONS = [
  { label: '审批中', value: 'approving' },
  { label: '已驳回', value: 'rejected' },
  { label: '已撤回', value: 'withdrawn' },
  { label: '待交接', value: 'handover_pending' },
  { label: '清退中', value: 'clearance_in_progress' },
  { label: '待办结', value: 'closing' },
  { label: '已办结', value: 'closed' },
  { label: '已归档', value: 'archived' },
]

const CATEGORY_OPTIONS = [
  { label: '主动离职', value: '主动离职' },
  { label: '实习生离职', value: '实习生离职' },
]

function fmtTime(val?: string | null): string {
  if (!val) return '—'
  return val.slice(0, 16).replace('T', ' ')
}

export default function OffboardingFlowListClient({
  initialItems,
  initialTotal,
}: OffboardingFlowListClientProps) {
  const access = useOffboardingAccess()
  const refreshList = useListRefresh()
  const [syncJobId, setSyncJobId] = useState<string | null>(null)
  const [syncStartedAt, setSyncStartedAt] = useState<number | null>(null)
  const [syncError, setSyncError] = useState<unknown>(null)

  const [filters, setFilters, resetFilters] = useUrlFilterState({
    defaults: {
      keyword: '',
      status: '',
      department_level1: '',
      leave_category: '',
      only_stuck: '',
      page: 1,
      page_size: 20,
    },
    transientKeys: ['page', 'page_size'],
  })

  const isDefaultQuery =
    !filters.keyword &&
    !filters.status &&
    !filters.department_level1 &&
    !filters.leave_category &&
    !filters.only_stuck &&
    filters.page === 1 &&
    filters.page_size === 20

  const initialData = useMemo(() => {
    if (!isDefaultQuery) return undefined
    return { items: initialItems, total: initialTotal, page: 1, page_size: 20 }
  }, [isDefaultQuery, initialItems, initialTotal])

  const query = useQuery({
    queryKey: queryKeys.hrOffboardingFlows(filters),
    queryFn: () =>
      fetchOffboardingFlows({
        keyword: filters.keyword || undefined,
        status: filters.status || undefined,
        department_level1: filters.department_level1 || undefined,
        leave_category: filters.leave_category || undefined,
        only_stuck: filters.only_stuck === 'true' ? true : undefined,
        page: Number(filters.page) || 1,
        page_size: Number(filters.page_size) || 20,
      }),
    initialData,
    staleTime: 0,
  })

  const job = usePollingJob({
    jobId: syncJobId,
    startedAt: syncStartedAt,
    queryKey: queryKeys.hrOffboardingJob(syncJobId ?? 'none'),
    fetchJob: fetchOffboardingJob,
  })

  const handleSync = async () => {
    setSyncError(null)
    try {
      const id = await triggerOffboardingSyncAction()
      setSyncJobId(id)
      setSyncStartedAt(Date.now())
    } catch (err) {
      setSyncError(err)
    }
  }

  const filterFields: FilterFieldConfig[] = [
    {
      key: 'status',
      type: 'select',
      label: '流程状态',
      placeholder: '全部状态',
      options: STATUS_OPTIONS,
    },
    {
      key: 'leave_category',
      type: 'select',
      label: '离职类别',
      placeholder: '全部类别',
      options: CATEGORY_OPTIONS,
    },
    {
      key: 'department_level1',
      type: 'custom',
      label: '一级部门',
      render: (val, onChange) => (
        <Input
          allowClear
          placeholder="例：生产部"
          value={String(val ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      ),
    },
    {
      key: 'only_stuck',
      type: 'select',
      label: '卡点筛选',
      placeholder: '全部流程',
      options: [{ label: '仅看卡点流程', value: 'true' }],
    },
  ]

  const columns: DataTableColumn<OffboardingFlowSummary>[] = [
    {
      title: '流程编号',
      dataIndex: 'flow_no',
      key: 'flow_no',
      width: 150,
      render: (val: string, record) => (
        <Link href={`/hr/offboarding/flows/${record.id}`} className="font-medium text-[var(--brand-primary)]">
          {val}
        </Link>
      ),
    },
    {
      title: '姓名',
      dataIndex: 'name',
      key: 'name',
      width: 120,
      render: (name: string) => <UserLabel name={name || '—'} avatarSize="small" />,
    },
    {
      title: '部门',
      key: 'dept',
      width: 190,
      render: (_: unknown, record) =>
        [record.department_level1, record.department_level2].filter(Boolean).join(' / ') || '—',
    },
    {
      title: '离职类别',
      dataIndex: 'leave_category',
      key: 'leave_category',
      width: 110,
      render: (val: string | null) => val || '—',
    },
    {
      title: '当前状态',
      dataIndex: 'status',
      key: 'status',
      width: 110,
      render: (val: string) => {
        const meta = getStatusMeta(OFFBOARDING_FLOW_STATUS, val)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '当前节点',
      dataIndex: 'current_node_name',
      key: 'current_node_name',
      width: 160,
      render: (val: string | null, record) => (
        <Space size="small">
          <span>{val || '—'}</span>
          {record.is_stuck && <StatusBadge tone="error">卡点 {record.stuck_workdays}d</StatusBadge>}
        </Space>
      ),
    },
    {
      title: '当前责任人',
      key: 'next_owners',
      width: 160,
      render: (_: unknown, record) => {
        const names = record.next_owner_names ?? []
        if (names.length === 0) return <Typography.Text type="secondary">—</Typography.Text>
        return (
          <Space size="small" wrap>
            {names.slice(0, 2).map((n) => (
              <UserLabel key={n} name={n} avatarSize="small" />
            ))}
          </Space>
        )
      },
    },
    {
      title: '预计离职日',
      dataIndex: 'leave_date',
      key: 'leave_date',
      width: 120,
      render: (_: unknown, record) => record.leave_date || record.expect_leave_date || '—',
    },
    {
      title: '创建时间',
      key: 'created_at',
      width: 150,
      render: (_: unknown, record) => fmtTime(record.created_at),
    },
    {
      title: '更新时间',
      key: 'updated_at',
      width: 150,
      render: (_: unknown, record) => fmtTime(record.updated_at),
    },
    {
      title: '操作',
      key: 'action',
      width: 90,
      fixed: 'right',
      render: (_: unknown, record) => (
        <Link href={`/hr/offboarding/flows/${record.id}`}>
          <Button type="link" size="small" icon={<EyeOutlined />}>
            详情
          </Button>
        </Link>
      ),
    },
  ]

  const items = query.data?.items ?? []
  const total = query.data?.total ?? 0

  return (
    <PageContainer variant="list">
      <PageHeader
        title="离职流程"
        subtitle="同步飞书主动/实习生离职审批，跟踪 10 步清退与办结回流"
        breadcrumbs={[
          { label: '人事管理', href: '/hr' },
          { label: '离职管理', href: '/hr/offboarding' },
          { label: '离职流程' },
        ]}
      />
      <OffboardingTabs />

      {Boolean(syncError) && <ErrorAlert error={syncError} />}

      {job.phase === 'done' && (
        <div className="rounded-lg bg-[var(--color-surface-soft)] px-4 py-2 text-[var(--sem-success)]">
          飞书审批同步已完成。
          <Button
            type="link"
            size="small"
            onClick={() => {
              setSyncJobId(null)
              setSyncStartedAt(null)
              void refreshList([queryKeys.hrOffboardingFlows()])
            }}
          >
            刷新列表
          </Button>
        </div>
      )}

      {query.isError ? (
        <DataUnavailable title="离职流程列表加载失败" onRetry={() => void query.refetch()} />
      ) : (
        <DataTable<OffboardingFlowSummary>
          rowKey="id"
          columns={columns}
          dataSource={items}
          loading={query.isFetching}
          search={{
            value: filters.keyword,
            placeholder: '搜索姓名、流程编号、部门或岗位',
            onChange: (val) => setFilters({ keyword: val, page: 1 }),
          }}
          filters={filterFields}
          filterValues={{
            status: filters.status || undefined,
            leave_category: filters.leave_category || undefined,
            department_level1: filters.department_level1 || undefined,
            only_stuck: filters.only_stuck || undefined,
          }}
          onFilterChange={(key, val) => setFilters({ [key]: val ? String(val) : '', page: 1 })}
          onResetFilters={resetFilters}
          toolbarExtra={
            access.canManage ? (
              <Button
                type="primary"
                icon={<SyncOutlined />}
                loading={job.phase === 'running'}
                onClick={() => void handleSync()}
              >
                立即同步
              </Button>
            ) : undefined
          }
          pagination={{
            current: Number(filters.page) || 1,
            pageSize: Number(filters.page_size) || 20,
            total,
            showTotal: (t) => `共 ${t} 条`,
            onChange: (nextPage, nextPageSize) => setFilters({ page: nextPage, page_size: nextPageSize }),
          }}
        />
      )}
    </PageContainer>
  )
}
