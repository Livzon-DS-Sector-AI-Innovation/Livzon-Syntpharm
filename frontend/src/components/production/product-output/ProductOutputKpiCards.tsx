'use client'

import { StatCard, StatRow } from '@/components/ui'

interface Props {
  daily: number
  monthly: number
  yearly: number
}

/** 产量记录页顶部三张 KPI：今日 / 本月 / 本年 */
export function ProductOutputKpiCards({ daily, monthly, yearly }: Props) {
  return (
    <StatRow columns={3}>
      <StatCard label="今日产量" value={daily} suffix="kg" />
      <StatCard label="本月产量" value={monthly} suffix="kg" />
      <StatCard label="本年产量" value={yearly} suffix="kg" />
    </StatRow>
  )
}