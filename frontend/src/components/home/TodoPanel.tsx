'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Segmented } from 'antd'
import type { components } from '@/types/generated/schema'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { EmptyState, SectionCard } from '@/components/ui'
import { MODULE_HOME_PATH } from './constants'
import { WorkbenchItemRow } from './WorkbenchItemRow'

type TodoSection = components['schemas']['TodoSectionModel']
type WorkbenchGroup = components['schemas']['WorkbenchGroupModel']

interface TodoPanelProps {
  section: TodoSection
  unavailable?: boolean
  /** 服务端取数失败时的重试入口（首页用 router.refresh） */
  onRetry: () => void
}

const MAX_VISIBLE = 6

export function TodoPanel({ section, unavailable, onRetry }: TodoPanelProps) {
  const groups = useMemo(
    () => (section.groups ?? []).filter((group) => (group.items?.length ?? 0) > 0),
    [section],
  )
  const [active, setActive] = useState<string>('all')

  const visibleGroups = active === 'all' ? groups : groups.filter((group) => group.module_key === active)
  const items = visibleGroups.flatMap((group) => group.items ?? []).slice(0, MAX_VISIBLE)
  const hiddenCount = visibleGroups.reduce((sum, group) => sum + (group.items?.length ?? 0), 0) - items.length
  const filterable = groups.length > 1

  const options = useMemo(
    () => [
      { label: `全部 ${section.total}`, value: 'all' },
      ...groups.map((group: WorkbenchGroup) => ({
        label: `${group.module_label} ${group.count}${group.has_more ? '+' : ''}`,
        value: group.module_key,
      })),
    ],
    [groups, section.total],
  )

  const listLinks = visibleGroups
    .map((group) => ({ key: group.module_key, label: group.module_label, path: MODULE_HOME_PATH[group.module_key] }))
    .filter((entry): entry is { key: string; label: string; path: string } => Boolean(entry.path))

  const footer =
    !unavailable && (hiddenCount > 0 || listLinks.length > 0) ? (
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-[var(--text-tertiary)]">
          {hiddenCount > 0 ? `另有 ${hiddenCount} 项` : ''}
        </span>
        <span className="flex flex-wrap items-center gap-3">
          {listLinks.map((entry) => (
            <Link key={entry.key} href={entry.path} className="text-[var(--brand-primary)] hover:underline">
              进入{entry.label} →
            </Link>
          ))}
        </span>
      </div>
    ) : undefined

  return (
    <SectionCard
      id="home-todos"
      title="审核待办"
      meta={
        !unavailable
          ? `${section.total}${section.has_more ? '+' : ''} 项${section.person_total > 0 ? ` · 待我 ${section.person_total}` : ''}`
          : undefined
      }
      extra={
        !unavailable && filterable ? (
          <Segmented
            size="small"
            options={options}
            value={active}
            onChange={(value) => setActive(String(value))}
          />
        ) : undefined
      }
      footer={footer}
      bodyClassName="p-2 md:p-2.5"
    >
      {unavailable ? (
        <DataUnavailable compact description="待办数据暂时不可用，请稍后重试。" onRetry={onRetry} />
      ) : items.length === 0 ? (
        <EmptyState compact description="暂无待办" />
      ) : (
        <div key={active} className="flex flex-col">
          {items.map((item) => (
            <WorkbenchItemRow key={`${item.source}-${item.id}`} item={item} variant="todo" />
          ))}
        </div>
      )}
    </SectionCard>
  )
}
