'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button, Spin } from 'antd'
import {
  AppstoreOutlined,
  ProjectOutlined,
  FileTextOutlined,
  HistoryOutlined,
  BarChartOutlined,
  ArrowRightOutlined,
  SyncOutlined,
  CheckCircleOutlined,
  EditOutlined,
} from '@ant-design/icons'
import { getBatches } from '@/actions/production'
import { BatchStatus } from '@/types/production'
import {
  DataTable,
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
  StatRow,
  StatusBadge,
  type DataTableColumn,
  type StatusTone,
} from '@/components/ui'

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

const QUICK_LINKS = [
  { key: '/production/batches', title: '批次管理', icon: <AppstoreOutlined /> },
  { key: '/production/plan', title: '生产计划', icon: <ProjectOutlined /> },
  { key: '/production/process', title: '工艺规程', icon: <FileTextOutlined /> },
  { key: '/production/records', title: '生产记录', icon: <HistoryOutlined /> },
  { key: '/production/balance', title: '物料平衡', icon: <BarChartOutlined /> },
]

const STATUS_META: Record<string, { tone: StatusTone; label: string }> = {
  draft: { tone: 'neutral', label: '草稿' },
  released: { tone: 'brand', label: '已下达' },
  in_progress: { tone: 'warning', label: '执行中' },
  completed: { tone: 'success', label: '已完成' },
  cancelled: { tone: 'error', label: '已取消' },
}

export function ProductionDashboardClient() {
  const router = useRouter()
  const [stats, setStats] = useState<DashboardStats>({
    totalBatches: 0,
    inProgressBatches: 0,
    completedBatches: 0,
    draftBatches: 0,
  })
  const [recentBatches, setRecentBatches] = useState<BatchRecord[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    const loadDashboardData = async () => {
      try {
        const response = await getBatches({ page_size: 100 })
        if (!cancelled && response.code === 200) {
          const batches = response.data || []
          setStats({
            totalBatches: batches.length,
            inProgressBatches: batches.filter((b: BatchRecord) => b.status === BatchStatus.IN_PROGRESS).length,
            completedBatches: batches.filter((b: BatchRecord) => b.status === BatchStatus.COMPLETED).length,
            draftBatches: batches.filter((b: BatchRecord) => b.status === BatchStatus.DRAFT).length,
          })
          setRecentBatches(batches.slice(0, 8))
        }
      } catch (error) {
        console.error('Failed to load dashboard data:', error)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void loadDashboardData()
    return () => {
      cancelled = true
    }
  }, [])

  const recentColumns: DataTableColumn<BatchRecord>[] = [
    {
      title: '批次号',
      dataIndex: 'batch_no',
      key: 'batch_no',
      mono: true,
    },
    {
      title: '产品编码',
      dataIndex: 'product_code',
      key: 'product_code',
      mono: true,
      render: (val: string) => val || '—',
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 110,
      filterable: true,
      render: (status: string) => {
        const meta = STATUS_META[status] || { tone: 'neutral' as StatusTone, label: status }
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
  ]

  return (
    <PageContainer variant="dashboard">
      <PageHeader title="生产管理概览" />

      {loading ? (
        <div className="flex justify-center py-14">
          <Spin size="large" />
        </div>
      ) : (
        <>
          <StatRow columns={4}>
            <StatCard
              label="总批次"
              value={stats.totalBatches}
              icon={<AppstoreOutlined />}
              tone="brand"
              onClick={() => router.push('/production/batches')}
            />
            <StatCard
              label="执行中"
              value={stats.inProgressBatches}
              icon={<SyncOutlined />}
              tone="warning"
              onClick={() => router.push('/production/batches')}
            />
            <StatCard
              label="已完成"
              value={stats.completedBatches}
              icon={<CheckCircleOutlined />}
              tone="success"
              onClick={() => router.push('/production/batches')}
            />
            <StatCard
              label="草稿"
              value={stats.draftBatches}
              icon={<EditOutlined />}
              tone="default"
              onClick={() => router.push('/production/batches')}
            />
          </StatRow>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <SectionCard title="功能入口" className="lg:col-span-5">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
                {QUICK_LINKS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => router.push(item.key)}
                    className="io-card-interactive group flex w-full cursor-pointer items-center gap-3 px-3.5 py-3 text-left"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--brand-tint)] text-[16px] text-[var(--brand-primary)] transition-colors group-hover:bg-[var(--brand-primary)] group-hover:text-white">
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1 text-[14px] font-medium text-[var(--text-primary)] group-hover:text-[var(--brand-primary)]">
                      {item.title}
                    </span>
                    <ArrowRightOutlined className="text-[12px] text-[var(--text-tertiary)] opacity-0 transition-all group-hover:translate-x-0.5 group-hover:text-[var(--brand-primary)] group-hover:opacity-100" />
                  </button>
                ))}
              </div>
            </SectionCard>

            <div className="lg:col-span-7">
              <DataTable<BatchRecord>
                tableId="production-recent-batches"
                rowKey="id"
                columns={recentColumns}
                dataSource={recentBatches}
                pagination={false}
                showTools={false}
                headerMeta={
                  <div className="flex items-center justify-between">
                    <span className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                      最近批次
                    </span>
                    <Button
                      type="link"
                      size="small"
                      onClick={() => router.push('/production/batches')}
                    >
                      查看全部 →
                    </Button>
                  </div>
                }
                onRow={(record) => ({
                  onClick: () => router.push(`/production/batches?selected=${record.id}`),
                  style: { cursor: 'pointer' },
                })}
              />
            </div>
          </div>
        </>
      )}
    </PageContainer>
  )
}
