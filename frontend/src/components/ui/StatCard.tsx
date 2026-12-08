'use client'

import type { ReactNode } from 'react'

export type StatTone = 'default' | 'brand' | 'crimson' | 'success' | 'warning' | 'error'

export interface StatCardProps {
  label: string
  value: ReactNode
  /** 极简单位或后缀（如 "+"、"%"、"台"） */
  suffix?: ReactNode
  /** 极简右侧微图标 */
  icon?: ReactNode
  /** 语义高亮色调 */
  tone?: StatTone
  /** 可选激活态（用作筛选卡联动时） */
  active?: boolean
  /** 可选点击事件 */
  onClick?: () => void
  className?: string
}

const VALUE_TONE_CLASS: Record<StatTone, string> = {
  default: 'text-[var(--text-primary)]',
  brand: 'text-[var(--brand-primary)]',
  crimson: 'text-[var(--brand-crimson)]',
  success: 'text-[var(--sem-success)]',
  warning: 'text-[var(--sem-warning)]',
  error: 'text-[var(--sem-error)]',
}

const ICON_TONE_CLASS: Record<StatTone, string> = {
  default: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
  brand: 'bg-[var(--brand-tint)] text-[var(--brand-primary)]',
  crimson: 'bg-[var(--brand-crimson-tint)] text-[var(--brand-crimson)]',
  success: 'bg-[var(--sem-success-bg)] text-[var(--sem-success)]',
  warning: 'bg-[var(--sem-warning-bg)] text-[var(--sem-warning)]',
  error: 'bg-[var(--sem-error-bg)] text-[var(--sem-error)]',
}

/**
 * 极简工程风格 KPI 指标卡：突出等宽数值与语义层次，摒弃凑字数的副提示语。
 */
export function StatCard({
  label,
  value,
  suffix,
  icon,
  tone = 'default',
  active = false,
  onClick,
  className = '',
}: StatCardProps) {
  const interactiveClass = onClick
    ? 'io-card-interactive cursor-pointer text-left'
    : 'io-card text-left'

  const activeClass = active
    ? 'border-[var(--brand-primary)] bg-[var(--brand-tint)]/40'
    : ''

  const inner = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[12.5px] font-medium text-[var(--text-secondary)]">
          {label}
        </span>
        {icon && (
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[13px] ${ICON_TONE_CLASS[tone]}`}
          >
            {icon}
          </span>
        )}
      </div>
      <div className="mt-2.5 flex items-baseline gap-1">
        <span
          className={`tabular-nums-strict text-[24px] font-semibold leading-none tracking-tight ${VALUE_TONE_CLASS[tone]}`}
        >
          {value}
        </span>
        {suffix && (
          <span className="tabular-nums-strict text-[13px] font-medium text-[var(--text-tertiary)]">
            {suffix}
          </span>
        )}
      </div>
    </>
  )

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`flex w-full flex-col justify-between p-4 ${interactiveClass} ${activeClass} ${className}`}
      >
        {inner}
      </button>
    )
  }

  return (
    <div className={`flex flex-col justify-between p-4 ${interactiveClass} ${activeClass} ${className}`}>
      {inner}
    </div>
  )
}

export function StatRow({
  children,
  columns = 4,
  className = '',
}: {
  children: ReactNode
  columns?: 2 | 3 | 4 | 5
  className?: string
}) {
  const colClass: Record<2 | 3 | 4 | 5, string> = {
    2: 'grid-cols-1 sm:grid-cols-2',
    3: 'grid-cols-1 sm:grid-cols-3',
    4: 'grid-cols-2 lg:grid-cols-4',
    5: 'grid-cols-2 md:grid-cols-3 xl:grid-cols-5',
  }

  return (
    <div className={`pharma-stagger-grid grid gap-3 ${colClass[columns]} ${className}`}>
      {children}
    </div>
  )
}
