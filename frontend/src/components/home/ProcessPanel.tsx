'use client'

import Link from 'next/link'
import type { components } from '@/types/generated/schema'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { EmptyState, SectionCard } from '@/components/ui'
import { MODULE_PROCESS_PATH } from './constants'
import { WorkbenchItemRow } from './WorkbenchItemRow'

type ProcessSection = components['schemas']['ProcessSectionModel']

interface ProcessPanelProps {
  section: ProcessSection
  unavailable?: boolean
  /** 服务端取数失败时的重试入口（首页用 router.refresh） */
  onRetry: () => void
}

const MAX_VISIBLE = 6

export function ProcessPanel({ section, unavailable, onRetry }: ProcessPanelProps) {
  const groups = (section.groups ?? []).filter((group) => (group.items?.length ?? 0) > 0)
  const items = groups.flatMap((group) => group.items ?? []).slice(0, MAX_VISIBLE)
  const hiddenCount = groups.reduce((sum, group) => sum + (group.items?.length ?? 0), 0) - items.length
  const links = groups
    .map((group) => ({ key: group.module_key, ...MODULE_PROCESS_PATH[group.module_key] }))
    .filter((entry): entry is { key: string; label: string; path: string } => Boolean(entry.path))

  const footer =
    !unavailable && (hiddenCount > 0 || links.length > 0) ? (
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-[var(--text-tertiary)]">
          {hiddenCount > 0 ? `另有 ${hiddenCount} 项` : ''}
        </span>
        <span className="flex flex-wrap items-center gap-3">
          {links.map((entry) => (
            <Link key={entry.key} href={entry.path} className="text-[var(--brand-primary)] hover:underline">
              查看{entry.label} →
            </Link>
          ))}
        </span>
      </div>
    ) : undefined

  return (
    <SectionCard
      id="home-processes"
      title="我参与的流程"
      meta={!unavailable ? `${section.total}${section.has_more ? '+' : ''} 项` : undefined}
      footer={footer}
      bodyClassName="p-2 md:p-2.5"
    >
      {unavailable ? (
        <DataUnavailable compact description="流程数据暂时不可用，请稍后重试。" onRetry={onRetry} />
      ) : items.length === 0 ? (
        <EmptyState compact description="暂无进行中的流程" />
      ) : (
        <div className="flex flex-col">
          {items.map((item) => (
            <WorkbenchItemRow key={`${item.source}-${item.id}`} item={item} variant="process" />
          ))}
        </div>
      )}
    </SectionCard>
  )
}
