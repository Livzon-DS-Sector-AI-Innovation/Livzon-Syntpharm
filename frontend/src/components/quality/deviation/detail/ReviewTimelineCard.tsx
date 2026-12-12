'use client'

import { Empty, Timeline } from 'antd'
import { StatusBadge } from '@/components/ui'
import type { DeviationReviewOpinion } from '@/types/quality'
import { PersonInline } from '../PersonInline'
import { SectionCard } from './SectionCard'

interface ReviewTimelineCardProps {
  opinions: DeviationReviewOpinion[]
}

/** 时间轴圆点色与状态徽标同源，均取语义 token（DESIGN.md §3.4） */
const RESULT_META: Record<string, { dot: string; label: string; tone: 'success' | 'error' | 'info' }> = {
  approved: { dot: 'var(--sem-success)', label: '通过', tone: 'success' },
  rejected: { dot: 'var(--sem-error)', label: '退回', tone: 'error' },
  resubmitted: { dot: 'var(--sem-info)', label: '重新提交', tone: 'info' },
}

const RESULT_FALLBACK = { dot: 'var(--color-stone)', label: '其他', tone: 'neutral' as const }

export function ReviewTimelineCard({ opinions }: ReviewTimelineCardProps) {
  const items = [...opinions].reverse()
  return (
    <SectionCard
      section="review-timeline"
      badge={<span className="text-[length:var(--fs-caption)] text-[var(--color-stone)]">共 {items.length} 次</span>}
    >
      {items.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无审核记录" />
      ) : (
        <Timeline
          items={items.map((opinion) => {
            const meta = RESULT_META[opinion.result] ?? RESULT_FALLBACK
            return {
              color: meta.dot,
              content: (
                <div className="flex flex-col gap-1 text-[length:var(--fs-body)]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-[var(--color-ink)]">
                      {opinion.step_label || opinion.step}
                    </span>
                    <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                    <span className="flex flex-wrap items-center gap-1 text-[length:var(--fs-caption)] text-[var(--color-slate)]">
                      <PersonInline
                        person={{ id: opinion.author_id, name: opinion.author_name, avatar_url: opinion.author_avatar }}
                        avatarSize={20}
                      />
                      <span>· {formatTime(opinion.create_time)}</span>
                    </span>
                  </div>
                  {opinion.content && (
                    <p className="whitespace-pre-wrap break-words text-[length:var(--fs-body)] leading-5 text-[var(--color-slate)]">
                      {opinion.content}
                    </p>
                  )}
                </div>
              ),
            }
          })}
        />
      )}
    </SectionCard>
  )
}

function formatTime(value?: string | null): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}