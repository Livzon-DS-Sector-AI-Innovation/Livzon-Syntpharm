'use client'

import type { ReactNode } from 'react'
import { SectionCard } from '@/components/ui'

interface SettingsListCardProps {
  title?: ReactNode
  extra?: ReactNode
  toolbar?: ReactNode
  className?: string
  children: ReactNode
}

/**
 * 系统管理列表统一容器（升级为 IntelliOne SectionCard 外观）。
 */
export function SettingsListCard({
  title,
  extra,
  toolbar,
  className,
  children,
}: SettingsListCardProps) {
  return (
    <SectionCard title={title} extra={extra} className={className} noPadding>
      {toolbar ? (
        <div className="flex flex-wrap items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
          {toolbar}
        </div>
      ) : null}
      <div className="p-0">{children}</div>
    </SectionCard>
  )
}
