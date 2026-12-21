'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { Button } from 'antd'
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { PageHeader } from '@/components/ui'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import type { DeviationLedgerStatistics } from '@/types/quality'
import { DeviationDistributionCharts } from './DeviationDistributionCharts'
import { DeviationStatCards } from './DeviationStatCards'
import { DEVIATION_OVERDUE_HINT } from './constants'

interface DeviationDashboardProps {
  /** 首屏统计由 Server Component 取好；为 null 表示后端取数失败（降级为空态） */
  initialStatistics: DeviationLedgerStatistics | null
}

export function DeviationDashboard({ initialStatistics }: DeviationDashboardProps) {
  const router = useRouter()
  const [isRefreshing, startRefresh] = useTransition()

  const handleRefresh = () => {
    startRefresh(() => {
      router.refresh()
    })
  }

  return (
    <div className="flex flex-col gap-5">
      {/* 面包屑由 PageHeader 提升到 AppShell 的统一面包屑，页面内不再单独渲染 */}
      <PageHeader
        title="偏差管理"
        subtitle="偏差从发现到关闭的看板入口，看整体态势后可直接下钻台账或新建偏差"
        breadcrumbs={[{ label: '质量管理', href: '/quality' }, { label: '偏差管理' }]}
        actions={
          <>
            <Button icon={<ReloadOutlined />} loading={isRefreshing} onClick={handleRefresh}>
              刷新
            </Button>
            <Link href="/quality/deviation/new">
              <Button type="primary" icon={<PlusOutlined />}>
                新建偏差
              </Button>
            </Link>
          </>
        }
      />

      {initialStatistics === null ? (
        // 取数失败渲染降级区块，而不是用 0 值和空图冒充「暂无数据」
        <DataUnavailable
          description="统计接口未返回数据，看板暂不可用；可重试，或直接进入偏差台账查看明细。"
          onRetry={handleRefresh}
        />
      ) : (
        <>
          <DeviationStatCards statistics={initialStatistics} loading={isRefreshing} />
          <DeviationDistributionCharts statistics={initialStatistics} />
        </>
      )}

      <div className="flex items-start gap-2 rounded-xl border border-[var(--color-hairline-soft)] bg-[var(--color-surface-soft)] px-4 py-3">
        <span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--color-warning)]" />
        <p className="text-[length:var(--fs-caption)] leading-5 text-[var(--color-slate)]">{DEVIATION_OVERDUE_HINT}</p>
      </div>
    </div>
  )
}