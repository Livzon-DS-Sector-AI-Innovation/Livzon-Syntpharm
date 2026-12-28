'use client'

import type { DeviationLedgerStatistics } from '@/types/quality'
import { DeviationActivityFeed } from './DeviationActivityFeed'
import { DeviationStatusDistribution } from './DeviationStatusDistribution'

interface DeviationOverviewPanelsProps {
  statistics: DeviationLedgerStatistics
  /** 最近一次成功取数时间（毫秒时间戳） */
  updatedAt?: number
}

/** 看盘概览双栏：左侧状态分布（分段进度条），右侧实时动态（事件流）。 */
export function DeviationOverviewPanels({ statistics, updatedAt }: DeviationOverviewPanelsProps) {
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <DeviationStatusDistribution items={statistics.status_distribution ?? []} />
      <DeviationActivityFeed activities={statistics.recent_activities ?? []} updatedAt={updatedAt} />
    </div>
  )
}
