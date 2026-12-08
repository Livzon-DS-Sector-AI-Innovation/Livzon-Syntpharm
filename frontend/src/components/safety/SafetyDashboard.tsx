'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Drawer } from 'antd'
import {
  WarningOutlined,
  RobotOutlined,
  ArrowRightOutlined,
  ClockCircleOutlined,
} from '@ant-design/icons'
import type { SpecialOperationReport, DailyRiskReport, TrainingRecord } from '@/types/safety'
import {
  DataTable,
  EmptyState,
  PageContainer,
  PageHeader,
  StatCard,
  StatRow,
  StatusBadge,
  type DataTableColumn,
  type StatusTone,
} from '@/components/ui'

export interface DashboardData {
  openHazardCount: number
  unfinishedIdentCount: number
  expiringCerts: TrainingRecord[]
  todaySpecialOps: SpecialOperationReport[]
  todayDailyRisks: DailyRiskReport[]
}

interface TodayRiskRow {
  key: string
  source: 'special_op' | 'daily_risk'
  sourceLabel: string
  operationType: string
  operationDescription: string
  riskLevel: string
  location: string
  department: string
  responsiblePerson: string
  timeRange: string
  status: string
}

const OP_TYPE_LABELS: Record<string, string> = {
  hot_work: '动火作业',
  confined_space: '受限空间',
  height_work: '高处作业',
  temporary_electricity: '临时用电',
  blind_plate: '盲板抽堵',
  excavation: '动土作业',
  lifting: '起重吊装',
  pipeline: '管线打开',
}

function opTypeLabel(type: string): string {
  return OP_TYPE_LABELS[type] || type
}

function riskLevelTone(level?: string): { tone: StatusTone; label: string } {
  const l = level ?? ''
  if (l.includes('一') || l.includes('重大') || l.includes('1')) return { tone: 'error', label: l || '一级' }
  if (l.includes('二') || l.includes('较大') || l.includes('2')) return { tone: 'warning', label: l || '二级' }
  if (l.includes('三') || l.includes('一般') || l.includes('3')) return { tone: 'info', label: l || '三级' }
  if (l.includes('四') || l.includes('低') || l.includes('4')) return { tone: 'success', label: l || '四级' }
  return { tone: 'neutral', label: l || '—' }
}

function certExpiryMeta(expiry?: string): { tone: StatusTone; text: string } {
  if (!expiry) return { tone: 'neutral', text: '未知' }
  const days = Math.ceil((new Date(expiry).getTime() - Date.now()) / 86400000)
  if (days < 0) return { tone: 'error', text: '已过期' }
  if (days <= 7) return { tone: 'error', text: `${days}天后到期` }
  return { tone: 'warning', text: `${days}天后到期` }
}

export default function SafetyDashboard({ data }: { data: DashboardData }) {
  const router = useRouter()
  const [certDrawerOpen, setCertDrawerOpen] = useState(false)

  const hasAlerts = data.expiringCerts.length > 0

  const certColumns: DataTableColumn<TrainingRecord>[] = [
    { title: '姓名', dataIndex: 'employee_name', key: 'name', width: 100, render: (v) => v || '—' },
    { title: '部门', dataIndex: 'department', key: 'dept', width: 110, filterable: true, render: (v) => v || '—' },
    { title: '岗位', dataIndex: 'position', key: 'position', width: 110, render: (v) => v || '—' },
    { title: '证书编号', dataIndex: 'certificate_no', key: 'cert_no', width: 150, mono: true, render: (v) => v || '—' },
    {
      title: '到期时间',
      dataIndex: 'certificate_expiry',
      key: 'expiry',
      width: 120,
      mono: true,
      render: (v: string) => (v ? new Date(v).toLocaleDateString('zh-CN') : '—'),
    },
    {
      title: '状态',
      dataIndex: 'certificate_expiry',
      key: 'status',
      width: 115,
      render: (v: string) => {
        const meta = certExpiryMeta(v)
        return <StatusBadge tone={meta.tone}>{meta.text}</StatusBadge>
      },
    },
  ]

  const todayRisks: TodayRiskRow[] = [
    ...data.todaySpecialOps.map((r) => {
      const rl = riskLevelTone(r.risk_level)
      return {
        key: `so-${r.id}`,
        source: 'special_op' as const,
        sourceLabel: '特殊作业',
        operationType: opTypeLabel(r.operation_type),
        operationDescription: r.work_description || '—',
        riskLevel: rl.label,
        location: r.location || '—',
        department: r.department || '—',
        responsiblePerson: r.work_leader_name || r.guardian_name || '—',
        timeRange:
          [r.planned_start_time, r.planned_end_time]
            .filter(Boolean)
            .map((t) => (t ? new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : ''))
            .join(' – ') || '—',
        status: r.status,
      }
    }),
    ...data.todayDailyRisks.map((r) => {
      const rl = riskLevelTone(r.risk_level)
      return {
        key: `dr-${r.id}`,
        source: 'daily_risk' as const,
        sourceLabel: '每日报备',
        operationType: r.operation_description.slice(0, 14) + (r.operation_description.length > 14 ? '…' : ''),
        operationDescription: r.operation_description,
        riskLevel: rl.label,
        location: r.location || '—',
        department: r.department || '—',
        responsiblePerson: r.responsible_person || r.applicant_name || '—',
        timeRange:
          [r.planned_start_time, r.planned_end_time]
            .filter(Boolean)
            .map((t) => (t ? new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : ''))
            .join(' – ') || '—',
        status: r.status,
      }
    }),
  ]

  const riskColumns: DataTableColumn<TodayRiskRow>[] = [
    {
      title: '作业内容',
      dataIndex: 'operationType',
      key: 'operationType',
      ellipsis: true,
      render: (val: string, row) => (
        <span className="font-medium text-[var(--text-primary)]" title={row.operationDescription}>
          {val}
        </span>
      ),
    },
    {
      title: '风险等级',
      dataIndex: 'riskLevel',
      key: 'riskLevel',
      width: 105,
      filterable: true,
      render: (val: string) => {
        const meta = riskLevelTone(val)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    { title: '作业地点', dataIndex: 'location', key: 'location', width: 130, ellipsis: true },
    { title: '部门', dataIndex: 'department', key: 'department', width: 115, filterable: true },
    { title: '负责人 / 监护人', dataIndex: 'responsiblePerson', key: 'responsiblePerson', width: 135 },
    { title: '时段', dataIndex: 'timeRange', key: 'timeRange', width: 115, mono: true },
    {
      title: '来源',
      dataIndex: 'sourceLabel',
      key: 'sourceLabel',
      width: 100,
      filterable: true,
      render: (val: string, row) => (
        <StatusBadge tone={row.source === 'special_op' ? 'brand' : 'info'} hideDot>
          {val}
        </StatusBadge>
      ),
    },
  ]

  return (
    <PageContainer variant="dashboard">
      <PageHeader title="安全管理总览" />

      {hasAlerts && (
        <button
          type="button"
          onClick={() => setCertDrawerOpen(true)}
          className="flex w-full cursor-pointer items-center gap-3 rounded-[var(--radius-panel)] border border-[var(--sem-warning-bd)] bg-[var(--sem-warning-bg)] px-4 py-3 text-left transition-opacity hover:opacity-90"
        >
          <ClockCircleOutlined className="text-[16px] text-[var(--sem-warning)]" />
          <span className="flex-1 text-[13.5px] font-medium text-[var(--sem-warning)]">
            {data.expiringCerts.length} 个培训证书即将到期
          </span>
          <ArrowRightOutlined className="text-[12px] text-[var(--sem-warning)]" />
        </button>
      )}

      <StatRow columns={3}>
        <StatCard
          label="未关闭隐患"
          value={data.openHazardCount}
          suffix="条"
          icon={<WarningOutlined />}
          tone={data.openHazardCount > 0 ? 'warning' : 'success'}
          onClick={() => router.push('/safety/hazard')}
        />
        <StatCard
          label="即将到期证书"
          value={data.expiringCerts.length}
          suffix="张"
          icon={<ClockCircleOutlined />}
          tone={data.expiringCerts.length > 0 ? 'error' : 'success'}
          onClick={() => setCertDrawerOpen(true)}
        />
        <StatCard
          label="待完成危险源辨识"
          value={data.unfinishedIdentCount}
          suffix="条"
          icon={<RobotOutlined />}
          tone={data.unfinishedIdentCount > 0 ? 'brand' : 'success'}
          onClick={() => router.push('/safety/hazard-identification')}
        />
      </StatRow>

      <DataTable<TodayRiskRow>
        tableId="safety-today-risks"
        rowKey="key"
        columns={riskColumns}
        dataSource={todayRisks}
        localSearchPlaceholder="搜索作业内容 / 地点 / 部门"
        pagination={false}
        headerMeta={
          <div className="flex items-center gap-2">
            <span className="text-[14.5px] font-semibold text-[var(--text-primary)]">
              今日关键风险作业
            </span>
            {todayRisks.length > 0 && (
              <StatusBadge tone="error" hideDot>{todayRisks.length} 项</StatusBadge>
            )}
          </div>
        }
        locale={{
          emptyText: <EmptyState compact description="今日暂无风险作业" />,
        }}
        onRow={(row) => ({
          onClick: () => router.push(row.source === 'special_op' ? '/safety/special-ops' : '/safety/risk-reporting'),
          style: { cursor: 'pointer' },
        })}
      />

      <Drawer
        title={
          <span className="inline-flex items-center gap-2">
            <span>即将到期证书</span>
            <StatusBadge tone="warning" hideDot>{data.expiringCerts.length} 张</StatusBadge>
          </span>
        }
        placement="right"
        size="large"
        open={certDrawerOpen}
        onClose={() => setCertDrawerOpen(false)}
      >
        {data.expiringCerts.length === 0 ? (
          <EmptyState description="暂无即将到期的证书" />
        ) : (
          <DataTable<TrainingRecord>
            tableId="safety-expiring-certs"
            rowKey="id"
            columns={certColumns}
            dataSource={data.expiringCerts}
            localSearchPlaceholder="搜索姓名 / 部门 / 证书编号"
            borderedContainer={false}
            pagination={false}
          />
        )}
      </Drawer>
    </PageContainer>
  )
}
