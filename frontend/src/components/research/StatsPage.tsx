'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Progress, Spin } from 'antd'
import {
  ProjectOutlined,
  ExperimentOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons'
import {
  fetchStatsOverview,
  fetchProjectProgress,
  RdStatsOverview,
  RdProjectProgress,
} from '@/lib/api/client/research/rd-project'
import { STAGE_LABELS, TRACK_TYPE_LABELS } from '@/types/research/rd-project'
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

const STAGE_TONE: Record<string, StatusTone> = {
  initiation: 'brand',
  route_dev: 'info',
  optimization: 'warning',
  pilot: 'brand',
  validation: 'success',
  filing: 'success',
}

const STAGE_STATUS_LABELS: Record<string, string> = {
  initiation: '立项评审',
  route_dev: '路线开发中',
  optimization: '工艺优化中',
  pilot: '中试研究中',
  validation: '工艺验证中',
  filing: '申报准备中',
}

export function StatsPage() {
  const router = useRouter()
  const { message: msgApi } = useAppError()
  const [stats, setStats] = useState<RdStatsOverview | null>(null)
  const [progress, setProgress] = useState<RdProjectProgress[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    const loadData = async () => {
      setLoading(true)
      try {
        const [s, p] = await Promise.all([
          fetchStatsOverview(),
          fetchProjectProgress(),
        ])
        if (!cancelled) {
          setStats(s)
          setProgress(p)
        }
      } catch (e: unknown) {
        if (!cancelled) msgApi.error(formatError(e, '加载统计数据失败'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void loadData()
    return () => {
      cancelled = true
    }
  }, [msgApi])

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Spin size="large" />
      </div>
    )
  }

  if (!stats) return null

  const stageData = Object.entries(stats.projects.by_stage).map(([stage, count]) => ({
    key: stage,
    stage: STAGE_LABELS[stage as keyof typeof STAGE_LABELS] || stage,
    count,
    percentage: stats.projects.total > 0 ? Math.round((count / stats.projects.total) * 100) : 0,
  }))

  const trackTypeData = Object.entries(stats.tracks.by_type).map(([type, count]) => ({
    key: type,
    type: TRACK_TYPE_LABELS[type as keyof typeof TRACK_TYPE_LABELS] || type,
    count,
  }))

  const progressColumns: DataTableColumn<RdProjectProgress>[] = [
    {
      title: '项目名称',
      dataIndex: 'name',
      key: 'name',
      render: (val: string) => <span className="font-medium text-[var(--text-primary)]">{val}</span>,
    },
    {
      title: '当前阶段',
      dataIndex: 'current_stage',
      key: 'current_stage',
      width: 120,
      filterable: true,
      render: (stage: string | null) =>
        stage ? (
          <StatusBadge tone={STAGE_TONE[stage] ?? 'neutral'}>
            {STAGE_LABELS[stage as keyof typeof STAGE_LABELS] || stage}
          </StatusBadge>
        ) : (
          '—'
        ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (status: string, record) => {
        const stage = record.current_stage
        if (stage && STAGE_STATUS_LABELS[stage]) {
          return <StatusBadge tone={STAGE_TONE[stage] ?? 'brand'}>{STAGE_STATUS_LABELS[stage]}</StatusBadge>
        }
        const labelMap: Record<string, { label: string; tone: StatusTone }> = {
          initiation: { label: '立项', tone: 'brand' },
          active: { label: '进行中', tone: 'success' },
          completed: { label: '已完成', tone: 'neutral' },
          on_hold: { label: '已暂停', tone: 'warning' },
          terminated: { label: '已终止', tone: 'error' },
        }
        const meta = labelMap[status] || { label: status, tone: 'neutral' as StatusTone }
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '进度',
      dataIndex: 'progress',
      key: 'progress',
      width: 150,
      render: (p: number) => <Progress percent={p} size="small" strokeColor="var(--brand-primary)" />,
    },
    {
      title: '目标申报日期',
      dataIndex: 'target_filing_date',
      key: 'target_filing_date',
      width: 140,
      mono: true,
      render: (d: string | null) => d || '—',
    },
  ]

  return (
    <PageContainer variant="dashboard">
      <PageHeader title="研发统计" />

      <StatRow columns={3}>
        <StatCard
          label="研发项目"
          value={stats.projects.total}
          icon={<ProjectOutlined />}
          tone="brand"
          onClick={() => router.push('/research/projects')}
        />
        <StatCard
          label="研究项"
          value={stats.tracks.total}
          icon={<ExperimentOutlined />}
          tone="default"
          onClick={() => router.push('/research/research-tracks')}
        />
        <StatCard
          label="交付物模板"
          value={stats.deliverables.total}
          icon={<CheckCircleOutlined />}
          tone="success"
          onClick={() => router.push('/research/deliverable-templates')}
        />
      </StatRow>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard title="项目阶段分布" noPadding>
          <DataTable
            tableId="research-stage-dist"
            borderedContainer={false}
            showTools={false}
            defaultDensity="small"
            dataSource={stageData}
            rowKey="key"
            pagination={false}
            columns={[
              { title: '阶段', dataIndex: 'stage', key: 'stage' },
              { title: '数量', dataIndex: 'count', key: 'count', align: 'right', mono: true, width: 90 },
              {
                title: '占比',
                dataIndex: 'percentage',
                key: 'percentage',
                width: 160,
                render: (p: number) => <Progress percent={p} size="small" strokeColor="var(--brand-primary)" />,
              },
            ]}
          />
        </SectionCard>

        <SectionCard title="研究项类型分布" noPadding>
          <DataTable
            tableId="research-track-dist"
            borderedContainer={false}
            showTools={false}
            defaultDensity="small"
            dataSource={trackTypeData}
            rowKey="key"
            pagination={false}
            columns={[
              { title: '类型', dataIndex: 'type', key: 'type' },
              { title: '数量', dataIndex: 'count', key: 'count', align: 'right', mono: true, width: 100 },
            ]}
          />
        </SectionCard>
      </div>

      <DataTable<RdProjectProgress>
        tableId="research-project-progress"
        rowKey="id"
        columns={progressColumns}
        dataSource={progress}
        defaultDensity="small"
        localSearchPlaceholder="搜索项目名称"
        headerMeta={
          <span className="text-[14.5px] font-semibold text-[var(--text-primary)]">
            项目进度
          </span>
        }
        pagination={{ pageSize: 15 }}
      />
    </PageContainer>
  )
}
