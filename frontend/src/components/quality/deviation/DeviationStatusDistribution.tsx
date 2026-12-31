'use client'

import { Tooltip } from 'antd'
import { EmptyState, SectionCard } from '@/components/ui'
import { chartColorAt } from '@/lib/design'
import type { DeviationLedgerStatusDistributionItem } from '@/types/quality'

interface DeviationStatusDistributionProps {
  items: DeviationLedgerStatusDistributionItem[]
}

/**
 * 状态分布：横向分段进度条 + 图例。
 *
 * 每段宽度按该状态数量占在册总数比例计算，各阶段按顺序取图表色板（互不相同）；
 * 0 值状态不占段。
 */
export function DeviationStatusDistribution({ items }: DeviationStatusDistributionProps) {
  const rows = items.filter((item) => item.count > 0)
  const total = rows.reduce((sum, item) => sum + item.count, 0)

  return (
    <SectionCard
      title="状态分布"
      subtitle="按当前所处环节统计，含已关闭与已取消"
      className="h-full"
    >
      {rows.length === 0 ? (
        <EmptyState description="暂无偏差数据" className="py-12" />
      ) : (
        <div className="flex flex-col gap-5">
          <div
            className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--color-surface-soft)]"
            role="img"
            aria-label="偏差按状态分布占比"
          >
            {rows.map((item, index) => {
              const percent = total > 0 ? (item.count / total) * 100 : 0
              return (
                <Tooltip
                  key={item.status}
                  title={`${item.label}：${item.count} 条（${percent.toFixed(1)}%）`}
                >
                  <span
                    className="block h-full shrink-0"
                    style={{ width: `${percent}%`, minWidth: 4, backgroundColor: chartColorAt(index) }}
                  />
                </Tooltip>
              )
            })}
          </div>

          <ul className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
            {rows.map((item, index) => {
              const percent = total > 0 ? (item.count / total) * 100 : 0
              return (
                <li key={item.status} className="flex items-center justify-between gap-2 text-[length:var(--fs-body)]">
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2 w-2 shrink-0 rounded-sm"
                      style={{ backgroundColor: chartColorAt(index) }}
                      aria-hidden
                    />
                    <span className="truncate text-[var(--color-ink)]">{item.label}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-[var(--color-slate)]">
                    {item.count} <span className="text-[var(--color-stone)]">({percent.toFixed(1)}%)</span>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </SectionCard>
  )
}
