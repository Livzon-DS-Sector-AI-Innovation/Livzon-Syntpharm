'use client'

import { useRouter } from 'next/navigation'
import {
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
  hint: string
  value: number
  icon: React.ReactNode
  tone: StatTone
  /** 只有带单值筛选条件的卡片可下钻；总数与待处理没有对应的单值筛选口径 */
  href: string | null
}

export function DeviationStatCards({ statistics, loading = false }: DeviationStatCardsProps) {
  const router = useRouter()

  const cards: StatCardMeta[] = [
    {
      key: 'total',
      label: '偏差总数',
      hint: '全部在册偏差',
      value: statistics.total,
      icon: <FileTextOutlined />,
      tone: 'default',
      href: null,
    },
    {
      key: 'pending',
      label: '待处理',
      hint: `处于审核 / 调查等流转环节（含已退回 ${statistics.returned} 条）`,
      value: statistics.pending,
      icon: <ClockCircleOutlined />,
      tone: 'warning',
      href: null,
    },
    {
      key: 'returned',
      label: '已退回',
      hint: '已退回，待目标环节重新处理',
      value: statistics.returned,
      icon: <RollbackOutlined />,
      tone: 'error',
      href: `${DEVIATION_LEDGER_PATH}?status=returned`,
    },
    {
      key: 'closed',
      label: '已关闭',
      hint: '已完成闭环',
      value: statistics.closed,
      icon: <CheckCircleOutlined />,
      tone: 'success',
      href: `${DEVIATION_LEDGER_PATH}?status=closed`,
    },
  ]

  return (
    <div className="flex flex-col gap-2">
      <StatRow columns={4}>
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
            suffix={loading ? undefined : '条'}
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
      {/* 四卡口径不互斥：待处理与已退回重叠，这里显式说明，避免「数字加起来不等于总数」被当成数据错误 */}
      <p className="text-[length:var(--fs-caption)] leading-5 text-[var(--color-stone)]">
        口径：偏差总数为在册单据；待处理含已退回；已退回与已关闭为独立维度，四卡数值不可直接相加。
      </p>
    </div>
  )
}