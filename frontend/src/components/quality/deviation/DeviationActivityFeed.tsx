'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { EmptyState, SectionCard, StatusBadge } from '@/components/ui'
import { UserLabel } from '@/components/common/UserAvatar'
import type { DeviationActivityItem } from '@/types/quality'
import { deviationDetailPath } from './constants'
import { deviationActivityActionMeta } from './status'

interface DeviationActivityFeedProps {
  activities: DeviationActivityItem[]
  /** 最近一次成功取数时间（毫秒时间戳），用于展示刷新时间 */
  updatedAt?: number
}

/**
 * 实时动态事件流：按时间倒序展示提交 / 审核通过 / 退回 / 重新提交 / 关闭等处理动态。
 *
 * 看盘每 15 秒轮询统计接口，新动态经 React Query 重新取数后自动插入顶部，
 * 并以「新」标记 + 浅灰底高亮（首屏已存在的条目不算新）。
 */
export function DeviationActivityFeed({ activities, updatedAt }: DeviationActivityFeedProps) {
  const [baselineKeys] = useState(() => new Set(activities.map((item) => item.key)))
  const newCount = useMemo(
    () => activities.filter((item) => !baselineKeys.has(item.key)).length,
    [activities, baselineKeys],
  )

  return (
    <SectionCard
      title="实时动态"
      subtitle="按时间倒序展示偏差处理动态，新增动态自动更新"
      meta={updatedAt ? `更新于 ${formatClock(updatedAt)}` : undefined}
      badge={
        newCount > 0 ? (
          <StatusBadge tone="brand">新增 {newCount} 条</StatusBadge>
        ) : undefined
      }
      className="h-full"
    >
      {activities.length === 0 ? (
        <EmptyState description="暂无处理动态" className="py-12" />
      ) : (
        <div className="max-h-[420px] overflow-y-auto pr-1">
          <ol className="flex flex-col">
            {activities.map((item) => {
              const meta = deviationActivityActionMeta(item.action)
              const isNew = !baselineKeys.has(item.key)
              return (
                <li
                  key={item.key}
                  className={`flex flex-col gap-1.5 border-b border-[var(--color-hairline-soft)] py-3 first:pt-0 last:border-b-0 last:pb-0${
                    isNew ? ' -mx-2 rounded-lg bg-[var(--color-surface-soft)] px-2' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={meta.tone}>{item.action_label || meta.label}</StatusBadge>
                    {isNew && <StatusBadge tone="brand">新</StatusBadge>}
                    {item.step_label && (
                      <span className="text-[length:var(--fs-caption)] text-[var(--color-slate)]">
                        {item.step_label}
                      </span>
                    )}
                    <span className="ml-auto shrink-0 text-[length:var(--fs-caption)] tabular-nums text-[var(--color-stone)]">
                      {formatActivityTime(item.occurred_at)}
                    </span>
                  </div>

                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <Link
                      href={deviationDetailPath(item.ledger_id)}
                      className="shrink-0 font-medium text-[var(--brand-primary)] hover:underline"
                    >
                      {item.final_code || item.code}
                    </Link>
                    <span className="min-w-0 truncate text-[var(--color-ink)]" title={item.title}>
                      {item.title}
                    </span>
                    <span className="shrink-0 text-[length:var(--fs-caption)] text-[var(--color-stone)]">
                      {item.department}
                    </span>
                  </div>

                  {item.actor_name && (
                    <UserLabel name={item.actor_name} avatarSize={18} className="w-fit" />
                  )}

                  {item.content && (
                    <p
                      className="line-clamp-2 whitespace-pre-wrap break-words text-[length:var(--fs-caption)] leading-5 text-[var(--color-slate)]"
                      title={item.content}
                    >
                      {item.content}
                    </p>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </SectionCard>
  )
}

function formatActivityTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  return date.toLocaleString('zh-CN', {
    ...(sameDay ? {} : { month: '2-digit', day: '2-digit' }),
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function formatClock(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('zh-CN', { hour12: false })
}
