'use client'

import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { Button } from 'antd'
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { PageHeader } from '@/components/ui'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { fetchDeviationStatistics } from '@/lib/api/client/quality'
import { queryKeys } from '@/lib/query/keys'
import type { DeviationLedgerStatistics } from '@/types/quality'
import { DeviationOverviewPanels } from './DeviationOverviewPanels'
import { DeviationStatCards } from './DeviationStatCards'

interface DeviationDashboardProps {
  /** 首屏统计由 Server Component 取好；为 null 表示后端取数失败（降级为空态） */
  initialStatistics: DeviationLedgerStatistics | null
}

/** 看盘轮询间隔：15 秒拉一次统计，实时动态随下一次取数自动进入事件流 */
const DASHBOARD_REFRESH_MS = 15_000

export function DeviationDashboard({ initialStatistics }: DeviationDashboardProps) {
  const query = useQuery({
    queryKey: queryKeys.deviationDashboard,
    queryFn: fetchDeviationStatistics,
    initialData: initialStatistics ?? undefined,
    refetchInterval: DASHBOARD_REFRESH_MS,
  })
  const statistics = query.data

  const handleRefresh = () => {
    void query.refetch()
  }

  return (
    <div className="flex flex-col gap-5">
      {/* 面包屑由 PageHeader 提升到 AppShell 的统一面包屑，页面内不再单独渲染 */}
      <PageHeader
        title="质量事件平台"
        subtitle="公司质量事件（偏差、缺陷、OOS/OOT）的统一登记、调查与整改闭环平台"
        breadcrumbs={[{ label: '质量管理', href: '/quality' }, { label: '质量事件平台' }]}
        actions={
          <>
            <Button icon={<ReloadOutlined />} loading={query.isFetching} onClick={handleRefresh}>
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

      {statistics ? (
        <>
          <DeviationStatCards statistics={statistics} />
          <DeviationOverviewPanels statistics={statistics} updatedAt={query.dataUpdatedAt || undefined} />
        </>
      ) : (
        // 取数失败渲染降级区块，而不是用 0 值和空图冒充「暂无数据」
        <DataUnavailable
          description="统计接口未返回数据，看板暂不可用；可重试，或直接进入质量事件台账查看明细。"
          onRetry={handleRefresh}
        />
      )}
    </div>
  )
}
