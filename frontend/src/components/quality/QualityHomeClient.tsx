'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import dayjs from 'dayjs'
import { Button, Spin } from 'antd'
import {
  ReloadOutlined,
  MonitorOutlined,
  ExperimentOutlined,
  WarningOutlined,
  ExclamationCircleOutlined,
  ClockCircleOutlined,
  DatabaseOutlined,
  FileTextOutlined,
  RightOutlined,
  ArrowRightOutlined,
  BarChartOutlined,
  AppstoreOutlined,
} from '@ant-design/icons'
import { fetchQualityInstruments, fetchQualityReagents } from '@/lib/api/client/quality'
import {
  EmptyState,
  PageContainer,
  PageHeader,
  SectionCard,
  StatCard,
  StatRow,
  StatusBadge,
  type StatusTone,
} from '@/components/ui'

const QUICK_LINKS = [
  { href: '/quality/static-data/hplc-reference', label: '对照品管理', icon: <ExperimentOutlined /> },
  { href: '/quality/static-data/medium', label: '培养基管理', icon: <AppstoreOutlined /> },
  { href: '/quality/static-data/chrom-column', label: '色谱柱管理', icon: <BarChartOutlined /> },
  { href: '/quality/static-data/storage-condition', label: '贮存条件', icon: <DatabaseOutlined /> },
  { href: '/quality/reagent', label: '试剂管理', icon: <ExperimentOutlined /> },
  { href: '/quality/instrument/list', label: '仪器管理', icon: <MonitorOutlined /> },
]

function getDaysTone(days: number): StatusTone {
  if (days <= 7) return 'error'
  if (days <= 14) return 'warning'
  return 'success'
}

export default function QualityHomeClient() {
  const { data: instrumentData, isLoading: instrumentLoading, refetch: refetchInstruments } = useQuery({
    queryKey: ['quality-dashboard-instruments'],
    queryFn: fetchQualityInstruments,
  })

  const { data: reagentData, isLoading: reagentLoading, refetch: refetchReagents } = useQuery({
    queryKey: ['quality-dashboard-reagents'],
    queryFn: fetchQualityReagents,
  })

  const items = instrumentData || []
  const reagentItems = reagentData || []
  const now = dayjs()

  const instrumentStats = {
    total: items.length,
    active: items.filter((i) => i.is_active).length,
    overdue: items.filter((i) => i.valid_until && dayjs(i.valid_until).isBefore(now)).length,
    warning: items.filter((i) => {
      if (!i.valid_until) return false
      if (dayjs(i.valid_until).isBefore(now)) return false
      const daysUntil = dayjs(i.valid_until).diff(now, 'day')
      return daysUntil >= 0 && daysUntil <= 30
    }).length,
  }

  const upcomingInstruments = items
    .filter((i) => {
      if (!i.valid_until) return false
      if (dayjs(i.valid_until).isBefore(now)) return false
      const daysUntil = dayjs(i.valid_until).diff(now, 'day')
      return daysUntil >= 0 && daysUntil <= 30
    })
    .sort((a, b) => dayjs(a.valid_until).unix() - dayjs(b.valid_until).unix())
    .slice(0, 5)
    .map((i) => ({
      id: i.id,
      instrument_no: i.instrument_no,
      instrument_name: i.instrument_name,
      valid_until: i.valid_until,
      days_remaining: dayjs(i.valid_until).diff(now, 'day'),
    }))

  const reagentStats = {
    total: reagentItems.length,
    available: reagentItems.filter((i) => i.status === 'available').length,
    expired: reagentItems.filter((i) => i.expiration_date && dayjs(i.expiration_date).isBefore(now)).length,
    expiring_soon: reagentItems.filter((i) => {
      if (!i.expiration_date) return false
      if (dayjs(i.expiration_date).isBefore(now)) return false
      const daysUntil = dayjs(i.expiration_date).diff(now, 'day')
      return daysUntil >= 0 && daysUntil <= 30
    }).length,
  }

  const expiringReagents = reagentItems
    .filter((i) => {
      if (!i.expiration_date) return false
      if (dayjs(i.expiration_date).isBefore(now)) return false
      const daysUntil = dayjs(i.expiration_date).diff(now, 'day')
      return daysUntil >= 0 && daysUntil <= 30
    })
    .sort((a, b) => dayjs(a.expiration_date).unix() - dayjs(b.expiration_date).unix())
    .slice(0, 5)
    .map((i) => ({
      id: i.id,
      reagent_name: i.reagent_name,
      lot_no: i.lot_no,
      expiration_date: i.expiration_date,
      days_remaining: dayjs(i.expiration_date).diff(now, 'day'),
    }))

  const loading = instrumentLoading || reagentLoading
  const loadAllStats = () => {
    void refetchInstruments()
    void refetchReagents()
  }

  const instrumentAlertCount = instrumentStats.warning + instrumentStats.overdue
  const reagentAlertCount = reagentStats.expiring_soon + reagentStats.expired

  return (
    <PageContainer variant="dashboard">
      <PageHeader
        title="质量管理中心"
        actions={
          <Button icon={<ReloadOutlined />} onClick={loadAllStats} loading={loading}>
            刷新
          </Button>
        }
      />

      <Spin spinning={loading}>
        <div className="space-y-4">
          {/* 4 列核心指标 */}
          <StatRow columns={4}>
            <StatCard
              label="在用 / 仪器总数"
              value={instrumentStats.active}
              suffix={`/ ${instrumentStats.total}`}
              icon={<MonitorOutlined />}
              tone="brand"
            />
            <StatCard
              label="仪器即将到期 / 超期"
              value={instrumentAlertCount}
              icon={<WarningOutlined />}
              tone={instrumentStats.overdue > 0 ? 'error' : instrumentStats.warning > 0 ? 'warning' : 'success'}
            />
            <StatCard
              label="可用 / 试剂总数"
              value={reagentStats.available}
              suffix={`/ ${reagentStats.total}`}
              icon={<ExperimentOutlined />}
              tone="success"
            />
            <StatCard
              label="试剂临期 / 过期"
              value={reagentAlertCount}
              icon={<ClockCircleOutlined />}
              tone={reagentStats.expired > 0 ? 'error' : reagentStats.expiring_soon > 0 ? 'warning' : 'success'}
            />
          </StatRow>

          {/* 三大业务概览 */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <SectionCard
              title="仪器校准"
              extra={
                <Link
                  href="/quality/instrument/list"
                  className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--brand-primary)] hover:underline"
                >
                  管理 <RightOutlined className="text-[10px]" />
                </Link>
              }
            >
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-[8px] bg-[var(--bg-subtle)] p-3">
                  <div className="text-[12px] text-[var(--text-secondary)]">即将到期</div>
                  <div className="tabular-nums-strict mt-1 text-[20px] font-semibold text-[var(--sem-warning)]">
                    {instrumentStats.warning}
                  </div>
                </div>
                <div className="rounded-[8px] bg-[var(--bg-subtle)] p-3">
                  <div className="text-[12px] text-[var(--text-secondary)]">已超期</div>
                  <div className="tabular-nums-strict mt-1 text-[20px] font-semibold text-[var(--sem-error)]">
                    {instrumentStats.overdue}
                  </div>
                </div>
              </div>
            </SectionCard>

            <SectionCard
              title="试剂与标准品"
              extra={
                <Link
                  href="/quality/reagent"
                  className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--brand-primary)] hover:underline"
                >
                  管理 <RightOutlined className="text-[10px]" />
                </Link>
              }
            >
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-[8px] bg-[var(--bg-subtle)] p-3">
                  <div className="text-[12px] text-[var(--text-secondary)]">即将过期</div>
                  <div className="tabular-nums-strict mt-1 text-[20px] font-semibold text-[var(--sem-warning)]">
                    {reagentStats.expiring_soon}
                  </div>
                </div>
                <div className="rounded-[8px] bg-[var(--bg-subtle)] p-3">
                  <div className="text-[12px] text-[var(--text-secondary)]">已过期</div>
                  <div className="tabular-nums-strict mt-1 text-[20px] font-semibold text-[var(--sem-error)]">
                    {reagentStats.expired}
                  </div>
                </div>
              </div>
            </SectionCard>

            <SectionCard title="偏差管理" extra={<FileTextOutlined className="text-[var(--brand-primary)]" />}>
              <div className="flex flex-col gap-2">
                <Link
                  href="/quality/deviation"
                  className="flex items-center justify-between rounded-[7px] bg-[var(--bg-subtle)] px-3 py-2 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--brand-tint)] hover:text-[var(--brand-primary)]"
                >
                  <span>偏差看盘</span>
                  <ArrowRightOutlined className="text-[11px]" />
                </Link>
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href="/quality/deviation/ledger"
                    className="flex items-center justify-between rounded-[7px] bg-[var(--bg-subtle)] px-3 py-2 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--brand-tint)] hover:text-[var(--brand-primary)]"
                  >
                    <span>偏差台账</span>
                    <ArrowRightOutlined className="text-[11px]" />
                  </Link>
                  <Link
                    href="/quality/deviation/new"
                    className="flex items-center justify-between rounded-[7px] bg-[var(--brand-tint)] px-3 py-2 text-[13px] font-medium text-[var(--brand-primary)] transition-colors hover:bg-[var(--brand-primary)] hover:text-white"
                  >
                    <span>新建偏差</span>
                    <ArrowRightOutlined className="text-[11px]" />
                  </Link>
                </div>
              </div>
            </SectionCard>
          </div>

          {/* 预警与快捷入口 */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <SectionCard
              title="仪器校准预警"
              extra={
                instrumentAlertCount > 0 ? (
                  <StatusBadge tone="warning" hideDot>{instrumentAlertCount}</StatusBadge>
                ) : undefined
              }
            >
              {upcomingInstruments.length > 0 ? (
                <div className="space-y-2">
                  {upcomingInstruments.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-[7px] bg-[var(--bg-subtle)] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                          {item.instrument_name}
                        </div>
                        <div className="mono-code truncate text-[11.5px] text-[var(--text-tertiary)]">
                          {item.instrument_no}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="mono-code text-[12px] text-[var(--text-secondary)]">
                          {dayjs(item.valid_until).format('MM-DD')}
                        </span>
                        <StatusBadge tone={getDaysTone(item.days_remaining)} hideDot>
                          {item.days_remaining}天
                        </StatusBadge>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState compact description="暂无预警" />
              )}
            </SectionCard>

            <SectionCard
              title="试剂过期预警"
              extra={
                reagentAlertCount > 0 ? (
                  <StatusBadge tone="warning" hideDot>{reagentAlertCount}</StatusBadge>
                ) : undefined
              }
            >
              {expiringReagents.length > 0 ? (
                <div className="space-y-2">
                  {expiringReagents.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-[7px] bg-[var(--bg-subtle)] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                          {item.reagent_name}
                        </div>
                        <div className="mono-code truncate text-[11.5px] text-[var(--text-tertiary)]">
                          {item.lot_no}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="mono-code text-[12px] text-[var(--text-secondary)]">
                          {dayjs(item.expiration_date).format('MM-DD')}
                        </span>
                        <StatusBadge tone={getDaysTone(item.days_remaining)} hideDot>
                          {item.days_remaining}天
                        </StatusBadge>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState compact description="暂无预警" />
              )}
            </SectionCard>

            <SectionCard title="快捷入口" extra={<ExclamationCircleOutlined className="hidden" />}>
              <div className="grid grid-cols-2 gap-2.5">
                {QUICK_LINKS.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="io-card-interactive group flex items-center gap-2.5 px-3 py-2.5"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[7px] bg-[var(--brand-tint)] text-[14px] text-[var(--brand-primary)] transition-colors group-hover:bg-[var(--brand-primary)] group-hover:text-white">
                      {link.icon}
                    </span>
                    <span className="truncate text-[13px] font-medium text-[var(--text-primary)] group-hover:text-[var(--brand-primary)]">
                      {link.label}
                    </span>
                  </Link>
                ))}
              </div>
            </SectionCard>
          </div>
        </div>
      </Spin>
    </PageContainer>
  )
}
