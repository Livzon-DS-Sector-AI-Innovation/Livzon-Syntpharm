'use client'

import { useRouter } from 'next/navigation'
import {
  AuditOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  RollbackOutlined,
} from '@ant-design/icons'
import { StatCard, StatRow } from '@/components/ui'
import type { StatTone } from '@/components/ui'
import type { DeviationLedgerStatistics } from '@/types/quality'
import { DEVIATION_LEDGER_PATH } from './constants'

interface DeviationStatCardsProps {
  statistics: DeviationLedgerStatistics
  /** 首屏刷新期间保持占位，避免高度跳动 */
  loading?: boolean
}

interface StatCardMeta {
  key: string
  label: string
  hint?: string
  value: number | string
  /** 数值单位（如「条」）；当日审核次数文案自带「共 x 次」，无需后缀 */
  suffix?: string
  icon: React.ReactNode
  tone: StatTone
  /** 只有带单值筛选条件的卡片可下钻；当日审核次数与待处理没有对应的单值筛选口径 */
  href: string | null
}

export function DeviationStatCards({ statistics, loading = false }: DeviationStatCardsProps) {
  const router = useRouter()

  const cards: StatCardMeta[] = [
    {
      key: 'total',
      label: '偏差总条数',
      value: statistics.total,
      suffix: '条',
      icon: <FileTextOutlined />,
      tone: 'default',
      href: null,
    },
    {
      key: 'today_review_count',
      label: '当日审核次数',
      value: `共 ${statistics.today_review_count} 次`,
      icon: <AuditOutlined />,
      tone: 'brand',
      href: null,
    },
    {
      key: 'pending',
      label: '待处理',
      hint: `处于审核 / 调查等流转环节（含已退回 ${statistics.returned} 条）`,
      value: statistics.pending,
      suffix: '条',
      icon: <ClockCircleOutlined />,
      tone: 'warning',
      href: null,
    },
    {
      key: 'returned',
      label: '已退回',
      hint: '已退回，待目标环节重新处理',
      value: statistics.returned,
      suffix: '条',
      icon: <RollbackOutlined />,
      tone: 'error',
      href: `${DEVIATION_LEDGER_PATH}?status=returned`,
    },
    {
      key: 'closed',
      label: '已关闭',
      hint: '已完成闭环',
      value: statistics.closed,
      suffix: '条',
      icon: <CheckCircleOutlined />,
      tone: 'success',
      href: `${DEVIATION_LEDGER_PATH}?status=closed`,
    },
  ]

  return (
    <StatRow columns={5}>
      {cards.map((card) => {
        const href = card.href
        return (
          <StatCard
            key={card.key}
            label={card.label}
            value={
              loading ? (
                <span className="inline-block h-7 w-16 animate-pulse rounded bg-[var(--color-surface)]" />
              ) : (
                card.value
              )
            }
            suffix={loading ? undefined : card.suffix}
            icon={card.icon}
            tone={card.tone}
            hint={card.hint}
            footer={
              href ? <span className="font-medium text-[var(--color-slate)]">查看台账 →</span> : undefined
            }
            onClick={href ? () => router.push(href) : undefined}
          />
        )
      })}
    </StatRow>
  )
}
