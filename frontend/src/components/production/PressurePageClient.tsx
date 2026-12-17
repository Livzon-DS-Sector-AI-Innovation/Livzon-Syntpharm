'use client'

import { useRouter } from 'next/navigation'
import { Spin } from 'antd'
import { useQuery } from '@tanstack/react-query'
import {
  FormOutlined,
  CameraOutlined,
  UnorderedListOutlined,
  EnvironmentOutlined,
  AuditOutlined,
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
import { getPressureDashboard, getMergedPressureRecords } from '@/actions/pressure'
import { unwrapPaginated, unwrapResponse } from '@/lib/api/envelope'
import { queryKeys } from '@/lib/query/keys'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import type { DashboardStats, MergedPressureRow } from '@/types/pressure'
import {
  PRESSURE_AUDIT_STATUS,
  productionStatusMeta,
} from '@/lib/production/status-map'

const menuItems = [
  {
    key: '/production/pressure/records',
    title: '数据记录',
    description: '压差记录查看、筛选、导出',
    icon: <UnorderedListOutlined />,
  },
  {
    key: '/production/pressure/manual-input',
    title: '手动录入',
    description: '矩阵表格批量录入压差',
    icon: <FormOutlined />,
  },
  {
    key: '/production/pressure/ocr-input',
    title: 'OCR 识别',
    description: '拍照识别纸质记录',
    icon: <CameraOutlined />,
  },
  {
    key: '/production/pressure/point-management',
    title: '位点管理',
    description: '维护位点编号与区域',
    icon: <EnvironmentOutlined />,
  },
  {
    key: '/production/pressure/audit',
    title: '审核管理',
    description: '审核/驳回压差记录',
    icon: <AuditOutlined />,
  },
]

export function PressurePageClient() {
  const router = useRouter()
  const { data: dashboard, isLoading: loading, isError, error, refetch } = useQuery({
    queryKey: queryKeys.pressureDashboard,
    queryFn: async () => {
      const [statsRes, recordsRes] = await Promise.all([
        getPressureDashboard(),
        getMergedPressureRecords({ page: 1, page_size: 5 }),
      ])
      return {
        stats: unwrapResponse<DashboardStats>(statsRes),
        records: unwrapPaginated<MergedPressureRow>(recordsRes).items,
      }
    },
  })

  const stats: DashboardStats = dashboard?.stats ?? {
    today_count: 0,
    pending_count: 0,
    last_record_time: null,
  }
  const recentRecords = dashboard?.records ?? []

  const recentColumns: DataTableColumn<MergedPressureRow>[] = [
    {
      title: '位点编号',
      dataIndex: 'point_id',
      key: 'point_id',
      mono: true,
    },
    {
      title: '区域',
      dataIndex: 'area',
      key: 'area',
    },
    {
      title: '日期',
      dataIndex: 'date',
      key: 'date',
      mono: true,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 80,
      render: (status: string) => {
        const meta = productionStatusMeta(PRESSURE_AUDIT_STATUS, status)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
  ]

  return (
    <PageContainer variant="dashboard">
      <PageHeader title="压差统计" subtitle="车间压差巡检记录管理" />

      {loading ? (
        <div className="flex justify-center py-12">
          <Spin size="large" />
        </div>
      ) : isError ? (
        <DataUnavailable error={error} onRetry={() => void refetch()} />
      ) : (
        <>
          <StatRow columns={3}>
            <StatCard label="今日记录" value={stats.today_count} tone="brand" />
            <StatCard label="待审核" value={stats.pending_count} tone="warning" />
            <StatCard
              label="最后记录时间"
              value={
                stats.last_record_time
                  ? new Date(stats.last_record_time).toLocaleString('zh-CN')
                  : '暂无'
              }
            />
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
                title="最近记录"
                className="h-full"
                extra={
                  <a onClick={() => router.push('/production/pressure/records')}>查看全部</a>
                }
              >
                <DataTable<MergedPressureRow>
                  tableId="production-recent-pressure-records"
                  columns={recentColumns}
                  dataSource={recentRecords}
                  rowKey={(r) => `${r.point_id}-${r.date}`}
                  pagination={false}
                  showTools={false}
                  className="cursor-pointer"
                  onRow={() => ({
                    onClick: () => router.push('/production/pressure/records'),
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