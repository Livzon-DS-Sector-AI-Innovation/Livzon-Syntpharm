'use client'

import Link from 'next/link'
import { Button, Space, Typography } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'

import { DataUnavailable } from '@/components/common/DataUnavailable'
import {
  DataTable,
  PageContainer,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui'
import { fetchMyOffboardingFlows } from '@/lib/api/client/hr'
import { getStatusMeta, OFFBOARDING_FLOW_STATUS } from '@/lib/hr/offboarding-status'
import { queryKeys } from '@/lib/query/keys'
import type { OffboardingFlowSummary } from '@/types/hr'
import OffboardingTabs from './OffboardingTabs'

interface MyOffboardingClientProps {
  initialItems: OffboardingFlowSummary[]
  initialTotal: number
  applyUrl: string
}

function fmtTime(val?: string | null): string {
  if (!val) return '—'
  return val.slice(0, 16).replace('T', ' ')
}

export default function MyOffboardingClient({ initialItems, initialTotal, applyUrl }: MyOffboardingClientProps) {
  const query = useQuery({
    queryKey: queryKeys.hrMyOffboardingFlows({ page: 1, page_size: 20 }),
    queryFn: () => fetchMyOffboardingFlows({ page: 1, page_size: 20 }),
    initialData: { items: initialItems, total: initialTotal },
    staleTime: 0,
  })

  const columns: DataTableColumn<OffboardingFlowSummary>[] = [
    {
      title: '流程编号',
      dataIndex: 'flow_no',
      key: 'flow_no',
      width: 160,
    },
    {
      title: '离职类别',
      dataIndex: 'leave_category',
      key: 'leave_category',
      width: 120,
      render: (v: string | null) => v || '—',
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (val: string) => {
        const meta = getStatusMeta(OFFBOARDING_FLOW_STATUS, val)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '当前节点',
      dataIndex: 'current_node_name',
      key: 'current_node_name',
      width: 180,
      render: (v: string | null) => v || '—',
    },
    {
      title: '预计离职日',
      key: 'expect_leave_date',
      width: 130,
      render: (_: unknown, record) => record.leave_date || record.expect_leave_date || '—',
    },
    {
      title: '当前责任人',
      key: 'owners',
      render: (_: unknown, record) =>
        (record.next_owner_names ?? []).length > 0 ? (
          (record.next_owner_names ?? []).join('、')
        ) : (
          <Typography.Text type="secondary">—</Typography.Text>
        ),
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
      key: 'actions',
      width: 110,
      render: (_: unknown, record) => (
        <Link href={`/hr/offboarding/my/${record.id}`}>
          <Button type="link" size="small" className="px-0">
            查看节点
          </Button>
        </Link>
      ),
    },
  ]

  const items = query.data?.items ?? []

  return (
    <PageContainer variant="list">
      <PageHeader
        title="我的离职"
        subtitle="发起离职审批并查看本人离职流程的节点进度"
        breadcrumbs={[
          { label: '人事管理', href: '/hr' },
          { label: '离职管理', href: '/hr/offboarding' },
          { label: '我的离职' },
        ]}
      />
      <OffboardingTabs />

      {query.isError ? (
        <DataUnavailable title="我的离职记录加载失败" onRetry={() => void query.refetch()} />
      ) : (
        <DataTable<OffboardingFlowSummary>
          rowKey="id"
          columns={columns}
          dataSource={items}
          loading={query.isFetching}
          toolbarExtra={
            <Space size="small">
              {applyUrl ? (
                <Button type="primary" icon={<PlusOutlined />} href={applyUrl} target="_blank">
                  发起离职审批
                </Button>
              ) : (
                <Button type="primary" icon={<PlusOutlined />} disabled>
                  发起离职审批
                </Button>
              )}
            </Space>
          }
          pagination={false}
        />
      )}
    </PageContainer>
  )
}
