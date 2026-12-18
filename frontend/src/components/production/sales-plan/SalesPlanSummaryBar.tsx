'use client'

import type { ReactNode } from 'react'
import { UserLabel } from '@/components/common/UserAvatar'
import type { components } from '@/types/generated/schema'
import { formatDateTime, formatYearMonth } from '@/lib/production/plan-format'

type SalesHead = components['schemas']['SalesPlanHeadResponse']

export interface SalesPlanSummaryBarProps {
  plan: SalesHead | undefined
}

function renderPerson(name?: string | null, at?: string | null): ReactNode {
  if (!name) return '—'
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <UserLabel name={name} avatarSize={20} />
      {at && (
        <span className="shrink-0 text-[length:var(--fs-caption)] tabular-nums text-[var(--text-tertiary)]">
          {formatDateTime(at)}
        </span>
      )}
    </span>
  )
}

/** 详情页摘要条（DESIGN.md §8.2）：关键字段 5 项横排，标签与值同行。 */
export function SalesPlanSummaryBar({ plan }: SalesPlanSummaryBarProps) {
  const items: { label: string; value: ReactNode; title?: string }[] = [
    { label: '计划月份', value: plan ? formatYearMonth(plan.plan_month) : '—' },
    { label: '版本', value: plan ? `v${plan.version ?? 1}` : '—' },
    { label: '制表人', value: renderPerson(plan?.prepared_by_name, plan?.prepared_at) },
    { label: '批准人', value: renderPerson(plan?.approved_by_name, plan?.approved_at) },
    {
      label: '备注',
      value: plan?.remark || '—',
      title: plan?.remark ?? undefined,
    },
  ]

  return (
    <section
      aria-label="计划摘要"
      className="flex flex-wrap items-center gap-x-8 gap-y-2 rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-6 py-4"
    >
      {items.map((item) => (
        <dl key={item.label} className="m-0 flex min-w-0 items-center gap-2">
          <dt className="shrink-0 text-[length:var(--fs-body)] text-[var(--text-secondary)]">{item.label}</dt>
          <dd
            title={item.title}
            className="m-0 min-w-0 max-w-[320px] truncate text-[length:var(--fs-body)] font-medium text-[var(--color-ink)]"
          >
            {item.value}
          </dd>
        </dl>
      ))}
    </section>
  )
}
