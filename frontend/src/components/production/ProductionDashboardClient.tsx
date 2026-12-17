'use client'

import { useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { Spin } from 'antd'
import { useQuery } from '@tanstack/react-query'
import {
  AppstoreOutlined,
  ProjectOutlined,
  FileTextOutlined,
  HistoryOutlined,
  BarChartOutlined,
  ArrowRightOutlined,
} from '@ant-design/icons'
import {
  DataTable,
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
  StatRow,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui'
import { getBatches } from '@/actions/production'
import { unwrapPaginated } from '@/lib/api/envelope'
import { queryKeys } from '@/lib/query/keys'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { BATCH_STATUS, productionStatusMeta } from '@/lib/production/status-map'
import { BatchStatus } from '@/types/production'

interface DashboardStats {
  totalBatches: number
  inProgressBatches: number
  completedBatches: number
  draftBatches: number
}

interface BatchRecord {
  id: string
  batch_no: string
  product_name?: string
  product_code: string
  status: string
}

const menuItems = [
  {
    key: '/production/batches',
    title: '批次管理',
    description: '批次档案管理、状态流转',
    icon: <AppstoreOutlined />,
  },
  {
    key: '/production/plan',
    title: '生产计划',
    description: '月/周生产排程管理',
    icon: <ProjectOutlined />,
  },
  {
    key: '/production/process',
    title: '工艺规程',
    description: '工艺规程主数据、版本管理',
    icon: <FileTextOutlined />,
  },
  {
    key: '/production/records',
    title: '生产记录',
    description: '电子批记录、操作日志',
    icon: <HistoryOutlined />,
  },
  {
    key: '/production/balance',
    title: '物料平衡',
    description: '投入产出平衡计算',
    icon: <BarChartOutlined />,
  },
]

export function ProductionDashboardClient() {
  const router = useRouter()

  const { data, isLoading: loading, isError, error, refetch } = useQuery({
    queryKey: queryKeys.productionDashboard,
    queryFn: async () => {
      const response = await getBatches({ page_size: 100 })
      return unwrapPaginated<BatchRecord>(response).items
    },
  })

  // 计数由批次列表派生（useMemo），不在 effect 里 setState
  const batches = useMemo(() => data ?? [], [data])
  const stats = useMemo<DashboardStats>(
    () => ({
      totalBatches: batches.length,
      inProgressBatches: batches.filter((b) => b.status === BatchStatus.IN_PROGRESS).length,
      completedBatches: batches.filter((b) => b.status === BatchStatus.COMPLETED).length,
      draftBatches: batches.filter((b) => b.status === BatchStatus.DRAFT).length,
    }),
    [batches],
  )
  const recentBatches = useMemo(() => batches.slice(0, 5), [batches])

  const recentColumns: DataTableColumn<BatchRecord>[] = [
    {
      title: '批次号',
      dataIndex: 'batch_no',
      key: 'batch_no',
      mono: true,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 80,
      render: (status: string) => {
        const meta = productionStatusMeta(BATCH_STATUS, status)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
  ]

  return (
    <PageContainer variant="dashboard">
      <PageHeader title="生产管理概览" subtitle="实时监控生产运营状态" />

      {loading ? (
        <div className="flex justify-center py-12">
          <Spin size="large" />
        </div>
      ) : isError ? (
        <DataUnavailable error={error} onRetry={() => void refetch()} />
      ) : (
        <>
          <StatRow columns={4}>
            <StatCard label="总批次" value={stats.totalBatches} tone="brand" />
            <StatCard label="执行中" value={stats.inProgressBatches} tone="warning" />
            <StatCard label="已完成" value={stats.completedBatches} tone="success" />
            <StatCard label="草稿" value={stats.draftBatches} />
          </StatRow>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
            <div className="xl:col-span-3">
              <SectionCard title="快速入口" className="h-full">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {menuItems.map((item) => (
                    <div
                      key={item.key}
                      className="flex cursor-pointer items-start gap-3 rounded-lg border border-[var(--border-subtle)] p-4 transition-colors hover:border-[var(--brand-primary)]"
                      onClick={() => router.push(item.key)}
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-tint)] text-lg text-[var(--brand-primary)]">
                        {item.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-[var(--text-primary)]">{item.title}</span>
                        <span className="block text-xs text-[var(--text-secondary)]">{item.description}</span>
                      </span>
                      <ArrowRightOutlined className="mt-1 text-[var(--text-tertiary)]" />
                    </div>
                  ))}
                </div>
              </SectionCard>
            </div>

            <div className="xl:col-span-2">
              <SectionCard
                title="最近批次"
                className="h-full"
                extra={<a onClick={() => router.push('/production/batches')}>查看全部</a>}
              >
                <DataTable<BatchRecord>
                  tableId="production-recent-batches"
                  columns={recentColumns}
                  dataSource={recentBatches}
                  rowKey="id"
                  pagination={false}
                  showTools={false}
                  className="cursor-pointer"
                  onRow={() => ({
                    onClick: () => router.push('/production/batches'),
                  })}
                />
              </SectionCard>
            </div>
          </div>
        </>
      )}
    </PageContainer>
  )
}