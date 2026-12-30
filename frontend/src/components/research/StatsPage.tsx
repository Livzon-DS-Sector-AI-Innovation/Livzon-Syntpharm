'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import {
  Card,
  Row,
  Col,
  Statistic,
  Table,
  Tag,
  Progress,
  Spin,
} from 'antd'
import {ProjectOutlined, PlayCircleOutlined, CheckCircleOutlined} from '@ant-design/icons'
import { PageHeader } from '@/components/ui'
import { queryKeys } from '@/lib/query/keys'
import { fetchStatsOverview, fetchProjectProgress, RdProjectProgress } from '@/lib/api/client/research/rd-project'
import { STAGE_LABELS, TRACK_TYPE_LABELS } from '@/types/research/rd-project'

const stageColorMap: Record<string, string> = {
  initiation: 'blue',
  route_dev: 'purple',
  optimization: 'orange',
  pilot: 'cyan',
  validation: 'green',
  filing: 'pink',
}

const _typeColorMap: Record<string, string> = {
  impurity: 'red',
  crystal_form: 'purple',
  stability: 'cyan',
  quality_standard: 'blue',
  custom: 'default',
}

export function StatsPage() {
  const { message: msgApi } = useAppError()

  const { data, isLoading: loading } = useQuery({
    queryKey: queryKeys.researchStats,
    queryFn: async () => {
      try {
        const [stats, progress] = await Promise.all([
          fetchStatsOverview(),
          fetchProjectProgress(),
        ])
        return { stats, progress }
      } catch (e: unknown) {
        msgApi.error(formatError(e, '加载统计数据失败'))
        throw e
      }
    },
  })

  const stats = data?.stats ?? null
  const progress = data?.progress ?? []

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: 100 }}>
        <Spin size="large" />
      </div>
    )
  }

  if (!stats) return null

  // 三张概览卡片的统计口径（后端 stats/overview 的 projects 维度，已含全部在研与历史项目）：
  // - 研发项目：项目总数
  // - 进行中：状态为「进行中」的项目数
  // - 已完成：状态为「已完成全部研发阶段」的项目数
  // by_status 在 OpenAPI 契约中是 {[key: string]: unknown}，此处收窄为数值。
  const byStatus = (stats.projects.by_status ?? {}) as Record<string, number | undefined>
  const activeCount = byStatus.active ?? 0
  const completedCount = byStatus.completed ?? 0

  // Stage distribution table data
  const totalProjects = Number(stats.projects?.total ?? 0)
  const stageData = Object.entries((stats.projects?.by_stage as Record<string, number> | undefined) ?? {}).map(
    ([stage, count]) => ({
      key: stage,
      stage: STAGE_LABELS[stage as keyof typeof STAGE_LABELS] || stage,
      count,
      percentage: totalProjects > 0 ? Math.round((count / totalProjects) * 100) : 0,
    }),
  )

  // Track type distribution
  const trackTypeData = Object.entries((stats.tracks?.by_type as Record<string, number> | undefined) ?? {}).map(
    ([type, count]) => ({
      key: type,
      type: TRACK_TYPE_LABELS[type as keyof typeof TRACK_TYPE_LABELS] || type,
      count,
    }),
  )

  // Project progress columns
  const progressColumns = [
    {
      title: '项目名称',
      dataIndex: 'name',
      key: 'name',
    },
    {
      title: '当前阶段',
      dataIndex: 'current_stage',
      key: 'current_stage',
      render: (stage: string | null) => stage ? (
        <Tag color={stageColorMap[stage]}>
          {STAGE_LABELS[stage as keyof typeof STAGE_LABELS] || stage}
        </Tag>
      ) : '-',
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (status: string, record: RdProjectProgress) => {
        // status 现在可由项目表单写入，直接展示真实状态；
        // 仅当状态缺失时才回退到「按当前阶段推导」的历史展示口径。
        const stage = record.current_stage
        const stageStatusLabels: Record<string, string> = {
          initiation: '立项管理中',
          route_dev: '路线开发中',
          optimization: '工艺优化中',
          pilot: '中试研究中',
          validation: '工艺验证中',
          filing: '注册申报中',
        }
        const stageStatusColors: Record<string, string> = {
          initiation: 'blue',
          route_dev: 'purple',
          optimization: 'orange',
          pilot: 'cyan',
          validation: 'green',
          filing: 'pink',
        }
        if (!status && stage && stageStatusLabels[stage]) {
          return <Tag color={stageStatusColors[stage]}>{stageStatusLabels[stage]}</Tag>
        }
        const statusLabels: Record<string, string> = {
          initiation: '未启动',
          active: '进行中',
          completed: '已完成',
          on_hold: '已暂停',
          terminated: '已终止',
        }
        const statusColors: Record<string, string> = {
          initiation: 'blue',
          active: 'green',
          completed: 'default',
          on_hold: 'orange',
          terminated: 'red',
        }
        return <Tag color={statusColors[status]}>{statusLabels[status] || status}</Tag>
      },
    },
    {
      title: '进度',
      dataIndex: 'progress',
      key: 'progress',
      render: (p: number) => <Progress percent={p} size="small" style={{ width: 120 }} />,
    },
    {
      title: '目标申报日期',
      dataIndex: 'target_filing_date',
      key: 'target_filing_date',
      render: (d: string | null) => d || '-',
    },
  ]

  return (
    <div>
      <PageHeader title="研发统计" subtitle="研发模块数据概览和项目进度统计" className="mb-4" />

      {/* Overview Cards */}
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={12} md={6}>
          <Link href="/research/projects" style={{ display: 'block' }}>
            <Card hoverable>
              <Statistic
                title="研发项目"
                value={stats.projects.total}
                prefix={<ProjectOutlined />}
                styles={{ content: { color: '#1677ff' } }}
              />
            </Card>
          </Link>
        </Col>
        <Col xs={12} sm={12} md={6}>
          <Link href="/research/projects?status=active" style={{ display: 'block' }}>
            <Card hoverable>
              <Statistic
                title="进行中"
                value={activeCount}
                prefix={<PlayCircleOutlined />}
                styles={{ content: { color: '#52c41a' } }}
              />
            </Card>
          </Link>
        </Col>
        <Col xs={12} sm={12} md={6}>
          <Link href="/research/projects?status=completed" style={{ display: 'block' }}>
            <Card hoverable>
              <Statistic
                title="已完成"
                value={completedCount}
                prefix={<CheckCircleOutlined />}
                styles={{ content: { color: 'var(--text-secondary)' } }}
              />
            </Card>
          </Link>
        </Col>
      </Row>

      {/* Distribution Charts */}
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={24} md={12}>
          <Card title="项目阶段分布">
            <Table
              scroll={{ x: "max-content" }}
              dataSource={stageData}
              columns={[
                { title: '阶段', dataIndex: 'stage', key: 'stage' },
                { title: '数量', dataIndex: 'count', key: 'count' },
                {
                  title: '占比',
                  dataIndex: 'percentage',
                  key: 'percentage',
                  render: (p: number) => <Progress percent={p} size="small" />,
                },
              ]}
              rowKey="key"
              pagination={false}
              size="small"
            />
          </Card>
        </Col>
        <Col xs={24} md={12}>
          <Card title="研究项类型分布">
            <Table
              scroll={{ x: "max-content" }}
              dataSource={trackTypeData}
              columns={[
                { title: '类型', dataIndex: 'type', key: 'type' },
                { title: '数量', dataIndex: 'count', key: 'count' },
              ]}
              rowKey="key"
              pagination={false}
              size="small"
            />
          </Card>
        </Col>
      </Row>

      {/* Project Progress */}
      <Card title="项目进度">
        <Table
          scroll={{ x: "max-content" }}
          dataSource={progress}
          columns={progressColumns}
          rowKey="id"
          pagination={false}
          size="small"
        />
      </Card>
    </div>
  )
}
