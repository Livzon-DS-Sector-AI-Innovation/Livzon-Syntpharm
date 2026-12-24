'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Button, Space, Typography } from 'antd'
import { BellOutlined, EyeOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'

import { DataUnavailable } from '@/components/common/DataUnavailable'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { UserLabel } from '@/components/common/UserAvatar'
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
import { EChart, seriesColor, withChartTheme } from '@/components/ui/charts'
import { sendOffboardingRemindAction } from '@/actions/hr'
import { useOffboardingAccess } from '@/hooks/useOffboardingAccess'
import { fetchOffboardingBoard } from '@/lib/api/client/hr'
import { getStatusMeta, OFFBOARDING_FLOW_STATUS } from '@/lib/hr/offboarding-status'
import { queryKeys } from '@/lib/query/keys'
import type { OffboardingBoardData, OffboardingFlowSummary } from '@/types/hr'
import OffboardingTabs from './OffboardingTabs'

interface OffboardingBoardClientProps {
  initialBoard: OffboardingBoardData
}

export default function OffboardingBoardClient({ initialBoard }: OffboardingBoardClientProps) {
  const access = useOffboardingAccess()
  const [selectedDept, setSelectedDept] = useState<string>('')
  const [remindError, setRemindError] = useState<unknown>(null)
  const [remindingId, setRemindingId] = useState<string | null>(null)
  const [remindedNotice, setRemindedNotice] = useState<string | null>(null)

  const query = useQuery({
    queryKey: queryKeys.hrOffboardingBoard(selectedDept || 'all'),
    queryFn: () => fetchOffboardingBoard(selectedDept ? { department_level1: selectedDept } : undefined),
    initialData: selectedDept ? undefined : initialBoard,
    staleTime: 0,
  })

  const board = query.data ?? initialBoard
  const byDept = useMemo(() => board.by_department ?? [], [board.by_department])
  const stuckFlows = board.stuck_flows ?? []

  const chartOption = useMemo(
    () =>
      withChartTheme({
        tooltip: { trigger: 'axis' },
        legend: { data: ['在办数', '卡点数'] },
        xAxis: {
          type: 'category',
          data: byDept.map((d) => d.department_level1),
          axisLabel: { interval: 0, rotate: byDept.length > 5 ? 20 : 0 },
        },
        yAxis: { type: 'value', minInterval: 1 },
        series: [
          {
            name: '在办数',
            type: 'bar',
            data: byDept.map((d) => d.in_progress_count),
            itemStyle: { color: seriesColor(0) },
          },
          {
            name: '卡点数',
            type: 'bar',
            data: byDept.map((d) => d.stuck_count),
            itemStyle: { color: seriesColor(4) },
          },
        ],
      }),
    [byDept],
  )

  const handleQuickRemind = async (flowId: string) => {
    setRemindError(null)
    setRemindedNotice(null)
    setRemindingId(flowId)
    try {
      const res = await sendOffboardingRemindAction({ flow_id: flowId, include_leader: true })
      setRemindedNotice(res.message || '催办已发送')
    } catch (err) {
      setRemindError(err)
    } finally {
      setRemindingId(null)
    }
  }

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
      title: '一级部门',
      dataIndex: 'department_level1',
      key: 'department_level1',
      width: 150,
      render: (val: string | null) => val || '—',
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 110,
      render: (val: string) => {
        const meta = getStatusMeta(OFFBOARDING_FLOW_STATUS, val)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '卡点节点',
      dataIndex: 'current_node_name',
      key: 'current_node_name',
      width: 160,
      render: (val: string | null) => val || '—',
    },
    {
      title: '停留工作日',
      dataIndex: 'stuck_workdays',
      key: 'stuck_workdays',
      width: 110,
      align: 'right',
      render: (val: number) => <StatusBadge tone="error">{val} 天</StatusBadge>,
    },
    {
      title: '当前责任人',
      key: 'owners',
      width: 160,
      render: (_: unknown, record) =>
        (record.next_owner_names ?? []).length > 0 ? (
          <Space size="small" wrap>
            {(record.next_owner_names ?? []).slice(0, 2).map((n) => (
              <UserLabel key={n} name={n} avatarSize="small" />
            ))}
          </Space>
        ) : (
          <Typography.Text type="secondary">—</Typography.Text>
        ),
    },
    {
      title: '操作',
      key: 'action',
      width: 150,
      fixed: 'right',
      render: (_: unknown, record) => (
        <Space size="small">
          <Link href={`/hr/offboarding/flows/${record.id}`}>
            <Button type="link" size="small" icon={<EyeOutlined />}>
              查看
            </Button>
          </Link>
          {access.canManage && (
            <Button
              type="link"
              size="small"
              icon={<BellOutlined />}
              loading={remindingId === record.id}
              onClick={() => void handleQuickRemind(record.id)}
            >
              催办上级
            </Button>
          )}
        </Space>
      ),
    },
  ]

  return (
    <PageContainer variant="dashboard">
      <PageHeader
        title="离职卡点看板"
        subtitle={`按工作日历排除周末与节假日，计入调休补班日；超过 ${board.stats.threshold_workdays} 个工作日自动标红`}
        breadcrumbs={[
          { label: '人事管理', href: '/hr' },
          { label: '离职管理', href: '/hr/offboarding' },
          { label: '离职卡点看板' },
        ]}
      />
      <OffboardingTabs />

      {Boolean(remindError) && <ErrorAlert error={remindError} />}
      {remindedNotice && (
        <div className="rounded-lg bg-[var(--color-surface-soft)] px-4 py-2 text-[var(--sem-success)]">
          {remindedNotice}
        </div>
      )}

      {query.isError ? (
        <DataUnavailable title="看板数据加载失败" onRetry={() => void query.refetch()} />
      ) : (
        <>
          <StatRow>
            <StatCard label="在办流程" value={board.stats.in_progress_count} />
            <StatCard
              label="卡点流程"
              value={board.stats.stuck_count}
              tone={board.stats.stuck_count > 0 ? 'error' : 'success'}
            />
            <StatCard label="审批中" value={board.stats.approving_count} />
            <StatCard label="清退中" value={board.stats.clearance_count} />
            <StatCard label="待办结" value={board.stats.closing_count} />
          </StatRow>

          <SectionCard
            title="各部门在办与卡点分布"
            subtitle={selectedDept ? `当前已下钻：${selectedDept}` : '点击部门按钮筛选明细'}
            extra={
              selectedDept ? (
                <Button size="small" onClick={() => setSelectedDept('')}>
                  清除筛选
                </Button>
              ) : undefined
            }
          >
            {byDept.length === 0 ? (
              <Typography.Text type="secondary">暂无在办离职流程</Typography.Text>
            ) : (
              <>
                <EChart option={chartOption} height={280} ariaLabel="各部门离职流程在办与卡点柱状图" />
                <div className="mt-3 flex flex-wrap gap-2">
                  {byDept.map((d) => (
                    <Button
                      key={d.department_level1}
                      size="small"
                      type={selectedDept === d.department_level1 ? 'primary' : 'default'}
                      onClick={() =>
                        setSelectedDept((prev) => (prev === d.department_level1 ? '' : d.department_level1))
                      }
                    >
                      {d.department_level1}（{d.stuck_count}/{d.in_progress_count}）
                    </Button>
                  ))}
                </div>
              </>
            )}
          </SectionCard>

          <SectionCard title={selectedDept ? `${selectedDept} · 卡点明细` : '卡点明细'}>
            <DataTable<OffboardingFlowSummary>
              rowKey="id"
              columns={columns}
              dataSource={stuckFlows}
              loading={query.isFetching}
              pagination={false}
            />
          </SectionCard>
        </>
      )}
    </PageContainer>
  )
}
